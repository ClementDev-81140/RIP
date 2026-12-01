/** Point d'entrée de mapgen : `fetch` et `fetch-footprints` (réseau), `generate` (hors ligne). */
import { fetchRawData } from './fetch.ts';
import { fetchBuildingFootprints } from './fetchFootprints.ts';
import { readFile } from 'node:fs/promises';
import { prepareMap, type GameMap } from '@rip/shared';
import { generateMapFile } from './generate.ts';
import {
  MAP_DEFINITIONS,
  MAP_IDS,
  buildingsFileOf,
  isMapId,
  mapFileOf,
  rawDirOf,
  type MapId,
} from './maps.ts';
import { compartments, hqCapacity, shares } from './report.ts';
import { computeMapStats } from './stats.ts';

const usage = `RIP : générateur de cartes (${MAP_IDS.join(', ')})

Usage :
  pnpm --filter mapgen fetch-data <carte>       télécharge les données brutes dans data/raw/<carte>/ (réseau)
  pnpm --filter mapgen fetch-footprints <carte> télécharge seulement les empreintes des bâtiments (réseau)
  pnpm --filter mapgen generate [carte]         produit maps/<carte>.json et maps/<carte>-buildings.json
                                                à partir de data/raw/<carte>/ (sans réseau ; toutes les cartes par défaut)
  pnpm --filter mapgen report [carte]           mesures du rapport : parts, compartiments, capacité en QG (DÉFAUT Q90)`;

/** Essais de placement pour la capacité en QG (DÉFAUT Q90). */
const CAPACITY_RUNS = 2000;

async function report(id: MapId): Promise<void> {
  const map = JSON.parse(await readFile(mapFileOf(id), 'utf8')) as GameMap;
  const sim = prepareMap(map);
  const stats = computeMapStats(map);
  const part = shares(map);
  const zones = compartments(sim);
  const capacity = hqCapacity(sim, CAPACITY_RUNS);
  const percent = (value: number) => `${(value * 100).toFixed(1)} %`;
  const big = zones.sizes.filter((size) => size >= 60);
  console.log(
    [
      `— ${map.meta.name} (${String(map.width)} × ${String(map.height)} cellules de ${String(map.cellSizeMeters)} m) —`,
      `Forêt ${percent(part.forest)}, eau ${percent(part.water)}, routes et ponts ${percent(part.road)}`,
      `Altitude ${String(stats.altitudeMin)} à ${String(stats.altitudeMax)} m`,
      `Lieux ${String(map.places.length)} (${Object.entries(stats.placesByType)
        .filter(([, n]) => n > 0)
        .map(([t, n]) => `${t} ${String(n)}`)
        .join(', ')}), ponts ${String(stats.bridges)}`,
      `Lieu clé : ${map.places.find((p) => p.type === 'vaour')?.name ?? '?'}`,
      `Zones franchissables : ${String(zones.sizes.length)} (dont ${String(big.length)} d’au moins 60 cellules : ${big.join(', ')}) ; la plus grande : ${percent((zones.sizes[0] ?? 0) / zones.passableCells)} des cellules franchissables`,
      `Cellules où poser un QG : ${String(capacity.validCells)}`,
      `QG posés au hasard un à un (${String(capacity.runs)} essais) : de ${String(capacity.min)} à ${String(capacity.max)} ; répartition ${Object.entries(
        capacity.histogram,
      )
        .map(([n, runs]) => `${n} QG : ${String(runs)}`)
        .join(', ')}`,
    ].join('\n'),
  );
}

const [command, argument] = process.argv.slice(2);

function mapArgument(required: boolean): MapId[] | null {
  if (argument === undefined) {
    return required ? null : [...MAP_IDS];
  }
  return isMapId(argument) ? [argument] : null;
}

const targets = mapArgument(command !== 'generate' && command !== 'report');
if (
  targets === null ||
  !['fetch', 'fetch-footprints', 'generate', 'report'].includes(command ?? '')
) {
  if (argument !== undefined && !isMapId(argument)) {
    console.error(`Carte inconnue : ${argument}.`);
  }
  console.log(usage);
  process.exitCode = argument === undefined && command === undefined ? 0 : 1;
} else {
  for (const id of targets) {
    const definition = MAP_DEFINITIONS[id];
    if (command === 'fetch') {
      await fetchRawData(rawDirOf(id), definition);
      await fetchBuildingFootprints(rawDirOf(id));
    } else if (command === 'fetch-footprints') {
      await fetchBuildingFootprints(rawDirOf(id));
    } else if (command === 'report') {
      await report(id);
    } else {
      console.log(`— ${definition.name} —`);
      await generateMapFile(rawDirOf(id), definition, mapFileOf(id), buildingsFileOf(id));
    }
  }
}
