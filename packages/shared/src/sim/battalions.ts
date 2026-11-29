/**
 * Règles d'un bataillon prises isolément (GDD « Bataillons, vision et ravitaillement », « Types et
 * coûts ») : effectif, coûts, vitesse selon le terrain, portée de vision.
 */
import { gameConfig, type MovementClass } from '../gameConfig.ts';
import { BATTALION_TYPES, type BattalionType, type TerrainType } from '../types.ts';
import type { Composition } from './state.ts';

export const emptyComposition = (): Record<BattalionType, number> => ({
  infantry: 0,
  cavalry: 0,
  scouts: 0,
  engineers: 0,
  artillery: 0,
});

/** Nombre total d'hommes. */
export const strength = (men: Composition): number =>
  BATTALION_TYPES.reduce((sum, type) => sum + men[type], 0);

/** Types présents (au moins un homme), dans l'ordre du GDD. */
export const presentTypes = (men: Composition): BattalionType[] =>
  BATTALION_TYPES.filter((type) => men[type] > 0);

/** Type le plus nombreux ; à égalité, le premier dans l'ordre du GDD. */
export function dominantType(men: Composition): BattalionType {
  let best: BattalionType = 'infantry';
  let bestCount = -1;
  for (const type of BATTALION_TYPES) {
    if (men[type] > bestCount) {
      best = type;
      bestCount = men[type];
    }
  }
  return best;
}

/** Coût de recrutement en Troupes et en Argent (§ Types et coûts). */
export function recruitCost(men: Composition): { troops: number; money: number } {
  let troops = 0;
  let money = 0;
  for (const type of BATTALION_TYPES) {
    troops += men[type] * gameConfig.battalions.types[type].troopCost;
    money += men[type] * gameConfig.battalions.types[type].moneyCost;
  }
  return { troops, money };
}

/** Entretien en Argent par tour (§ Types et coûts). */
export const upkeep = (men: Composition): number =>
  BATTALION_TYPES.reduce(
    (sum, type) => sum + men[type] * gameConfig.battalions.types[type].upkeep,
    0,
  );

/** Classe de déplacement d'un terrain ; `null` : infranchissable (rivière sans pont). */
export const movementClass = (terrain: TerrainType): MovementClass | null =>
  gameConfig.battalions.movementClassByTerrain[terrain];

/**
 * Vitesse en cellules par tour sur un terrain : celle du type présent le plus lent (§ Bataillons).
 * `null` si un des types ne passe pas (artillerie en forêt ou sur pente, rivière sans pont).
 */
export function speedOn(men: Composition, terrain: TerrainType): number | null {
  const movement = movementClass(terrain);
  if (movement === null) return null;
  let speed = Infinity;
  for (const type of presentTypes(men)) {
    const typeSpeed = gameConfig.battalions.types[type].speed[movement];
    if (typeSpeed === null) return null;
    speed = Math.min(speed, typeSpeed);
  }
  return Number.isFinite(speed) ? speed : null;
}

/** Plus grande vitesse du bataillon, tous terrains confondus (heuristique de l'itinéraire). */
export function topSpeed(men: Composition): number {
  let top = 0;
  for (const movement of ['road', 'plain', 'forest'] as const) {
    let speed = Infinity;
    for (const type of presentTypes(men)) {
      speed = Math.min(speed, gameConfig.battalions.types[type].speed[movement] ?? 0);
    }
    if (Number.isFinite(speed)) top = Math.max(top, speed);
  }
  return top;
}

/** Portée de vision de base (sans altitude) : celle du meilleur type présent (§ Vision, DÉFAUT Q53). */
export const visionRange = (men: Composition): number =>
  presentTypes(men).reduce(
    (range, type) => Math.max(range, gameConfig.battalions.types[type].vision),
    0,
  );
