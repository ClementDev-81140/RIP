/** Point d'entrée de mapgen : `fetch` (réseau) ou `generate` (hors ligne). */
import { fileURLToPath } from 'node:url';
import { fetchRawData } from './fetch.ts';
import { generateMapFile } from './generate.ts';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
export const RAW_DIR = `${packageDir}data/raw`;
export const MAP_FILE = `${packageDir}maps/vaour.json`;

const usage = `RIP : générateur de cartes

Usage :
  pnpm --filter mapgen fetch-data télécharge les données brutes dans data/raw/ (réseau)
  pnpm --filter mapgen generate   produit maps/vaour.json à partir de data/raw/ (sans réseau)`;

const command = process.argv[2];
if (command === 'fetch') {
  await fetchRawData(RAW_DIR);
} else if (command === 'generate') {
  await generateMapFile(RAW_DIR, MAP_FILE);
} else {
  console.log(usage);
}
