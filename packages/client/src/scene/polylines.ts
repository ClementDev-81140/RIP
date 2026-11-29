/**
 * Reconstruction de tracés lissés à partir de la grille (routes et cours d'eau) : les cellules
 * voisines par un côté forment un graphe, découpé en chaînes entre les carrefours, puis chaque
 * chaîne est simplifiée (Douglas-Peucker, pour effacer l'escalier de la grille) et lissée
 * (Chaikin). Positions en cellules, centre de la cellule (x, y) en (x + 0,5, y + 0,5).
 */

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface Polyline {
  readonly points: readonly Point[];
  /** Rang de la chaîne (classe de route, par exemple), le plus petit des rangs de ses cellules. */
  readonly rank: number;
  readonly closed: boolean;
}

export interface Chain {
  /** Cellules (indice `y × width + x`) de la chaîne, dans l'ordre. */
  readonly cells: number[];
  readonly rank: number;
  readonly closed: boolean;
  /** Centre du carrefour de départ ou d'arrivée quand il compte plusieurs cellules (en cellules). */
  readonly startJunction?: Point;
  readonly endJunction?: Point;
}

/** Au-delà de cette taille, un amas de carrefours n'est pas fusionné (route large, pas un carrefour). */
const MAX_JUNCTION_CELLS = 6;
/** Longueur maximale (en cellules, carrefour exclu) d'un moignon en cul-de-sac supprimé. */
const MAX_SPUR_CELLS = 1;
/** Taille maximale (en cellules) d'une petite boucle supprimée : bloc de 2 × 2 ou lasso. */
const MAX_TINY_LOOP_CELLS = 8;

/**
 * Découpe le réseau en chaînes. `rankAt(x, y)` renvoie le rang de la cellule (0, 1, 2…) ou −1
 * hors réseau. Une arête entre deux cellules voisines prend le plus petit des deux rangs ; les
 * chaînes d'un rang s'arrêtent aux cellules où le nombre d'arêtes de ce rang n'est pas 2.
 * Des cellules de carrefour voisines (un bloc de 2 × 2, par exemple) forment un seul carrefour :
 * leurs arêtes internes ne sont pas tracées et les chaînes se rejoignent en son centre. Les
 * moignons en cul-de-sac d'une cellule partant d'un carrefour et les petites boucles (8 cellules au
 * plus, blocs de la grille larges de deux cellules) sont supprimés.
 */
export function extractChains(
  width: number,
  height: number,
  rankAt: (x: number, y: number) => number,
): Chain[] {
  const ranks = new Int16Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) ranks[y * width + x] = rankAt(x, y);
  }
  const around4 = (cell: number): number[] => {
    const x = cell % width;
    const list: number[] = [];
    if (x < width - 1) list.push(cell + 1);
    if (cell + width < width * height) list.push(cell + width);
    if (x > 0) list.push(cell - 1);
    if (cell >= width) list.push(cell - width);
    return list;
  };
  /** Voisines (droite et bas d'abord, pour un ordre stable) reliées par une arête de rang `rank`. */
  const neighbors = (cell: number, rank: number): number[] => {
    const own = ranks[cell] ?? -1;
    if (own < rank) return [];
    return around4(cell).filter((n) => {
      const other = ranks[n] ?? -1;
      return other >= 0 && Math.min(own, other) === rank;
    });
  };
  /** Nombre de voisines dans le réseau, tous rangs confondus. */
  const networkDegree = (cell: number) => around4(cell).filter((n) => (ranks[n] ?? -1) >= 0).length;
  const maxRank = Math.max(-1, ...ranks);
  const chains: Chain[] = [];
  for (let rank = 0; rank <= maxRank; rank++) {
    const isJunction = (cell: number) => {
      const degree = neighbors(cell, rank).length;
      return degree > 0 && degree !== 2;
    };
    const isCrossing = (cell: number) => neighbors(cell, rank).length >= 3;
    // Amas de carrefours voisins (cellules à 3 arêtes ou plus).
    const cluster = new Map<number, number[]>();
    for (let cell = 0; cell < ranks.length; cell++) {
      if (cluster.has(cell) || !isCrossing(cell)) continue;
      const members = [cell];
      cluster.set(cell, members);
      for (let i = 0; i < members.length; i++) {
        for (const n of neighbors(members[i] ?? 0, rank)) {
          if (!cluster.has(n) && isCrossing(n)) {
            cluster.set(n, members);
            members.push(n);
          }
        }
      }
    }
    const merged = (cell: number) => {
      const members = cluster.get(cell);
      return members !== undefined && members.length > 1 && members.length <= MAX_JUNCTION_CELLS
        ? members
        : null;
    };
    const centroid = (members: readonly number[]): Point => ({
      x: members.reduce((sum, c) => sum + (c % width) + 0.5, 0) / members.length,
      y: members.reduce((sum, c) => sum + Math.floor(c / width) + 0.5, 0) / members.length,
    });
    const visited = new Set<string>();
    const key = (a: number, b: number) =>
      a < b ? `${String(a)}-${String(b)}` : `${String(b)}-${String(a)}`;
    const walk = (start: number, next: number): number[] => {
      const cells = [start];
      let previous = start;
      let current = next;
      visited.add(key(start, next));
      for (;;) {
        cells.push(current);
        const around = neighbors(current, rank);
        if (around.length !== 2) break;
        const following = around[0] === previous ? around[1] : around[0];
        if (following === undefined || visited.has(key(current, following))) break;
        visited.add(key(current, following));
        previous = current;
        current = following;
      }
      return cells;
    };
    const finish = (cells: number[], closed: boolean): Chain | null => {
      const first = cells[0] ?? 0;
      const last = cells[cells.length - 1] ?? 0;
      const startMembers = merged(first);
      const endMembers = merged(last);
      // Moignon : un bout en cul-de-sac (aucune autre route), l'autre sur un carrefour.
      const deadEnd = (cell: number) => networkDegree(cell) === 1;
      const atJunction = (cell: number) =>
        neighbors(cell, rank).length >= 3 || merged(cell) !== null;
      // Petite boucle : bloc de la grille large de deux cellules, pas une vraie route.
      const loopsBack =
        closed || first === last || (startMembers !== null && startMembers === endMembers);
      if (loopsBack && new Set(cells).size <= MAX_TINY_LOOP_CELLS) {
        return null;
      }
      if (
        !closed &&
        cells.length - 1 <= MAX_SPUR_CELLS &&
        ((deadEnd(last) && atJunction(first)) || (deadEnd(first) && atJunction(last)))
      ) {
        return null;
      }
      return {
        cells,
        rank,
        closed,
        ...(startMembers ? { startJunction: centroid(startMembers) } : {}),
        ...(endMembers ? { endJunction: centroid(endMembers) } : {}),
      };
    };
    for (let cell = 0; cell < ranks.length; cell++) {
      if (!isJunction(cell)) continue;
      const members = merged(cell);
      for (const n of neighbors(cell, rank)) {
        if (visited.has(key(cell, n))) continue;
        if (members?.includes(n) === true) {
          visited.add(key(cell, n)); // arête interne au carrefour
          continue;
        }
        const chain = finish(walk(cell, n), false);
        if (chain) chains.push(chain);
      }
    }
    // Il ne reste que des boucles, dont toutes les cellules ont 2 arêtes.
    for (let cell = 0; cell < ranks.length; cell++) {
      for (const n of neighbors(cell, rank)) {
        if (!visited.has(key(cell, n))) {
          const cells = walk(cell, n);
          const chain = finish(cells, cells[cells.length - 1] === cell);
          if (chain) chains.push(chain);
        }
      }
    }
  }
  return chains;
}

const distanceToSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length2 = dx * dx + dy * dy;
  if (length2 === 0) return Math.hypot(p.x - a.x, p.y - a.y);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

/** Simplification de Douglas-Peucker : garde les extrémités et les points qui s'écartent de plus de `tolerance`. */
export function simplify(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];
  const keep = new Uint8Array(points.length);
  keep[0] = 1;
  keep[points.length - 1] = 1;
  const stack: [number, number][] = [[0, points.length - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop() ?? [0, 0];
    const a = points[first] as Point;
    const b = points[last] as Point;
    let worst = -1;
    let worstDistance = tolerance;
    for (let i = first + 1; i < last; i++) {
      const distance = distanceToSegment(points[i] as Point, a, b);
      if (distance > worstDistance) {
        worst = i;
        worstDistance = distance;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([first, worst], [worst, last]);
    }
  }
  return points.filter((_, i) => keep[i] === 1);
}

/** Lissage de Chaikin (coupe des coins au quart et aux trois quarts). Une ligne ouverte garde ses extrémités. */
export function chaikin(points: readonly Point[], passes: number, closed = false): Point[] {
  let current = [...points];
  for (let pass = 0; pass < passes && current.length > 2; pass++) {
    const next: Point[] = closed ? [] : [current[0] as Point];
    const count = closed ? current.length : current.length - 1;
    for (let i = 0; i < count; i++) {
      const a = current[i] as Point;
      const b = current[(i + 1) % current.length] as Point;
      next.push({ x: 0.75 * a.x + 0.25 * b.x, y: 0.75 * a.y + 0.25 * b.y });
      next.push({ x: 0.25 * a.x + 0.75 * b.x, y: 0.25 * a.y + 0.75 * b.y });
    }
    if (!closed) next.push(current[current.length - 1] as Point);
    current = next;
  }
  return current;
}

/** Tracés lissés du réseau décrit par `rankAt`. */
export function smoothNetwork(
  width: number,
  height: number,
  rankAt: (x: number, y: number) => number,
  tolerance: number,
  passes: number,
): Polyline[] {
  return extractChains(width, height, rankAt).map(
    ({ cells, rank, closed, startJunction, endJunction }) => {
      const raw = cells.map((cell) => ({
        x: (cell % width) + 0.5,
        y: Math.floor(cell / width) + 0.5,
      }));
      if (startJunction) raw[0] = startJunction;
      if (endJunction) raw[raw.length - 1] = endJunction;
      if (closed) {
        raw.pop();
        return { points: chaikin(raw, passes, true), rank, closed };
      }
      return { points: chaikin(simplify(raw, tolerance), passes), rank, closed };
    },
  );
}
