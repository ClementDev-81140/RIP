import { describe, expect, it } from 'vitest';
import { demoOwners } from '../fixtures/demo.ts';
import {
  marchingSquares,
  regionOutlines,
  selfIntersects,
  signedArea,
  type ScalarField,
} from './contours.ts';

/** Zone dessinée en texte : `#` = dedans. */
const region = (rows: string[]) => ({
  width: rows[0]?.length ?? 0,
  height: rows.length,
  isInside: (x: number, y: number) => rows[y]?.[x] === '#',
});

const outlines = (rows: string[]) => {
  const { width, height, isInside } = region(rows);
  return regionOutlines(width, height, isInside, 0.5, 3);
};

describe('frontières lisses des territoires', () => {
  it('donnent une petite forme arrondie, fermée, pour une cellule isolée', () => {
    const [shape, ...others] = outlines(['...', '.#.', '...']);
    expect(others).toHaveLength(0);
    expect(shape?.closed).toBe(true);
    const points = shape?.points ?? [];
    // Arrondie : beaucoup de sommets, tous à peu près à la même distance du centre (1,5 ; 1,5).
    expect(points.length).toBeGreaterThanOrEqual(16);
    const radii = points.map((p) => Math.hypot(p.x - 1.5, p.y - 1.5));
    expect(Math.min(...radii)).toBeGreaterThan(0.25);
    expect(Math.max(...radii)).toBeLessThan(0.5);
    expect(Math.max(...radii) - Math.min(...radii)).toBeLessThan(0.15);
    expect(selfIntersects(points)).toBe(false);
  });

  it('suivent une frontière en escalier par une courbe sans marche', () => {
    const rows = [
      '#.......',
      '##......',
      '###.....',
      '####....',
      '#####...',
      '######..',
      '#######.',
      '########',
    ];
    const [shape] = outlines(rows);
    const points = shape?.points ?? [];
    expect(shape?.closed).toBe(true);
    expect(selfIntersects(points)).toBe(false);
    // Le long de la diagonale, aucun côté n'est horizontal ou vertical (pas de marche).
    const diagonal = points.filter((p) => p.x > 2 && p.x < 6 && p.y > 1 && p.y < 7);
    expect(diagonal.length).toBeGreaterThan(2);
    for (let i = 1; i < diagonal.length; i++) {
      const a = diagonal[i - 1];
      const b = diagonal[i];
      if (a === undefined || b === undefined) continue;
      const angle = Math.abs(Math.atan2(b.y - a.y, b.x - a.x));
      expect(
        Math.min(angle % (Math.PI / 2), Math.PI / 2 - (angle % (Math.PI / 2))),
      ).toBeGreaterThan(0.2);
    }
  });

  it('séparent l’extérieur et les trous par le sens de parcours', () => {
    const loops = outlines(['#####', '#...#', '#...#', '#...#', '#####']);
    expect(loops).toHaveLength(2);
    const [outer, hole] = [...loops].sort(
      (a, b) => Math.abs(signedArea(b.points)) - Math.abs(signedArea(a.points)),
    );
    expect(signedArea(outer?.points ?? [])).toBeGreaterThan(0);
    expect(signedArea(hole?.points ?? [])).toBeLessThan(0);
  });

  it('ne relient pas deux cellules qui ne se touchent que par un coin', () => {
    expect(outlines(['#.', '.#'])).toHaveLength(2);
  });

  it('restent fermées et sans croisement sur les territoires de démonstration', () => {
    const owners = demoOwners(140, 140);
    for (const player of [1, 2, 3]) {
      const loops = regionOutlines(140, 140, (x, y) => owners[y * 140 + x] === player, 0.5, 3);
      expect(loops.length).toBeGreaterThan(0);
      for (const loop of loops) {
        expect(loop.closed).toBe(true);
        expect(selfIntersects(loop.points)).toBe(false);
      }
    }
  });
});

describe('courbes de niveau', () => {
  it('passent au seuil par interpolation et s’ouvrent au bord du champ', () => {
    // Pente d'ouest en est : valeur = x × 10, seuil 25 → droite verticale en x = 2,5.
    const field: ScalarField = {
      columns: 5,
      rows: 4,
      value: (i) => i * 10,
      position: (i, j) => ({ x: i, y: j }),
    };
    const [line, ...others] = marchingSquares(field, 25);
    expect(others).toHaveLength(0);
    expect(line?.closed).toBe(false);
    for (const p of line?.points ?? []) expect(p.x).toBeCloseTo(2.5, 9);
    expect(line?.points).toHaveLength(4);
  });
});
