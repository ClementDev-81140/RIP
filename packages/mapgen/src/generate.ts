/** Génération hors ligne de la carte à partir de `data/raw/`. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { validateGameMap, type GameMap } from '@rip/shared';
import { buildBuildingLayer, serializeBuildingLayer } from './buildings.ts';
import { buildMap } from './buildMap.ts';
import { buildingCenters } from './places.ts';
import { RAW_FILES, readRawData, type OverpassResponse, type RawData } from './raw.ts';
import { serializeMap } from './serialize.ts';
import { computeMapStats, formatMapStats, formatPlaceList, osmRoadMetersByClass } from './stats.ts';

export function mapFromRawData(raw: RawData): GameMap {
  return buildMap({
    grid: raw.metadata.grid,
    center: raw.metadata.center,
    elements: raw.osm.elements,
    buildings: buildingCenters(raw.buildings.elements),
    elevations: raw.elevation.responses.flatMap((response) => response.elevations),
    osmDataDate: raw.osm.osm3s.timestamp_osm_base,
    elevationDataDate: raw.metadata.retrievedAt.slice(0, 10),
  });
}

/** Construit, valide et sérialise la carte. Lève une erreur si la carte est invalide. */
export async function generateMapText(
  rawDir: string,
): Promise<{ map: GameMap; raw: RawData; text: string }> {
  const raw = await readRawData(rawDir);
  const map = mapFromRawData(raw);
  const errors = validateGameMap(map);
  if (errors.length > 0) {
    throw new Error(`Carte invalide :\n${errors.slice(0, 20).join('\n')}`);
  }
  return { map, raw, text: serializeMap(map) };
}

/** Construit et sérialise la couche des bâtiments à partir des empreintes brutes. */
export async function generateBuildingsText(rawDir: string): Promise<string> {
  const raw = await readRawData(rawDir);
  const footprints = JSON.parse(
    await readFile(join(rawDir, RAW_FILES.buildingFootprints), 'utf8'),
  ) as OverpassResponse;
  return serializeBuildingLayer(
    buildBuildingLayer({
      grid: raw.metadata.grid,
      center: raw.metadata.center,
      footprints: footprints.elements,
      osmDataDate: footprints.osm3s.timestamp_osm_base,
    }),
  );
}

export async function generateMapFile(
  rawDir: string,
  mapFile: string,
  buildingsFile: string,
): Promise<void> {
  const { map, raw, text } = await generateMapText(rawDir);
  await mkdir(dirname(mapFile), { recursive: true });
  await writeFile(mapFile, text);
  console.log(`Carte écrite dans ${mapFile}.`);
  const buildingsText = await generateBuildingsText(rawDir);
  await writeFile(buildingsFile, buildingsText);
  console.log(
    `Bâtiments écrits dans ${buildingsFile} (${String(Buffer.byteLength(buildingsText))} octets).`,
  );
  console.log(
    formatMapStats(computeMapStats(map), osmRoadMetersByClass(raw), Buffer.byteLength(text)),
  );
  console.log(formatPlaceList(raw));
}
