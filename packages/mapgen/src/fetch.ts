/**
 * Téléchargement des données brutes (seule étape qui utilise le réseau).
 * Écrit dans `data/raw/` : la réponse Overpass qui localise Vaour, les données
 * OpenStreetMap de l'emprise, ses bâtiments, les altitudes IGN des centres de cellules et un
 * fichier de métadonnées (dates, requêtes, sources).
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gameConfig } from '@rip/shared';
import {
  cellCenterMeters,
  createLocalProjection,
  gridBbox,
  type Grid,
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

export const PLACE_QUERY =
  '[out:json][timeout:60];area["ISO3166-2"="FR-81"]->.tarn;node["place"]["name"="Vaour"](area.tarn);out;';

export function featuresQuery(bbox: ReturnType<typeof gridBbox>): string {
  const b = [bbox.south, bbox.west, bbox.north, bbox.east].map((v) => v.toFixed(6)).join(',');
  return [
    `[out:json][timeout:180][bbox:${b}];`,
    '(',
    '  way["highway"];',
    '  way["landuse"="forest"];',
    '  relation["landuse"="forest"];',
    '  way["natural"="wood"];',
    '  relation["natural"="wood"];',
    '  way["waterway"];',
    '  node["place"];',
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

interface PlaceResponse {
  readonly elements: readonly { id: number; lat: number; lon: number }[];
}

export async function fetchRawData(rawDir: string): Promise<void> {
  await mkdir(rawDir, { recursive: true });
  const grid: Grid = {
    width: gameConfig.map.widthCells,
    height: gameConfig.map.heightCells,
    cellSizeMeters: gameConfig.map.cellSizeMeters,
  };

  console.log('Recherche du nœud place de Vaour…');
  const placeResponse = (await overpass(PLACE_QUERY)) as PlaceResponse;
  const [vaour, ...others] = placeResponse.elements;
  if (!vaour || others.length > 0) {
    throw new Error(
      `Il faut exactement un nœud Vaour (trouvé : ${String(placeResponse.elements.length)}).`,
    );
  }
  const projection = createLocalProjection(vaour);
  const osmBbox = gridBbox(projection, grid, OSM_MARGIN_METERS);
  const query = featuresQuery(osmBbox);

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
    center: { lat: vaour.lat, lon: vaour.lon, osmId: vaour.id },
    overpass: {
      endpoints: OVERPASS_ENDPOINTS,
      placeQuery: PLACE_QUERY,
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
  await write(RAW_FILES.place, placeResponse);
  await write(RAW_FILES.osm, osm);
  await write(RAW_FILES.buildings, buildings);
  await write(RAW_FILES.elevation, { responses });
  await writeFile(join(rawDir, RAW_FILES.metadata), `${JSON.stringify(metadata, null, 2)}\n`);
  console.log(`Données brutes écrites dans ${rawDir}.`);
}
