/**
 * Génère l'aperçu PNG d'une carte : `docs/refs/map-preview.png` pour Vaour (par défaut),
 * `docs/refs/map-preview-<carte>.png` pour les autres (`preview:png saint-antonin`).
 *
 * Avec `--miniature` (jalon M10-bis) : la vignette de l'écran de création, un pixel par cellule,
 * dans `src/assets/maps/<carte>.png` (`preview:png gresigne --miniature`).
 */
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { GameMap } from '@rip/shared';
import { renderMap } from '../src/map/renderMap.ts';
import { encodePng } from './png.ts';

/** Largeur visée de l'aperçu, en pixels : 5 pixels par cellule sur Vaour (140 cellules). */
const TARGET_WIDTH = 700;

const args = process.argv.slice(2);
const miniature = args.includes('--miniature');
const id = args.find((arg) => !arg.startsWith('--')) ?? 'vaour';
if (!/^[a-z-]+$/.test(id)) {
  throw new Error(`Identifiant de carte invalide : ${id}.`);
}
const mapFile = fileURLToPath(new URL(`../../mapgen/maps/${id}.json`, import.meta.url));
const name = id === 'vaour' ? 'map-preview.png' : `map-preview-${id}.png`;
const output = fileURLToPath(
  miniature
    ? new URL(`../src/assets/maps/${id}.png`, import.meta.url)
    : new URL(`../../../docs/refs/${name}`, import.meta.url),
);

const map = JSON.parse(await readFile(mapFile, 'utf8')) as GameMap;
const scale = miniature ? 1 : Math.max(1, Math.round(TARGET_WIDTH / map.width));
const image = renderMap(map, scale, true);
await writeFile(output, encodePng(image.width, image.height, image.data));
console.log(`Aperçu écrit dans ${output} (${String(image.width)} × ${String(image.height)} px).`);
