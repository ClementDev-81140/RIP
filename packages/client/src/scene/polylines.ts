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

/** Voisines d'une cellule en tournant : est, nord-est, nord, nord-ouest, ouest, sud-ouest, sud, sud-est. */
const RING = [
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
] as const;

/**
 * Une cellule du réseau (connexité 4, fond en connexité 8) est-elle « simple » : la retirer ne
 * coupe pas le réseau, ne crée ni ne bouche de trou ? Nombres topologiques de Bertrand : une
 * seule composante 4-connexe de réseau touchant la cellule par un côté, une seule composante
 * 8-connexe de fond autour d'elle.
 */
function isSimple(ring: readonly boolean[]): boolean {
  const parent = [0, 1, 2, 3, 4, 5, 6, 7];
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] ?? r;
    return r;
  };
  const union = (a: number, b: number) => {
    parent[find(a)] = find(b);
  };
  // Réseau : deux côtés voisins sont reliés par le coin qui les sépare.
  for (let side = 0; side < 8; side += 2) {
    const corner = side + 1;
    const nextSide = (side + 2) % 8;
    if (ring[side] === true && ring[corner] === true) union(side, corner);
    if (ring[corner] === true && ring[nextSide] === true) union(corner, nextSide);
  }
  const network = new Set<number>();
  for (let side = 0; side < 8; side += 2) if (ring[side] === true) network.add(find(side));
  if (network.size !== 1) return false;
  // Fond : connexité 8, cases consécutives de l'anneau ou côtés séparés par un coin.
  for (let i = 0; i < 8; i++) parent[i] = i;
  for (let i = 0; i < 8; i++) {
    const next = (i + 1) % 8;
    if (ring[i] !== true && ring[next] !== true) union(i, next);
    if (i % 2 === 0 && ring[i] !== true && ring[(i + 2) % 8] !== true) union(i, (i + 2) % 8);
  }
  const background = new Set<number>();
  for (let i = 0; i < 8; i++) if (ring[i] !== true) background.add(find(i));
  return background.size === 1;
}

/** Longueur maximale (cellules) d'un moignon né de l'amincissement d'un bloc épais, élagué. */
const MAX_THINNING_SPUR_CELLS = 2;

/**
 * Amincissement du réseau en lignes d'une cellule (en place). Par passes nord, sud, est, ouest
 * jusqu'à stabilité, les cellules de bord du côté de la passe qui sont simples et ne sont pas
 * des bouts de ligne sont retirées. Les routes
 * larges de deux ou trois cellules de la grille donnent ainsi un seul tracé, au milieu, au lieu
 * d'une échelle de tracés parallèles. Les petits moignons dont toutes les cellules venaient d'un
 * bloc épais (2 × 2 au moins) sont ensuite élagués. Ordre fixe : résultat reproductible.
 */
export function thinNetwork(ranks: Int16Array, width: number, height: number): void {
  /** La cellule est-elle dans le réseau des rangs ≥ `minRank` ? */
  const inNetwork = (x: number, y: number, minRank = 0) =>
    x >= 0 && y >= 0 && x < width && y < height && (ranks[y * width + x] ?? -1) >= minRank;
  const sideCount = (x: number, y: number, minRank = 0) =>
    [
      inNetwork(x + 1, y, minRank),
      inNetwork(x, y - 1, minRank),
      inNetwork(x - 1, y, minRank),
      inNetwork(x, y + 1, minRank),
    ].filter(Boolean).length;
  /**
   * Une cellule de rang r n'est retirable que si elle est simple, et pas un bout de ligne, dans
   * chacun des réseaux des rangs ≥ s pour s ≤ r : une route principale reste continue à elle
   * seule, sans passer par un chemin voisin.
   */
  const removableCell = (x: number, y: number, rank: number) => {
    for (let minRank = 0; minRank <= rank; minRank++) {
      if (sideCount(x, y, minRank) <= 1) return false;
      if (!isSimple(RING.map(([rx, ry]) => inNetwork(x + rx, y + ry, minRank)))) return false;
    }
    return true;
  };
  // Cellules appartenant à un bloc de 2 × 2 du réseau d'origine.
  const thick = new Uint8Array(width * height);
  for (let y = 0; y < height - 1; y++) {
    for (let x = 0; x < width - 1; x++) {
      if (
        inNetwork(x, y) &&
        inNetwork(x + 1, y) &&
        inNetwork(x, y + 1) &&
        inNetwork(x + 1, y + 1)
      ) {
        for (const cell of [
          y * width + x,
          y * width + x + 1,
          (y + 1) * width + x,
          (y + 1) * width + x + 1,
        ])
          thick[cell] = 1;
      }
    }
  }
  const directions = [
    [0, -1],
    [0, 1],
    [1, 0],
    [-1, 0],
  ] as const;
  // Par phases : d'abord seules les cellules du rang le plus bas peuvent être retirées, puis
  // celles des deux rangs les plus bas, etc. Un chemin collé à une route principale disparaît
  // ainsi avant qu'un coin de la route ne soit retiré à sa place (route coupée).
  const maxRank = Math.max(-1, ...ranks);
  for (let phase = 0; phase <= maxRank; phase++) {
    for (let changed = true; changed;) {
      changed = false;
      for (const [dx, dy] of directions) {
        // Toutes les cellules de bord du côté de la passe, simples et qui ne sont pas des bouts
        // de ligne, sont jugées sur le même état puis retirées ensemble (Rosenfeld) : la
        // topologie est conservée et l'érosion reste symétrique (le tracé garde le milieu).
        const removable: number[] = [];
        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const rank = ranks[y * width + x] ?? -1;
            if (rank < 0 || rank > phase || inNetwork(x + dx, y + dy)) continue;
            if (removableCell(x, y, rank)) removable.push(y * width + x);
          }
        }
        for (const cell of removable) ranks[cell] = -1;
        if (removable.length > 0) changed = true;
      }
    }
  }
  // Élagage : depuis chaque bout de ligne, remonter jusqu'au premier carrefour.
  const sides = (cell: number) => {
    const x = cell % width;
    const y = Math.floor(cell / width);
    return [
      [x + 1, y],
      [x, y - 1],
      [x - 1, y],
      [x, y + 1],
    ]
      .filter(([nx = 0, ny = 0]) => inNetwork(nx, ny))
      .map(([nx = 0, ny = 0]) => ny * width + nx);
  };
  for (let cell = 0; cell < ranks.length; cell++) {
    if ((ranks[cell] ?? -1) < 0 || sides(cell).length !== 1 || thick[cell] !== 1) continue;
    const path = [cell];
    let previous = -1;
    let current = cell;
    for (;;) {
      const next = sides(current).filter((n) => n !== previous);
      if (next.length !== 1) break;
      const following = next[0] ?? 0;
      if (sides(following).length !== 2) {
        // `following` est un carrefour (ou un autre bout : ligne isolée, gardée).
        if (sides(following).length >= 3 && path.length <= MAX_THINNING_SPUR_CELLS) {
          for (const c of path) ranks[c] = -1;
        }
        break;
      }
      if (thick[following] !== 1 || path.length >= MAX_THINNING_SPUR_CELLS) break;
      path.push(following);
      previous = current;
      current = following;
    }
  }
}

/**
 * Découpe le réseau en chaînes. `rankAt(x, y)` renvoie le rang de la cellule (0, 1, 2…) ou −1
 * hors réseau ; le réseau est d'abord aminci (`thinNetwork`). Une arête entre deux cellules voisines prend le plus petit des deux rangs ; les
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
  thinNetwork(ranks, width, height);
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
