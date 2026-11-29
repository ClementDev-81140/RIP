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

/**
 * Image des terrasses : `pxPerCell` pixels par cellule. Les traits entre terrasses sont
 * antialiasés : chaque pixel est couvert selon sa distance (en pixels) à la courbe de niveau la
 * plus proche, estimée par l'écart d'altitude divisé par la pente locale. Le trait reste ainsi
 * lisse, sans marches de pixels, même agrandi au zoom maximal (filtrage bilinéaire).
 */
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
  // Altitude de chaque pixel en nombre de terrasses (interpolation bilinéaire du champ lissé).
  const level = new Float32Array(outW * outH);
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
      level[py * outW + px] = (value - relief.baseMeters) / relief.terraceMeters;
    }
  }
  // Couverture du trait : 1 sur la courbe, décroissante jusqu'à 0 à une demi-largeur + ½ pixel.
  const coverage = new Float32Array(outW * outH);
  const half = relief.edgeWidthPx / 2;
  for (let py = 0; py < outH; py++) {
    for (let px = 0; px < outW; px++) {
      const i = py * outW + px;
      const t = level[i] ?? 0;
      const right = level[px < outW - 1 ? i + 1 : i] ?? t;
      const left = level[px > 0 ? i - 1 : i] ?? t;
      const down = level[py < outH - 1 ? i + outW : i] ?? t;
      const up = level[py > 0 ? i - outW : i] ?? t;
      const slope = Math.hypot(right - left, down - up) / 2;
      if (slope === 0) continue;
      const distance = Math.abs(t - Math.round(t)) / slope;
      coverage[i] = Math.min(1, Math.max(0, half + 0.5 - distance));
    }
  }
  const data = new Uint8ClampedArray(outW * outH * 4);
  const background = channels(theme.background.map);
  const edgeColor = channels(relief.edge);
  const offset = relief.highlightOffsetPx;
  for (let py = 0; py < outH; py++) {
    for (let px = 0; px < outW; px++) {
      const i = py * outW + px;
      const edge = coverage[i] ?? 0;
      const band = Math.floor(level[i] ?? 0);
      const lift = Math.min(relief.maxTerraces, Math.max(0, band)) * relief.liftPerTerrace;
      // Reflet : le trait décalé vers le sud-est, hors du trait lui-même.
      const lit =
        px >= offset && py >= offset ? (coverage[i - offset * outW - offset] ?? 0) * (1 - edge) : 0;
      for (let c = 0; c < 3; c++) {
        const plain = (background[c] ?? 0) + lift + lit * relief.edgeHighlight;
        data[i * 4 + c] = Math.round(plain + ((edgeColor[c] ?? 0) - plain) * edge);
      }
      data[i * 4 + 3] = 255;
    }
  }
  return { width: outW, height: outH, data };
}
