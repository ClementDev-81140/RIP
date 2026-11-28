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
