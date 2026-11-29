/**
 * Téléchargement des empreintes des bâtiments (réseau) : la géométrie des chemins OSM déjà
 * listés dans `overpass-buildings.json`, pour que le client dessine les bâtiments (jalon M3)
 * sans changer l'ensemble des bâtiments qui sert à repérer les hameaux.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { overpass } from './fetch.ts';
import { RAW_FILES, type OverpassResponse, type RawMetadata } from './raw.ts';

/** Requête Overpass des géométries d'une liste de chemins. */
export function footprintsQuery(wayIds: readonly number[]): string {
  return `[out:json][timeout:180];way(id:${wayIds.join(',')});out geom;`;
}

/** Description courte de la requête, pour les métadonnées (la liste complète des identifiants est longue). */
export function footprintsQueryDescription(count: number): string {
  return `[out:json][timeout:180];way(id:…);out geom; — les ${String(count)} chemins de ${RAW_FILES.buildings}`;
}

export async function fetchBuildingFootprints(rawDir: string): Promise<void> {
  const buildings = JSON.parse(
    await readFile(join(rawDir, RAW_FILES.buildings), 'utf8'),
  ) as OverpassResponse;
  const wayIds = buildings.elements
    .filter((element) => element.type === 'way')
    .map((element) => element.id)
    .sort((a, b) => a - b);
  console.log(`Téléchargement des empreintes de ${String(wayIds.length)} bâtiments…`);
  const footprints = await overpass(footprintsQuery(wayIds));
  await writeFile(join(rawDir, RAW_FILES.buildingFootprints), `${JSON.stringify(footprints)}\n`);

  const metadataFile = join(rawDir, RAW_FILES.metadata);
  const metadata = JSON.parse(await readFile(metadataFile, 'utf8')) as RawMetadata;
  const updated: RawMetadata = {
    ...metadata,
    buildingFootprints: {
      retrievedAt: new Date().toISOString(),
      query: footprintsQueryDescription(wayIds.length),
    },
  };
  await writeFile(metadataFile, `${JSON.stringify(updated, null, 2)}\n`);
  console.log(`Empreintes écrites dans ${RAW_FILES.buildingFootprints}.`);
}
