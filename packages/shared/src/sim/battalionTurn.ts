/**
 * Étapes d'un tour propres aux bataillons (GDD « Résolution d'un tour », « Capture par les
 * bataillons », « Ravitaillement et renforts ») : déplacement en micro-ticks, capture, entretien
 * et désorganisation.
 */
import { gameConfig } from '../gameConfig.ts';
import { upkeep } from './battalions.ts';
import { areHostile, type CombatTurn } from './combat.ts';
import { stepTurns } from './pathfinding.ts';
import { cellDistance } from './simMap.ts';
import type { BattalionTrack } from './state.ts';
import { transferCell, type World } from './world.ts';

const EPSILON = 1e-9;

export { areHostile };

/**
 * Fait avancer les bataillons pendant les `microTicksPerTurn` pas du tour : à chaque pas, chacun
 * dispose de 1/60 de tour et avance sur son itinéraire à la vitesse du terrain où il entre. Les
 * bataillons bougent en même temps ; après chaque pas, `combat.observe` relève les contacts.
 * Un bataillon au contact s'arrête, sauf s'il se replie (posture « retraite » ou déroute) et
 * n'est pas encerclé ; un bataillon qui tient ne bouge pas (GDD § Postures). À l'arrivée, il
 * prend sa posture d'arrivée. Renvoie la cellule de chaque bataillon à chaque pas et l'ensemble
 * de ceux qui ont bougé.
 */
export function moveBattalions(
  world: World,
  combat: CombatTurn,
): { tracks: BattalionTrack[]; moved: Set<number> } {
  const ticks = gameConfig.clock.microTicksPerTurn;
  const tickTurns = 1 / ticks;
  const moved = new Set<number>();
  const tracks = world.battalions.map((battalion) => ({
    id: battalion.id,
    owner: battalion.owner,
    cells: [battalion.cell],
  }));
  // Avancement dans l'itinéraire, sans décaler le tableau à chaque pas.
  const heads = world.battalions.map(() => 0);
  combat.observe(0);
  for (let tick = 1; tick <= ticks; tick++) {
    world.battalions.forEach((battalion, b) => {
      const leaving = battalion.routed || battalion.posture === 'retreat';
      const blocked =
        battalion.posture === 'hold' ||
        (combat.engaged.has(battalion.id) && (!leaving || combat.encircled(b)));
      if (blocked) {
        tracks[b]?.cells.push(battalion.cell);
        return;
      }
      let remaining = tickTurns;
      let head = heads[b] ?? 0;
      while (remaining > EPSILON && head < battalion.path.length) {
        const next = battalion.path[head] ?? battalion.cell;
        const step = stepTurns(world.map, battalion.cell, next, battalion.men);
        if (step === null) {
          // Itinéraire devenu impossible (composition changée) : le bataillon s'arrête.
          battalion.path = battalion.path.slice(0, head);
          break;
        }
        const need = step * (1 - battalion.progress);
        if (need <= remaining + EPSILON) {
          remaining -= need;
          battalion.cell = next;
          battalion.progress = 0;
          head++;
          moved.add(battalion.id);
        } else {
          battalion.progress += remaining / step;
          remaining = 0;
          moved.add(battalion.id);
        }
      }
      heads[b] = head;
      if (head > 0 && head >= battalion.path.length && battalion.arrivalPosture !== null) {
        battalion.posture = battalion.arrivalPosture;
        battalion.arrivalPosture = null;
      }
      tracks[b]?.cells.push(battalion.cell);
    });
    combat.observe(tick);
  }
  world.battalions.forEach((battalion, b) => {
    battalion.path = battalion.path.slice(heads[b] ?? 0);
    if (battalion.path.length === 0) battalion.progress = 0;
  });
  return { tracks, moved };
}

/**
 * Capture par les bataillons (GDD § Capture par les bataillons, DÉFAUT Q56) : un bataillon resté
 * immobile tout le tour sur une cellule ennemie la tient ; après `holdTurns` tours tenus, les
 * cellules ennemies à au plus `radiusCells` passent à son joueur, s'il n'y a aucun bataillon
 * adverse dans ce rayon. Les lieux (garnisons) ne se prennent que par un siège (jalon combat).
 * Les cellules prises ne sont reliées à rien : la règle du territoire coupé les rend neutres
 * après 5 tours, sauf si l'expansion les relie.
 */
export function captureByBattalions(world: World, moved: ReadonlySet<number>): void {
  const { holdTurns, radiusCells } = gameConfig.supply.battalionCapture;
  const { map } = world;
  for (const battalion of world.battalions) {
    const cellOwner = (world.owner[battalion.cell] ?? 0) - 1;
    const onEnemyCell = cellOwner >= 0 && areHostile(battalion.owner, cellOwner);
    if (moved.has(battalion.id) || !onEnemyCell) {
      battalion.holdTurns = 0;
      continue;
    }
    battalion.holdTurns++;
    if (battalion.holdTurns < holdTurns) continue;
    const contested = world.battalions.some(
      (other) =>
        areHostile(battalion.owner, other.owner) &&
        cellDistance(map, battalion.cell, other.cell) <= radiusCells,
    );
    if (contested) continue;
    const radius = Math.ceil(radiusCells);
    const bx = battalion.cell % map.width;
    const by = Math.floor(battalion.cell / map.width);
    for (let y = Math.max(0, by - radius); y <= Math.min(map.height - 1, by + radius); y++) {
      for (let x = Math.max(0, bx - radius); x <= Math.min(map.width - 1, bx + radius); x++) {
        const cell = y * map.width + x;
        const owner = (world.owner[cell] ?? 0) - 1;
        if (
          owner >= 0 &&
          areHostile(battalion.owner, owner) &&
          !world.placeAt.has(cell) &&
          Math.hypot(x - bx, y - by) <= radiusCells
        ) {
          transferCell(world, cell, battalion.owner);
        }
      }
    }
    battalion.holdTurns = 0;
  }
}

/**
 * Distance en pas (8 voisines) de chaque cellule à la plus proche cellule du territoire relié du
 * joueur, bornée à `limit` + 1. Le territoire relié est celui dont `cutTurns` vaut 0.
 */
function supplyDistance(world: World, playerIndex: number, limit: number): Uint8Array {
  const { map } = world;
  const distance = new Uint8Array(map.size).fill(limit + 1);
  const queue: number[] = [];
  for (let cell = 0; cell < map.size; cell++) {
    if (world.owner[cell] === playerIndex + 1 && (world.cutTurns[cell] ?? 0) === 0) {
      distance[cell] = 0;
      queue.push(cell);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] ?? 0;
    const d = distance[cell] ?? 0;
    if (d >= limit) continue;
    const x = cell % map.width;
    const y = Math.floor(cell / map.width);
    for (let ny = Math.max(0, y - 1); ny <= Math.min(map.height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(map.width - 1, x + 1); nx++) {
        const next = ny * map.width + nx;
        if ((distance[next] ?? 0) > d + 1) {
          distance[next] = d + 1;
          queue.push(next);
        }
      }
    }
  }
  return distance;
}

/**
 * Entretien et ravitaillement (GDD § Argent, § Ravitaillement et renforts, DÉFAUT Q25) : chaque
 * joueur paie l'entretien de tous ses bataillons. S'il ne peut pas tout payer, son Argent tombe à
 * zéro et tous ses bataillons se désorganisent ; un bataillon trop loin de son territoire relié
 * se désorganise aussi. La désorganisation monte de 10 % par tour jusqu'à 30 % et redescend
 * d'autant par tour une fois le bataillon payé et ravitaillé.
 */
export function upkeepAndSupply(world: World): void {
  const { maxDisorganization, disorganizationPerTurn, reorganizationPerTurn, supplyRangeCells } =
    gameConfig.supply;
  for (const [playerIndex, player] of world.players.entries()) {
    const own = world.battalions.filter((battalion) => battalion.owner === playerIndex);
    if (own.length === 0) continue;
    const due = own.reduce((sum, battalion) => sum + upkeep(battalion.men), 0);
    const paid = player.money + EPSILON >= due;
    player.money = paid ? Math.max(0, player.money - due) : 0;
    const distance = supplyDistance(world, playerIndex, supplyRangeCells);
    for (const battalion of own) {
      const supplied = (distance[battalion.cell] ?? 0) <= supplyRangeCells;
      battalion.disorganization =
        paid && supplied
          ? Math.max(0, battalion.disorganization - reorganizationPerTurn)
          : Math.min(maxDisorganization, battalion.disorganization + disorganizationPerTurn);
    }
  }
}
