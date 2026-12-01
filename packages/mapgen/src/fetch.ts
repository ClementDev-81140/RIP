/**
 * Téléchargement des données brutes d'une carte (seule étape qui utilise le réseau).
 * Écrit dans `data/raw/<carte>/` : la réponse Overpass qui fixe le centre (nœud `place` ou
 * polygone de la forêt), les données OpenStreetMap de l'emprise, ses bâtiments, les altitudes
 * IGN des centres de cellules et un fichier de métadonnées (dates, requêtes, sources).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gridOf, type MapDefinition } from './maps.ts';
import {
  cellCenterMeters,
  createLocalProjection,
  gridBbox,
  polygonCentroid,
  type LatLon,
} from './projection.ts';
import { RAW_FILES, type RawMetadata } from './raw.ts';

const OVERPASS_ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
const ELEVATION_ENDPOINT = 'https://data.geopf.fr/altimetrie/1.0/calcul/alti/rest/elevation.json';
const ELEVATION_RESOURCE = 'ign_rge_alti_wld';
/** Nombre de points par requête d'altitude (limite du service : 5 000). */
const ELEVATION_BATCH_SIZE = 5000;
/** Marge autour de la grille pour ne pas tronquer les objets qui la traversent. */
const OSM_MARGIN_METERS = 250;
const USER_AGENT = 'RIP-mapgen/0.1 (https://github.com/ClementDev-81140/RIP)';
const MAX_ATTEMPTS = 10;
/** Délai maximal entre deux essais (ms). */
const MAX_RETRY_DELAY_MS = 60_000;

/**
 * Requête des objets de l'emprise : routes, forêts, cours d'eau et lieux dont la géométrie touche
 * l'emprise, plus les forêts qui contiennent le centre de la carte (`is_in`). Sans ces dernières,
 * une forêt qui englobe toute l'emprise (la Grésigne, dont le contour reste hors de la carte)
 * manquerait : un filtre d'emprise ne garde que les objets dont le tracé la traverse. Pas d'emprise
 * globale (`[bbox:…]`) : elle filtrerait aussi les forêts trouvées par `is_in`.
 */
export function featuresQuery(bbox: ReturnType<typeof gridBbox>, center: LatLon): string {
  const b = `(${[bbox.south, bbox.west, bbox.north, bbox.east].map((v) => v.toFixed(6)).join(',')})`;
  return [
    '[out:json][timeout:180];',
    `is_in(${center.lat.toFixed(7)},${center.lon.toFixed(7)})->.containing;`,
    '(',
    `  way["highway"]${b};`,
    `  way["landuse"="forest"]${b};`,
    `  relation["landuse"="forest"]${b};`,
    `  way["natural"="wood"]${b};`,
    `  relation["natural"="wood"]${b};`,
    `  way["waterway"]${b};`,
    `  node["place"]${b};`,
    '  way(pivot.containing)["landuse"="forest"];',
    '  relation(pivot.containing)["landuse"="forest"];',
    '  way(pivot.containing)["natural"="wood"];',
    '  relation(pivot.containing)["natural"="wood"];',
    ');',
    'out geom;',
  ].join('\n');
}

/** Bâtiments de l'emprise, réduits à leur centre (pour repérer les hameaux). */
export function buildingsQuery(bbox: ReturnType<typeof gridBbox>): string {
  const b = [bbox.south, bbox.west, bbox.north, bbox.east].map((v) => v.toFixed(6)).join(',');
  return [
    `[out:json][timeout:180][bbox:${b}];`,
    '(',
    '  node["building"];',
    '  way["building"];',
    '  relation["building"];',
    ');',
    'out center;',
  ].join('\n');
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

export async function overpass(query: string): Promise<unknown> {
  let delay = 5000;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const endpoint = OVERPASS_ENDPOINTS[(attempt - 1) % OVERPASS_ENDPOINTS.length] ?? '';
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'User-Agent': USER_AGENT },
        body: new URLSearchParams({ data: query }),
      });
      const text = await response.text();
      if (response.ok && text.trimStart().startsWith('{')) {
        return JSON.parse(text);
      }
      console.warn(`Overpass ${endpoint} : HTTP ${String(response.status)}, nouvel essai.`);
    } catch (error) {
      console.warn(`Overpass ${endpoint} : ${String(error)}, nouvel essai.`);
    }
    await sleep(delay);
    delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS);
  }
  throw new Error(`Overpass indisponible après ${String(MAX_ATTEMPTS)} essais.`);
}

async function elevations(points: readonly LatLon[]): Promise<unknown> {
  const body = JSON.stringify({
    lon: points.map((p) => p.lon.toFixed(7)).join('|'),
    lat: points.map((p) => p.lat.toFixed(7)).join('|'),
    resource: ELEVATION_RESOURCE,
    zonly: 'true',
  });
  let delay = 2000;
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(ELEVATION_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': USER_AGENT },
        body,
      });
      if (response.ok) {
        return await response.json();
      }
      console.warn(`Altimétrie IGN : HTTP ${String(response.status)}, nouvel essai.`);
    } catch (error) {
      console.warn(`Altimétrie IGN : ${String(error)}, nouvel essai.`);
    }
    await sleep(delay);
    delay = Math.min(delay * 2, MAX_RETRY_DELAY_MS);
  }
  throw new Error(`Service d'altimétrie indisponible après ${String(MAX_ATTEMPTS)} essais.`);
}

interface CenterResponse {
  readonly elements: readonly {
    readonly type: string;
    readonly id: number;
    readonly lat?: number;
    readonly lon?: number;
    readonly tags?: Readonly<Record<string, string>>;
    readonly geometry?: readonly LatLon[];
  }[];
}

/**
 * Centre de la carte à partir de la réponse de la requête du centre : le nœud `place` lui-même,
 * ou le centroïde du chemin fermé. Exactement un élément est attendu.
 */
export function centerFromResponse(
  definition: MapDefinition,
  response: CenterResponse,
): RawMetadata['center'] {
  const [element, ...others] = response.elements;
  if (!element || others.length > 0) {
    throw new Error(
      `${definition.name} : il faut exactement un élément pour le centre (trouvé : ${String(response.elements.length)}).`,
    );
  }
  if (definition.center.kind === 'placeNode') {
    if (element.type !== 'node' || element.lat === undefined || element.lon === undefined) {
      throw new Error(`${definition.name} : le centre doit être un nœud place.`);
    }
    return { lat: element.lat, lon: element.lon, osmId: element.id };
  }
  const ring = element.geometry ?? [];
  const first = ring[0];
  const last = ring.at(-1);
  if (element.type !== 'way' || !first || first.lat !== last?.lat || first.lon !== last.lon) {
    throw new Error(`${definition.name} : le centre doit être un chemin fermé.`);
  }
  return { ...polygonCentroid(ring), osmId: element.id, osmType: 'way' };
}

export async function fetchRawData(rawDir: string, definition: MapDefinition): Promise<void> {
  await mkdir(rawDir, { recursive: true });
  const grid = gridOf(definition.id);

  console.log(`Recherche du centre de la carte ${definition.name}…`);
  const centerQuery = definition.center.query;
  const centerResponse = (await overpass(centerQuery)) as CenterResponse;
  const center = centerFromResponse(definition, centerResponse);
  console.log(
    `Centre : ${definition.center.kind === 'placeNode' ? 'nœud' : 'centroïde du chemin'} OSM ${String(center.osmId)}, ${String(center.lat)}, ${String(center.lon)}.`,
  );
  const projection = createLocalProjection(center);
  const osmBbox = gridBbox(projection, grid, OSM_MARGIN_METERS);
  const query = featuresQuery(osmBbox, center);

  console.log('Téléchargement des données OpenStreetMap…');
  const osm = await overpass(query);

  console.log('Téléchargement des bâtiments OpenStreetMap…');
  const bQuery = buildingsQuery(osmBbox);
  const buildings = await overpass(bQuery);

  console.log('Téléchargement des altitudes IGN…');
  const centers: LatLon[] = [];
  for (let y = 0; y < grid.height; y++) {
    for (let x = 0; x < grid.width; x++) {
      centers.push(projection.toLatLon(cellCenterMeters(grid, x, y)));
    }
  }
  const responses: unknown[] = [];
  for (let start = 0; start < centers.length; start += ELEVATION_BATCH_SIZE) {
    responses.push(await elevations(centers.slice(start, start + ELEVATION_BATCH_SIZE)));
  }

  const metadata: RawMetadata = {
    retrievedAt: new Date().toISOString(),
    grid,
    center,
    overpass: {
      endpoints: OVERPASS_ENDPOINTS,
      placeQuery: centerQuery,
      featuresQuery: query,
      buildingsQuery: bQuery,
    },
    elevation: {
      endpoint: ELEVATION_ENDPOINT,
      resource: ELEVATION_RESOURCE,
      sampling: 'centre de chaque cellule, ligne par ligne depuis le nord-ouest',
      batchSize: ELEVATION_BATCH_SIZE,
    },
  };

  const write = (file: string, data: unknown) =>
    writeFile(join(rawDir, file), `${JSON.stringify(data)}\n`);
  await write(RAW_FILES.place, centerResponse);
  await write(RAW_FILES.osm, osm);
  await write(RAW_FILES.buildings, buildings);
  await write(RAW_FILES.elevation, { responses });
  await writeFile(join(rawDir, RAW_FILES.metadata), `${JSON.stringify(metadata, null, 2)}\n`);
  console.log(`Données brutes écrites dans ${rawDir}.`);
}
