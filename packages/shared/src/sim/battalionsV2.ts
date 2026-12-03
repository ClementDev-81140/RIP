/**
 * Bataillons V2 (GDD v2 « Bataillons », « Types, coûts et vitesses », « Vision et brouillard »).
 *
 * Un bataillon occupe une zone, compte au plus 100 hommes (150 avec un camp de niveau 2), se
 * compose par curseurs entre cinq types. Sa force d'attaque et de défense est une moyenne
 * pondérée de sa composition. La vision est celle du type le plus visionnaire qui fait au moins
 * 20 % de l'effectif.
 */
import { gameConfig } from '../gameConfig.ts';
import { BATTALION_TYPES, type BattalionType, type CompositionV2 } from '../types.ts';
import type { SimZoneMap } from './zoneMap.ts';
/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}


/** Effectif total d'une composition. */
export const totalMen = (men: CompositionV2): number =>
  BATTALION_TYPES.reduce((sum, type) => sum + men[type], 0);

/** Composition vide (mutable, assignable à une `CompositionV2`). */
export const emptyCompositionV2 = (): Record<BattalionType, number> =>
  Object.fromEntries(BATTALION_TYPES.map((type) => [type, 0])) as Record<BattalionType, number>;

/** Effectif maximal d'un bataillon (GDD v2 « Bataillons »). */
export const maxBattalionStrength = (): number => gameConfig.v2.battalions.maxStrength;

/** Effectif maximal avec un camp de troupes de niveau 2 (GDD v2 « Bâtiments lourds »). */
export const maxBattalionStrengthWithCamp2 = (): number =>
  gameConfig.v2.battalions.maxStrengthWithTroopCampLevel2;

/** Coût en Argent d'une composition (GDD v2 « Dépenses »). */
export const recruitCostV2 = (men: CompositionV2): number =>
  BATTALION_TYPES.reduce(
    (sum, type) => sum + men[type] * gameConfig.v2.battalions.types[type].moneyCost,
    0,
  );

/** Type dominant d'une composition (le plus fort en effectif). */
export const dominantTypeV2 = (men: CompositionV2): BattalionType => {
  let best: BattalionType = 'infantry';
  let bestMen = -1;
  for (const type of BATTALION_TYPES) {
    const count = men[type];
    if (count > bestMen) {
      bestMen = count;
      best = type;
    }
  }
  return best;
};

/**
 * Portée de vision en zones d'un bataillon : celle de son type le plus visionnaire qui fait au
 * moins 20 % de l'effectif (GDD v2 « Vision d'un bataillon »).
 */
export const visionRangeV2 = (men: CompositionV2): number => {
  const total = totalMen(men);
  if (total <= 0) return 0;
  let best = 0;
  for (const type of BATTALION_TYPES) {
    const count = men[type];
    if (count / total >= 0.2) {
      best = Math.max(best, gameConfig.v2.battalions.types[type].vision);
    }
  }
  return best;
};

/**
 * Portée d'artillerie en zones (GDD v2 « Artillerie ») : 2 zones, distance sans diagonale.
 */
export const artilleryRange = (): number => gameConfig.v2.battalions.types.artillery.rangeZones;

/**
 * Puissance d'attaque d'un bataillon = effectif × attaque du type dominant × modificateurs
 * (choix, expérience, embuscade, flanc). `attackMult` porte l'ensemble des modificateurs.
 */
export const attackPower = (men: CompositionV2, attackMult: number): number =>
  totalMen(men) * gameConfig.v2.battalions.types[dominantTypeV2(men)].attack * attackMult;

/**
 * Défense d'un bataillon = moyenne pondérée de la composition × défense du type dominant ×
 * modificateurs (choix, terrain, bonus de zone, désorganisation).
 */
export const defensePower = (
  men: CompositionV2,
  defenseMult: number,
): number => {
  const total = totalMen(men);
  if (total <= 0) return 0;
  let weightedDefense = 0;
  for (const type of BATTALION_TYPES) {
    weightedDefense += (men[type] / total) * gameConfig.v2.battalions.types[type].defense;
  }
  return total * weightedDefense * defenseMult;
};

/**
 * Largeur de front d'une zone (GDD v2 « Terrain et défense ») : nombre d'hommes par camp qui
 * combattent. Une garnison a une largeur de front propre (infanterie).
 */
export const frontWidth = (map: SimZoneMap, zone: number): number => {
  const type = at(map.zoneType, zone);
  const terrain = gameConfig.v2.terrain;
  switch (type) {
    case 'plain':
      return terrain.plain.frontWidth;
    case 'road':
      return terrain.road.frontWidth;
    case 'forest':
      return terrain.forest.frontWidth;
    case 'hill':
      return terrain.hill.frontWidth;
    case 'place':
      return terrain.place.frontWidth;
    case 'builtUp':
    case 'steep':
      // bâti dense / escarpé traversé par une route : largeur de front du bâti dense.
      return terrain.builtUpRoad.frontWidth;
    case 'bridge':
      return terrain.bridge.frontWidth;
    case 'river':
      // Une zone de rivière n'est pas un terrain de combat sauf par un pont.
      return terrain.bridge.frontWidth;
    default:
      return terrain.plain.frontWidth;
  }
};

/** Défense de terrain d'une zone (GDD v2 « Terrain et défense »). */
export const terrainDefense = (map: SimZoneMap, zone: number): number => {
  const type = at(map.zoneType, zone);
  const terrain = gameConfig.v2.terrain;
  switch (type) {
    case 'plain':
      return terrain.plain.defense;
    case 'road':
      return terrain.road.defense;
    case 'forest':
      return terrain.forest.defense;
    case 'hill':
      return terrain.hill.defense;
    case 'place':
      return terrain.place.defense;
    case 'builtUp':
    case 'steep':
      return terrain.builtUpRoad.defense;
    case 'bridge':
      return terrain.bridge.defense;
    case 'river':
      return terrain.bridge.defense;
    default:
      return terrain.plain.defense;
  }
};

/** Points de mouvement d'un type (GDD v2 « Types, coûts et vitesses »). */
export const movementPointsOf = (type: BattalionType): number =>
  gameConfig.v2.battalions.types[type].movementPoints;

/** Coût en PM d'une zone pour un type (GDD v2 « Déplacement par type et par terrain »). */
export const zoneMovementCost = (
  map: SimZoneMap,
  zone: number,
  type: BattalionType,
): number | null => {
  const cls = at(map.movementClass, zone);
  const { costByClass } = gameConfig.v2.movement;
  const base = costByClass[cls];
  if (base === null) return null; // infranchissable sans pont
  // La cavalerie paie ×1,5 en forêt et en colline (GDD v2, note du tableau).
  if (type === 'cavalry' && cls === 'forest') {
    return Math.round(base * gameConfig.v2.movement.cavalryForestMultiplier);
  }
  return base;
};

/** L'artillerie ne passe que route, pont, plaine et lieu (GDD v2 « Déplacement »). */
export const artilleryPassable = (map: SimZoneMap, zone: number): boolean => {
  const cls = at(map.movementClass, zone);
  return (
    gameConfig.v2.movement.artilleryPassableClasses as readonly string[]
  ).includes(cls);
};

/**
 * Portée d'artillerie en zones, distance sans diagonale. Un tir sans cible vue fait 30 % des
 * dégâts (GDD v2 « Artillerie »).
 */
export const inArtilleryRange = (map: SimZoneMap, from: number, target: number): boolean => {
  const range = artilleryRange();
  const dx = Math.abs((from % map.width) - (target % map.width));
  const dy = Math.abs(Math.floor(from / map.width) - Math.floor(target / map.width));
  return dx + dy <= range;
};
