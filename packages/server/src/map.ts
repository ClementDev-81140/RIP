import { readFileSync } from 'node:fs';
import { MAP_IDS, prepareMap, type GameMap, type MapId, type SimMap } from '@rip/shared';

/** Cartes de simulation par identifiant : chaque salon joue la sienne (jalon M10-bis). */
export type MapRegistry = Readonly<Record<MapId, SimMap>>;

/** Fichier d'une carte générée par `mapgen` (même chemin depuis `src/` et depuis `dist/`). */
const mapFile = (id: MapId): URL => new URL(`../../mapgen/maps/${id}.json`, import.meta.url);

/** Une carte, préparée pour la simulation (Vaour par défaut). */
export function loadMap(id: MapId = 'vaour'): SimMap {
  return prepareMap(JSON.parse(readFileSync(mapFile(id), 'utf8')) as GameMap);
}

/** Toutes les cartes jouables, chargées et vérifiées une fois au démarrage. */
export function loadMaps(): MapRegistry {
  return Object.fromEntries(MAP_IDS.map((id) => [id, loadMap(id)])) as Record<MapId, SimMap>;
}
