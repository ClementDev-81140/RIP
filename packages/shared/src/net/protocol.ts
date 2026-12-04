/**
 * Protocole réseau V2 entre le client et le serveur (GDD v2 « Modes et options », « Communication »).
 *
 * Transporté par Socket.io : un seul évènement par sens (`CLIENT_EVENT_`, `SERVER_EVENT_`), dont
 * la charge est un message typé par son champ `type`. Le client n'envoie que des intentions ; le
 * serveur est la seule autorité.
 *
 * Le **salon et les options de création sont conservés de v1** (GDD v2 « À conserver ») : createRoom,
 * createSolo, setRoomOptions, setColor, joinRoom, resume, leaveRoom, launch, phases lobby → placement
 * → playing → ended. Ce qui change est l'état de partie et les ordres, adaptés au damier de zones :
 * - les coordonnées sont des **indices de zone** (pas de cellules),
 * - pas d'expansion par clic, pas de réserve de troupes, pas de micro-ticks (GDD v2 « À supprimer »),
 * - les ordres V2 : déplacement zone par zone, recrutement, construction, démolition, fusion,
 *   détachement, choix de bataille Attaquer/Tenir/Fuir, diplomatie.
 */
import type {
  BattleChoice,
  BattalionType,
  Composition,
  PlaceType,
  PlayerId,
  Posture,
} from '../types.ts';
import type {
  BattleReport,
  DiplomacyState,
  GameOutcome,
  OrderErrorCode,
  RankingEntry,
  TurnResult,
} from '../sim/state.ts';
import type { MapId } from '../maps.ts';
import type { EmojiId, PhraseId } from './phrases.ts';

/**
 * Version 2 du protocole. Les anciennes parties v1 ne sont pas compatibles : la simulation et l'état
 * ont été refaits (GDD v2 « Ce qui change par rapport à la v1 »).
 */
export const PROTOCOL_VERSION_ = 2;

/** Horloge, modes, bots et options de salon : conservés de v1 (GDD v2 « À conserver »). */
import type {
  GameMode,
  BotProfile,
  RoomOptions,
  RoomPhase,
  RoomPlayerView,
} from './roomProtocol.ts';
export type {
  GameMode,
  BotPersonality,
  BotDifficulty,
  BotProfile,
  RoomOptions,
  RoomPhase,
  RoomPlayerView,
} from './roomProtocol.ts';
export { GAME_MODES, BOT_PERSONALITIES, BOT_DIFFICULTIES } from './roomProtocol.ts';

/** Évènement Socket.io des messages du client vers le serveur (V2). */
export const CLIENT_EVENT_ = 'c2';
/** Évènement Socket.io des messages du serveur vers le client (V2). */
export const SERVER_EVENT_ = 's2';

export type ClientMessage =
  /** Crée un salon et y entre comme créateur, avec sa couleur (0 à 7). */
  | ({
      readonly type: 'createRoom';
      readonly name: string;
      readonly mode: GameMode;
      readonly color: number;
    } & RoomOptions)
  /** Partie solo contre des bots (GDD v2 « Solo et bots »). */
  | {
      readonly type: 'createSolo';
      readonly name: string;
      readonly mode: GameMode;
      readonly bots: readonly BotProfile[];
      readonly map: MapId;
      readonly turnSeconds: number;
      readonly color: number;
    }
  /** Le créateur change les options du salon, dans la salle d'attente seulement. */
  | ({ readonly type: 'setRoomOptions' } & RoomOptions)
  /** Change sa couleur dans la salle d'attente. */
  | { readonly type: 'setColor'; readonly color: number }
  /** Rejoint un salon par son lien. */
  | { readonly type: 'joinRoom'; readonly roomId: string; readonly name: string }
  /** Reprend sa place après un rechargement ou une coupure, avec le jeton de session. */
  | { readonly type: 'resume'; readonly roomId: string; readonly token: string }
  /** Quitte le salon (en partie : abandonne sa place). */
  | { readonly type: 'leaveRoom' }
  /** Le créateur lance la partie : début du choix des positions de départ. */
  | { readonly type: 'launch' }
  /** Choisit une position de départ pendant le placement (index dans les positions prédéfinies). */
  | { readonly type: 'chooseStart'; readonly startIndex: number }
  /** Valide (ou dévalide) sa position de départ pendant le placement. */
  | { readonly type: 'setReady'; readonly ready: boolean }
  /** Ordre de déplacement zone par zone (GDD v2 « Les ordres »). */
  | {
      readonly type: 'move';
      readonly battalion: number;
      readonly destination: number;
      readonly waypoints: readonly number[];
      readonly arrivalPosture: Posture;
      readonly fleeThreshold: number;
    }
  /** Recrute un bataillon à un camp ou au QG (GDD v2 « Recruter »). */
  | { readonly type: 'recruit'; readonly men: Composition; readonly at: number }
  /** Choix de bataille secret pour un bataillon en zone disputée (GDD v2 « Les trois choix »). */
  | { readonly type: 'battleChoice'; readonly battalion: number; readonly choice: BattleChoice }
  /** Construit un bâtiment lourd (GDD v2 « Bâtiments lourds »). */
  | {
      readonly type: 'build';
      readonly building: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
      readonly zone: number;
    }
  /** Fait bâtir une structure légère par un bataillon de génie (GDD v2 « Structures légères »). */
  | {
      readonly type: 'buildLight';
      readonly battalion: number;
      readonly structure: 'fortifiedPost' | 'roadblock' | 'woodenWall' | 'bridge';
      readonly zone: number;
    }
  /** Rase un bâtiment ou une structure (GDD v2 « Destruction »). */
  | { readonly type: 'demolish'; readonly zone: number; readonly battalion?: number | undefined }
  /** Fusionne deux bataillons de la même zone (GDD v2 « Fusion »). */
  | { readonly type: 'merge'; readonly battalion: number; readonly into: number }
  /** Détache une part des hommes en un nouveau bataillon (GDD v2 « Bataillons »). */
  | { readonly type: 'split'; readonly battalion: number; readonly share: number }
  /** Diplomatie (GDD v2 « Diplomatie et trahison ») : ordres appliqués au tour suivant. */
  | {
      readonly type: 'proposePact';
      readonly to: PlayerId;
      readonly pact: 'nonAggression' | 'alliance';
    }
  | { readonly type: 'answerPact'; readonly from: PlayerId; readonly accept: boolean }
  | {
      readonly type: 'breakPact';
      readonly with: PlayerId;
      readonly mode?: 'betray' | 'notice' | 'downgrade';
    }
  /** Phrase enregistrée ou emoji (GDD v2 « Communication »). */
  | { readonly type: 'say'; readonly phrase: PhraseId; readonly to: PlayerId | null }
  | { readonly type: 'emoji'; readonly emoji: EmojiId; readonly to: PlayerId | null }
  /** Ping sur la carte, vu de ses alliés seulement, avec une phrase d'ordre facultative. */
  | { readonly type: 'ping'; readonly zone: number; readonly phrase: PhraseId | null };

export type ClientMessageV2Type = ClientMessage['type'];

// ---------------------------------------------------------------------------------------------
// Serveur → client
// ---------------------------------------------------------------------------------------------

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
  | 'noStart'
  | 'replaced'
  | 'spectator'
  | 'pingCooldown'
  | 'messageCooldown'
  | 'invalidRecipient'
  | 'colorTaken'
  | 'invalidOptions'
  /** Erreur interne du serveur (un bug), journalisée ; la partie continue. */
  | 'internal';

/**
 * Vue d'un salon V2 : identique à v1 sauf que le placement est par position de départ prédéfinie
 * (pas de QG à poser cellule par cellule). `yourStart` est l'index de la position choisie (-1 si
 * non choisie).
 */
export interface RoomView {
  readonly id: string;
  readonly map: MapId;
  readonly maxPlayers: number;
  readonly turnSeconds: number;
  readonly mode: GameMode;
  readonly phase: RoomPhase;
  readonly creator: PlayerId;
  readonly you: PlayerId;
  readonly players: readonly RoomPlayerView[];
  readonly phaseEndsInMs: number | null;
  readonly phaseEndsAt: number | null;
  /** Sa propre position de départ choisie (index), -1 si non choisie. Ne dit jamais celle des autres. */
  readonly yourStart: number;
}

// --- Vue de partie (adaptée au damier de zones) -------------------------------------------------

/** Position de départ prédéfinie vue par le joueur (conservée : positions visibles, GDD v2). */
export interface StartView {
  readonly index: number;
  readonly zone: number;
}

/** Ce qu'un joueur voit de la partie, produit uniquement par `viewFor`. */
export interface GameView {
  readonly mapId: string;
  readonly turn: number;
  /** Limite de tours optionnelle, `null` si désactivée (GDD v2 « Limite de tours »). */
  readonly turnLimit: number | null;
  readonly over: boolean;
  /** `null` pour un spectateur. */
  readonly own: OwnView | null;
  readonly players: readonly GamePlayerView[];
  /** Propriétaire de chaque zone, codé par plages (`encodeRuns`). Public sous brouillard. */
  readonly ownerRuns: readonly number[];
  readonly places: readonly PlaceView[];
  /** Positions de départ prédéfinies (visibles, GDD v2 « Positions »). */
  readonly starts: readonly StartView[];
  readonly ranking: readonly RankingEntry[] | null;
  /** Ses bataillons. */
  readonly battalions: readonly OwnBattalionView[];
  /** Bataillons ennemis vus pendant le dernier tour (brouillard). */
  readonly seen: readonly SeenBattalionView[];
  /** Batailles du dernier tour qui le concernent ou qu'il a vues. */
  readonly battles: readonly BattleReport[];
  /** Bâtiments et structures connus. */
  readonly buildings: readonly BuildingView[];
  readonly structures: readonly StructureView[];
  /** Joueur éliminé ou hors de la partie : il voit tout. */
  readonly spectator: boolean;
  /** Bataillons alliés : vus en entier (vision partagée, non transitive). */
  readonly allies: readonly AllyBattalionView[];
  readonly diplomacy: DiplomacyView;
  /** Journal d'événements public, du plus ancien au plus récent. */
  readonly log: readonly import('../sim/state.ts').PublicEvent[];
  readonly outcome: GameOutcome | null;
}

/** Ressources du joueur qui reçoit la vue (Argent seul, GDD v2 « Économie »). */
export interface OwnView {
  readonly index: number;
  /** Argent (ressource unique). */
  readonly money: number;
  /** Limites données par ses bâtiments. */
  readonly limits: OwnLimitsView;
}

export interface OwnLimitsView {
  readonly maxStrength: number;
  readonly lockedTypes: readonly BattalionType[];
}

/** Un de ses propres bataillons : tout est connu. */
export interface OwnBattalionView {
  readonly id: number;
  readonly men: Composition;
  readonly zone: number;
  /** Itinéraire restant, prochaine zone en tête. */
  readonly path: readonly number[];
  readonly arrivalPosture: Posture | null;
  readonly lastChoice: BattleChoice | null;
  readonly fleeThreshold: number;
  readonly routed: boolean;
  readonly holdingTurns: number;
  readonly battleStartMen: number;
  readonly experience: number;
  readonly disorganized: boolean;
  /** Indique si ce bataillon peut choisir une action de bataille. */
  readonly inBattle: boolean;
}

/** Bataillon allié : vu en entier (vision partagée). */
export interface AllyBattalionView {
  readonly id: number;
  readonly owner: number;
  readonly men: Composition;
  readonly zone: number;
  readonly routed: boolean;
}

/**
 * Bataillon ennemi vu (GDD v2 « Vision et brouillard ») : seulement une taille approximative et le
 * type dominant, et sa zone vue à la fin du tour (-1 sinon). Jamais sa composition exacte.
 */
export interface SeenBattalionView {
  readonly id: number;
  readonly owner: number;
  readonly approxStrength: number;
  readonly dominantType: BattalionType;
  /** Zone vue à la fin du tour (-1 : plus vu). */
  readonly zone: number;
  readonly routed: boolean;
}

/** Bâtiment lourd connu du joueur : les siens toujours, ceux des autres quand leur zone est vue. */
export interface BuildingView {
  readonly id: number;
  readonly type: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
  readonly owner: number;
  readonly zone: number;
  readonly level: number;
  readonly hp: number;
  readonly buildTurnsLeft: number;
  readonly ruined: boolean;
}

/** Structure légère connue du joueur (mêmes règles de vision que les bâtiments). */
export interface StructureView {
  readonly id: number;
  readonly type: 'fortifiedPost' | 'roadblock' | 'woodenWall' | 'bridge';
  readonly owner: number;
  readonly zone: number;
  readonly progress: number;
  readonly hp: number;
  readonly builder: number;
}

export interface PlaceView {
  readonly zone: number;
  readonly type: PlaceType;
  readonly garrison: number;
  readonly max: number;
}

export interface GamePlayerView {
  readonly id: PlayerId;
  readonly hqZone: number;
  /** Part des zones franchissables tenues. */
  readonly zoneShare: number;
  readonly eliminatedTurn: number;
  readonly lastStand: number;
  readonly betrayals: number;
  /** Relation avec le joueur qui reçoit la vue (`none` pour lui-même). */
  readonly relation: 'none' | 'neutral' | 'allied' | 'hostile';
  readonly inactive: boolean;
}

export interface DiplomacyView {
  readonly pacts: readonly {
    readonly a: number;
    readonly b: number;
    readonly kind: 'nonAggression' | 'alliance';
    readonly sinceTurn: number;
    readonly lastTurn: number;
    readonly noticeEndsAt?: number;
  }[];
  readonly betrayals: readonly number[];
  readonly proposals: readonly {
    readonly from: number;
    readonly to: number;
    readonly kind: 'nonAggression' | 'alliance';
    readonly lastTurn: number;
  }[];
  readonly cooldowns: readonly { readonly player: number; readonly turn: number }[];
}

/** Ordre accepté, en attente du prochain tour. */
export type PendingOrderView =
  | {
      readonly type: 'move';
      readonly battalion: number;
      readonly path: readonly number[];
      readonly arrivalPosture: Posture;
    }
  | { readonly type: 'recruit'; readonly men: Composition; readonly at: number }
  | { readonly type: 'battleChoice'; readonly battalion: number; readonly choice: BattleChoice }
  | {
      readonly type: 'build';
      readonly building: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
      readonly zone: number;
    }
  | {
      readonly type: 'buildLight';
      readonly battalion: number;
      readonly structure: 'fortifiedPost' | 'roadblock' | 'woodenWall' | 'bridge';
      readonly zone: number;
    }
  | { readonly type: 'demolish'; readonly zone: number; readonly battalion: number | null }
  | { readonly type: 'merge'; readonly battalion: number; readonly into: number }
  | { readonly type: 'split'; readonly battalion: number; readonly share: number }
  | {
      readonly type: 'proposePact';
      readonly to: PlayerId;
      readonly pact: 'nonAggression' | 'alliance';
    }
  | { readonly type: 'answerPact'; readonly from: PlayerId; readonly accept: boolean }
  | {
      readonly type: 'breakPact';
      readonly with: PlayerId;
      readonly mode?: 'betray' | 'notice' | 'downgrade';
    };

/** Message reçu d'un joueur (phrase, emoji ou ping), relayé par le serveur. */
export type ChatView =
  | {
      readonly kind: 'say';
      readonly from: PlayerId;
      readonly phrase: PhraseId;
      readonly to: PlayerId | null;
    }
  | {
      readonly kind: 'emoji';
      readonly from: PlayerId;
      readonly emoji: EmojiId;
      readonly to: PlayerId | null;
    }
  | {
      readonly kind: 'ping';
      readonly from: PlayerId;
      readonly zone: number;
      readonly phrase: PhraseId | null;
    };

export type ServerMessage =
  /** Identité du joueur dans le salon : envoyée à lui seul. */
  | {
      readonly type: 'session';
      readonly roomId: string;
      readonly playerId: PlayerId;
      readonly token: string;
    }
  | { readonly type: 'room'; readonly room: RoomView }
  /** Réponse à `chooseStart` : l'index retenu (l'ancien si refusé). */
  | {
      readonly type: 'placement';
      readonly result: 'accepted' | 'refused';
      readonly startIndex: number;
    }
  | {
      readonly type: 'game';
      readonly view: GameView;
      /** Temps avant la prochaine résolution, en millisecondes réelles. */
      readonly nextTurnInMs: number | null;
      readonly nextTurnAt: number | null;
      readonly now: number;
      readonly pending: readonly PendingOrderView[];
      /** Codes des ordres refusés à la résolution du dernier tour. */
      readonly rejected: readonly OrderErrorCode[];
    }
  | { readonly type: 'order'; readonly result: 'accepted' }
  | { readonly type: 'order'; readonly result: 'rejected'; readonly code: OrderErrorCode }
  | { readonly type: 'chat'; readonly chat: ChatView }
  | { readonly type: 'left' }
  | { readonly type: 'error'; readonly code: ServerErrorCode };

/** Rapport de tour V2, tel que le serveur le conserve pour le client (filtré par `viewFor`). */
export type { TurnResult };
export type { DiplomacyState };
