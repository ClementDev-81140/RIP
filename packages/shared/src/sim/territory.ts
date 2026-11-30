/**
 * Mesures du territoire, pour la victoire (GDD « Seuil dégressif ») et les QG trophées.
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

/**
 * QG trophées d'un joueur (GDD § Élimination) : les QG de départ des autres joueurs qu'il tient.
 */
export function trophyHqs(
  state: { readonly places: readonly { readonly cell: number; readonly type: PlaceType }[] } & {
    readonly owner: readonly number[];
    readonly players: readonly { readonly hqCell: number }[];
  },
  index: number,
): number {
  const own = state.players[index]?.hqCell;
  return state.places.filter(
    (place) => place.type === 'hq' && place.cell !== own && state.owner[place.cell] === index + 1,
  ).length;
}

/** Réduction du coût en Argent des recrues et renforts due aux QG trophées (DÉFAUT Q31). */
export function trophyRecruitDiscount(trophies: number): number {
  const rules = gameConfig.elimination.hqTrophy;
  return Math.min(rules.maxRecruitCostReduction, trophies * rules.recruitCostReductionPerHq);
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
