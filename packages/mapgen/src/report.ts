/**
 * Mesures d'une carte pour le rapport de PR (jalon M10-bis) : parts de terrain, compartiments
 * franchissables (zones), et positions de départ (GDD v2 « Positions »).
 *
 * V2 : le placement est par positions de départ prédéfinies (GDD v2 « Joueurs, départ et
 * placement »), pas de QG tirés au hasard. La capacité est donc le nombre de positions de départ
 * garanties par la carte, et les distances entre elles.
 */
import type { GameMap, SimZoneMap } from '@rip/shared';
import { computeMapStats } from './stats.ts';

export interface StartCapacity {
  readonly starts: number;
  /** Distance (en zones) minimale entre deux positions de départ. */
  readonly minDistance: number | null;
  /** Distance (en zones) maximale entre deux positions de départ. */
  readonly maxDistance: number | null;
}

/** Positions de départ garanties par la carte (GDD v2 « Garanties à vérifier »). */
export function startCapacity(map: SimZoneMap): StartCapacity {
  const starts = map.startPositions.length;
  if (starts < 2) return { starts, minDistance: null, maxDistance: null };
  let min = Infinity;
  let max = 0;
  for (let i = 0; i < starts; i++) {
    for (let j = i + 1; j < starts; j++) {
      const d = map.startDistances[i]?.[j] ?? null;
      if (d === null) continue;
      min = Math.min(min, d);
      max = Math.max(max, d);
    }
  }
  return {
    starts,
    minDistance: Number.isFinite(min) ? min : null,
    maxDistance: max > 0 ? max : null,
  };
}

export interface Compartments {
  /** Tailles des zones franchissables d'un seul tenant (voisins à 4), de la plus grande à la plus petite. */
  readonly sizes: readonly number[];
  readonly passableZones: number;
}

/**
 * Zones franchissables d'un seul tenant (voisins à 4). Rivières et zones infranchissables les
 * séparent (GDD v2 « Carte et damier »).
 */
export function compartments(map: SimZoneMap): Compartments {
  const seen = new Uint8Array(map.zoneType.length);
  const sizes: number[] = [];
  let passableZones = 0;
  for (let start = 0; start < map.zoneType.length; start++) {
    if (seen[start] === 1 || map.passable[start] === 0) continue;
    seen[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const zone = queue[head] ?? 0;
      const zx = zone % map.size;
      const zy = Math.floor(zone / map.size);
      const neighbors = [
        zx > 0 ? zone - 1 : -1,
        zx < map.size - 1 ? zone + 1 : -1,
        zy > 0 ? zone - map.size : -1,
        zy < map.size - 1 ? zone + map.size : -1,
      ];
      for (const n of neighbors) {
        if (n < 0) continue;
        if (seen[n] === 0 && map.passable[n] !== 0) {
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    sizes.push(queue.length);
    passableZones += queue.length;
  }
  return { sizes: sizes.sort((a, b) => b - a), passableZones };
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
