/** Point d'entrée de mapgen : `fetch` (réseau) ou `generate` (hors ligne). */
import { fileURLToPath } from 'node:url';
import { fetchRawData } from './fetch.ts';
import { fetchBuildingFootprints } from './fetchFootprints.ts';
import { generateMapFile } from './generate.ts';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
export const RAW_DIR = `${packageDir}data/raw`;
export const MAP_FILE = `${packageDir}maps/vaour.json`;
export const BUILDINGS_FILE = `${packageDir}maps/vaour-buildings.json`;

const usage = `RIP : générateur de cartes

Usage :
  pnpm --filter mapgen fetch-data       télécharge les données brutes dans data/raw/ (réseau)
  pnpm --filter mapgen fetch-footprints télécharge seulement les empreintes des bâtiments (réseau)
  pnpm --filter mapgen generate         produit maps/vaour.json et maps/vaour-buildings.json à partir de data/raw/ (sans réseau)`;

const command = process.argv[2];
if (command === 'fetch') {
  await fetchRawData(RAW_DIR);
  await fetchBuildingFootprints(RAW_DIR);
} else if (command === 'fetch-footprints') {
  await fetchBuildingFootprints(RAW_DIR);
} else if (command === 'generate') {
  await generateMapFile(RAW_DIR, MAP_FILE, BUILDINGS_FILE);
} else {
  console.log(usage);
}
