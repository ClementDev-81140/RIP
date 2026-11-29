/**
 * Résolution d'un tour (GDD « Résolution d'un tour », « Troupes », « Argent », « Expansion par
 * clic », « Territoire coupé »).
 *
 * Ordre des étapes (DÉFAUT Q40, complété par Q56) : ordres, déplacement des bataillons en
 * 60 micro-ticks, poussées, capture par les bataillons, territoire coupé, production, entretien et
 * ravitaillement des bataillons, garnisons.
 */
import { gameConfig } from '../gameConfig.ts';
import type { PlaceType } from '../types.ts';
import { captureByBattalions, moveBattalions, upkeepAndSupply } from './battalionTurn.ts';
import { areHostile, captureSieges, finishCombat, startCombat } from './combat.ts';
import { applyOrder } from './orders.ts';
import { cellDistance, forEachNeighbor, type SimMap } from './simMap.ts';
import type { GameState, Order, RejectedOrder, TurnResult } from './state.ts';
import { reserveCapFor } from './territory.ts';
import {
  captureCost,
  frontierCells,
  ownedNeighbors,
  toState,
  toWorld,
  transferCell,
  type World,
  type WorkPush,
} from './world.ts';

const EPSILON = 1e-9;

interface ActivePush {
  readonly playerIndex: number;
  readonly push: WorkPush;
  readonly candidates: Set<number>;
  done: boolean;
}

/** Capture une cellule pour la poussée ; renvoie `false` si aucune cellule abordable ne reste. */
function captureOne(world: World, active: ActivePush): boolean {
  const { playerIndex, push, candidates } = active;
  const weight = gameConfig.expansion.pushNeighbourWeight;
  let best = -1;
  let bestKey = Infinity;
  let bestCost = 0;
  for (const cell of candidates) {
    if (world.owner[cell] === playerIndex + 1 || ownedNeighbors(world, cell, playerIndex) === 0) {
      candidates.delete(cell);
      continue;
    }
    const cost = captureCost(world, cell, playerIndex);
    if (cost === null) {
      candidates.delete(cell);
      continue;
    }
    if (cost > push.troops + EPSILON) {
      continue;
    }
    const key =
      cellDistance(world.map, cell, push.targetCell) -
      weight * ownedNeighbors(world, cell, playerIndex);
    if (key < bestKey || (key === bestKey && cell < best)) {
      best = cell;
      bestKey = key;
      bestCost = cost;
    }
  }
  if (best < 0) {
    return false;
  }
  push.troops = Math.max(0, push.troops - bestCost);
  transferCell(world, best, playerIndex);
  candidates.delete(best);
  forEachNeighbor(world.map, best, (n) => {
    if (world.owner[n] !== playerIndex + 1) candidates.add(n);
  });
  return true;
}

/**
 * Fait avancer toutes les poussées : chacune capture au plus `maxCellsPerPushPerTurn` cellules,
 * une cellule à la fois et à tour de rôle entre poussées (l'ordre des joueurs tourne à chaque tour).
 * Une poussée s'arrête quand sa cible est prise ou qu'elle ne peut plus rien payer ; ses troupes
 * restantes reviennent alors à la réserve (DÉFAUT Q40).
 */
function advancePushes(world: World, turn: number): void {
  const count = world.players.length;
  const actives: ActivePush[] = [];
  for (let k = 0; k < count; k++) {
    const playerIndex = (turn + k) % count;
    const player = world.players[playerIndex];
    if (!player || player.pushes.length === 0) continue;
    const frontier = frontierCells(world, playerIndex);
    for (const push of player.pushes) {
      actives.push({ playerIndex, push, candidates: new Set(frontier), done: false });
    }
  }
  for (let step = 0; step < gameConfig.expansion.maxCellsPerPushPerTurn; step++) {
    for (const active of actives) {
      if (active.done) continue;
      const reachedTarget = world.owner[active.push.targetCell] === active.playerIndex + 1;
      if (reachedTarget || !captureOne(world, active)) {
        active.done = true;
      }
    }
  }
  for (const active of actives) {
    if (world.owner[active.push.targetCell] === active.playerIndex + 1) {
      active.done = true;
    }
  }
  for (const active of actives) {
    if (active.done || active.push.troops <= EPSILON) {
      const player = world.players[active.playerIndex];
      if (player) {
        player.reserve += active.push.troops;
        player.pushes = player.pushes.filter((push) => push.id !== active.push.id);
      }
    }
  }
}

/** Joueur propriétaire d'un lieu (indice), ou -1 s'il est neutre. */
const placeOwner = (world: World, cell: number): number => (world.owner[cell] ?? 0) - 1;

/**
 * Territoire coupé (DÉFAUT Q23 et Q24) : une cellule non reliée par du territoire contigu à un lieu
 * de rattachement du joueur compte un tour de coupure de plus, et redevient neutre au-delà de
 * `cutOffTurnsToNeutral` tours. Une cellule reliée repart à zéro.
 */
function updateCutOff(world: World): void {
  const { map } = world;
  const attachment = gameConfig.supply.attachmentPlaceTypes as readonly PlaceType[];
  const connected = new Uint8Array(map.size);
  const queue: number[] = [];
  for (const place of world.places) {
    if (attachment.includes(place.type) && placeOwner(world, place.cell) >= 0) {
      connected[place.cell] = 1;
      queue.push(place.cell);
    }
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] ?? 0;
    const owner = world.owner[cell];
    forEachNeighbor(map, cell, (n) => {
      if (connected[n] === 0 && world.owner[n] === owner) {
        connected[n] = 1;
        queue.push(n);
      }
    });
  }
  for (let cell = 0; cell < map.size; cell++) {
    const owner = world.owner[cell] ?? 0;
    if (owner === 0 || connected[cell] === 1) {
      world.cutTurns[cell] = 0;
      continue;
    }
    const turns = (world.cutTurns[cell] ?? 0) + 1;
    if (turns > gameConfig.supply.cutOffTurnsToNeutral) {
      world.owner[cell] = 0;
      world.cutTurns[cell] = 0;
      world.cellCount[owner - 1] = (world.cellCount[owner - 1] ?? 0) - 1;
    } else {
      world.cutTurns[cell] = turns;
    }
  }
}

/** Part de la production qu'une cellule garde (1, ou moins si elle est coupée ; DÉFAUT Q43). */
const cellFactor = (world: World, cell: number): number =>
  1 - gameConfig.supply.cutOffProductionLossPerTurn * (world.cutTurns[cell] ?? 0);

/**
 * Revenu des routes qui relient deux lieux du joueur (GDD § Argent, DÉFAUT Q42) : chaque groupe
 * de cellules de route contiguës du joueur rapporte s'il touche au moins deux de ses lieux.
 */
function connectingRoadIncome(world: World, playerIndex: number): number {
  const { map } = world;
  const reach = gameConfig.money.connectingRoadPlaceReachCells;
  const counted = gameConfig.troops.reserveCap.countedPlaceTypes as readonly PlaceType[];
  const ownPlaceCells = world.places
    .filter(
      (place) => counted.includes(place.type) && placeOwner(world, place.cell) === playerIndex,
    )
    .map((place) => place.cell);
  if (ownPlaceCells.length < 2) {
    return 0;
  }
  const isOwnRoad = (cell: number) =>
    map.isRoad[cell] === 1 && world.owner[cell] === playerIndex + 1;
  const seen = new Uint8Array(map.size);
  let income = 0;
  for (let start = 0; start < map.size; start++) {
    if (seen[start] === 1 || !isOwnRoad(start)) continue;
    const component: number[] = [start];
    seen[start] = 1;
    for (let head = 0; head < component.length; head++) {
      forEachNeighbor(map, component[head] ?? 0, (n) => {
        if (seen[n] === 0 && isOwnRoad(n)) {
          seen[n] = 1;
          component.push(n);
        }
      });
    }
    const touched = ownPlaceCells.filter((placeCell) =>
      component.some((cell) => {
        const dx = Math.abs((cell % map.width) - (placeCell % map.width));
        const dy = Math.abs(Math.floor(cell / map.width) - Math.floor(placeCell / map.width));
        return dx <= reach && dy <= reach;
      }),
    );
    if (touched.length >= 2) {
      for (const cell of component) {
        income += gameConfig.money.connectingRoadIncomePerCell * cellFactor(world, cell);
      }
    }
  }
  return income;
}

/** Production de troupes et d'Argent du tour (GDD § Troupes, § Argent). */
function produce(world: World): void {
  const { map } = world;
  const { troops, money } = gameConfig;
  const counted = troops.reserveCap.countedPlaceTypes as readonly PlaceType[];
  for (const [playerIndex, player] of world.players.entries()) {
    let cells = 0;
    let weightedCells = 0;
    let localityIncome = 0;
    for (let cell = 0; cell < map.size; cell++) {
      if (world.owner[cell] !== playerIndex + 1) continue;
      cells++;
      const factor = cellFactor(world, cell);
      weightedCells += factor;
      if (map.isLocality[cell] === 1) localityIncome += money.farmOrLocalityIncome * factor;
    }
    let placeTroops = 0;
    let placeMoney = 0;
    let placeCount = 0;
    for (const place of world.places) {
      if (placeOwner(world, place.cell) !== playerIndex) continue;
      const factor = cellFactor(world, place.cell);
      placeTroops += troops.placeProductionBonus[place.type] * factor;
      placeMoney += money.placeIncome[place.type] * factor;
      if (counted.includes(place.type)) placeCount++;
    }
    const cap = reserveCapFor(cells, placeCount);
    const slowdown = Math.max(0, 1 - player.reserve / cap);
    player.reserve += (troops.productionPerCell * weightedCells + placeTroops) * slowdown;
    player.money += placeMoney + localityIncome + connectingRoadIncome(world, playerIndex);
  }
}

/** Reconstitution des garnisons des lieux tenus et reliés (GDD § Troupes, DÉFAUT Q17). */
function regenerateGarrisons(world: World): void {
  for (const place of world.places) {
    const owner = placeOwner(world, place.cell);
    if (owner < 0 || (world.cutTurns[place.cell] ?? 0) > 0) continue;
    // Assiégé : un bataillon ennemi sur le lieu empêche la garnison de se reconstituer (DÉFAUT Q62).
    if (world.battalions.some((b) => b.cell === place.cell && areHostile(b.owner, owner))) continue;
    const max = gameConfig.troops.garrison[place.type];
    place.garrison = Math.min(max, place.garrison + gameConfig.troops.garrisonRegenPerTurn * max);
  }
}

/**
 * Résout un tour : applique les ordres dans l'ordre reçu (les ordres invalides sont refusés et
 * listés), puis déroule les étapes ci-dessus. Renvoie aussi le trajet des bataillons pendant le tour. Ne modifie jamais l'état reçu. Lève une erreur seulement
 * si la carte n'est pas celle de la partie (erreur de programmation, pas d'ordre de joueur).
 */
export function advanceTurn(map: SimMap, state: GameState, orders: readonly Order[]): TurnResult {
  const rejected: RejectedOrder[] = [];
  let current = state;
  for (const order of orders) {
    const result = applyOrder(map, current, order);
    if (result.ok) {
      current = result.state;
    } else {
      rejected.push({ order, error: result.error });
    }
  }
  if (current.turn >= gameConfig.clock.turnsPerGame) {
    return { state: current, rejected, tracks: [], combats: [] };
  }
  const world = toWorld(map, current);
  const combat = startCombat(world);
  const { tracks, moved } = moveBattalions(world, combat);
  const { reports, rngState } = finishCombat(world, combat, moved, {
    randomness: current.options.combatRandomness,
    rngState: current.rngState,
  });
  captureSieges(
    world,
    moved,
    (cell, playerIndex) => {
      transferCell(world, cell, playerIndex);
    },
    reports,
  );
  advancePushes(world, current.turn);
  captureByBattalions(world, moved);
  updateCutOff(world);
  produce(world);
  upkeepAndSupply(world);
  regenerateGarrisons(world);
  return {
    state: toState(world, current, { turn: current.turn + 1, rngState }),
    rejected,
    tracks,
    combats: reports,
  };
}
