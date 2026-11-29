/**
 * Carte préparée pour la simulation : vue en lecture seule d'une `GameMap`, avec
 * des index de cellule (`y × width + x`) et des tables précalculées. Elle ne fait
 * pas partie de l'état de partie : elle est dérivée une fois de `vaour.json`.
 */
import { gameConfig } from '../gameConfig.ts';
import { getTerrain, type GameMap } from '../map/gameMap.ts';
import { validateGameMap } from '../map/validateGameMap.ts';
import type { CellCoord, PlaceType, TerrainType } from '../types.ts';
import { hashString } from './hash.ts';

/** Lieu à garnison tiré de la carte (le QG est ajouté en partie). */
export interface SimPlace {
  readonly cell: number;
  readonly type: Exclude<PlaceType, 'hq'>;
  readonly name: string;
}

export interface SimMap {
  /** Identifiant de la carte, recopié dans l'état pour vérifier qu'on joue sur la bonne. */
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  readonly terrain: readonly TerrainType[];
  /** Coût d'expansion d'une cellule neutre selon son terrain ; `null` : infranchissable. */
  readonly neutralCost: readonly (number | null)[];
  /** 1 pour une cellule de route ou de pont. */
  readonly isRoad: Uint8Array;
  /** Lieux à garnison de la carte (hameaux, villages, bourgs, Vaour), dans l'ordre du fichier. */
  readonly places: readonly SimPlace[];
  /** 1 pour une ferme ou un lieu-dit réel (+1 Argent). */
  readonly isLocality: Uint8Array;
  /** Nombre de cellules du territoire « contrôlable » (DÉFAUT Q27 : tout sauf les rivières). */
  readonly controllableCells: number;
  /** Multiplicateur de portée de vision dû à l'altitude, de 1 à 1 + bonus maximal (DÉFAUT Q53). */
  readonly visionFactor: readonly number[];
  /**
   * Multiplicateur de vitesse par cellule (barrages routiers, jalon M7) ; absent : 1 partout. Seule
   * la carte « vivante » de `liveMap` en porte un.
   */
  readonly speedFactor?: readonly number[] | undefined;
}

export const cellIndex = (map: SimMap, cell: CellCoord): number => cell.y * map.width + cell.x;

export const cellCoord = (map: SimMap, index: number): CellCoord => ({
  x: index % map.width,
  y: Math.floor(index / map.width),
});

export const isInside = (map: SimMap, cell: CellCoord): boolean =>
  Number.isInteger(cell.x) &&
  Number.isInteger(cell.y) &&
  cell.x >= 0 &&
  cell.y >= 0 &&
  cell.x < map.width &&
  cell.y < map.height;

/** Appelle `visit` pour chacune des 4 voisines (par un côté) de la cellule. */
export function forEachNeighbor(map: SimMap, index: number, visit: (neighbor: number) => void) {
  const x = index % map.width;
  if (x > 0) visit(index - 1);
  if (x < map.width - 1) visit(index + 1);
  if (index >= map.width) visit(index - map.width);
  if (index < map.size - map.width) visit(index + map.width);
}

/** Distance euclidienne entre deux cellules, en cellules. */
export function cellDistance(map: SimMap, a: number, b: number): number {
  return Math.hypot(
    (a % map.width) - (b % map.width),
    Math.floor(a / map.width) - Math.floor(b / map.width),
  );
}

/** Prépare une carte valide pour la simulation. Lève une erreur si la carte est invalide. */
export function prepareMap(map: GameMap): SimMap {
  const errors = validateGameMap(map);
  if (errors.length > 0) {
    throw new Error(`Carte invalide : ${errors.slice(0, 5).join(' ')}`);
  }
  const { width, height } = map;
  const size = width * height;
  const terrain: TerrainType[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      terrain.push(getTerrain(map, { x, y }));
    }
  }
  const neutralCost = terrain.map((t) => gameConfig.expansion.neutralCellCost[t]);
  const isRoad = new Uint8Array(size);
  terrain.forEach((t, index) => {
    if (t === 'road' || t === 'bridge') isRoad[index] = 1;
  });
  const isLocality = new Uint8Array(size);
  const places: SimPlace[] = [];
  for (const place of map.places) {
    const index = place.cell.y * width + place.cell.x;
    if (place.type === 'locality') {
      isLocality[index] = 1;
    } else {
      places.push({ cell: index, type: place.type, name: place.name });
    }
  }
  const controllableCells = terrain.filter((t) => t !== 'river').length;
  const altitudes = map.altitude;
  let low = Infinity;
  let high = -Infinity;
  for (const altitude of altitudes) {
    low = Math.min(low, altitude);
    high = Math.max(high, altitude);
  }
  const bonus = gameConfig.vision.maxAltitudeRangeBonus;
  const visionFactor = altitudes.map((altitude) =>
    high > low ? 1 + (bonus * (altitude - low)) / (high - low) : 1,
  );
  const id = `${map.meta.name}-${String(width)}x${String(height)}-${hashString(
    JSON.stringify([map.terrain, map.roads, map.places]),
  )}`;
  return {
    id,
    width,
    height,
    size,
    terrain,
    neutralCost,
    isRoad,
    places,
    isLocality,
    controllableCells,
    visionFactor,
  };
}
