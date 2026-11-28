import { describe, expect, it } from 'vitest';
import { fillRings, tracePolyline, traceSegment, type GridPoint } from './rasterize.ts';

const trace = (a: GridPoint, b: GridPoint) => {
  const cells: [number, number][] = [];
  traceSegment(a, b, (x, y) => cells.push([x, y]));
  return cells;
};

const isFourConnected = (cells: [number, number][]) =>
  cells.every(
    ([x, y], i) =>
      i === 0 ||
      Math.abs(x - (cells[i - 1]?.[0] ?? NaN)) + Math.abs(y - (cells[i - 1]?.[1] ?? NaN)) === 1,
  );

describe('traceSegment', () => {
  it('suit une ligne droite cellule par cellule', () => {
    expect(trace({ gx: 0.5, gy: 0.5 }, { gx: 3.5, gy: 0.5 })).toEqual([
      [0, 0],
      [1, 0],
      [2, 0],
      [3, 0],
    ]);
  });

  it('reste 4-connexe en diagonale, même par les coins exacts', () => {
    const exact = trace({ gx: 0, gy: 0 }, { gx: 3, gy: 3 });
    expect(isFourConnected(exact)).toBe(true);
    expect(exact.at(-1)).toEqual([3, 3]);
    const oblique = trace({ gx: 4.2, gy: 0.7 }, { gx: 0.3, gy: 2.9 });
    expect(isFourConnected(oblique)).toBe(true);
    expect(oblique[0]).toEqual([4, 0]);
    expect(oblique.at(-1)).toEqual([0, 2]);
  });

  it('visite une seule cellule pour un segment interne à une cellule', () => {
    expect(trace({ gx: 2.1, gy: 2.2 }, { gx: 2.8, gy: 2.9 })).toEqual([[2, 2]]);
  });
});

describe('tracePolyline', () => {
  it('enchaîne les segments sans trou', () => {
    const cells: [number, number][] = [];
    tracePolyline(
      [
        { gx: 0.5, gy: 0.5 },
        { gx: 2.5, gy: 2.5 },
        { gx: 5.5, gy: 1.2 },
      ],
      (x, y) => cells.push([x, y]),
    );
    expect(
      isFourConnected(cells.filter((c, i) => i === 0 || c.join() !== cells[i - 1]?.join())),
    ).toBe(true);
  });
});

describe('fillRings', () => {
  it('remplit l’intérieur et exclut les trous (règle pair-impair)', () => {
    const square = (min: number, max: number): GridPoint[] => [
      { gx: min, gy: min },
      { gx: max, gy: min },
      { gx: max, gy: max },
      { gx: min, gy: max },
      { gx: min, gy: min },
    ];
    const mask = fillRings([square(1, 7), square(3, 5)], 8, 8);
    const at = (x: number, y: number) => mask[y * 8 + x];
    expect(at(0, 0)).toBe(0);
    expect(at(1, 1)).toBe(1);
    expect(at(6, 6)).toBe(1);
    expect(at(7, 7)).toBe(0);
    expect(at(3, 3)).toBe(0);
    expect(at(4, 4)).toBe(0);
    expect(mask.reduce((a, b) => a + b, 0)).toBe(36 - 4);
  });

  it('découpe un polygone qui dépasse de la grille', () => {
    const mask = fillRings(
      [
        [
          { gx: -5, gy: -5 },
          { gx: 20, gy: -5 },
          { gx: 20, gy: 2 },
          { gx: -5, gy: 2 },
          { gx: -5, gy: -5 },
        ],
      ],
      4,
      4,
    );
    expect([...mask]).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
});
