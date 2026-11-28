/** Génère l'aperçu PNG de la carte dans docs/refs/map-preview.png. */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { GameMap } from '@rip/shared';
import { renderMap } from '../src/map/renderMap.ts';
import { encodePng } from './png.ts';

/** Pixels par cellule dans l'aperçu. */
const SCALE = 5;

const mapFile = fileURLToPath(new URL('../../mapgen/maps/vaour.json', import.meta.url));
const output = fileURLToPath(new URL('../../../docs/refs/map-preview.png', import.meta.url));

const map = JSON.parse(await readFile(mapFile, 'utf8')) as GameMap;
const image = renderMap(map, SCALE, true);
await writeFile(output, encodePng(image.width, image.height, image.data));
console.log(`Aperçu écrit dans ${output} (${String(image.width)} × ${String(image.height)} px).`);
