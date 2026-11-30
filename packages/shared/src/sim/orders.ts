/**
 * Validation et application des ordres (GDD « Expansion par clic », « Bataillons, vision et
 * ravitaillement »).
 */
import { gameConfig } from '../gameConfig.ts';
import { applyBattalionOrder } from './battalionOrders.ts';
import { applyBuildingOrder } from './buildingOrders.ts';
import { liveMap, maxPushesFor } from './buildings.ts';
import { applyDiplomacyOrder } from './diplomacy.ts';
import { isGameOver } from './victory.ts';
import { cellIndex, isInside, type SimMap } from './simMap.ts';
import type { ExpandOrder, GameState, Order, OrderError, OrderResult } from './state.ts';
import { captureCost, frontierCells, toState, toWorld } from './world.ts';

const reject = (code: OrderError['code'], message: string): OrderResult => ({
  ok: false,
  error: { code, message },
});

/**
 * Valide un ordre et renvoie le nouvel état, ou une erreur typée. Ne lève pas d'exception pour un
 * ordre invalide et ne modifie jamais l'état reçu.
 */
export function applyOrder(map: SimMap, state: GameState, order: Order): OrderResult {
  if (state.mapId !== map.id) {
    return reject('wrongMap', 'Cette partie se joue sur une autre carte.');
  }
  if (isGameOver(state)) {
    return reject('gameOver', 'La partie est terminée.');
  }
  const playerIndex = state.players.findIndex((player) => player.id === order.player);
  if (playerIndex < 0) {
    return reject('unknownPlayer', `Joueur inconnu : ${order.player}.`);
  }
  if ((state.players[playerIndex]?.eliminatedTurn ?? -1) >= 0) {
    return reject('eliminated', 'Tu es éliminé : tu regardes la partie en spectateur.');
  }
  const live = liveMap(map, state);
  switch (order.type) {
    case 'proposePact':
    case 'answerPact':
    case 'breakPact':
    case 'trade':
      return applyDiplomacyOrder(state, order, playerIndex);
    case 'expand':
      return applyExpand(live, state, order, playerIndex);
    case 'build':
    case 'buildLight':
    case 'demolish':
    case 'cancel':
      return applyBuildingOrder(map, state, order, playerIndex);
    default:
      return applyBattalionOrder(live, state, order, playerIndex);
  }
}

function applyExpand(
  map: SimMap,
  state: GameState,
  order: ExpandOrder,
  playerIndex: number,
): OrderResult {
  const player = state.players[playerIndex];
  if (!player) {
    return reject('unknownPlayer', `Joueur inconnu : ${order.player}.`);
  }
  if (!(gameConfig.expansion.commitmentShares as readonly number[]).includes(order.share)) {
    return reject(
      'invalidShare',
      `Part de réserve invalide : ${String(order.share)} (attendu : 10, 25, 50 ou 100 %).`,
    );
  }
  if (!isInside(map, order.target)) {
    return reject('targetOutsideMap', 'La cible est hors de la carte.');
  }
  const targetCell = cellIndex(map, order.target);
  if (state.owner[targetCell] === playerIndex + 1) {
    return reject('targetOwned', 'La cible est déjà dans ton territoire.');
  }
  const maxPushes = maxPushesFor(state.buildings, playerIndex);
  if (player.pushes.length >= maxPushes) {
    return reject('tooManyPushes', `Déjà ${String(maxPushes)} poussées en cours.`);
  }
  const troops = player.reserve * order.share;
  if (troops <= 0) {
    return reject('noTroops', 'Aucune troupe en réserve à engager.');
  }
  const world = toWorld(map, state);
  const canGrow = [...frontierCells(world, playerIndex)].some(
    (cell) => captureCost(world, cell, playerIndex) !== null,
  );
  if (!canGrow) {
    return reject('noFrontier', 'Aucune cellule capturable au bord de ton territoire.');
  }

  const worker = world.players[playerIndex];
  if (worker) {
    worker.reserve -= troops;
    worker.pushes.push({ id: state.nextPushId, targetCell, troops });
  }
  return { ok: true, state: toState(world, state, { nextPushId: state.nextPushId + 1 }) };
}
