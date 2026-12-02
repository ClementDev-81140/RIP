/**
 * Construction de la `GameMap` à partir des données brutes. Fonction pure et
 * déterministe : même entrée, même carte. Les règles de rastérisation sont
 * décrites dans `packages/mapgen/README.md`.
 */
import {
  EMPTY_CELL_CODE,
  MAP_SCHEMA_VERSION,
  ROAD_CLASSES,
  ROAD_CODES,
  TERRAIN_CODES,
  WATER_CODES,
  WATER_TYPES,
  gameConfig,
  type CellCoord,
  type GameMap,
  type MapSource,
  type RoadClass,
  type TerrainType,
  type WaterType,
} from '@rip/shared';
import { createLocalProjection, gridBbox, metersToGrid, type Grid } from './projection.ts';
import { classifyPlaces } from './places.ts';
import { fillRings, tracePolyline, type GridPoint } from './rasterize.ts';
import type { OsmElement } from './raw.ts';

/** Classement des routes OpenStreetMap (`highway=*`). Chaque route fait une cellule de large (DÉFAUT Q35). */
export const ROAD_CLASS_BY_HIGHWAY: Readonly<Record<string, RoadClass>> = {
  motorway: 'main',
  motorway_link: 'main',
  trunk: 'main',
  trunk_link: 'main',
  primary: 'main',
  primary_link: 'main',
  secondary: 'main',
  secondary_link: 'main',
  tertiary: 'main',
  tertiary_link: 'main',
  unclassified: 'secondary',
  residential: 'secondary',
  service: 'secondary',
  living_street: 'secondary',
  pedestrian: 'secondary',
  road: 'secondary',
  track: 'path',
  path: 'path',
  footway: 'path',
  bridleway: 'path',
  cycleway: 'path',
  steps: 'path',
};

/**
 * Rivières et canaux : infranchissables sauf sur un pont (Q4). Ruisseaux : infranchissables
 * sauf sur un pont ou une route (Q36). Fossés et drains : franchissables.
 */
const WATER_TYPE_BY_WATERWAY: Readonly<Record<string, WaterType>> = {
  river: 'river',
  canal: 'river',
  stream: 'stream',
  brook: 'stream',
  ditch: 'ditch',
  drain: 'ditch',
};

export interface MapInputs {
  readonly grid: Grid;
  /** Nom de la carte et description de sa projection (`meta`). */
  readonly name: string;
  readonly projection: string;
  readonly center: {
    readonly lat: number;
    readonly lon: number;
    readonly osmId: number;
    readonly osmType?: 'way';
  };
  /** Nœud OpenStreetMap du lieu clé (type `vaour`). */
  readonly keyPlaceOsmId: number;
  readonly elements: readonly OsmElement[];
  /** Centres des bâtiments OpenStreetMap de l'emprise. */
  readonly buildings: readonly { readonly lat: number; readonly lon: number }[];
  /** Altitudes des centres de cellules, ligne par ligne depuis le nord-ouest (m). */
  readonly elevations: readonly number[];
  readonly osmDataDate: string;
  readonly elevationDataDate: string;
}

export function buildMap(inputs: MapInputs): GameMap {
  const { grid, center } = inputs;
  const { width, height } = grid;
  const size = width * height;
  if (inputs.elevations.length !== size) {
    throw new Error(
      `Altitudes : ${String(inputs.elevations.length)} valeurs pour ${String(size)} cellules.`,
    );
  }

  const projection = createLocalProjection(center);
  const toGrid = (point: { lat: number; lon: number }): GridPoint =>
    metersToGrid(grid, projection.toMeters(point));
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height;
  const tags = (element: OsmElement) => element.tags ?? {};
  const line = (element: OsmElement) => (element.geometry ?? []).map(toGrid);

  // Cours d'eau : la rivière l'emporte sur le ruisseau, le ruisseau sur le fossé.
  const water = new Array<WaterType | null>(size).fill(null);
  const waterRank = (type: WaterType | null) => (type === null ? -1 : WATER_TYPES.indexOf(type));
  for (const element of inputs.elements) {
    const type = WATER_TYPE_BY_WATERWAY[tags(element).waterway ?? ''];
    if (element.type !== 'way' || !type || tags(element).tunnel !== undefined) {
      continue;
    }
    tracePolyline(line(element), (x, y) => {
      if (inside(x, y) && waterRank(type) > waterRank(water[y * width + x] ?? null)) {
        water[y * width + x] = type;
      }
    });
  }

  // Routes : la classe la plus importante l'emporte.
  const roads = new Array<RoadClass | null>(size).fill(null);
  const rank = (roadClass: RoadClass | null) =>
    roadClass === null ? ROAD_CLASSES.length : ROAD_CLASSES.indexOf(roadClass);
  const bridgeCells = new Set<number>();
  const blocking = (index: number) => water[index] === 'river' || water[index] === 'stream';
  for (const element of inputs.elements) {
    const roadClass = ROAD_CLASS_BY_HIGHWAY[tags(element).highway ?? ''];
    if (element.type !== 'way' || !roadClass) {
      continue;
    }
    const isBridge = (tags(element).bridge ?? 'no') !== 'no';
    tracePolyline(line(element), (x, y) => {
      if (!inside(x, y)) {
        return;
      }
      const index = y * width + x;
      if (rank(roadClass) < rank(roads[index] ?? null)) {
        roads[index] = roadClass;
      }
      if (isBridge && blocking(index)) {
        bridgeCells.add(index);
      }
    });
  }
  removeIsolatedRoadCells(roads, width, height);
  for (const index of bridgeCells) {
    if (roads[index] === null) {
      bridgeCells.delete(index);
    }
  }

  // Forêts : polygones fermés et multipolygones.
  const forestRings: GridPoint[][] = [];
  for (const element of inputs.elements) {
    const t = tags(element);
    if (t.landuse !== 'forest' && t.natural !== 'wood') {
      continue;
    }
    if (element.type === 'way' && isClosed(element.geometry)) {
      forestRings.push(line(element));
    } else if (element.type === 'relation') {
      for (const member of element.members ?? []) {
        if (member.type === 'way' && member.geometry) {
          forestRings.push(member.geometry.map(toGrid));
        }
      }
    }
  }
  const forest = fillRings(forestRings, width, height);
  const steep = steepCells(inputs.elevations, grid);

  // Terrain, par priorité : pont > rivière > route > forêt > pente > plaine,
  // sauf qu'une route sans pont franchit un ruisseau (Q36).
  const terrainAt = (index: number): TerrainType => {
    if (bridgeCells.has(index)) {
      return 'bridge';
    }
    if (water[index] === 'river' || (water[index] === 'stream' && roads[index] === null)) {
      return 'river';
    }
    if (roads[index] !== null) {
      return 'road';
    }
    if (forest[index] === 1) {
      return 'forest';
    }
    return steep[index] === 1 ? 'slope' : 'plain';
  };

  const rows = (code: (index: number) => string): string[] =>
    Array.from({ length: height }, (_, y) =>
      Array.from({ length: width }, (_, x) => code(y * width + x)).join(''),
    );
  const codeOrEmpty = <K extends string>(value: K | null, codes: Record<K, string>) =>
    value === null ? EMPTY_CELL_CODE : codes[value];

  const bbox = gridBbox(projection, grid);
  return {
    schemaVersion: MAP_SCHEMA_VERSION,
    width,
    height,
    cellSizeMeters: grid.cellSizeMeters,
    terrain: rows((index) => TERRAIN_CODES[terrainAt(index)]),
    roads: rows((index) => codeOrEmpty(roads[index] ?? null, ROAD_CODES)),
    water: rows((index) => codeOrEmpty(water[index] ?? null, WATER_CODES)),
    altitude: inputs.elevations.map((z) => Math.round(z)),
    places: classifyPlaces(
      inputs.elements,
      inputs.buildings.map((point) => projection.toMeters(point)),
      inputs.keyPlaceOsmId,
      grid,
      (point) => projection.toMeters(point),
    ).map(({ name, type, cell, osmId }) => ({ name, type, cell, osmId })),
    bridges: [...bridgeCells]
      .sort((a, b) => a - b)
      .map((index): CellCoord => ({ x: index % width, y: Math.floor(index / width) })),
    meta: {
      name: inputs.name,
      center,
      bbox: {
        south: round6(bbox.south),
        west: round6(bbox.west),
        north: round6(bbox.north),
        east: round6(bbox.east),
      },
      projection: inputs.projection,
      sources: sources(inputs),
    },
  };
}

const round6 = (value: number) => Math.round(value * 1e6) / 1e6;

function isClosed(geometry: OsmElement['geometry']): boolean {
  const first = geometry?.[0];
  const last = geometry?.at(-1);
  return (
    geometry !== undefined &&
    geometry.length >= 4 &&
    first?.lat === last?.lat &&
    first?.lon === last?.lon
  );
}

/** Supprime les cellules de route sans voisine (tronçons plus courts qu'une cellule). */
function removeIsolatedRoadCells(roads: (RoadClass | null)[], width: number, height: number) {
  const isRoad = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && roads[y * width + x] !== null;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (
        isRoad(x, y) &&
        !isRoad(x + 1, y) &&
        !isRoad(x - 1, y) &&
        !isRoad(x, y + 1) &&
        !isRoad(x, y - 1)
      ) {
        roads[y * width + x] = null;
      }
    }
  }
}

/**
 * Cellules de forte pente : pente (dénivelé ÷ distance, par différences centrées,
 * décentrées en bordure) au moins égale à `gameConfig.map.steepSlopeThreshold`.
 */
export function steepCells(elevations: readonly number[], grid: Grid): Uint8Array {
  const { width, height, cellSizeMeters } = grid;
  const z = (x: number, y: number) =>
    elevations[
      Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))
    ] ?? 0;
  const steep = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const spanX = (Math.min(width - 1, x + 1) - Math.max(0, x - 1)) * cellSizeMeters;
      const spanY = (Math.min(height - 1, y + 1) - Math.max(0, y - 1)) * cellSizeMeters;
      const slopeX = (z(x + 1, y) - z(x - 1, y)) / spanX;
      const slopeY = (z(x, y + 1) - z(x, y - 1)) / spanY;
      if (Math.hypot(slopeX, slopeY) >= gameConfig.map.steepSlopeThreshold) {
        steep[y * width + x] = 1;
      }
    }
  }
  return steep;
}

function sources(inputs: MapInputs): MapSource[] {
  return [
    {
      name: 'OpenStreetMap',
      license: 'Open Database License (ODbL) 1.0',
      attribution: '© les contributeurs d’OpenStreetMap, https://www.openstreetmap.org/copyright',
      dataDate: inputs.osmDataDate,
    },
    {
      name: 'IGN RGE ALTI® (service d’altimétrie de la Géoplateforme)',
      license: 'Licence Ouverte Etalab 2.0',
      attribution: 'IGN – RGE ALTI®, https://geoservices.ign.fr/rgealti',
      dataDate: inputs.elevationDataDate,
    },
  ];
}
