/**
 * Mesures d'une carte pour le rapport de PR (jalon M10-bis) : parts de terrain, compartiments
 * franchissables, et capacité en QG (DÉFAUT Q90).
 *
 * Capacité : le placement des QG est secret et simultané (GDD § Départ, économie et expansion
 * par clic), si bien que personne ne range les QG au mieux. On simule donc des placements
 * successifs dans un ordre tiré au sort (comme `autoPlaceHqs`), chacun sur une cellule valide
 * pour `canPlaceHq` (800 m des autres QG, DÉFAUT Q1), jusqu'à ce qu'il n'en reste plus. Le minimum
 * obtenu sur tous les essais est la capacité « sûre » : autant de joueurs trouvent toujours une
 * place, quel que soit l'ordre ; le maximum est la capacité « au mieux ».
 */
import {
  canPlaceHq,
  cellCoord,
  cellDistance,
  createRng,
  forEachNeighbor,
  gameConfig,
  type GameMap,
  type SimMap,
} from '@rip/shared';
import { computeMapStats } from './stats.ts';

export interface HqCapacity {
  readonly validCells: number;
  readonly runs: number;
  readonly min: number;
  readonly max: number;
  /** Nombre d'essais par nombre de QG posés. */
  readonly histogram: Readonly<Record<number, number>>;
}

/** Placements successifs au hasard (graine fixe : résultat reproductible). */
export function hqCapacity(map: SimMap, runs: number, seed = 1): HqCapacity {
  const valid: number[] = [];
  for (let cell = 0; cell < map.size; cell++) {
    if (canPlaceHq(map, cellCoord(map, cell), [])) valid.push(cell);
  }
  const minDistance = gameConfig.start.minHqDistanceMeters / gameConfig.map.cellSizeMeters;
  const rng = createRng(seed);
  const histogram: Record<number, number> = {};
  let min = Infinity;
  let max = 0;
  for (let run = 0; run < runs; run++) {
    // Mélange de Fisher-Yates des cellules valides, puis placement glouton dans cet ordre.
    const order = [...valid];
    for (let i = order.length - 1; i > 0; i--) {
      const j = rng.nextInt(0, i + 1);
      [order[i], order[j]] = [order[j] ?? 0, order[i] ?? 0];
    }
    const placed: number[] = [];
    for (const cell of order) {
      if (placed.every((other) => cellDistance(map, cell, other) >= minDistance)) {
        placed.push(cell);
      }
    }
    histogram[placed.length] = (histogram[placed.length] ?? 0) + 1;
    min = Math.min(min, placed.length);
    max = Math.max(max, placed.length);
  }
  return { validCells: valid.length, runs, min: valid.length === 0 ? 0 : min, max, histogram };
}

export interface Compartments {
  /** Tailles des zones franchissables d’un seul tenant (voisines à 4, comme l’expansion), de la plus grande à la plus petite. */
  readonly sizes: readonly number[];
  readonly passableCells: number;
}

/**
 * Zones franchissables d'un seul tenant pour l'expansion (cellules de coût neutre non nul ;
 * rivières et ruisseaux sans pont ni route les séparent).
 */
export function compartments(map: SimMap): Compartments {
  const seen = new Uint8Array(map.size);
  const sizes: number[] = [];
  let passableCells = 0;
  for (let start = 0; start < map.size; start++) {
    if (seen[start] === 1 || map.neutralCost[start] === null) continue;
    seen[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      forEachNeighbor(map, queue[head] ?? 0, (n) => {
        if (seen[n] === 0 && map.neutralCost[n] !== null) {
          seen[n] = 1;
          queue.push(n);
        }
      });
    }
    sizes.push(queue.length);
    passableCells += queue.length;
  }
  return { sizes: sizes.sort((a, b) => b - a), passableCells };
}

/** Parts du rapport : forêt, eau (rivière, ruisseau ou pont, routes comprises), routes. */
export function shares(map: GameMap): { forest: number; water: number; road: number } {
  const cells = map.width * map.height;
  const { terrainShare } = computeMapStats(map);
  const waterCells = map.water.reduce(
    (total, row) => total + row.split('R').length - 1 + row.split('s').length - 1,
    0,
  );
  return {
    forest: terrainShare.forest,
    water: waterCells / cells,
    road: terrainShare.road + terrainShare.bridge,
  };
}
