import { readFileSync } from 'node:fs';
import { prepareMap, type GameMap, type SimMap } from '@rip/shared';

/** Carte de Vaour générée par `mapgen` (même chemin depuis `src/` et depuis `dist/`). */
const VAOUR_MAP = new URL('../../mapgen/maps/vaour.json', import.meta.url);

export function loadMap(file: URL = VAOUR_MAP): SimMap {
  return prepareMap(JSON.parse(readFileSync(file, 'utf8')) as GameMap);
}
