/**
 * État d'une partie (GDD « Départ, économie et expansion par clic », « Territoire coupé »).
 *
 * L'état est entièrement sérialisable en JSON : uniquement des objets simples,
 * des tableaux et des nombres, sans classe, `Map` ni `Set`. Les fonctions de la
 * simulation ne le modifient jamais : elles renvoient un nouvel état.
 */
import type { BattalionType, CellCoord, PlaceType, PlayerId, Posture } from '../types.ts';

export const GAME_STATE_VERSION = 2;

/** Hommes d'un bataillon par type (GDD « Types et coûts »). */
export type Composition = Readonly<Record<BattalionType, number>>;

/**
 * Bataillon (GDD « Bataillons, vision et ravitaillement »). Sa position est une cellule ; pendant
 * un pas, `progress` dit quelle part du pas vers `path[0]` est déjà faite.
 */
export interface BattalionState {
  readonly id: number;
  /** Indice du joueur propriétaire. */
  readonly owner: number;
  readonly men: Composition;
  readonly cell: number;
  /** Cellules restantes de l'itinéraire, la prochaine en tête. */
  readonly path: readonly number[];
  /** Part du pas vers `path[0]` déjà parcourue, de 0 à 1. */
  readonly progress: number;
  readonly posture: Posture;
  /** Bonus d'attaque acquis par les victoires (alimenté au jalon combat). */
  readonly experience: number;
  /** Désorganisation, de 0 à `supply.maxDisorganization`. */
  readonly disorganization: number;
  /** Tours entiers passés immobile sur une cellule ennemie (capture par les bataillons). */
  readonly holdTurns: number;
}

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
  /** Bataillons de tous les joueurs, par identifiant croissant. */
  readonly battalions: readonly BattalionState[];
  readonly nextBattalionId: number;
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

/** Recrute un bataillon (DÉFAUT Q51 : il apparaît à la garnison du QG). */
export interface RecruitOrder {
  readonly type: 'recruit';
  readonly player: PlayerId;
  readonly men: Composition;
}

/** Déplace un bataillon vers une destination, par des points de passage éventuels. */
export interface MoveOrder {
  readonly type: 'move';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly destination: CellCoord;
  readonly waypoints: readonly CellCoord[];
}

/** Détache une part des hommes d'un bataillon (de certains types, ou de tous) en un nouveau bataillon. */
export interface SplitOrder {
  readonly type: 'split';
  readonly player: PlayerId;
  readonly battalion: number;
  /** Part détachée de chaque type concerné, dans ]0, 1]. */
  readonly share: number;
  /** Types concernés ; tous si la liste est vide. */
  readonly types: readonly BattalionType[];
}

/** Fond un bataillon dans un autre sur la même cellule. */
export interface MergeOrder {
  readonly type: 'merge';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly into: number;
}

/** Change la posture d'un bataillon (son effet arrive avec le combat). */
export interface PostureOrder {
  readonly type: 'setPosture';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly posture: Posture;
}

export type BattalionOrder = RecruitOrder | MoveOrder | SplitOrder | MergeOrder | PostureOrder;

export type Order = ExpandOrder | BattalionOrder;

export type OrderErrorCode =
  | 'wrongMap'
  | 'gameOver'
  | 'unknownPlayer'
  | 'invalidShare'
  | 'targetOutsideMap'
  | 'targetOwned'
  | 'tooManyPushes'
  | 'noTroops'
  | 'noFrontier'
  | 'invalidComposition'
  | 'typeLocked'
  | 'tooManyMen'
  | 'noMoney'
  | 'noSpawnPoint'
  | 'unknownBattalion'
  | 'notYourBattalion'
  | 'noPath'
  | 'tooManyWaypoints'
  | 'invalidPosture'
  | 'notSameCell';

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

/** Cellule de chaque bataillon à chaque micro-tick du tour (0 : départ, 60 : fin). */
export interface BattalionTrack {
  readonly id: number;
  readonly owner: number;
  /** `microTicksPerTurn + 1` cellules. */
  readonly cells: readonly number[];
}

export interface TurnResult {
  readonly state: GameState;
  /** Ordres refusés pendant le tour, avec la raison. */
  readonly rejected: readonly RejectedOrder[];
  /** Trajet des bataillons pendant le tour, pour l'affichage et la vision au fil du tour. */
  readonly tracks: readonly BattalionTrack[];
}
