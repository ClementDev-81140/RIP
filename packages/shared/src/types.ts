/**
 * Types de base du jeu. Les listes `as const` servent de source unique pour
 * les unions de chaînes et permettent de vérifier que la configuration couvre
 * chaque valeur (voir gameConfig.test.ts).
 */

/** Coordonnées d'une cellule de la grille (GDD « Départ, économie et expansion par clic »). */
export interface CellCoord {
  readonly x: number;
  readonly y: number;
}

/** Identifiant opaque d'un joueur. */
export type PlayerId = string & { readonly __brand: 'PlayerId' };

/** Types de terrain d'une cellule (GDD « Expansion par clic », « Terrain et largeur de front »). */
export const TERRAIN_TYPES = ['plain', 'road', 'forest', 'slope', 'river', 'bridge'] as const;
export type TerrainType = (typeof TERRAIN_TYPES)[number];

/** Types de bataillon (GDD « Types et coûts »). */
export const BATTALION_TYPES = ['infantry', 'cavalry', 'scouts', 'engineers', 'artillery'] as const;
export type BattalionType = (typeof BATTALION_TYPES)[number];

/** Types de lieu : hameau, village, bourg, Vaour, QG (GDD « Troupes »). */
export const PLACE_TYPES = ['hamlet', 'village', 'town', 'vaour', 'hq'] as const;
export type PlaceType = (typeof PLACE_TYPES)[number];

/** Bâtiments lourds, construits par le chantier classique (GDD « Bâtiments lourds »). */
export const HEAVY_BUILDING_TYPES = [
  'market',
  'farm',
  'depot',
  'troopCamp',
  'workshop',
  'commandPost',
] as const;
export type HeavyBuildingType = (typeof HEAVY_BUILDING_TYPES)[number];

/** Structures légères, construites par le génie (GDD « Structures légères »). */
export const LIGHT_STRUCTURE_TYPES = [
  'fortifiedPost',
  'roadblock',
  'woodenWall',
  'bridge',
] as const;
export type LightStructureType = (typeof LIGHT_STRUCTURE_TYPES)[number];

export const BUILDING_TYPES = [...HEAVY_BUILDING_TYPES, ...LIGHT_STRUCTURE_TYPES] as const;
export type BuildingType = (typeof BUILDING_TYPES)[number];

/** États de pacte entre deux joueurs (GDD « Trois états entre deux joueurs »). */
export const PACT_STATES = ['none', 'nonAggression', 'alliance'] as const;
export type PactState = (typeof PACT_STATES)[number];

/** Postures d'un bataillon (GDD « Postures »). */
export const POSTURES = ['march', 'charge', 'hold', 'retreat'] as const;
export type Posture = (typeof POSTURES)[number];

/* ------------------------------------------------------------------ *
 * V2 — damier de zones (docs/GDD-v2.md). Ces types décrivent le cœur
 * réécrit ; les types v1 ci-dessus restent pour la diplomatie et le
 * rendu conservés.
 * ------------------------------------------------------------------ */

/**
 * Types de zone du damier (GDD v2 « Type d'une zone »). Chaque zone prend le premier type
 * qui s'applique dans l'ordre : pont, rivière, lieu, bâti dense, escarpé, forêt, colline,
 * route, plaine.
 */
export const ZONE_TYPES = [
  'bridge',
  'river',
  'place',
  'builtUp',
  'steep',
  'forest',
  'hill',
  'road',
  'plain',
] as const;
export type ZoneType = (typeof ZONE_TYPES)[number];

/**
 * Classe de déplacement d'une zone (GDD v2 « Déplacement par type et par terrain ») :
 * `road` (route, pont), `plain` (plaine, lieu, bâti dense ou escarpé traversé par une route),
 * `forest` (forêt, colline) ou `blocked` (rivière, bâti dense ou escarpé sans route).
 */
export const ZONE_MOVEMENT_CLASSES = ['road', 'plain', 'forest', 'blocked'] as const;
export type ZoneMovementClass = (typeof ZONE_MOVEMENT_CLASSES)[number];

/**
 * Choix de bataille secrets et simultanés (GDD v2 « Les trois choix ») : Attaquer, Tenir la
 * zone, Fuir.
 */
export const BATTLE_CHOICES = ['attack', 'hold', 'flee'] as const;
export type BattleChoice = (typeof BATTLE_CHOICES)[number];

/** État d'occupation d'une zone (GDD v2 « Conquête des zones »). */
export const ZONE_STATES = ['neutral', 'owned', 'disputed'] as const;
export type ZoneState = (typeof ZONE_STATES)[number];

/** Composition d'un bataillon V2 : effectif par type (GDD v2 « Bataillons »). */
export type CompositionV2 = Readonly<Record<BattalionType, number>>;
