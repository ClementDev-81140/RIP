/**
 * État d'une partie (GDD « Départ, économie et expansion par clic », « Territoire coupé »).
 *
 * L'état est entièrement sérialisable en JSON : uniquement des objets simples,
 * des tableaux et des nombres, sans classe, `Map` ni `Set`. Les fonctions de la
 * simulation ne le modifient jamais : elles renvoient un nouvel état.
 */
import type { CellCoord, PlaceType, PlayerId } from '../types.ts';

export const GAME_STATE_VERSION = 1;

/** Poussée d'expansion en cours. */
export interface PushState {
  readonly id: number;
  /** Cellule visée (index) : la poussée avance vers elle. */
  readonly targetCell: number;
  /** Troupes engagées qui restent dans la poussée. */
  readonly troops: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  /** Troupes en réserve, non engagées. */
  readonly reserve: number;
  readonly money: number;
  /** Cellule du QG (index). */
  readonly hqCell: number;
  readonly pushes: readonly PushState[];
}

/** Lieu à garnison : les lieux de la carte, dans l'ordre de `SimMap.places`, puis les QG. */
export interface PlaceState {
  readonly cell: number;
  readonly type: PlaceType;
  readonly garrison: number;
}

export interface GameState {
  readonly version: number;
  /** Identifiant de la carte (`SimMap.id`). */
  readonly mapId: string;
  /** Nombre de cellules du territoire contrôlable de la carte (DÉFAUT Q27). */
  readonly controllableCells: number;
  /** Nombre de tours déjà résolus (0 au départ). */
  readonly turn: number;
  readonly seed: number;
  /** État du générateur `createRng`, pour reprendre la suite au même point. */
  readonly rngState: number;
  readonly players: readonly PlayerState[];
  /** Propriétaire de chaque cellule : 0 neutre, i + 1 pour le joueur d'indice i. */
  readonly owner: readonly number[];
  /** Nombre de tours consécutifs où chaque cellule est coupée de ses lieux de rattachement. */
  readonly cutTurns: readonly number[];
  readonly places: readonly PlaceState[];
  readonly nextPushId: number;
}

/** Joueur et emplacement de son QG, fournis à la création de la partie. */
export interface PlayerSetup {
  readonly id: PlayerId;
  readonly hq: CellCoord;
}

/** Ordre d'expansion : pousser vers une cellule cible en engageant une part de la réserve. */
export interface ExpandOrder {
  readonly type: 'expand';
  readonly player: PlayerId;
  readonly target: CellCoord;
  /** Part de la réserve engagée : 0,1, 0,25, 0,5 ou 1. */
  readonly share: number;
}

export type Order = ExpandOrder;

export type OrderErrorCode =
  | 'wrongMap'
  | 'gameOver'
  | 'unknownPlayer'
  | 'invalidShare'
  | 'targetOutsideMap'
  | 'targetOwned'
  | 'tooManyPushes'
  | 'noTroops'
  | 'noFrontier';

export interface OrderError {
  readonly code: OrderErrorCode;
  readonly message: string;
}

export type OrderResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: OrderError };

export type SetupErrorCode =
  | 'invalidSeed'
  | 'playerCount'
  | 'duplicatePlayer'
  | 'hqOutsideMap'
  | 'hqImpassable'
  | 'hqOnPlace'
  | 'hqTooClose'
  | 'hqTooEnclosed';

export interface SetupError {
  readonly code: SetupErrorCode;
  readonly message: string;
}

export type SetupResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: SetupError };

export interface RejectedOrder {
  readonly order: Order;
  readonly error: OrderError;
}

export interface TurnResult {
  readonly state: GameState;
  /** Ordres refusés pendant le tour, avec la raison. */
  readonly rejected: readonly RejectedOrder[];
}
