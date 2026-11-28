/**
 * Projection locale équirectangulaire centrée sur un point : suffisante à
 * l'échelle de la carte (3,5 km), sans bibliothèque de projection.
 */

/** Rayon moyen de la Terre (m), utilisé pour la projection locale. */
const EARTH_RADIUS_METERS = 6_371_008.8;
const DEG = Math.PI / 180;

export interface LatLon {
  readonly lat: number;
  readonly lon: number;
}

export interface Meters {
  readonly x: number;
  readonly y: number;
}

export interface LocalProjection {
  toMeters(point: LatLon): Meters;
  toLatLon(point: Meters): LatLon;
}

export function createLocalProjection(center: LatLon): LocalProjection {
  const metersPerDegLat = EARTH_RADIUS_METERS * DEG;
  const metersPerDegLon = metersPerDegLat * Math.cos(center.lat * DEG);
  return {
    toMeters: ({ lat, lon }) => ({
      x: (lon - center.lon) * metersPerDegLon,
      y: (lat - center.lat) * metersPerDegLat,
    }),
    toLatLon: ({ x, y }) => ({
      lat: center.lat + y / metersPerDegLat,
      lon: center.lon + x / metersPerDegLon,
    }),
  };
}

export interface Grid {
  readonly width: number;
  readonly height: number;
  readonly cellSizeMeters: number;
}

/** Position continue dans la grille (en cellules, ligne 0 au nord) d'un point en mètres. */
export function metersToGrid(grid: Grid, point: Meters): { gx: number; gy: number } {
  return {
    gx: point.x / grid.cellSizeMeters + grid.width / 2,
    gy: grid.height / 2 - point.y / grid.cellSizeMeters,
  };
}

/** Centre d'une cellule, en mètres. */
export function cellCenterMeters(grid: Grid, x: number, y: number): Meters {
  return {
    x: (x + 0.5 - grid.width / 2) * grid.cellSizeMeters,
    y: (grid.height / 2 - y - 0.5) * grid.cellSizeMeters,
  };
}

/** Emprise géographique de la grille, éventuellement élargie d'une marge en mètres. */
export function gridBbox(
  projection: LocalProjection,
  grid: Grid,
  marginMeters = 0,
): { south: number; west: number; north: number; east: number } {
  const halfX = (grid.width * grid.cellSizeMeters) / 2 + marginMeters;
  const halfY = (grid.height * grid.cellSizeMeters) / 2 + marginMeters;
  const sw = projection.toLatLon({ x: -halfX, y: -halfY });
  const ne = projection.toLatLon({ x: halfX, y: halfY });
  return { south: sw.lat, west: sw.lon, north: ne.lat, east: ne.lon };
}
