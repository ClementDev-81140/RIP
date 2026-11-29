/**
 * Courbes de niveau lisses (marching squares) : frontières des territoires et terrasses du
 * relief, sans effet d'escalier. Le champ est échantillonné aux nœuds d'une grille ; les tracés
 * passent là où il franchit le seuil (interpolation linéaire sur chaque arête), puis sont
 * simplifiés (Douglas-Peucker) et lissés (Chaikin). Calcul pur, positions en cellules.
 */
import { chaikin, simplify, type Point } from './polylines.ts';

export interface Contour {
  readonly points: readonly Point[];
  /** Boucle fermée (le dernier point rejoint le premier, sans être répété). */
  readonly closed: boolean;
}

export interface ScalarField {
  /** Nombre de nœuds sur chaque axe. */
  readonly columns: number;
  readonly rows: number;
  /** Valeur au nœud (i, j). */
  readonly value: (i: number, j: number) => number;
  /** Position du nœud (i, j), en cellules. */
  readonly position: (i: number, j: number) => Point;
}

type Edge = 'top' | 'right' | 'bottom' | 'left';

/**
 * Segments orientés de chaque cas (coins : haut-gauche 8, haut-droite 4, bas-droite 2,
 * bas-gauche 1). L'intérieur (valeur au-dessus du seuil) est toujours à droite du sens de
 * parcours, à l'écran (y vers le bas) : les boucles extérieures tournent dans le sens des
 * aiguilles d'une montre, les trous dans l'autre sens.
 */
const CASES: Record<number, readonly (readonly [Edge, Edge])[]> = {
  1: [['left', 'bottom']],
  2: [['bottom', 'right']],
  3: [['left', 'right']],
  4: [['right', 'top']],
  6: [['bottom', 'top']],
  7: [['left', 'top']],
  8: [['top', 'left']],
  9: [['top', 'bottom']],
  11: [['top', 'right']],
  12: [['right', 'left']],
  13: [['right', 'bottom']],
  14: [['bottom', 'left']],
};
/** Cas ambigus : centre au-dessus du seuil (intérieur relié en diagonale) ou non. */
const SADDLES: Record<
  number,
  { joined: readonly (readonly [Edge, Edge])[]; split: readonly (readonly [Edge, Edge])[] }
> = {
  5: {
    joined: [
      ['left', 'top'],
      ['right', 'bottom'],
    ],
    split: [
      ['left', 'bottom'],
      ['right', 'top'],
    ],
  },
  10: {
    joined: [
      ['top', 'right'],
      ['bottom', 'left'],
    ],
    split: [
      ['top', 'left'],
      ['bottom', 'right'],
    ],
  },
};

/**
 * Courbes où le champ franchit `threshold`. Un nœud est « dedans » si sa valeur dépasse
 * strictement le seuil ; dans un cas ambigu, la moyenne des quatre coins tranche (strictement
 * au-dessus : les deux coins intérieurs sont reliés). Les tracés qui touchent le bord du champ
 * sont ouverts, les autres fermés.
 */
export function marchingSquares(field: ScalarField, threshold: number): Contour[] {
  const { columns, rows, value, position } = field;
  const inside = (i: number, j: number) => value(i, j) > threshold;
  const crossing = (i0: number, j0: number, i1: number, j1: number): Point => {
    const v0 = value(i0, j0);
    const v1 = value(i1, j1);
    const t = v1 === v0 ? 0.5 : (threshold - v0) / (v1 - v0);
    const p0 = position(i0, j0);
    const p1 = position(i1, j1);
    return { x: p0.x + t * (p1.x - p0.x), y: p0.y + t * (p1.y - p0.y) };
  };
  // Une arête de la grille est identifiée par son nœud de départ et son sens.
  const edgeKey = (i: number, j: number, edge: Edge) => {
    if (edge === 'top') return `h${String(i)},${String(j)}`;
    if (edge === 'bottom') return `h${String(i)},${String(j + 1)}`;
    if (edge === 'left') return `v${String(i)},${String(j)}`;
    return `v${String(i + 1)},${String(j)}`;
  };
  const edgePoint = (i: number, j: number, edge: Edge): Point => {
    if (edge === 'top') return crossing(i, j, i + 1, j);
    if (edge === 'bottom') return crossing(i, j + 1, i + 1, j + 1);
    if (edge === 'left') return crossing(i, j, i, j + 1);
    return crossing(i + 1, j, i + 1, j + 1);
  };
  const next = new Map<string, string>();
  const points = new Map<string, Point>();
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < columns - 1; i++) {
      const index =
        (inside(i, j) ? 8 : 0) |
        (inside(i + 1, j) ? 4 : 0) |
        (inside(i + 1, j + 1) ? 2 : 0) |
        (inside(i, j + 1) ? 1 : 0);
      if (index === 0 || index === 15) continue;
      const saddle = SADDLES[index];
      const center = (value(i, j) + value(i + 1, j) + value(i + 1, j + 1) + value(i, j + 1)) / 4;
      const segments = saddle
        ? center > threshold
          ? saddle.joined
          : saddle.split
        : (CASES[index] ?? []);
      for (const [from, to] of segments) {
        const a = edgeKey(i, j, from);
        const b = edgeKey(i, j, to);
        next.set(a, b);
        if (!points.has(a)) points.set(a, edgePoint(i, j, from));
        if (!points.has(b)) points.set(b, edgePoint(i, j, to));
      }
    }
  }
  const contours: Contour[] = [];
  const used = new Set<string>();
  const follow = (start: string) => {
    const keys = [start];
    used.add(start);
    let key = next.get(start);
    while (key !== undefined && key !== start && !used.has(key)) {
      keys.push(key);
      used.add(key);
      key = next.get(key);
    }
    return { keys, closed: key === start };
  };
  // D'abord les tracés ouverts (leur départ n'est l'arrivée d'aucun segment), puis les boucles.
  const ends = new Set(next.values());
  for (const start of [...next.keys()].filter((key) => !ends.has(key)).sort()) {
    const { keys } = follow(start);
    contours.push({ points: keys.map((key) => points.get(key) as Point), closed: false });
  }
  for (const start of [...next.keys()].sort()) {
    if (used.has(start)) continue;
    const { keys, closed } = follow(start);
    contours.push({ points: keys.map((key) => points.get(key) as Point), closed });
  }
  return contours;
}

/** Aire signée (positive dans le sens des aiguilles d'une montre à l'écran, y vers le bas). */
export function signedArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    sum += a.x * b.y - b.x * a.y;
  }
  return sum / 2;
}

/** Simplifie puis lisse un tracé ; une boucle reste fermée et garde son sens. */
export function smoothContour(contour: Contour, tolerance: number, passes: number): Contour {
  const { points, closed } = contour;
  if (!closed) {
    return { points: chaikin(simplify(points, tolerance), passes), closed };
  }
  if (points.length < 4) {
    return { points: chaikin(points, passes, true), closed };
  }
  // Boucle : on la coupe entre le premier point et le point le plus éloigné, et on simplifie
  // chaque moitié en gardant ces deux points.
  const first = points[0] as Point;
  let far = 1;
  points.forEach((p, i) => {
    const best = points[far] as Point;
    if (Math.hypot(p.x - first.x, p.y - first.y) > Math.hypot(best.x - first.x, best.y - first.y))
      far = i;
  });
  const half1 = simplify(points.slice(0, far + 1), tolerance);
  const half2 = simplify([...points.slice(far), first], tolerance);
  const simplified = [...half1.slice(0, -1), ...half2.slice(0, -1)];
  return { points: chaikin(simplified.length >= 3 ? simplified : points, passes, true), closed };
}

/**
 * Frontières lisses d'une zone de cellules (`isInside(x, y)`) : un nœud par centre de cellule,
 * plus une bordure extérieure vide pour que chaque frontière soit une boucle fermée. Une cellule
 * isolée donne une petite forme arrondie ; deux cellules qui ne se touchent que par un coin
 * restent séparées.
 */
export function regionOutlines(
  width: number,
  height: number,
  isInside: (x: number, y: number) => boolean,
  tolerance: number,
  passes: number,
): Contour[] {
  const field: ScalarField = {
    columns: width + 2,
    rows: height + 2,
    value: (i, j) =>
      i >= 1 && j >= 1 && i <= width && j <= height && isInside(i - 1, j - 1) ? 1 : 0,
    position: (i, j) => ({ x: i - 0.5, y: j - 0.5 }),
  };
  return marchingSquares(field, 0.5).map((contour) => smoothContour(contour, tolerance, passes));
}

/** Deux segments [a, b] et [c, d] se croisent-ils strictement (hors extrémités communes) ? */
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const orient = (p: Point, q: Point, r: Point) =>
    (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
  const d1 = orient(c, d, a);
  const d2 = orient(c, d, b);
  const d3 = orient(a, b, c);
  const d4 = orient(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** Vrai si deux côtés non voisins de la boucle se croisent. Quadratique : pour les tests. */
export function selfIntersects(points: readonly Point[]): boolean {
  const n = points.length;
  for (let i = 0; i < n; i++) {
    for (let k = i + 2; k < n; k++) {
      if (i === 0 && k === n - 1) continue;
      if (
        segmentsCross(
          points[i] as Point,
          points[(i + 1) % n] as Point,
          points[k] as Point,
          points[(k + 1) % n] as Point,
        )
      ) {
        return true;
      }
    }
  }
  return false;
}
