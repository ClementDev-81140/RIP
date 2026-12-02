/**
 * Format de carte (GDD « Vision et identité », « Départ, économie et expansion par clic »).
 *
 * Une `GameMap` est directement sérialisable en JSON : c'est aussi le format du
 * fichier `vaour.json`. Les couches de la grille sont des tableaux de lignes
 * (une chaîne par ligne, un caractère par cellule, ligne 0 au nord) et l'altitude
 * un tableau d'entiers en mètres, ligne par ligne.
 */
import type { CellCoord, TerrainType } from '../types.ts';

export const MAP_SCHEMA_VERSION = 1;

/** Lieux présents sur la carte. Le QG n'y figure pas : il est placé en partie. */
export const MAP_PLACE_TYPES = ['hamlet', 'village', 'town', 'vaour', 'locality'] as const;
export type MapPlaceType = (typeof MAP_PLACE_TYPES)[number];

/** Classes de route : principale, secondaire, chemin. */
export const ROAD_CLASSES = ['main', 'secondary', 'path'] as const;
export type RoadClass = (typeof ROAD_CLASSES)[number];

/**
 * Cours d'eau (Q4 et Q36, tranchées) :
 * - `river` : rivière ou canal, infranchissable sauf sur un pont ;
 * - `stream` : ruisseau, infranchissable sauf sur un pont ou une route ;
 * - `ditch` : fossé ou drain, dessiné mais franchissable.
 */
export const WATER_TYPES = ['ditch', 'stream', 'river'] as const;
export type WaterType = (typeof WATER_TYPES)[number];

/** Caractère d'une cellule vide dans les couches `roads` et `water`. */
export const EMPTY_CELL_CODE = '.';

export const TERRAIN_CODES = {
  plain: '.',
  road: '=',
  forest: 'f',
  slope: '/',
  river: '~',
  bridge: 'b',
} as const satisfies Record<TerrainType, string>;

export const ROAD_CODES = {
  main: 'M',
  secondary: 'S',
  path: 'p',
} as const satisfies Record<RoadClass, string>;

export const WATER_CODES = {
  ditch: 'd',
  stream: 's',
  river: 'R',
} as const satisfies Record<WaterType, string>;

export interface MapPlace {
  readonly name: string;
  readonly type: MapPlaceType;
  readonly cell: CellCoord;
  /** Identifiant du nœud OpenStreetMap d'origine. */
  readonly osmId: number;
}

export interface MapSource {
  readonly name: string;
  readonly license: string;
  readonly attribution: string;
  /** Date des données (base OpenStreetMap ou date de récupération). */
  readonly dataDate: string;
}

export interface MapMeta {
  readonly name: string;
  /**
   * Point d'origine de la projection locale, au centre de la carte : un nœud OpenStreetMap
   * (`osmId`), ou le centroïde d'un chemin fermé quand `osmType` vaut `way` (jalon M10-bis).
   */
  readonly center: {
    readonly lat: number;
    readonly lon: number;
    readonly osmId: number;
    readonly osmType?: 'way';
  };
  readonly bbox: {
    readonly south: number;
    readonly west: number;
    readonly north: number;
    readonly east: number;
  };
  readonly projection: string;
  readonly sources: readonly MapSource[];
}

export interface GameMap {
  readonly schemaVersion: number;
  readonly width: number;
  readonly height: number;
  readonly cellSizeMeters: number;
  /** `height` lignes de `width` caractères pris dans `TERRAIN_CODES`. */
  readonly terrain: readonly string[];
  /** `height` lignes : `ROAD_CODES` ou `EMPTY_CELL_CODE`. */
  readonly roads: readonly string[];
  /** `height` lignes : `WATER_CODES` ou `EMPTY_CELL_CODE`. */
  readonly water: readonly string[];
  /** `width × height` altitudes entières en mètres, ligne par ligne. */
  readonly altitude: readonly number[];
  readonly places: readonly MapPlace[];
  /** Cellules de terrain « pont », chacune sur une rivière ou un ruisseau. */
  readonly bridges: readonly CellCoord[];
  readonly meta: MapMeta;
}

const TERRAIN_BY_CODE = new Map<string, TerrainType>(
  Object.entries(TERRAIN_CODES).map(([terrain, code]) => [code, terrain as TerrainType]),
);

export function isInsideMap(map: GameMap, cell: CellCoord): boolean {
  return (
    Number.isInteger(cell.x) &&
    Number.isInteger(cell.y) &&
    cell.x >= 0 &&
    cell.y >= 0 &&
    cell.x < map.width &&
    cell.y < map.height
  );
}

function assertInside(map: GameMap, cell: CellCoord): void {
  if (!isInsideMap(map, cell)) {
    throw new RangeError(`Cellule hors de la carte : (${String(cell.x)}, ${String(cell.y)}).`);
  }
}

export function getTerrain(map: GameMap, cell: CellCoord): TerrainType {
  assertInside(map, cell);
  const code = map.terrain[cell.y]?.[cell.x];
  const terrain = code === undefined ? undefined : TERRAIN_BY_CODE.get(code);
  if (terrain === undefined) {
    throw new RangeError(`Code de terrain inconnu en (${String(cell.x)}, ${String(cell.y)}).`);
  }
  return terrain;
}

export function getAltitude(map: GameMap, cell: CellCoord): number {
  assertInside(map, cell);
  const altitude = map.altitude[cell.y * map.width + cell.x];
  if (altitude === undefined) {
    throw new RangeError(`Altitude manquante en (${String(cell.x)}, ${String(cell.y)}).`);
  }
  return altitude;
}
