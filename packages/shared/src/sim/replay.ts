/**
 * Outil de rejeu : exécute une partie complète et condense chaque tour, pour comparer deux
 * exécutions (critère de reproductibilité du jalon M2).
 */
import { gameConfig } from '../gameConfig.ts';
import { createGame } from './createGame.ts';
import { hashString } from './hash.ts';
import type { SimMap } from './simMap.ts';
import type { GameState, Order, PlayerSetup, RejectedOrder } from './state.ts';
import { advanceTurn } from './turn.ts';
import { isGameOver } from './victory.ts';

export interface GameSetup {
  readonly seed: number;
  readonly players: readonly PlayerSetup[];
}

/** Ordres de chaque tour : une liste par tour, ou une fonction de l'état courant. */
export type OrderScript =
  readonly (readonly Order[])[] | ((state: GameState, map: SimMap) => readonly Order[]);

export interface ReplayResult {
  readonly finalState: GameState;
  /** Condensé de l'état à la fin de chaque tour (`turnHashes[0]` : fin du tour 1). */
  readonly turnHashes: readonly string[];
  /** États à la fin de chaque tour. */
  readonly states: readonly GameState[];
  readonly rejected: readonly (RejectedOrder & { readonly turn: number })[];
}

/** Condensé déterministe d'un état de partie. */
export function hashState(state: GameState): string {
  return hashString(JSON.stringify(state));
}

/**
 * Joue une partie complète : `turnsPerGame` tours, ou jusqu'à une victoire avant le terme. Lève une
 * erreur si la mise en place est invalide.
 */
export function runGame(map: SimMap, setup: GameSetup, script: OrderScript): ReplayResult {
  const created = createGame(map, setup.players, setup.seed);
  if (!created.ok) {
    throw new Error(`Mise en place invalide : ${created.error.message}`);
  }
  let state = created.state;
  const states: GameState[] = [];
  const turnHashes: string[] = [];
  const rejected: (RejectedOrder & { turn: number })[] = [];
  for (let turn = 1; turn <= gameConfig.clock.turnsPerGame; turn++) {
    const orders = typeof script === 'function' ? script(state, map) : (script[turn - 1] ?? []);
    const result = advanceTurn(map, state, orders);
    state = result.state;
    states.push(state);
    turnHashes.push(hashState(state));
    rejected.push(...result.rejected.map((r) => ({ ...r, turn })));
    if (isGameOver(state)) break;
  }
  return { finalState: state, turnHashes, states, rejected };
}
