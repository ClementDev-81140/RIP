/**
 * Texture du fond et du relief (GDD § Couches : fond anthracite, relief discret) : l'altitude
 * lissée est découpée en terrasses à peine plus claires, séparées par un trait sombre et un
 * léger reflet. Calcul pur, fait une fois au chargement.
 */
import { theme } from '../theme.ts';

export interface RgbaImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

/** Flou gaussien séparable d'une grille, bords prolongés. */
export function gaussianBlur(
  values: ArrayLike<number>,
  width: number,
  height: number,
  sigma: number,
): Float64Array {
  const radius = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: 2 * radius + 1 }, (_, i) =>
    Math.exp(-((i - radius) ** 2) / (2 * sigma * sigma)),
  );
  const sum = kernel.reduce((a, b) => a + b, 0);
  const weights = kernel.map((k) => k / sum);
  const pass = (input: ArrayLike<number>, horizontal: boolean) => {
    const output = new Float64Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let total = 0;
        for (let k = -radius; k <= radius; k++) {
          const sx = horizontal ? Math.min(width - 1, Math.max(0, x + k)) : x;
          const sy = horizontal ? y : Math.min(height - 1, Math.max(0, y + k));
          total += (weights[k + radius] ?? 0) * (input[sy * width + sx] ?? 0);
        }
        output[y * width + x] = total;
      }
    }
    return output;
  };
  return pass(pass(values, true), false);
}

const channels = (color: number) =>
  [(color >> 16) & 0xff, (color >> 8) & 0xff, color & 0xff] as const;

/** Image des terrasses : `pxPerCell` pixels par cellule. */
export function reliefImage(
  altitude: ArrayLike<number>,
  width: number,
  height: number,
  pxPerCell: number = theme.relief.texturePxPerCell,
): RgbaImage {
  const { relief } = theme;
  const smooth = gaussianBlur(altitude, width, height, relief.smoothingCells);
  const outW = width * pxPerCell;
  const outH = height * pxPerCell;
  const band = new Int16Array(outW * outH);
  const at = (x: number, y: number) =>
    smooth[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))] ?? 0;
  for (let py = 0; py < outH; py++) {
    const gy = (py + 0.5) / pxPerCell - 0.5;
    const y0 = Math.floor(gy);
    const fy = gy - y0;
    for (let px = 0; px < outW; px++) {
      const gx = (px + 0.5) / pxPerCell - 0.5;
      const x0 = Math.floor(gx);
      const fx = gx - x0;
      const value =
        (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
        (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy;
      band[py * outW + px] = Math.floor((value - relief.baseMeters) / relief.terraceMeters);
    }
  }
  const data = new Uint8ClampedArray(outW * outH * 4);
  const background = channels(theme.background.map);
  const edgeColor = channels(relief.edge);
  const isEdge = new Uint8Array(outW * outH);
  for (let py = 0; py < outH; py++) {
    for (let px = 0; px < outW; px++) {
      const i = py * outW + px;
      const b = band[i] ?? 0;
      if ((px < outW - 1 && band[i + 1] !== b) || (py < outH - 1 && band[i + outW] !== b))
        isEdge[i] = 1;
    }
  }
  for (let py = 0; py < outH; py++) {
    for (let px = 0; px < outW; px++) {
      const i = py * outW + px;
      const lift = Math.min(relief.maxTerraces, Math.max(0, band[i] ?? 0)) * relief.liftPerTerrace;
      const lit = px >= 2 && py >= 2 && isEdge[i] === 0 && isEdge[i - 2 * outW - 2] === 1;
      for (let c = 0; c < 3; c++) {
        data[i * 4 + c] =
          isEdge[i] === 1
            ? (edgeColor[c] ?? 0)
            : (background[c] ?? 0) + lift + (lit ? relief.edgeHighlight : 0);
      }
      data[i * 4 + 3] = 255;
    }
  }
  return { width: outW, height: outH, data };
}
