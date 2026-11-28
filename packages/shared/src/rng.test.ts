import { describe, expect, it } from 'vitest';
import { createRng } from './rng.js';

// Premières valeurs publiées de mulberry32 pour la graine 1.
const REFERENCE_SEED_1 = [0.6270739405881613, 0.002735721180215478, 0.5274470399599522];

const take = (seed: number, count: number): number[] => {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => rng.nextFloat());
};

describe('createRng', () => {
  it('produit la même suite pour la même graine', () => {
    expect(take(42, 1000)).toEqual(take(42, 1000));
  });

  it('produit des suites différentes pour des graines différentes', () => {
    expect(take(1, 10)).not.toEqual(take(2, 10));
  });

  it('reste stable dans le temps (valeurs de référence mulberry32)', () => {
    expect(take(1, 3)).toEqual(REFERENCE_SEED_1);
  });

  it('renvoie des réels dans [0, 1)', () => {
    for (const value of take(7, 10_000)) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('renvoie des entiers dans [min, max) et couvre tout l’intervalle', () => {
    const rng = createRng(3);
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      const value = rng.nextInt(-2, 3);
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(-2);
      expect(value).toBeLessThan(3);
      seen.add(value);
    }
    expect([...seen].sort((a, b) => a - b)).toEqual([-2, -1, 0, 1, 2]);
  });

  it('reprend la suite au même point à partir de son état', () => {
    const rng = createRng(99);
    rng.nextFloat();
    rng.nextFloat();
    const resumed = createRng(rng.getState());
    expect([resumed.nextFloat(), resumed.nextFloat()]).toEqual([rng.nextFloat(), rng.nextFloat()]);
  });

  it('refuse une graine non entière et un intervalle vide', () => {
    expect(() => createRng(1.5)).toThrow(RangeError);
    expect(() => createRng(1).nextInt(3, 3)).toThrow(RangeError);
  });
});
