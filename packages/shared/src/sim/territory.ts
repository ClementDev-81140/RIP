/**
 * Mesures du territoire, utilisées plus tard pour la victoire (GDD « Seuil dégressif »).
 */
import type { PlayerId } from '../types.ts';
import type { GameState } from './state.ts';

/** Nombre de cellules d'un joueur. */
export function territoryCells(state: GameState, playerId: PlayerId): number {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index < 0) {
    return 0;
  }
  return state.owner.reduce((count, owner) => count + (owner === index + 1 ? 1 : 0), 0);
}

/** Part du territoire contrôlable (DÉFAUT Q27 : toute la carte sauf les rivières) tenue par un joueur. */
export function territoryShare(state: GameState, playerId: PlayerId): number {
  return territoryCells(state, playerId) / state.controllableCells;
}
