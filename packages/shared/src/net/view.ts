/**
 * Ce que chaque joueur reçoit de la partie. Tout message d'état passe par `viewFor` : c'est le
 * seul endroit où décider de ce qu'un joueur voit (le brouillard de guerre viendra ici).
 *
 * Jalon M4 : vision complète de la carte pour tout le monde (limite connue). Les ressources
 * (réserve, Argent, troupes engagées) restent privées.
 */
import { gameConfig } from '../gameConfig.ts';
import type { GameState } from '../sim/state.ts';
import { ranking, reserveCap, territoryShare } from '../sim/territory.ts';
import type { PlayerId } from '../types.ts';
import type { GameView } from './protocol.ts';

/** Code un tableau d'entiers par plages : `[valeur, longueur, valeur, longueur, …]`. */
export function encodeRuns(values: readonly number[]): number[] {
  const runs: number[] = [];
  for (let i = 0; i < values.length;) {
    const value = values[i] ?? 0;
    let end = i + 1;
    while (end < values.length && values[end] === value) end++;
    runs.push(value, end - i);
    i = end;
  }
  return runs;
}

/** Décode `encodeRuns` dans un tableau de `size` octets ; `null` si le codage est incohérent. */
export function decodeRuns(runs: readonly number[], size: number): Uint8Array | null {
  const values = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const value = runs[i] ?? 0;
    const length = runs[i + 1] ?? 0;
    if (at + length > size) return null;
    values.fill(value, at, at + length);
    at += length;
  }
  return at === size ? values : null;
}

export function viewFor(state: GameState, playerId: PlayerId | null): GameView {
  const index = state.players.findIndex((player) => player.id === playerId);
  const self = state.players[index];
  const over = state.turn >= gameConfig.clock.turnsPerGame;
  return {
    mapId: state.mapId,
    turn: state.turn,
    turnsPerGame: gameConfig.clock.turnsPerGame,
    over,
    own:
      self === undefined
        ? null
        : {
            index,
            reserve: self.reserve,
            reserveCap: reserveCap(state, self.id),
            money: self.money,
          },
    players: state.players.map((player) => ({
      id: player.id,
      hqCell: player.hqCell,
      territoryShare: territoryShare(state, player.id),
      pushes: player.pushes.map((push) => ({
        id: push.id,
        targetCell: push.targetCell,
        troops: player.id === playerId ? push.troops : null,
      })),
    })),
    ownerRuns: encodeRuns(state.owner),
    places: state.places.map((place) => ({ ...place })),
    ranking: over ? ranking(state) : null,
  };
}
