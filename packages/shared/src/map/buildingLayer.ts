/**
 * Couche des bâtiments d'une carte (`maps/vaour-buildings.json`), pour le rendu du client.
 * Chaque bâtiment OpenStreetMap y est simplifié en rectangle orienté, dans le repère de la
 * grille (en cellules, x vers l'est, y vers le sud, ligne 0 au nord). Aucune règle de jeu ne
 * lit cette couche.
 */
import type { MapSource } from './gameMap.ts';

export const BUILDING_LAYER_SCHEMA_VERSION = 1;

/**
 * Un bâtiment : `[osmId, centerX, centerY, width, length, angle]`. Positions et dimensions en
 * cellules, `width ≤ length`, `angle` en radians dans ]−π/2, π/2] : orientation du grand côté,
 * mesurée depuis l'axe x vers l'axe y.
 */
export type BuildingRect = readonly [
  osmId: number,
  centerX: number,
  centerY: number,
  width: number,
  length: number,
  angle: number,
];

export interface BuildingLayer {
  readonly schemaVersion: number;
  readonly width: number;
  readonly height: number;
  readonly sources: readonly MapSource[];
  /** Bâtiments triés par identifiant OSM. */
  readonly buildings: readonly BuildingRect[];
}
