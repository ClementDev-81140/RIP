/**
 * Mesures du territoire, utilisées plus tard pour la victoire (GDD « Seuil dégressif »).
 */
import { farmCount } from './buildings.ts';
import { gameConfig } from '../gameConfig.ts';
import type { PlaceType, PlayerId } from '../types.ts';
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

/** Plafond de réserve (GDD § Troupes) : base + 2 par cellule + 50 par lieu compté (DÉFAUT Q18). */
export function reserveCapFor(cells: number, countedPlaces: number): number {
  const { reserveCap } = gameConfig.troops;
  return reserveCap.base + reserveCap.perCell * cells + reserveCap.perPlace * countedPlaces;
}

/** Plafond de réserve actuel d'un joueur. */
export function reserveCap(state: GameState, playerId: PlayerId): number {
  const index = state.players.findIndex((player) => player.id === playerId);
  if (index < 0) {
    return 0;
  }
  const counted = gameConfig.troops.reserveCap.countedPlaceTypes as readonly PlaceType[];
  const places = state.places.filter(
    (place) => counted.includes(place.type) && state.owner[place.cell] === index + 1,
  ).length;
  // Fermes : +40 de plafond chacune (GDD § Bâtiments lourds).
  const farms = farmCount(state.buildings, index);
  return (
    reserveCapFor(territoryCells(state, playerId), places) +
    farms * gameConfig.buildings.farm.reserveCapBonus
  );
}

/** Ligne du classement de fin de partie. */
export interface RankingEntry {
  readonly playerId: PlayerId;
  /** Rang, à partir de 1 ; deux joueurs à égalité ont le même rang. */
  readonly rank: number;
  readonly territoryShare: number;
}

/**
 * Classement de fin de partie par part du territoire contrôlable (GDD § Seuil dégressif, ligne
 * « Fin » ; les critères suivants, QG tenus, villages et Vaour, viendront avec la victoire).
 */
export function ranking(state: GameState): RankingEntry[] {
  const shares = state.players.map((player) => ({
    playerId: player.id,
    territoryShare: territoryShare(state, player.id),
  }));
  const sorted = [...shares].sort((a, b) => b.territoryShare - a.territoryShare);
  return sorted.map((entry) => ({
    ...entry,
    rank: 1 + sorted.filter((other) => other.territoryShare > entry.territoryShare).length,
  }));
}

/**
 * Seuil de victoire du tour `turn` (1 à `turnsPerGame`, GDD § Seuil dégressif) : dernier palier
 * tel que `turn ÷ turnsPerGame > fromGameFraction`.
 */
export function victoryThreshold(turn: number): number {
  const fraction = turn / gameConfig.clock.turnsPerGame;
  let share: number = gameConfig.victory.thresholds[0].territoryShare;
  for (const threshold of gameConfig.victory.thresholds) {
    if (fraction > threshold.fromGameFraction) share = threshold.territoryShare;
  }
  return share;
}
