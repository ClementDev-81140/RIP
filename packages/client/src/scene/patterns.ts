/**
 * Motifs daltoniens (jalon M10, DÉFAUT Q83) : géométrie pure d'un carreau de motif et tirets d'un
 * contour, partagés par la carte (Pixi) et les pastilles de l'interface (SVG). Les valeurs
 * (motif et contour de chaque joueur) sont dans `theme.patterns`.
 */
import { theme } from '../theme.ts';
import type { Point } from './polylines.ts';

export type PatternKind = (typeof theme.patterns.fills)[number];

/** Primitives d'un carreau carré de côté `size` : segments et cercles (pleins ou anneaux). */
export interface PatternTile {
  readonly lines: readonly (readonly [number, number, number, number])[];
  readonly circles: readonly {
    readonly x: number;
    readonly y: number;
    readonly r: number;
    readonly filled: boolean;
  }[];
}

/**
 * Carreau raccordable : un motif répété sans couture. Les diagonales ont deux morceaux de plus
 * aux coins, coupés par le bord du carreau, pour que le trait reste continu d'un carreau à l'autre.
 */
export function patternTile(kind: PatternKind, size: number): PatternTile {
  const s = size;
  const h = s / 2;
  const slash: [number, number, number, number][] = [
    [0, s, s, 0],
    [-h, h, h, -h],
    [h, s + h, s + h, h],
  ];
  const backslash: [number, number, number, number][] = [
    [0, 0, s, s],
    [-h, h, h, s + h],
    [h, -h, s + h, h],
  ];
  const horizontal: [number, number, number, number][] = [[0, h, s, h]];
  const vertical: [number, number, number, number][] = [[h, 0, h, s]];
  switch (kind) {
    case 'slash':
      return { lines: slash, circles: [] };
    case 'backslash':
      return { lines: backslash, circles: [] };
    case 'cross':
      return { lines: [...slash, ...backslash], circles: [] };
    case 'horizontal':
      return { lines: horizontal, circles: [] };
    case 'vertical':
      return { lines: vertical, circles: [] };
    case 'grid':
      return { lines: [...horizontal, ...vertical], circles: [] };
    case 'dots':
      return { lines: [], circles: [{ x: h, y: h, r: s * 0.15, filled: true }] };
    case 'rings':
      return { lines: [], circles: [{ x: h, y: h, r: s * 0.24, filled: false }] };
  }
}

/** Motif du joueur `player` (1 à 8). */
export const playerPattern = (player: number): PatternKind =>
  theme.patterns.fills[(player - 1 + 8) % 8] ?? 'slash';

/** Contour du joueur `player` (1 à 8). */
export const playerOutline = (player: number): (typeof theme.patterns.outlines)[number] =>
  theme.patterns.outlines[(player - 1 + 8) % 8] ?? theme.patterns.outlines[0];

/**
 * Tirets d'une ligne fermée ou ouverte selon `dash` (longueurs alternées trait, blanc, trait…,
 * dans l'unité des points). Un motif vide donne la ligne entière. Le motif repart du premier
 * point ; le nombre de tirets est borné par la longueur ÷ la période.
 */
export function dashLine(
  points: readonly Point[],
  dash: readonly number[],
  closed: boolean,
): Point[][] {
  const path = closed && points.length > 1 ? [...points, points[0] as Point] : [...points];
  if (path.length < 2) return [];
  if (dash.length === 0) return [path];
  const period = dash.reduce((sum, d) => sum + d, 0);
  if (!(period > 0) || dash.some((d) => !(d >= 0))) return [path];
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    cumulative.push((cumulative[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const total = cumulative[cumulative.length - 1] ?? 0;
  const at = (d: number): Point => {
    let i = 1;
    while (i < path.length - 1 && (cumulative[i] ?? 0) < d) i++;
    const a = path[i - 1] as Point;
    const b = path[i] as Point;
    const d0 = cumulative[i - 1] ?? 0;
    const length = (cumulative[i] ?? 0) - d0;
    const f = length > 0 ? Math.min(1, Math.max(0, (d - d0) / length)) : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  const dashes: Point[][] = [];
  const periods = Math.ceil(total / period);
  for (let k = 0; k < periods; k++) {
    let offset = k * period;
    for (let j = 0; j < dash.length; j++) {
      const length = dash[j] ?? 0;
      const start = offset;
      const stop = Math.min(total, offset + length);
      offset += length;
      if (j % 2 === 1 || stop <= start) continue;
      const line = [at(start)];
      for (let i = 1; i < path.length - 1; i++) {
        const c = cumulative[i] ?? 0;
        if (c > start && c < stop) line.push(path[i] as Point);
      }
      line.push(at(stop));
      dashes.push(line);
    }
  }
  return dashes;
}

/** Motif SVG (`<pattern>`) d'un joueur : chemin des traits et cercles, pour une pastille. */
export function patternSvgPath(kind: PatternKind, size: number): string {
  const tile = patternTile(kind, size);
  const lines = tile.lines.map(
    ([x1, y1, x2, y2]) => `M${String(x1)} ${String(y1)}L${String(x2)} ${String(y2)}`,
  );
  return lines.join('');
}
