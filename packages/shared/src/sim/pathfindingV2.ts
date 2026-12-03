/**
 * Chemin le moins cher en points de mouvement (GDD v2 « Déplacement par type et par terrain »,
 * « Les ordres »). Le serveur calcule le chemin zone par zone ; un ordre continue d'un tour à
 * l'autre jusqu'à l'arrivée. Le premier pas est toujours permis même s'il coûte plus que les PM
 * du type (GDD v2 « Déplacement »).
 */
import { gameConfig } from '../gameConfig.ts';
import type { BattalionType } from '../types.ts';
import { zoneMovementCost } from './battalionsV2.ts';
import { forEachZoneNeighbor, type SimZoneMap } from './zoneMap.ts';
/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}


/** Points de mouvement d'un type (GDD v2 « Types, coûts et vitesses »). */
const movementPointsOfType = (type: BattalionType): number =>
  gameConfig.v2.battalions.types[type].movementPoints;

/** L'artillerie ne passe que route, pont, plaine et lieu (GDD v2 « Déplacement »). */
const artilleryPassable = (map: SimZoneMap, zone: number): boolean =>
  (gameConfig.v2.movement.artilleryPassableClasses as readonly string[]).includes(
    map.movementClass[zone] ?? 'plain',
  );

/** Coût en PM d'un pas entre deux zones voisines, pour un type. `null` si infranchissable. */
export const stepCost = (
  map: SimZoneMap,
  from: number,
  to: number,
  type: BattalionType,
): number | null => {
  if (type === 'artillery' && !artilleryPassable(map, to)) return null;
  return zoneMovementCost(map, to, type);
};

/**
 * Calcule le chemin le moins cher (en PM) de `from` à `to`, zone par zone, sans diagonale.
 * Renvoie la liste des zones à traverser (sans `from`, avec `to` en dernière position), ou `null`
 * s'il n'y a pas de chemin. Le coût est le total des PM du type.
 */
export function findPathV2(
  map: SimZoneMap,
  from: number,
  to: number,
  type: BattalionType,
): number[] | null {
  if (from === to) return [];
  const size = map.size;
  const cost = new Array<number>(size).fill(Infinity);
  const previous = new Array<number>(size).fill(-1);
  cost[from] = 0;
  // Dijkstra : on parcourt toutes les zones, en prenant la zone non visitée de coût minimal.
  // La carte est petite (1 225 zones max), cette implémentation est suffisante et déterministe.
  const visited = new Uint8Array(size);
  for (let iteration = 0; iteration < size; iteration++) {
    let current = -1;
    let currentCost = Infinity;
    for (let z = 0; z < size; z++) {
      if (visited[z] === 0 && at(cost, z) < currentCost) {
        current = z;
        currentCost = at(cost, z);
      }
    }
    if (current === -1 || currentCost === Infinity) break;
    if (current === to) break;
    visited[current] = 1;
    forEachZoneNeighbor(map, current, (neighbor) => {
      if (visited[neighbor] === 1) return;
      const step = stepCost(map, current, neighbor, type);
      if (step === null) return;
      const newCost = currentCost + step;
      if (newCost < at(cost, neighbor)) {
        cost[neighbor] = newCost;
        previous[neighbor] = current;
      }
    });
  }
  if (at(cost, to) === Infinity) return null;
  // Reconstruit le chemin.
  const path: number[] = [];
  let node = to;
  while (node !== from && node !== -1) {
    path.unshift(node);
    node = at(previous, node);
  }
  return node === from ? path : null;
}

/**
 * Nombre de tours nécessaires pour parcourir un chemin, selon les PM du type (GDD v2 « Les
 * ordres »). Un seul pas est possible même s'il dépasse les PM ; on compte les zones traversées
 * et on divise par les PM du type.
 */
export const pathTurnsV2 = (
  map: SimZoneMap,
  path: readonly number[],
  type: BattalionType,
): number => {
  if (path.length === 0) return 0;
  const pm = movementPointsOfType(type);
  let total = 0;
  let previous = -1;
  for (const zone of path) {
    const c = stepCost(map, previous === -1 ? zone : previous, zone, type) ?? pm;
    total += c;
    previous = zone;
  }
  if (pm <= 0) return path.length;
  return Math.max(1, Math.ceil(total / pm));
};
