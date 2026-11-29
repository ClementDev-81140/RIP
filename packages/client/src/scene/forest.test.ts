import { describe, expect, it } from 'vitest';
import { forestDots, forestField } from './forest.ts';

const options = { dotsPerCell: 40, radiusMinCells: 0.05, radiusMaxCells: 0.1, shades: 3, seed: 7 };
/** Massif décrit en texte : `#` = forêt. */
const grid = (rows: string[]) => (x: number, y: number) => rows[y]?.[x] === '#';

describe('points des forêts', () => {
  it('sont identiques d’un appel à l’autre', () => {
    const isForest = (x: number, y: number) => (x + y) % 3 === 0;
    expect(forestDots(isForest, 10, 10, options)).toEqual(forestDots(isForest, 10, 10, options));
  });

  it('ne dépendent que de la cellule et de ses voisines', () => {
    const near = forestDots(grid(['....', '.##.', '.##.', '....']), 4, 4, options);
    const far = forestDots(grid(['....', '.##.', '.##.', '...#']), 4, 4, options);
    // La cellule (1, 1) est loin de (3, 3) : ses points sont les mêmes dans les deux cas.
    const inCell = (dots: ReturnType<typeof forestDots>) =>
      Array.from(dots.x).filter((x, i) => x < 1.5 && (dots.y[i] ?? 0) < 1.5);
    expect(inCell(far)).toEqual(inCell(near));
  });

  it('remplissent le cœur d’un massif et s’arrêtent à la lisière lisse', () => {
    const rows = ['......', '.####.', '.####.', '.####.', '.####.', '......'];
    const dots = forestDots(grid(rows), 6, 6, options);
    const field = forestField(grid(rows), 6, 6);
    for (let i = 0; i < dots.x.length; i++) {
      expect(field(dots.x[i] ?? 0, dots.y[i] ?? 0)).toBeGreaterThan(0.5);
      expect(dots.radius[i]).toBeGreaterThanOrEqual(0.05);
      expect(dots.radius[i]).toBeLessThanOrEqual(0.1);
      expect(dots.shade[i]).toBeLessThan(3);
    }
    // Cœur (2..4) plein ; coin du massif arrondi : aucun point tout près du coin (1, 1).
    const inside = Array.from(dots.x).filter(
      (x, i) => x > 2 && x < 4 && (dots.y[i] ?? 0) > 2 && (dots.y[i] ?? 0) < 4,
    );
    expect(inside.length).toBe(4 * options.dotsPerCell);
    const corner = Array.from(dots.x).filter(
      (x, i) => Math.hypot(x - 1, (dots.y[i] ?? 0) - 1) < 0.3,
    );
    expect(corner).toHaveLength(0);
  });

  it('suivent une lisière en escalier par une ligne droite', () => {
    // Escalier à 45° : la lisière lisse est la diagonale, des points débordent dans les marches.
    const rows = ['#.....', '##....', '###...', '####..', '#####.', '######'];
    const dots = forestDots(grid(rows), 6, 6, options);
    let beyondCells = 0;
    for (let i = 0; i < dots.x.length; i++) {
      const x = dots.x[i] ?? 0;
      const y = dots.y[i] ?? 0;
      // Dans la bande intérieure, la lisière ondule à moins de 0,15 cellule de la droite
      // y = x − 0,5 (interpolation bilinéaire), loin des marches d'une demi-cellule.
      if (x > 1 && x < 5 && y > 1 && y < 5) expect(y).toBeGreaterThan(x - 0.5 - 0.15);
      if (!grid(rows)(Math.floor(x), Math.floor(y))) beyondCells++;
    }
    expect(beyondCells).toBeGreaterThan(0);
  });

  it('changent avec la graine', () => {
    const isForest = grid(['###', '###', '###']);
    expect(forestDots(isForest, 3, 3, { ...options, seed: 8 }).x).not.toEqual(
      forestDots(isForest, 3, 3, options).x,
    );
  });
});
