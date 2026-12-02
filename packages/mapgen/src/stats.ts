/** Statistiques d'une carte, affichées par `generate` et reprises dans la PR. */
import {
  MAP_PLACE_TYPES,
  ROAD_CODES,
  TERRAIN_CODES,
  type GameMap,
  type MapPlaceType,
  type RoadClass,
  type TerrainType,
} from '@rip/shared';
import { ROAD_CLASS_BY_HIGHWAY } from './buildMap.ts';
import { buildingCenters, classifyPlaces } from './places.ts';
import { createLocalProjection, type Meters } from './projection.ts';
import type { RawData } from './raw.ts';

export interface MapStats {
  readonly terrainShare: Record<TerrainType, number>;
  readonly placesByType: Record<MapPlaceType, number>;
  readonly bridges: number;
  /** Emprise des routes : nombre de cellules × taille d'une cellule. */
  readonly roadCellMetersByClass: Record<RoadClass, number>;
  readonly altitudeMin: number;
  readonly altitudeMax: number;
}

const count = (rows: readonly string[], code: string) =>
  rows.reduce((total, row) => total + row.split(code).length - 1, 0);

export function computeMapStats(map: GameMap): MapStats {
  const cells = map.width * map.height;
  const entries = <K extends string, V>(keys: readonly K[], value: (key: K) => V) =>
    Object.fromEntries(keys.map((key) => [key, value(key)])) as Record<K, V>;
  const terrains = Object.keys(TERRAIN_CODES) as TerrainType[];
  const roadClasses = Object.keys(ROAD_CODES) as RoadClass[];
  return {
    terrainShare: entries(terrains, (t) => count(map.terrain, TERRAIN_CODES[t]) / cells),
    placesByType: entries(MAP_PLACE_TYPES, (t) => map.places.filter((p) => p.type === t).length),
    bridges: map.bridges.length,
    roadCellMetersByClass: entries(
      roadClasses,
      (c) => count(map.roads, ROAD_CODES[c]) * map.cellSizeMeters,
    ),
    altitudeMin: Math.min(...map.altitude),
    altitudeMax: Math.max(...map.altitude),
  };
}

/** Part d'un segment comprise dans le carré [-half, half]² (Liang-Barsky). */
function clippedLength(a: Meters, b: Meters, half: number): number {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x + half],
    [dx, half - a.x],
    [-dy, a.y + half],
    [dy, half - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return 0;
    } else if (p < 0) {
      t0 = Math.max(t0, q / p);
    } else {
      t1 = Math.min(t1, q / p);
    }
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
}

/** Longueur réelle des routes OpenStreetMap à l'intérieur de la carte, par classe. */
export function osmRoadMetersByClass(raw: RawData): Record<RoadClass, number> {
  const projection = createLocalProjection(raw.metadata.center);
  const { grid } = raw.metadata;
  const half = (grid.width * grid.cellSizeMeters) / 2;
  const totals: Record<RoadClass, number> = { main: 0, secondary: 0, path: 0 };
  for (const element of raw.osm.elements) {
    const roadClass = ROAD_CLASS_BY_HIGHWAY[element.tags?.highway ?? ''];
    const points = (element.geometry ?? []).map((point) => projection.toMeters(point));
    if (element.type !== 'way' || !roadClass) {
      continue;
    }
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      if (a && b) {
        totals[roadClass] += clippedLength(a, b, half);
      }
    }
  }
  return totals;
}

export function formatMapStats(
  stats: MapStats,
  osmRoadMeters: Record<RoadClass, number>,
  fileBytes: number,
): string {
  const percent = (share: number) => `${(share * 100).toFixed(2)} %`;
  const lines = [
    'Terrain :',
    ...Object.entries(stats.terrainShare).map(([t, share]) => `  ${t} : ${percent(share)}`),
    'Lieux :',
    ...Object.entries(stats.placesByType).map(([t, n]) => `  ${t} : ${String(n)}`),
    `Ponts : ${String(stats.bridges)}`,
    'Routes (longueur OpenStreetMap dans l’emprise / cellules × taille de cellule) :',
    ...Object.entries(stats.roadCellMetersByClass).map(
      ([c, meters]) =>
        `  ${c} : ${(osmRoadMeters[c as RoadClass] / 1000).toFixed(1)} km / ${(meters / 1000).toFixed(1)} km`,
    ),
    `Altitude : ${String(stats.altitudeMin)} à ${String(stats.altitudeMax)} m`,
    `Fichier : ${(fileBytes / 1024).toFixed(1)} Ko`,
  ];
  return lines.join('\n');
}

/** Liste des lieux de la carte, avec leur origine OpenStreetMap et leur groupe de bâtiments. */
export function formatPlaceList(raw: RawData, keyPlaceOsmId: number): string {
  const projection = createLocalProjection(raw.metadata.center);
  const toMeters = (point: { lat: number; lon: number }) => projection.toMeters(point);
  const places = classifyPlaces(
    raw.osm.elements,
    buildingCenters(raw.buildings.elements).map(toMeters),
    keyPlaceOsmId,
    raw.metadata.grid,
    toMeters,
  );
  return [
    'Liste des lieux (type, place OSM, bâtiments du groupe, cellule) :',
    ...places.map(
      (p) =>
        `  ${p.name} : ${p.type}, place=${p.osmPlace}, nœud ${String(p.osmId)}, ${String(p.buildings)} bâtiment(s), (${String(p.cell.x)}, ${String(p.cell.y)})`,
    ),
  ].join('\n');
}
