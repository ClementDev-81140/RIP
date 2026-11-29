/**
 * Points des forêts (GDD § Couches : nuage de points vert-gris désaturés). Chaque cellule a sa
 * propre graine (`createRng`) : les points sont calculés une fois, rien ne scintille quand on
 * bouge, et une cellule ne change que si elle-même ou une voisine change.
 */
import { createRng } from '@rip/shared';

export interface ForestDots {
  /** Positions et rayons en cellules, teinte = indice dans la palette du thème. */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly radius: Float32Array;
  readonly shade: Uint8Array;
}

export interface ForestDotOptions {
  readonly dotsPerCell: number;
  readonly radiusMinCells: number;
  readonly radiusMaxCells: number;
  readonly shades: number;
  readonly seed: number;
}

/** Graine d'une cellule, mélangée (Knuth) pour éviter des suites corrélées. */
export const cellSeed = (seed: number, cell: number) =>
  (Math.imul(cell + 1, 2654435761) ^ seed) | 0;

/**
 * Masque de forêt interpolé (bilinéaire entre les centres des cellules, bords prolongés) :
 * 1 au cœur d'un massif, 0 loin de toute forêt. La lisière est la courbe où il vaut ½.
 */
export function forestField(
  isForest: (x: number, y: number) => boolean,
  width: number,
  height: number,
): (x: number, y: number) => number {
  const at = (x: number, y: number) =>
    isForest(Math.min(width - 1, Math.max(0, x)), Math.min(height - 1, Math.max(0, y))) ? 1 : 0;
  return (x, y) => {
    const gx = x - 0.5;
    const gy = y - 0.5;
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    return (
      (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
      (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    );
  };
}

/**
 * Points des forêts. Chaque cellule de forêt ou voisine d'une forêt tire `dotsPerCell` points
 * candidats avec sa propre graine ; un candidat est gardé s'il est du côté forêt de la lisière
 * lisse (`forestField` > ½). Les massifs ont ainsi des bords courbes, sans marches, et les
 * points d'une cellule ne dépendent que de sa graine et de ses huit voisines.
 */
export function forestDots(
  isForest: (x: number, y: number) => boolean,
  width: number,
  height: number,
  options: ForestDotOptions,
): ForestDots {
  const field = forestField(isForest, width, height);
  const nearForest = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx >= 0 && ny >= 0 && nx < width && ny < height && isForest(nx, ny)) return true;
      }
    }
    return false;
  };
  const x: number[] = [];
  const y: number[] = [];
  const radius: number[] = [];
  const shade: number[] = [];
  for (let cy = 0; cy < height; cy++) {
    for (let cx = 0; cx < width; cx++) {
      if (!nearForest(cx, cy)) continue;
      const rng = createRng(cellSeed(options.seed, cy * width + cx));
      for (let k = 0; k < options.dotsPerCell; k++) {
        // Les quatre tirages sont faits même pour un candidat écarté : la suite reste stable.
        const px = cx + rng.nextFloat();
        const py = cy + rng.nextFloat();
        const r =
          options.radiusMinCells +
          rng.nextFloat() * (options.radiusMaxCells - options.radiusMinCells);
        const s = rng.nextInt(0, options.shades);
        if (field(px, py) <= 0.5) continue;
        x.push(px);
        y.push(py);
        radius.push(r);
        shade.push(s);
      }
    }
  }
  return {
    x: Float32Array.from(x),
    y: Float32Array.from(y),
    radius: Float32Array.from(radius),
    shade: Uint8Array.from(shade),
  };
}
