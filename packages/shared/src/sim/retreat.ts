/**
 * Lieu et chemin de repli (GDD § Postures : la retraite rompt le contact « vers un lieu choisi » ;
 * la déroute replie « vers le lieu ami le plus proche »).
 */
import { gameConfig } from '../gameConfig.ts';
import { findPath } from './pathfinding.ts';
import { cellDistance, type SimMap } from './simMap.ts';
import type { Composition, WithdrawCondition } from './state.ts';

/** Condition de repli par défaut : à 40 % de l'effectif du début du combat (§ Postures). */
export const defaultWithdraw = (): WithdrawCondition => ({
  kind: 'losses',
  remainingShare: gameConfig.combat.defaultWithdrawThreshold,
});

/** Condition de repli valide (bornes de `gameConfig.combat.withdrawLimits`). */
export function isWithdrawCondition(value: WithdrawCondition): boolean {
  const limits = gameConfig.combat.withdrawLimits;
  if (value.kind === 'losses') {
    return (
      Number.isFinite(value.remainingShare) &&
      value.remainingShare >= limits.minRemainingShare &&
      value.remainingShare <= limits.maxRemainingShare
    );
  }
  return (
    Number.isFinite(value.ratio) && value.ratio >= limits.minRatio && value.ratio <= limits.maxRatio
  );
}

interface RetreatWorld {
  readonly owner: readonly number[];
  readonly places: readonly { readonly cell: number }[];
}

/** Le joueur tient-il un lieu sur cette cellule ? */
export const ownsPlaceAt = (world: RetreatWorld, cell: number, playerIndex: number): boolean =>
  world.owner[cell] === playerIndex + 1 && world.places.some((place) => place.cell === cell);

/**
 * Chemin de repli d'un bataillon : vers `retreatTo` s'il est encore un de ses lieux, sinon vers
 * son lieu le plus proche (à vol d'oiseau, le premier qui a un chemin). `null` si aucun lieu n'est
 * accessible ; `[]` s'il y est déjà.
 */
export function retreatPath(
  map: SimMap,
  world: RetreatWorld,
  battalion: {
    readonly owner: number;
    readonly cell: number;
    readonly men: Composition;
    readonly retreatTo: number;
  },
): number[] | null {
  if (battalion.retreatTo >= 0 && ownsPlaceAt(world, battalion.retreatTo, battalion.owner)) {
    const path = findPath(map, battalion.cell, battalion.retreatTo, battalion.men);
    if (path) return path;
  }
  const candidates = world.places
    .filter((place) => world.owner[place.cell] === battalion.owner + 1)
    .map((place) => place.cell)
    .sort(
      (a, b) =>
        cellDistance(map, battalion.cell, a) - cellDistance(map, battalion.cell, b) || a - b,
    );
  for (const cell of candidates.slice(0, gameConfig.combat.retreat.maxPlacesTried)) {
    const path = findPath(map, battalion.cell, cell, battalion.men);
    if (path) return path;
  }
  return null;
}
