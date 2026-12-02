/** Fichiers bruts de `data/raw/` et leur lecture (sans réseau). */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Grid } from './projection.ts';

export const RAW_FILES = {
  place: 'overpass-place.json',
  osm: 'overpass-features.json',
  buildings: 'overpass-buildings.json',
  buildingFootprints: 'overpass-building-footprints.json',
  elevation: 'ign-elevation.json',
  metadata: 'metadata.json',
} as const;

export interface RawMetadata {
  readonly retrievedAt: string;
  readonly grid: Grid;
  /**
   * Centre de la grille : le nœud `place` de la carte, ou le centroïde d'un chemin fermé
   * (`osmType: 'way'`, forêt de la Grésigne). Sans `osmType`, `osmId` est un nœud.
   */
  readonly center: {
    readonly lat: number;
    readonly lon: number;
    readonly osmId: number;
    readonly osmType?: 'way';
  };
  readonly overpass: {
    readonly endpoints: readonly string[];
    /** Requête du centre (nœud `place` ou polygone de la forêt). */
    readonly placeQuery: string;
    readonly featuresQuery: string;
    readonly buildingsQuery: string;
  };
  readonly elevation: {
    readonly endpoint: string;
    readonly resource: string;
    readonly sampling: string;
    readonly batchSize: number;
  };
  /** Empreintes des bâtiments, téléchargées à part (jalon M3). */
  readonly buildingFootprints?: {
    readonly retrievedAt: string;
    readonly query: string;
  };
}

/** Élément OpenStreetMap tel que renvoyé par Overpass avec `out geom` ou `out center`. */
export interface OsmElement {
  readonly type: 'node' | 'way' | 'relation';
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  /** Centre d'un chemin ou d'une relation (`out center`). */
  readonly center?: { readonly lat: number; readonly lon: number };
  readonly tags?: Readonly<Record<string, string>>;
  readonly geometry?: readonly { readonly lat: number; readonly lon: number }[];
  readonly members?: readonly {
    readonly type: string;
    readonly role: string;
    readonly geometry?: readonly { readonly lat: number; readonly lon: number }[];
  }[];
}

export interface OverpassResponse {
  readonly osm3s: { readonly timestamp_osm_base: string };
  readonly elements: readonly OsmElement[];
}

export interface RawData {
  readonly metadata: RawMetadata;
  readonly osm: OverpassResponse;
  readonly buildings: OverpassResponse;
  readonly elevation: { readonly responses: readonly { readonly elevations: readonly number[] }[] };
}

export async function readRawData(rawDir: string): Promise<RawData> {
  const read = async (file: string): Promise<unknown> =>
    JSON.parse(await readFile(join(rawDir, file), 'utf8'));
  const [metadata, osm, buildings, elevation] = await Promise.all([
    read(RAW_FILES.metadata),
    read(RAW_FILES.osm),
    read(RAW_FILES.buildings),
    read(RAW_FILES.elevation),
  ]);
  return { metadata, osm, buildings, elevation } as RawData;
}
