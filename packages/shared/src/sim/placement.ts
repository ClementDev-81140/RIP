/**
 * Placement secret et simultané des QG (GDD § Départ, économie et expansion par clic) : chaque
 * joueur choisit sa cellule sans voir celles des autres. Le serveur vérifie chaque proposition
 * contre les QG déjà posés, puis place lui-même les QG manquants à la fin de la phase.
 */
import { gameConfig } from '../gameConfig.ts';
import { createRng } from '../rng.ts';
import type { CellCoord } from '../types.ts';
import { hqSiteError, startTerritory } from './createGame.ts';
import { cellCoord, cellIndex, type SimMap } from './simMap.ts';

/** Sel du générateur du placement automatique, pour ne pas rejouer la suite de la partie. */
const AUTO_PLACEMENT_SALT = 0x51ed27;

/**
 * Le QG peut-il être posé en `hq`, compte tenu des QG `otherHqCells` déjà posés ? Mêmes règles
 * que `createGame`, plus un territoire de départ complet autour du QG.
 */
export function canPlaceHq(map: SimMap, hq: CellCoord, otherHqCells: readonly number[]): boolean {
  if (hqSiteError(map, hq, otherHqCells) !== null) return false;
  const placeCells = new Set(map.places.map((place) => place.cell));
  return (
    startTerritory(
      map,
      cellIndex(map, hq),
      (index) => map.neutralCost[index] === null || placeCells.has(index),
    ) !== null
  );
}

/**
 * Complète les QG manquants (`null`) avec des cellules valides tirées au sort à partir de la
 * graine de la partie. Un QG est `null` dans le résultat s'il ne reste aucune cellule valide.
 */
export function autoPlaceHqs(
  map: SimMap,
  hqCells: readonly (number | null)[],
  seed: number,
): (number | null)[] {
  const rng = createRng((seed ^ AUTO_PLACEMENT_SALT) >>> 0);
  const placed = hqCells.filter((cell): cell is number => cell !== null);
  return hqCells.map((cell) => {
    if (cell !== null) return cell;
    const valid = (index: number) => canPlaceHq(map, cellCoord(map, index), placed);
    let found: number | null = null;
    for (let i = 0; i < gameConfig.server.autoPlacementAttempts && found === null; i++) {
      const candidate = rng.nextInt(0, map.size);
      if (valid(candidate)) found = candidate;
    }
    // Balayage complet à partir d'une cellule tirée au sort, si le hasard n'a rien trouvé.
    const offset = rng.nextInt(0, map.size);
    for (let i = 0; i < map.size && found === null; i++) {
      const candidate = (offset + i) % map.size;
      if (valid(candidate)) found = candidate;
    }
    if (found !== null) placed.push(found);
    return found;
  });
}
