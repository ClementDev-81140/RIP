/**
 * Cartes de simulation V2 (GDD v2 « Carte et damier »). Chaque carte JSON est découpée en damier de
 * zones par `prepareZoneMap` ; chaque salon joue sa propre `SimZoneMap`.
 */
import { readFileSync } from 'node:fs';
import {
  MAP_IDS,
  prepareZoneMap,
  type GameMap,
  type MapId,
  type SimZoneMap,
} from '@rip/shared';

/** Cartes de simulation V2 par identifiant : chaque salon joue la sienne. */
export type MapRegistryV2 = Readonly<Record<MapId, SimZoneMap>>;

/** Fichier d'une carte générée par `mapgen` (même chemin depuis `src/` et depuis `dist/`). */
const mapFile = (id: MapId): URL => new URL(`../../mapgen/maps/${id}.json`, import.meta.url);

/** Une carte V2, préparée pour la simulation (damier de zones). Vaour par défaut. */
export function loadMapV2(id: MapId = 'vaour'): SimZoneMap {
  const map = JSON.parse(readFileSync(mapFile(id), 'utf8')) as GameMap;
  return prepareZoneMap(map);
}

/** Toutes les cartes jouables V2, chargées et vérifiées une fois au démarrage. */
export function loadMapsV2(): MapRegistryV2 {
  return Object.fromEntries(MAP_IDS.map((id) => [id, loadMapV2(id)])) as Record<
    MapId,
    SimZoneMap
  >;
}
