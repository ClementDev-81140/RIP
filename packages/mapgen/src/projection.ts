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

/**
 * Centroïde (centre de gravité de la surface) d'un polygone fermé, calculé dans une projection
 * locale centrée sur la moyenne de ses sommets, puis arrondi à 1e-7 degré (environ 1 cm).
 */
export function polygonCentroid(ring: readonly LatLon[]): LatLon {
  if (ring.length < 4) {
    throw new Error('Un polygone fermé compte au moins 4 points.');
  }
  const origin = {
    lat: ring.reduce((sum, p) => sum + p.lat, 0) / ring.length,
    lon: ring.reduce((sum, p) => sum + p.lon, 0) / ring.length,
  };
  const projection = createLocalProjection(origin);
  const points = ring.map((p) => projection.toMeters(p));
  let area = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] ?? { x: 0, y: 0 };
    const b = points[i] ?? { x: 0, y: 0 };
    const cross = a.x * b.y - b.x * a.y;
    area += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  if (area === 0) {
    throw new Error('Polygone d’aire nulle.');
  }
  const centroid = projection.toLatLon({ x: cx / (3 * area), y: cy / (3 * area) });
  const round7 = (value: number) => Math.round(value * 1e7) / 1e7;
  return { lat: round7(centroid.lat), lon: round7(centroid.lon) };
}

/** Aire d'un polygone fermé, en m² (même projection locale que `polygonCentroid`). */
export function polygonAreaSquareMeters(ring: readonly LatLon[]): number {
  const first = ring[0];
  if (!first) return 0;
  const projection = createLocalProjection(first);
  const points = ring.map((p) => projection.toMeters(p));
  let area = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] ?? { x: 0, y: 0 };
    const b = points[i] ?? { x: 0, y: 0 };
    area += a.x * b.y - b.x * a.y;
  }
  return Math.abs(area) / 2;
}
