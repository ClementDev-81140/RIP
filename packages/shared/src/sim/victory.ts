/**
 * Victoire et fin de partie (GDD « Victoire et fin de partie » : Seuil dégressif, Élimination ;
 * « Information publique » : journal et alertes).
 *
 * `concludeTurn` s'exécute à la fin de chaque résolution, sur l'état déjà avancé : lieux pris
 * (journal public), dernier souffle et élimination, alertes de seuil, puis victoire. Un seul
 * gagnant : le seuil de territoire du tour, tous les QG, le dernier joueur en jeu, ou le classement
 * à la fin du dernier tour.
 */
import { gameConfig } from '../gameConfig.ts';
import type { PlaceType } from '../types.ts';
import { strength } from './battalions.ts';
import { tidyDiplomacy } from './diplomacy.ts';
import type {
  GameOutcome,
  GameState,
  PlayerState,
  PublicEvent,
  RankingEntry,
  VictoryReason,
} from './state.ts';
import { territoryShare, victoryThreshold } from './territory.ts';

const EPSILON = 1e-9;

/** Lieux comptés comme « villages » au classement (DÉFAUT Q71). */
const VILLAGE_TYPES: readonly PlaceType[] = gameConfig.victory.rankingVillageTypes;

const isOut = (player: PlayerState) => player.eliminatedTurn >= 0;

/** Lieux de type `types` tenus par un joueur (indice). */
const placesHeld = (state: GameState, index: number, types: readonly PlaceType[]) =>
  state.places.filter(
    (place) => types.includes(place.type) && state.owner[place.cell] === index + 1,
  ).length;

/** Clés du classement, dans l'ordre du GDD, puis la survie (DÉFAUT Q71). */
function keysOf(state: GameState, index: number): number[] {
  const player = state.players[index];
  const share = player ? territoryShare(state, player.id) : 0;
  const eliminated = player?.eliminatedTurn ?? -1;
  return [
    share,
    placesHeld(state, index, ['hq']),
    placesHeld(state, index, VILLAGE_TYPES),
    placesHeld(state, index, ['vaour']),
    eliminated < 0 ? Infinity : eliminated,
  ];
}

const compareKeys = (x: readonly number[], y: readonly number[]): number => {
  for (let i = 0; i < x.length; i++) {
    const a = x[i] ?? 0;
    const b = y[i] ?? 0;
    if (Math.abs(a - b) > EPSILON && a !== b) return b - a > 0 ? 1 : -1;
  }
  return 0;
};

/**
 * Classement (GDD § Seuil dégressif, ligne « Fin », DÉFAUT Q50 et Q71) : part du territoire
 * contrôlable, puis QG tenus, puis villages, puis le lieu clé de la carte (« Vaour » du GDD, type
 * `vaour` : Vaour, Saint-Antonin-Noble-Val ou Pont du Renard, Q89), l'un après l'autre ; un joueur éliminé
 * passe derrière ceux qui sont encore en jeu, le dernier éliminé devant. Deux joueurs égaux sur
 * tout ont le même rang.
 */
export function ranking(state: GameState): RankingEntry[] {
  const rows = state.players.map((player, index) => ({
    player,
    index,
    keys: keysOf(state, index),
  }));
  const sorted = [...rows].sort((x, y) => compareKeys(x.keys, y.keys) || x.index - y.index);
  return sorted.map((row) => ({
    playerId: row.player.id,
    rank: 1 + sorted.filter((other) => compareKeys(other.keys, row.keys) < 0).length,
    territoryShare: row.keys[0] ?? 0,
    hqs: row.keys[1] ?? 0,
    villages: row.keys[2] ?? 0,
    vaour: row.keys[3] ?? 0,
    eliminatedTurn: row.player.eliminatedTurn,
  }));
}

/** Prochain palier de victoire après le tour `turn` : son seuil et son premier tour, ou `null`. */
export function nextThreshold(turn: number): { share: number; fromTurn: number } | null {
  const current = victoryThreshold(turn);
  for (let t = turn + 1; t <= gameConfig.clock.turnsPerGame; t++) {
    const share = victoryThreshold(t);
    if (share !== current) return { share, fromTurn: t };
  }
  return null;
}

/** Partie finie : une issue est tombée, ou le dernier tour est joué. */
export const isGameOver = (state: Pick<GameState, 'outcome' | 'turn'>): boolean =>
  state.outcome !== null || state.turn >= gameConfig.clock.turnsPerGame;

/** Joueur (indice) dont `cell` est le QG de départ, -1 sinon. */
const hqOwnerOf = (state: GameState, cell: number) =>
  state.players.findIndex((player) => player.hqCell === cell);

/** Lieux qui ont changé de main pendant le tour (journal public). */
function captureEvents(before: GameState, after: GameState, turn: number): PublicEvent[] {
  const events: PublicEvent[] = [];
  for (const place of after.places) {
    const by = (after.owner[place.cell] ?? 0) - 1;
    const from = (before.owner[place.cell] ?? 0) - 1;
    if (by < 0 || by === from) continue;
    events.push({
      kind: 'placeCaptured',
      turn,
      cell: place.cell,
      placeType: place.type,
      by,
      from,
      hqOf: place.type === 'hq' ? hqOwnerOf(after, place.cell) : -1,
    });
  }
  return events;
}

/**
 * Élimination et dernier souffle (GDD § Élimination) : sans territoire, un joueur qui a encore un
 * bataillon vivant garde `lastStandMaxTurns` tours pour en reprendre ; sinon, ou à la fin de ce
 * délai, il est éliminé : ses bataillons et ses poussées disparaissent, il regarde en spectateur.
 */
function eliminate(state: GameState, turn: number): { state: GameState; events: PublicEvent[] } {
  const events: PublicEvent[] = [];
  const cells = state.players.map(() => 0);
  for (const owner of state.owner) if (owner > 0) cells[owner - 1] = (cells[owner - 1] ?? 0) + 1;
  const out = new Set<number>();
  const players = state.players.map((player, index): PlayerState => {
    if (isOut(player)) return player;
    if ((cells[index] ?? 0) > 0)
      return player.lastStand < 0 ? player : { ...player, lastStand: -1 };
    const alive = state.battalions.some((b) => b.owner === index && strength(b.men) > 0);
    if (player.lastStand < 0 && alive) {
      events.push({ kind: 'lastStand', turn, player: index });
      return { ...player, lastStand: gameConfig.elimination.lastStandMaxTurns };
    }
    const left = player.lastStand - 1;
    if (alive && player.lastStand >= 0 && left > 0) return { ...player, lastStand: left };
    out.add(index);
    events.push({ kind: 'eliminated', turn, player: index });
    return { ...player, lastStand: -1, eliminatedTurn: turn, pushes: [] };
  });
  return {
    state: {
      ...state,
      players,
      battalions: state.battalions.filter((b) => !out.has(b.owner)),
    },
    events,
  };
}

/**
 * Alertes publiques (GDD § Information publique) : un joueur atteint 85 % puis 95 % du seuil qui
 * vaudra au prochain tour. Une alerte par niveau et par palier ; seul le plus haut niveau atteint
 * d'un coup est annoncé.
 */
function alertEvents(state: GameState, turn: number): PublicEvent[] {
  if (turn >= gameConfig.clock.turnsPerGame) return [];
  const threshold = victoryThreshold(turn + 1);
  const events: PublicEvent[] = [];
  state.players.forEach((player, index) => {
    if (isOut(player)) return;
    const share = territoryShare(state, player.id);
    let reached = -1;
    for (const level of gameConfig.victory.alertShares as readonly number[]) {
      if (share + EPSILON >= level * threshold) reached = level;
    }
    if (reached < 0) return;
    const already = state.log.some(
      (event) =>
        event.kind === 'thresholdAlert' &&
        event.player === index &&
        event.threshold === threshold &&
        event.level >= reached,
    );
    if (!already) {
      events.push({ kind: 'thresholdAlert', turn, player: index, level: reached, threshold });
    }
  });
  return events;
}

/** Issue de la partie après le tour `turn`, ou `null` si elle continue. */
function outcomeOf(state: GameState, turn: number): GameOutcome | null {
  const board = ranking(state);
  const end = (winner: number, reason: VictoryReason): GameOutcome => ({
    winner,
    reason,
    turn,
    ranking: board,
  });
  const living = state.players.flatMap((player, index) => (isOut(player) ? [] : [index]));
  const contest = state.players.length >= 2;
  if (contest) {
    const hqCells = state.places.filter((place) => place.type === 'hq').map((place) => place.cell);
    const holder = living.find((index) => hqCells.every((cell) => state.owner[cell] === index + 1));
    if (holder !== undefined) return end(holder, 'allHqs');
    if (living.length === 1) return end(living[0] ?? -1, 'lastStanding');
    const threshold = victoryThreshold(turn);
    const reached = living.filter((index) => {
      const player = state.players[index];
      return player !== undefined && territoryShare(state, player.id) + EPSILON >= threshold;
    });
    if (reached.length > 0) {
      const ids = reached.map((index) => state.players[index]?.id);
      const top = board.filter((row) => ids.includes(row.playerId));
      const best = top[0];
      if (best && top.filter((row) => row.rank === best.rank).length === 1) {
        return end(
          state.players.findIndex((player) => player.id === best.playerId),
          'threshold',
        );
      }
    }
  }
  if (turn >= gameConfig.clock.turnsPerGame || living.length === 0) {
    const first = board.filter((row) => row.rank === 1);
    const winner = first.length === 1 && first[0] ? first[0].playerId : null;
    return winner === null
      ? end(-1, 'draw')
      : end(
          state.players.findIndex((player) => player.id === winner),
          'ranking',
        );
  }
  return null;
}

/**
 * Fin d'une résolution : `before` est l'état au début de la résolution (après les ordres),
 * `after` l'état avancé d'un tour. Ajoute au journal les lieux pris, le dernier souffle, les
 * éliminations, les alertes et la victoire, et range la diplomatie.
 */
export function concludeTurn(before: GameState, after: GameState): GameState {
  const turn = after.turn;
  const captured = captureEvents(before, after, turn);
  const { state: settled, events: fates } = eliminate(after, turn);
  let state: GameState = { ...settled, log: [...settled.log, ...captured, ...fates] };
  const outcome = outcomeOf(state, turn);
  const events: PublicEvent[] = outcome
    ? outcome.winner >= 0
      ? [{ kind: 'victory', turn, player: outcome.winner, reason: outcome.reason }]
      : []
    : alertEvents(state, turn);
  state = { ...state, outcome, log: [...state.log, ...events] };
  return { ...state, diplomacy: tidyDiplomacy(state) };
}
