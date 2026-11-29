/**
 * Points des forêts (GDD § Couches : nuage de points vert-gris désaturés). Chaque cellule de
 * forêt a sa propre graine (`createRng`) : les points ne dépendent que de la cellule, rien ne
 * scintille quand on bouge et une cellule ne change pas si sa voisine change.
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

export function forestDots(
  isForest: (cell: number) => boolean,
  cellCount: number,
  width: number,
  options: ForestDotOptions,
): ForestDots {
  const cells: number[] = [];
  for (let cell = 0; cell < cellCount; cell++) if (isForest(cell)) cells.push(cell);
  const n = cells.length * options.dotsPerCell;
  const dots: ForestDots = {
    x: new Float32Array(n),
    y: new Float32Array(n),
    radius: new Float32Array(n),
    shade: new Uint8Array(n),
  };
  let i = 0;
  for (const cell of cells) {
    const rng = createRng(cellSeed(options.seed, cell));
    const cx = cell % width;
    const cy = Math.floor(cell / width);
    for (let k = 0; k < options.dotsPerCell; k++, i++) {
      dots.x[i] = cx + rng.nextFloat();
      dots.y[i] = cy + rng.nextFloat();
      dots.radius[i] =
        options.radiusMinCells +
        rng.nextFloat() * (options.radiusMaxCells - options.radiusMinCells);
      dots.shade[i] = rng.nextInt(0, options.shades);
    }
  }
  return dots;
}
