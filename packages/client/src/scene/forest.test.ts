import { describe, expect, it } from 'vitest';
import { forestDots } from './forest.ts';

const options = { dotsPerCell: 6, radiusMinCells: 0.05, radiusMaxCells: 0.1, shades: 3, seed: 7 };

describe('points des forêts', () => {
  it('sont identiques d’un appel à l’autre', () => {
    const isForest = (cell: number) => cell % 3 === 0;
    expect(forestDots(isForest, 100, 10, options)).toEqual(forestDots(isForest, 100, 10, options));
  });

  it('ne dépendent que de leur cellule', () => {
    const alone = forestDots((cell) => cell === 42, 100, 10, options);
    const withNeighbours = forestDots((cell) => cell >= 40 && cell <= 44, 100, 10, options);
    // La cellule 42 est la troisième forêt : ses points commencent au rang 2 × 6.
    expect(Array.from(withNeighbours.x.slice(12, 18))).toEqual(Array.from(alone.x));
    expect(Array.from(withNeighbours.y.slice(12, 18))).toEqual(Array.from(alone.y));
    expect(Array.from(withNeighbours.shade.slice(12, 18))).toEqual(Array.from(alone.shade));
  });

  it('restent dans leur cellule, avec des rayons et des teintes valides', () => {
    const dots = forestDots((cell) => cell === 42, 100, 10, options);
    for (let i = 0; i < dots.x.length; i++) {
      expect(dots.x[i]).toBeGreaterThanOrEqual(2);
      expect(dots.x[i]).toBeLessThan(3);
      expect(dots.y[i]).toBeGreaterThanOrEqual(4);
      expect(dots.y[i]).toBeLessThan(5);
      expect(dots.radius[i]).toBeGreaterThanOrEqual(0.05);
      expect(dots.radius[i]).toBeLessThanOrEqual(0.1);
      expect(dots.shade[i]).toBeLessThan(3);
    }
  });

  it('changent avec la graine', () => {
    const isForest = (cell: number) => cell === 42;
    expect(forestDots(isForest, 100, 10, { ...options, seed: 8 }).x).not.toEqual(
      forestDots(isForest, 100, 10, options).x,
    );
  });
});
