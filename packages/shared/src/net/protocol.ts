/**
 * Protocole réseau entre le client et le serveur (jalon M4), transporté par Socket.io : un seul
 * évènement par sens (`CLIENT_EVENT`, `SERVER_EVENT`), dont la charge est un message typé par son
 * champ `type`. Le client n'envoie que des intentions ; le serveur est la seule autorité.
 */
import type { CellCoord, PlaceType, PlayerId } from '../types.ts';
import type { OrderErrorCode } from '../sim/state.ts';
import type { RankingEntry } from '../sim/territory.ts';

export const PROTOCOL_VERSION = 1;

/** Évènement Socket.io des messages du client vers le serveur. */
export const CLIENT_EVENT = 'c';
/** Évènement Socket.io des messages du serveur vers le client. */
export const SERVER_EVENT = 's';

// ---------------------------------------------------------------------------------------------
// Client → serveur
// ---------------------------------------------------------------------------------------------

export type ClientMessage =
  /** Crée un salon et y entre comme créateur. */
  | { readonly type: 'createRoom'; readonly name: string }
  /** Rejoint un salon par son lien. */
  | { readonly type: 'joinRoom'; readonly roomId: string; readonly name: string }
  /** Reprend sa place après un rechargement ou une coupure, avec le jeton de session. */
  | { readonly type: 'resume'; readonly roomId: string; readonly token: string }
  /** Quitte le salon (en partie : abandonne sa place). */
  | { readonly type: 'leaveRoom' }
  /** Le créateur lance la partie : début du placement des QG. */
  | { readonly type: 'launch' }
  /** Pose ou déplace son QG pendant le placement. */
  | { readonly type: 'placeHq'; readonly cell: CellCoord }
  /** Valide (ou dévalide) son QG pendant le placement. */
  | { readonly type: 'setReady'; readonly ready: boolean }
  /** Ordre d'expansion (GDD § Expansion par clic), appliqué au tour suivant. */
  | { readonly type: 'expand'; readonly target: CellCoord; readonly share: number };

export type ClientMessageType = ClientMessage['type'];

// ---------------------------------------------------------------------------------------------
// Serveur → client
// ---------------------------------------------------------------------------------------------

/**
 * Erreurs génériques. Aucune ne dit où sont les QG des autres joueurs : un placement refusé
 * reçoit `placement` avec `refused`, quelle que soit la raison.
 */
export type ServerErrorCode =
  | 'malformed'
  | 'tooLarge'
  | 'rateLimited'
  | 'serverFull'
  | 'roomNotFound'
  | 'roomFull'
  | 'roomStarted'
  | 'notInRoom'
  | 'alreadyInRoom'
  | 'notCreator'
  | 'notEnoughPlayers'
  | 'wrongPhase'
  | 'badSession'
  | 'noHq'
  | 'replaced';

export type RoomPhase = 'lobby' | 'placement' | 'playing' | 'ended';

export interface RoomPlayerView {
  readonly id: PlayerId;
  readonly name: string;
  /** Indice de couleur (0 à 7, ordre du GDD) : position dans le salon, puis dans la partie. */
  readonly color: number;
  readonly connected: boolean;
  /** Placement : QG validé. Ne dit jamais où. */
  readonly ready: boolean;
  /** A quitté la partie. */
  readonly left: boolean;
}

export interface RoomView {
  readonly id: string;
  readonly phase: RoomPhase;
  readonly creator: PlayerId;
  readonly you: PlayerId;
  readonly players: readonly RoomPlayerView[];
  /** Temps restant de la phase en cours (placement ou tour), en millisecondes. */
  readonly phaseEndsInMs: number | null;
  /** Son propre QG pendant le placement (jamais celui des autres). */
  readonly yourHq: CellCoord | null;
}

export interface PushView {
  readonly id: number;
  readonly targetCell: number;
  /** Troupes engagées : seulement pour ses propres poussées. */
  readonly troops: number | null;
}

export interface GamePlayerView {
  readonly id: PlayerId;
  readonly hqCell: number;
  readonly territoryShare: number;
  readonly pushes: readonly PushView[];
}

/** Ressources du joueur qui reçoit la vue. */
export interface OwnView {
  readonly index: number;
  readonly reserve: number;
  readonly reserveCap: number;
  readonly money: number;
}

export interface PlaceView {
  readonly cell: number;
  readonly type: PlaceType;
  readonly garrison: number;
}

/** Ce qu'un joueur voit de la partie, produit uniquement par `viewFor`. */
export interface GameView {
  readonly mapId: string;
  readonly turn: number;
  readonly turnsPerGame: number;
  readonly over: boolean;
  /** `null` pour un spectateur (joueur sans place dans la partie). */
  readonly own: OwnView | null;
  readonly players: readonly GamePlayerView[];
  /** Propriétaire de chaque cellule, codé par plages (`encodeRuns`). */
  readonly ownerRuns: readonly number[];
  readonly places: readonly PlaceView[];
  readonly ranking: readonly RankingEntry[] | null;
}

/** Ordre accepté, en attente du prochain tour. */
export interface PendingOrderView {
  readonly target: CellCoord;
  readonly share: number;
}

export type ServerMessage =
  /** Identité du joueur dans le salon : envoyée à lui seul. */
  | {
      readonly type: 'session';
      readonly roomId: string;
      readonly playerId: PlayerId;
      readonly token: string;
    }
  | { readonly type: 'room'; readonly room: RoomView }
  /** Réponse à `placeHq` : la cellule retenue (l'ancienne si refusée). */
  | {
      readonly type: 'placement';
      readonly result: 'accepted' | 'refused';
      readonly hq: CellCoord | null;
    }
  | {
      readonly type: 'game';
      readonly view: GameView;
      readonly nextTurnInMs: number | null;
      readonly pending: readonly PendingOrderView[];
      /** Ordres refusés à la résolution du dernier tour. */
      readonly rejected: readonly OrderErrorCode[];
    }
  | { readonly type: 'order'; readonly result: 'accepted' }
  | { readonly type: 'order'; readonly result: 'rejected'; readonly code: OrderErrorCode }
  | { readonly type: 'left' }
  | { readonly type: 'error'; readonly code: ServerErrorCode };
