/** Fichiers bruts de `data/raw/` et leur lecture (sans réseau). */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Grid } from './projection.ts';

export const RAW_FILES = {
  place: 'overpass-place.json',
  osm: 'overpass-features.json',
  elevation: 'ign-elevation.json',
  metadata: 'metadata.json',
} as const;

export interface RawMetadata {
  readonly retrievedAt: string;
  readonly grid: Grid;
  readonly center: { readonly lat: number; readonly lon: number; readonly osmId: number };
  readonly overpass: {
    readonly endpoints: readonly string[];
    readonly placeQuery: string;
    readonly featuresQuery: string;
  };
  readonly elevation: {
    readonly endpoint: string;
    readonly resource: string;
    readonly sampling: string;
    readonly batchSize: number;
  };
}

/** Élément OpenStreetMap tel que renvoyé par Overpass avec `out geom`. */
export interface OsmElement {
  readonly type: 'node' | 'way' | 'relation';
  readonly id: number;
  readonly lat?: number;
  readonly lon?: number;
  readonly tags?: Readonly<Record<string, string>>;
  readonly geometry?: readonly { readonly lat: number; readonly lon: number }[];
  readonly members?: readonly {
    readonly type: string;
    readonly role: string;
    readonly geometry?: readonly { readonly lat: number; readonly lon: number }[];
  }[];
}

export interface RawData {
  readonly metadata: RawMetadata;
  readonly osm: {
    readonly osm3s: { readonly timestamp_osm_base: string };
    readonly elements: readonly OsmElement[];
  };
  readonly elevation: { readonly responses: readonly { readonly elevations: readonly number[] }[] };
}

export async function readRawData(rawDir: string): Promise<RawData> {
  const read = async (file: string): Promise<unknown> =>
    JSON.parse(await readFile(join(rawDir, file), 'utf8'));
  const [metadata, osm, elevation] = await Promise.all([
    read(RAW_FILES.metadata),
    read(RAW_FILES.osm),
    read(RAW_FILES.elevation),
  ]);
  return { metadata, osm, elevation } as RawData;
}
