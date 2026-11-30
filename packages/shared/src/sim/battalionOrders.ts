/**
 * Ordres de bataillon (GDD « Bataillons, vision et ravitaillement », « Postures », « Ordres du
 * joueur ») : recrutement, déplacement (avec posture à l'arrivée, condition et lieu de repli),
 * détachement, fusion, posture et repli. Chaque ordre est validé contre l'état courant ; un ordre
 * invalide donne une erreur typée, jamais une exception. Un bataillon en déroute n'obéit plus.
 */
import { gameConfig } from '../gameConfig.ts';
import { BATTALION_TYPES, POSTURES } from '../types.ts';
import { emptyComposition, recruitCost, strength } from './battalions.ts';
import { activeOf, lockedTypesFor, maxStrengthFor } from './buildings.ts';
import { relationOf } from './diplomacy.ts';
import { findPath } from './pathfinding.ts';
import { defaultWithdraw, isWithdrawCondition, ownsPlaceAt, retreatPath } from './retreat.ts';
import { cellIndex, isInside, type SimMap } from './simMap.ts';
import { trophyHqs, trophyRecruitDiscount } from './territory.ts';
import type {
  BattalionOrder,
  BattalionState,
  GameState,
  MergeOrder,
  MoveOrder,
  OrderError,
  OrderResult,
  RecruitOrder,
  SplitOrder,
  WithdrawOrder,
} from './state.ts';

const EPSILON = 1e-9;

const reject = (code: OrderError['code'], message: string): OrderResult => ({
  ok: false,
  error: { code, message },
});

const withBattalions = (
  state: GameState,
  battalions: readonly BattalionState[],
  changes: Partial<GameState> = {},
): OrderResult => ({ ok: true, state: { ...state, battalions, ...changes } });

/** Cellule où apparaît un bataillon recruté (DÉFAUT Q51) : le QG s'il est tenu, sinon le plus gros lieu tenu. */
function spawnCell(state: GameState, playerIndex: number): number | null {
  const owned = (cell: number) => state.owner[cell] === playerIndex + 1;
  const hq = state.players[playerIndex]?.hqCell;
  for (const type of gameConfig.battalions.recruitment.spawnPlaceTypes) {
    if (type === 'hq') {
      if (hq !== undefined && owned(hq)) return hq;
      continue;
    }
    const place = state.places.find((p) => p.type === type && owned(p.cell));
    if (place) return place.cell;
  }
  return null;
}

/** Champs de combat d'un bataillon neuf. */
export const freshCombatFields = () => ({
  arrivalPosture: null,
  withdraw: defaultWithdraw(),
  retreatTo: -1,
  contactTurns: 0,
  holdingTurns: 0,
  combatStartMen: 0,
  routed: false,
  pendingLoss: 0,
  demolishTarget: -1,
});

/** Composition valide : entiers positifs ou nuls pour chaque type, rien d'autre. */
const isComposition = (men: RecruitOrder['men']): boolean =>
  BATTALION_TYPES.every((type) => Number.isInteger(men[type]) && men[type] >= 0);

function recruit(
  map: SimMap,
  state: GameState,
  order: RecruitOrder,
  playerIndex: number,
): OrderResult {
  const player = state.players[playerIndex];
  if (!player) return reject('unknownPlayer', 'Joueur inconnu.');
  if (!isComposition(order.men) || strength(order.men) < 1) {
    return reject('invalidComposition', 'Composition invalide : au moins un homme, en entiers.');
  }
  const locked = lockedTypesFor(state.buildings, playerIndex);
  if (locked.some((type) => order.men[type] > 0)) {
    return reject('typeLocked', 'Le génie et l’artillerie demandent un atelier.');
  }
  const max = maxStrengthFor(state.buildings, playerIndex);
  if (strength(order.men) > max) {
    return reject('tooManyMen', `Un bataillon compte au plus ${String(max)} hommes.`);
  }
  // Camp de troupes obligatoire dès qu'on en a un ; le QG sert avant le premier (DÉFAUT Q8).
  const camps = activeOf(state.buildings, playerIndex, 'troopCamp').filter(
    (camp) => state.owner[camp.cell] === playerIndex + 1,
  );
  let cell: number | null;
  if (camps.length > 0) {
    const at = order.at;
    const wanted = at === undefined || !isInside(map, at) ? null : cellIndex(map, at);
    const camp = at === undefined ? camps[0] : camps.find((c) => c.cell === wanted);
    if (!camp) {
      return reject('invalidSpawn', 'On recrute à un de ses camps de troupes.');
    }
    cell = camp.cell;
  } else {
    if (order.at !== undefined) {
      return reject('invalidSpawn', 'Sans camp de troupes, on recrute au QG.');
    }
    cell = spawnCell(state, playerIndex);
  }
  if (cell === null) {
    return reject('noSpawnPoint', 'Aucun lieu tenu où faire apparaître le bataillon.');
  }
  const base = recruitCost(order.men);
  const discount = camps.length > 0 ? gameConfig.buildings.troopCamp.recruitCostReduction : 0;
  // QG trophées : recrues moins chères (DÉFAUT Q31).
  const trophy = trophyRecruitDiscount(trophyHqs(state, playerIndex));
  const cost = { troops: base.troops, money: base.money * (1 - discount) * (1 - trophy) };
  if (cost.troops > player.reserve + EPSILON) {
    return reject('noTroops', 'Pas assez de troupes en réserve.');
  }
  if (cost.money > player.money + EPSILON) {
    return reject('noMoney', 'Pas assez d’Argent.');
  }
  const men = emptyComposition();
  for (const type of BATTALION_TYPES) men[type] = order.men[type];
  const battalion: BattalionState = {
    id: state.nextBattalionId,
    owner: playerIndex,
    men,
    cell,
    path: [],
    progress: 0,
    posture: gameConfig.battalions.defaultPosture,
    experience: 0,
    disorganization: 0,
    holdTurns: 0,
    ...freshCombatFields(),
  };
  const players = state.players.map((p, i) =>
    i === playerIndex
      ? {
          ...p,
          reserve: Math.max(0, p.reserve - cost.troops),
          money: Math.max(0, p.money - cost.money),
        }
      : p,
  );
  return withBattalions(state, [...state.battalions, battalion], {
    players,
    nextBattalionId: state.nextBattalionId + 1,
  });
}

/** Bataillon de l'ordre, s'il existe et appartient au joueur. */
function ownBattalion(
  state: GameState,
  id: number,
  playerIndex: number,
): BattalionState | OrderError {
  const battalion = state.battalions.find((b) => b.id === id);
  if (!battalion) return { code: 'unknownBattalion', message: 'Bataillon inconnu.' };
  if (battalion.owner !== playerIndex) {
    return { code: 'notYourBattalion', message: 'Ce bataillon n’est pas le tien.' };
  }
  if (battalion.routed) {
    return { code: 'routed', message: 'Ce bataillon est en déroute : il n’obéit plus.' };
  }
  return battalion;
}

/** Lieu de repli : une de ses cellules à lieu, ou `null` pour le lieu le plus proche. */
function retreatCell(
  map: SimMap,
  state: GameState,
  retreatTo: MoveOrder['retreatTo'],
  playerIndex: number,
): number | OrderError {
  if (retreatTo === null || retreatTo === undefined) return -1;
  if (!isInside(map, retreatTo)) {
    return { code: 'invalidRetreatPlace', message: 'Le lieu de repli est hors de la carte.' };
  }
  const cell = cellIndex(map, retreatTo);
  if (!ownsPlaceAt(state, cell, playerIndex)) {
    return { code: 'invalidRetreatPlace', message: 'Le lieu de repli doit être un de tes lieux.' };
  }
  return cell;
}

const isError = (value: BattalionState | OrderError): value is OrderError => 'code' in value;

function move(map: SimMap, state: GameState, order: MoveOrder, playerIndex: number): OrderResult {
  const battalion = ownBattalion(state, order.battalion, playerIndex);
  if (isError(battalion)) return { ok: false, error: battalion };
  if (order.waypoints.length > gameConfig.battalions.movement.maxWaypoints) {
    return reject(
      'tooManyWaypoints',
      `Au plus ${String(gameConfig.battalions.movement.maxWaypoints)} points de passage.`,
    );
  }
  const stops = [...order.waypoints, order.destination];
  if (!stops.every((cell) => isInside(map, cell))) {
    return reject('targetOutsideMap', 'Une étape est hors de la carte.');
  }
  const path: number[] = [];
  let from = battalion.cell;
  for (const stop of stops) {
    const to = cellIndex(map, stop);
    const leg = findPath(map, from, to, battalion.men);
    if (leg === null) return reject('noPath', 'Aucun chemin praticable vers cette cellule.');
    path.push(...leg);
    from = to;
  }
  // Pas de passage sur le territoire d'un partenaire de PNA (GDD § Trois états, DÉFAUT Q70).
  let previous = battalion.cell;
  for (const cell of path) {
    const host = (state.owner[cell] ?? 0) - 1;
    if (
      host >= 0 &&
      host !== playerIndex &&
      state.owner[previous] !== host + 1 &&
      relationOf(state.diplomacy, playerIndex, host) === 'nonAggression'
    ) {
      return reject('noPassage', 'Pas de passage sur le territoire d’un partenaire de PNA.');
    }
    previous = cell;
  }
  if (order.arrivalPosture !== undefined && !POSTURES.includes(order.arrivalPosture)) {
    return reject('invalidPosture', 'Posture inconnue.');
  }
  if (order.withdraw !== undefined && !isWithdrawCondition(order.withdraw)) {
    return reject('invalidWithdraw', 'Condition de repli invalide.');
  }
  const retreatTo =
    order.retreatTo === undefined
      ? battalion.retreatTo
      : retreatCell(map, state, order.retreatTo, playerIndex);
  if (typeof retreatTo !== 'number') return { ok: false, error: retreatTo };
  // Un pas commencé n'est gardé que si le nouvel itinéraire passe par la même cellule.
  const progress = path[0] !== undefined && path[0] === battalion.path[0] ? battalion.progress : 0;
  // DÉFAUT Q58 : un bataillon qui tient ou se replie reprend la marche ; la charge avance.
  const posture = battalion.posture === 'charge' ? 'charge' : 'march';
  const changes = {
    path,
    progress,
    posture,
    arrivalPosture: order.arrivalPosture ?? null,
    withdraw: order.withdraw ?? battalion.withdraw,
    retreatTo,
  } as const;
  return withBattalions(
    state,
    state.battalions.map((b) => (b.id === battalion.id ? { ...b, ...changes } : b)),
  );
}

function setWithdraw(
  map: SimMap,
  state: GameState,
  order: WithdrawOrder,
  playerIndex: number,
): OrderResult {
  const battalion = ownBattalion(state, order.battalion, playerIndex);
  if (isError(battalion)) return { ok: false, error: battalion };
  if (!isWithdrawCondition(order.withdraw)) {
    return reject('invalidWithdraw', 'Condition de repli invalide.');
  }
  const retreatTo = retreatCell(map, state, order.retreatTo, playerIndex);
  if (typeof retreatTo !== 'number') return { ok: false, error: retreatTo };
  return withBattalions(
    state,
    state.battalions.map((b) =>
      b.id === battalion.id ? { ...b, withdraw: { ...order.withdraw }, retreatTo } : b,
    ),
  );
}

/**
 * Posture (GDD § Postures, DÉFAUT Q58) : « tenir » arrête le bataillon ; « retraite » le met en
 * route vers son lieu de repli (refusée s'il n'y a aucun chemin).
 */
function setPosture(
  map: SimMap,
  state: GameState,
  battalionId: number,
  posture: (typeof POSTURES)[number],
  playerIndex: number,
): OrderResult {
  const battalion = ownBattalion(state, battalionId, playerIndex);
  if (isError(battalion)) return { ok: false, error: battalion };
  if (!POSTURES.includes(posture)) return reject('invalidPosture', 'Posture inconnue.');
  let changes: Partial<BattalionState> = { posture };
  if (posture === 'hold') changes = { posture, path: [], progress: 0, arrivalPosture: null };
  if (posture === 'retreat') {
    const path = retreatPath(map, state, battalion);
    if (path === null) return reject('noPath', 'Aucun lieu ami accessible pour se replier.');
    changes = { posture, path, progress: 0, arrivalPosture: null };
  }
  return withBattalions(
    state,
    state.battalions.map((b) => (b.id === battalion.id ? { ...b, ...changes } : b)),
  );
}

function split(state: GameState, order: SplitOrder, playerIndex: number): OrderResult {
  const battalion = ownBattalion(state, order.battalion, playerIndex);
  if (isError(battalion)) return { ok: false, error: battalion };
  const types = new Set(order.types.length === 0 ? BATTALION_TYPES : order.types);
  const validTypes = order.types.every((type) => BATTALION_TYPES.includes(type));
  if (!validTypes || !(order.share > 0 && order.share <= 1)) {
    return reject('invalidComposition', 'Détachement invalide : part dans ]0, 1] et types connus.');
  }
  const detached = emptyComposition();
  const kept = emptyComposition();
  for (const type of BATTALION_TYPES) {
    const men = battalion.men[type];
    detached[type] = types.has(type) ? Math.round(men * order.share) : 0;
    kept[type] = men - detached[type];
  }
  if (strength(detached) < 1 || strength(kept) <= 0) {
    return reject('invalidComposition', 'Le détachement doit laisser des hommes des deux côtés.');
  }
  // Au combat, chaque part garde sa part de l'effectif de départ (base du repli et de la déroute).
  const startShare = (part: number) =>
    battalion.combatStartMen > 0
      ? Math.round((battalion.combatStartMen * part) / strength(battalion.men))
      : 0;
  const newBattalion: BattalionState = {
    ...battalion,
    id: state.nextBattalionId,
    men: detached,
    path: [],
    progress: 0,
    posture: gameConfig.battalions.defaultPosture,
    holdTurns: 0,
    arrivalPosture: null,
    holdingTurns: 0,
    combatStartMen: startShare(strength(detached)),
    pendingLoss: 0,
  };
  return withBattalions(
    state,
    [
      ...state.battalions.map((b) =>
        b.id === battalion.id ? { ...b, men: kept, combatStartMen: startShare(strength(kept)) } : b,
      ),
      newBattalion,
    ],
    { nextBattalionId: state.nextBattalionId + 1 },
  );
}

function merge(state: GameState, order: MergeOrder, playerIndex: number): OrderResult {
  const source = ownBattalion(state, order.battalion, playerIndex);
  if (isError(source)) return { ok: false, error: source };
  const target = ownBattalion(state, order.into, playerIndex);
  if (isError(target)) return { ok: false, error: target };
  if (source.id === target.id || source.cell !== target.cell) {
    return reject('notSameCell', 'Deux bataillons distincts sur la même cellule fusionnent.');
  }
  const sourceMen = strength(source.men);
  const targetMen = strength(target.men);
  const total = sourceMen + targetMen;
  const max = maxStrengthFor(state.buildings, playerIndex);
  if (total > max) {
    return reject('tooManyMen', `Un bataillon compte au plus ${String(max)} hommes.`);
  }
  const men = emptyComposition();
  for (const type of BATTALION_TYPES) men[type] = source.men[type] + target.men[type];
  const weighted = (a: number, b: number) => (a * sourceMen + b * targetMen) / total;
  const merged: BattalionState = {
    ...target,
    men,
    // GDD § Ravitaillement et renforts : moyenne pondérée moins 50 %.
    experience:
      weighted(source.experience, target.experience) * gameConfig.supply.mergeExperienceRetention,
    // DÉFAUT Q25 : la désorganisation se moyenne aussi.
    disorganization: weighted(source.disorganization, target.disorganization),
    holdTurns: Math.min(source.holdTurns, target.holdTurns),
    contactTurns: Math.max(source.contactTurns, target.contactTurns),
    holdingTurns: Math.min(source.holdingTurns, target.holdingTurns),
    combatStartMen:
      source.combatStartMen + target.combatStartMen > 0
        ? (source.combatStartMen || sourceMen) + (target.combatStartMen || targetMen)
        : 0,
    pendingLoss: Math.min(0.999, source.pendingLoss + target.pendingLoss),
  };
  return withBattalions(
    state,
    state.battalions
      .filter((b) => b.id !== source.id)
      .map((b) => (b.id === target.id ? merged : b)),
  );
}

export function applyBattalionOrder(
  map: SimMap,
  state: GameState,
  order: BattalionOrder,
  playerIndex: number,
): OrderResult {
  switch (order.type) {
    case 'recruit':
      return recruit(map, state, order, playerIndex);
    case 'move':
      return move(map, state, order, playerIndex);
    case 'split':
      return split(state, order, playerIndex);
    case 'merge':
      return merge(state, order, playerIndex);
    case 'setPosture':
      return setPosture(map, state, order.battalion, order.posture, playerIndex);
    case 'setWithdraw':
      return setWithdraw(map, state, order, playerIndex);
  }
}
