/**
 * Configuration de chaque carte (jalon M10-bis) : nom, requête Overpass qui fixe le centre,
 * choix du lieu clé, dossiers des données brutes et des fichiers produits. La taille de la grille
 * vient de `gameConfig.maps` (DÉFAUT Q88).
 *
 * - Vaour et Saint-Antonin-Noble-Val sont centrées sur leur nœud `place`, qui est aussi le lieu clé.
 * - La forêt de la Grésigne est centrée sur le centroïde du polygone OpenStreetMap de la forêt
 *   domaniale ; le lieu clé est le lieu nommé le plus proche de ce centroïde (DÉFAUT Q89).
 */
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import type { Grid } from './projection.ts';

export type MapId = keyof typeof gameConfig.maps;

/** Ordre des cartes : Vaour d'abord (carte du GDD). */
export const MAP_IDS = ['vaour', 'saint-antonin', 'gresigne'] as const satisfies readonly MapId[];

export interface MapDefinition {
  readonly id: MapId;
  /** Nom de la carte (`meta.name`). */
  readonly name: string;
  /**
   * Requête Overpass du centre :
   * - `placeNode` : renvoie exactement un nœud `place`, centre de la carte et lieu clé ;
   * - `centroid` : renvoie exactement un chemin fermé (`out geom`), dont le centroïde est le centre.
   */
  readonly center:
    | { readonly kind: 'placeNode'; readonly query: string }
    | { readonly kind: 'centroid'; readonly query: string };
  /** Lieu clé (type `vaour` dans le fichier) : le nœud du centre, ou le lieu nommé le plus proche. */
  readonly keyPlace: 'center' | 'nearestNamedPlace';
  /** Description de la projection (`meta.projection`). */
  readonly projection: string;
}

export const MAP_DEFINITIONS: Readonly<Record<MapId, MapDefinition>> = {
  vaour: {
    id: 'vaour',
    name: 'Vaour',
    center: {
      kind: 'placeNode',
      query:
        '[out:json][timeout:60];area["ISO3166-2"="FR-81"]->.tarn;node["place"]["name"="Vaour"](area.tarn);out;',
    },
    keyPlace: 'center',
    projection: 'Équirectangulaire locale centrée sur le nœud place de Vaour',
  },
  'saint-antonin': {
    id: 'saint-antonin',
    name: 'Saint-Antonin-Noble-Val',
    center: {
      kind: 'placeNode',
      query:
        '[out:json][timeout:60];area["ISO3166-2"="FR-82"]->.tarnetgaronne;node["place"]["name"="Saint-Antonin-Noble-Val"](area.tarnetgaronne);out;',
    },
    keyPlace: 'center',
    projection: 'Équirectangulaire locale centrée sur le nœud place de Saint-Antonin-Noble-Val',
  },
  gresigne: {
    id: 'gresigne',
    name: 'Forêt de la Grésigne',
    center: {
      kind: 'centroid',
      query:
        '[out:json][timeout:90];area["ISO3166-2"="FR-81"]->.tarn;way["boundary"="forest"]["name"="Forêt domaniale de la Grésigne"](area.tarn);out geom;',
    },
    keyPlace: 'nearestNamedPlace',
    projection:
      'Équirectangulaire locale centrée sur le centroïde du polygone OpenStreetMap de la forêt domaniale de la Grésigne',
  },
};

const packageDir = fileURLToPath(new URL('..', import.meta.url));

export function isMapId(value: string): value is MapId {
  return (MAP_IDS as readonly string[]).includes(value);
}

/** Dossier des données brutes d'une carte (`data/raw/<carte>/`). */
export const rawDirOf = (id: MapId): string => `${packageDir}data/raw/${id}`;
/** Fichier de la carte (`maps/<carte>.json`). */
export const mapFileOf = (id: MapId): string => `${packageDir}maps/${id}.json`;
/** Fichier de la couche des bâtiments (`maps/<carte>-buildings.json`). */
export const buildingsFileOf = (id: MapId): string => `${packageDir}maps/${id}-buildings.json`;

export function gridOf(id: MapId): Grid {
  const { widthCells, heightCells } = gameConfig.maps[id];
  return { width: widthCells, height: heightCells, cellSizeMeters: gameConfig.map.cellSizeMeters };
}
