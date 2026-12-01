import { describe, expect, it } from 'vitest';
import { theme } from '../theme.ts';
import { dashLine, patternTile, playerOutline, playerPattern } from './patterns.ts';
import type { Point } from './polylines.ts';

/** Paires de couleurs que le GDD demande de distinguer par le motif (§ Couleurs des joueurs). */
const GDD_PAIRS = [
  [1, 4], // rouge et orange
  [3, 4], // jaune et orange
  [2, 6], // bleu et cyan
  [6, 7], // cyan et menthe
  [7, 8], // menthe et vert citron
  [3, 8], // jaune et vert citron
] as const;

const length = (line: readonly Point[]) =>
  line.slice(1).reduce((sum, p, i) => {
    const q = line[i] as Point;
    return sum + Math.hypot(p.x - q.x, p.y - q.y);
  }, 0);

describe('motifs daltoniens (jalon M10, Q83)', () => {
  it('donne à chacun des huit joueurs un motif et un contour distincts', () => {
    const fills = [1, 2, 3, 4, 5, 6, 7, 8].map(playerPattern);
    const outlines = [1, 2, 3, 4, 5, 6, 7, 8].map((p) => JSON.stringify(playerOutline(p)));
    expect(new Set(fills).size).toBe(8);
    expect(new Set(outlines).size).toBe(8);
    expect(theme.patterns.fills).toHaveLength(theme.players.length);
  });

  it('sépare les couleurs proches signalées par le GDD par le motif et par le contour', () => {
    for (const [a, b] of GDD_PAIRS) {
      expect(playerPattern(a)).not.toBe(playerPattern(b));
      expect(playerOutline(a)).not.toEqual(playerOutline(b));
    }
  });

  it('dessine des carreaux raccordables : les traits droits traversent le carreau', () => {
    const size = 32;
    for (const kind of theme.patterns.fills) {
      const tile = patternTile(kind, size);
      expect(tile.lines.length + tile.circles.length).toBeGreaterThan(0);
      for (const circle of tile.circles) {
        expect(circle.x - circle.r).toBeGreaterThanOrEqual(0);
        expect(circle.x + circle.r).toBeLessThanOrEqual(size);
      }
    }
    // Hachures horizontales : d'un bord à l'autre, donc continues d'un carreau au suivant.
    expect(patternTile('horizontal', size).lines).toEqual([[0, 16, 32, 16]]);
    // Diagonale : le trait principal relie deux coins opposés.
    expect(patternTile('slash', size).lines[0]).toEqual([0, 32, 32, 0]);
  });

  it('découpe un contour fermé en tirets selon la forme du joueur', () => {
    const square = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    // Trait plein : la boucle entière, refermée.
    const solid = dashLine(square, [], true);
    expect(solid).toHaveLength(1);
    expect(length(solid[0] as Point[])).toBeCloseTo(40, 9);
    // Tirets 1 / 1 sur 40 : 20 tirets, la moitié du tour en trait.
    const dashed = dashLine(square, [1, 1], true);
    expect(dashed).toHaveLength(20);
    expect(dashed.reduce((sum, d) => sum + length(d), 0)).toBeCloseTo(20, 9);
    // Tiret-point : deux traits par période (un long, un très court).
    const dashDot = dashLine(square, [3, 1, 0.1, 1], true);
    expect(dashDot.length).toBeGreaterThanOrEqual(15);
    // Un tiret qui passe un coin suit le virage.
    const corner = dashLine(square, [12, 28], true)[0] as Point[];
    expect(corner).toContainEqual({ x: 10, y: 0 });
    expect(length(corner)).toBeCloseTo(12, 9);
  });
});
