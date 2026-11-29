/**
 * Itinéraire d'un bataillon (GDD « Types et coûts », DÉFAUT Q52) : A* sur la grille, 8 voisines,
 * coût d'un pas = longueur du pas ÷ vitesse du bataillon sur la cellule où il entre, en tours.
 * Un pas en diagonale exige que les deux cellules qu'il longe soient franchissables : on ne coupe
 * pas le coin d'une rivière.
 */
import { gameConfig } from '../gameConfig.ts';
import { speedOn, topSpeed } from './battalions.ts';
import type { SimMap } from './simMap.ts';
import type { Composition } from './state.ts';

const DIRECTIONS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

/** Tas binaire minimal sur (priorité, cellule), départagé par la cellule pour rester déterministe. */
class MinHeap {
  private readonly keys: number[] = [];
  private readonly cells: number[] = [];

  get size(): number {
    return this.cells.length;
  }

  private less(i: number, j: number): boolean {
    const a = this.keys[i] ?? 0;
    const b = this.keys[j] ?? 0;
    return a < b || (a === b && (this.cells[i] ?? 0) < (this.cells[j] ?? 0));
  }

  private swap(i: number, j: number): void {
    [this.keys[i], this.keys[j]] = [this.keys[j] ?? 0, this.keys[i] ?? 0];
    [this.cells[i], this.cells[j]] = [this.cells[j] ?? 0, this.cells[i] ?? 0];
  }

  push(key: number, cell: number): void {
    this.keys.push(key);
    this.cells.push(cell);
    let i = this.cells.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(i, parent)) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  pop(): number {
    const top = this.cells[0] ?? -1;
    const last = this.cells.length - 1;
    this.swap(0, last);
    this.keys.pop();
    this.cells.pop();
    let i = 0;
    for (;;) {
      const left = 2 * i + 1;
      const right = left + 1;
      let smallest = i;
      if (left < this.cells.length && this.less(left, smallest)) smallest = left;
      if (right < this.cells.length && this.less(right, smallest)) smallest = right;
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
    return top;
  }
}

/** Durée en tours d'un pas entre deux cellules voisines ; `null` si le pas est impossible. */
export function stepTurns(map: SimMap, from: number, to: number, men: Composition): number | null {
  const terrain = map.terrain[to];
  if (terrain === undefined) return null;
  const base = speedOn(men, terrain);
  if (base === null) return null;
  const speed = base * (map.speedFactor?.[to] ?? 1);
  const dx = (to % map.width) - (from % map.width);
  const dy = Math.floor(to / map.width) - Math.floor(from / map.width);
  if (Math.abs(dx) > 1 || Math.abs(dy) > 1 || (dx === 0 && dy === 0)) return null;
  if (dx !== 0 && dy !== 0) {
    const sideA = map.terrain[from + dx];
    const sideB = map.terrain[from + dy * map.width];
    if (
      sideA === undefined ||
      sideB === undefined ||
      speedOn(men, sideA) === null ||
      speedOn(men, sideB) === null
    ) {
      return null;
    }
    return gameConfig.battalions.movement.diagonalStepLength / speed;
  }
  return 1 / speed;
}

/**
 * Chemin le plus rapide de `from` à `to` pour cette composition : liste des cellules traversées,
 * sans `from`, avec `to`. Liste vide si `from === to`, `null` si `to` est inaccessible.
 */
export function findPath(map: SimMap, from: number, to: number, men: Composition): number[] | null {
  if (from === to) return [];
  const target = map.terrain[to];
  if (target === undefined || speedOn(men, target) === null) return null;
  const top = topSpeed(men);
  if (top <= 0) return null;
  const diagonal = gameConfig.battalions.movement.diagonalStepLength;
  const tx = to % map.width;
  const ty = Math.floor(to / map.width);
  const heuristic = (cell: number): number => {
    const dx = Math.abs((cell % map.width) - tx);
    const dy = Math.abs(Math.floor(cell / map.width) - ty);
    return (Math.max(dx, dy) + (diagonal - 1) * Math.min(dx, dy)) / top;
  };
  const cost = new Float64Array(map.size).fill(Infinity);
  const previous = new Int32Array(map.size).fill(-1);
  const closed = new Uint8Array(map.size);
  const open = new MinHeap();
  cost[from] = 0;
  open.push(heuristic(from), from);
  while (open.size > 0) {
    const cell = open.pop();
    if (cell === to) break;
    if (closed[cell] === 1) continue;
    closed[cell] = 1;
    const x = cell % map.width;
    const y = Math.floor(cell / map.width);
    for (const [dx, dy] of DIRECTIONS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
      const next = ny * map.width + nx;
      if (closed[next] === 1) continue;
      const step = stepTurns(map, cell, next, men);
      if (step === null) continue;
      const candidate = (cost[cell] ?? Infinity) + step;
      if (candidate < (cost[next] ?? Infinity)) {
        cost[next] = candidate;
        previous[next] = cell;
        open.push(candidate + heuristic(next), next);
      }
    }
  }
  if (previous[to] === -1) return null;
  const path: number[] = [];
  for (let cell = to; cell !== from; cell = previous[cell] ?? from) {
    path.push(cell);
  }
  return path.reverse();
}

/** Durée totale d'un chemin en tours, depuis `from`. */
export function pathTurns(
  map: SimMap,
  from: number,
  path: readonly number[],
  men: Composition,
): number {
  let total = 0;
  let at = from;
  for (const cell of path) {
    total += stepTurns(map, at, cell, men) ?? Infinity;
    at = cell;
  }
  return total;
}
