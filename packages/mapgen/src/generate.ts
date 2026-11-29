/** Génération hors ligne de la carte à partir de `data/raw/`. */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { validateGameMap, type GameMap } from '@rip/shared';
import { buildMap } from './buildMap.ts';
import { buildingCenters } from './places.ts';
import { readRawData, type RawData } from './raw.ts';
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

export async function generateMapFile(rawDir: string, mapFile: string): Promise<void> {
  const { map, raw, text } = await generateMapText(rawDir);
  await mkdir(dirname(mapFile), { recursive: true });
  await writeFile(mapFile, text);
  console.log(`Carte écrite dans ${mapFile}.`);
  console.log(
    formatMapStats(computeMapStats(map), osmRoadMetersByClass(raw), Buffer.byteLength(text)),
  );
  console.log(formatPlaceList(raw));
}
