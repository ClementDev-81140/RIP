/**
 * Protocole réseau entre le client et le serveur (jalon M4), transporté par Socket.io : un seul
 * évènement par sens (`CLIENT_EVENT`, `SERVER_EVENT`), dont la charge est un message typé par son
 * champ `type`. Le client n'envoie que des intentions ; le serveur est la seule autorité.
 */
import type {
  BattalionType,
  CellCoord,
  HeavyBuildingType,
  LightStructureType,
  PlaceType,
  PlayerId,
  Posture,
} from '../types.ts';
import type {
  BreakMode,
  CombatOutcome,
  Composition,
  GameOutcome,
  ModifierState,
  OrderErrorCode,
  PactKind,
  PublicEvent,
  Relation,
  SiegeReport,
  StructureEvent,
  WithdrawCondition,
} from '../sim/state.ts';
import type { MapId } from '../maps.ts';
import type { EmojiId, PhraseId } from './phrases.ts';
import type { RankingEntry } from '../sim/state.ts';

/**
 * Version 9 (jalon M10-bis) : options de partie à la création (carte, nombre de joueurs, durée du
 * tour, couleur), `setRoomOptions` et `setColor` dans la salle d'attente, options et couleur de
 * chacun dans `RoomView`.
 */
export const PROTOCOL_VERSION = 9;

/** Horloge d'une partie (GDD § Horloge et modes de jeu) : 30 s par tour, ou une heure de 8 h à 22 h. */
export type GameMode = 'realtime' | 'async';
export const GAME_MODES: readonly GameMode[] = ['realtime', 'async'];

/**
 * Personnalités des bots de jeu (GDD § Inactifs et bots). Le bot gardien n'en est pas une : il
 * remplace un joueur absent, il ne se choisit pas.
 */
export const BOT_PERSONALITIES = ['pacifist', 'opportunist', 'warmonger', 'strategist'] as const;
export type BotPersonality = (typeof BOT_PERSONALITIES)[number];
/** Difficulté : qualité du jeu militaire seulement, jamais l'honnêteté du bot. */
export const BOT_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export interface BotProfile {
  readonly personality: BotPersonality;
  readonly difficulty: BotDifficulty;
}

/** Évènement Socket.io des messages du client vers le serveur. */
export const CLIENT_EVENT = 'c';
/** Évènement Socket.io des messages du serveur vers le client. */
export const SERVER_EVENT = 's';

// ---------------------------------------------------------------------------------------------
// Client → serveur
// ---------------------------------------------------------------------------------------------

/**
 * Options d'un salon choisies par son créateur (jalon M10-bis, DÉFAUT Q91 et Q92) : carte, nombre
 * de joueurs au plus (2 à la capacité de la carte) et durée d'un tour en temps réel (sans effet en
 * asynchrone, qui garde son calendrier). Figées au lancement.
 */
export interface RoomOptions {
  readonly map: MapId;
  readonly maxPlayers: number;
  readonly turnSeconds: number;
}

export type ClientMessage =
  /** Crée un salon et y entre comme créateur, avec sa couleur (0 à 7, DÉFAUT Q93). */
  | ({
      readonly type: 'createRoom';
      readonly name: string;
      readonly mode: GameMode;
      readonly color: number;
    } & RoomOptions)
  /**
   * Partie solo (jalon M9) : un salon avec 1 bot à la capacité de la carte moins un, dont le
   * placement des QG commence tout de suite. Les bots posent leur QG au hasard à la fin du
   * placement et prennent les couleurs libres. Le nombre de joueurs est celui des bots plus un.
   */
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
  /**
   * Change sa couleur dans la salle d'attente : une couleur libre, sinon `colorTaken` (premier
   * arrivé, premier servi).
   */
  | { readonly type: 'setColor'; readonly color: number }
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
  | { readonly type: 'expand'; readonly target: CellCoord; readonly share: number }
  /**
   * Recrute un bataillon (GDD § Bataillons), appliqué au tour suivant comme tous les ordres, à un
   * de ses camps de troupes (`at`, ou le premier), ou au QG tant qu'il n'a pas de camp.
   */
  | { readonly type: 'recruit'; readonly men: Composition; readonly at?: CellCoord | undefined }
  /** Lance un bâtiment lourd, l'améliore ou relève une ruine (GDD § Bâtiments lourds). */
  | { readonly type: 'build'; readonly building: HeavyBuildingType; readonly at: CellCoord }
  /** Fait bâtir une structure légère par un bataillon de génie (GDD § Structures légères). */
  | {
      readonly type: 'buildLight';
      readonly battalion: number;
      readonly structure: LightStructureType;
      readonly at: CellCoord;
    }
  /** Rase un de ses bâtiments (sans bataillon) ou envoie un bataillon frapper une structure. */
  | { readonly type: 'demolish'; readonly at: CellCoord; readonly battalion?: number | undefined }
  /** Annule un chantier, une démolition, ou la cible de démolition d'un bataillon. */
  | { readonly type: 'cancel'; readonly at: CellCoord; readonly battalion?: number | undefined }
  /**
   * Déplace un bataillon vers une destination, par des points de passage éventuels, avec la
   * posture à l'arrivée, la condition et le lieu de repli (GDD § Ordres du joueur).
   */
  | {
      readonly type: 'move';
      readonly battalion: number;
      readonly destination: CellCoord;
      readonly waypoints: readonly CellCoord[];
      readonly arrivalPosture?: Posture | undefined;
      readonly withdraw?: WithdrawCondition | undefined;
      /** `null` : le lieu ami le plus proche. */
      readonly retreatTo?: CellCoord | null | undefined;
    }
  /** Fixe la condition et le lieu de repli d'un bataillon. */
  | {
      readonly type: 'setWithdraw';
      readonly battalion: number;
      readonly withdraw: WithdrawCondition;
      readonly retreatTo: CellCoord | null;
    }
  /** Détache une part des hommes (de certains types, ou de tous si la liste est vide). */
  | {
      readonly type: 'split';
      readonly battalion: number;
      readonly share: number;
      readonly types: readonly BattalionType[];
    }
  /** Fond un bataillon dans un autre, sur la même cellule. */
  | { readonly type: 'merge'; readonly battalion: number; readonly into: number }
  /** Change la posture d'un bataillon. */
  | { readonly type: 'setPosture'; readonly battalion: number; readonly posture: Posture }
  /** Diplomatie (GDD § Diplomatie) : ordres appliqués au tour suivant, avant les combats. */
  | { readonly type: 'proposePact'; readonly to: PlayerId; readonly pact: PactKind }
  | { readonly type: 'answerPact'; readonly from: PlayerId; readonly accept: boolean }
  | { readonly type: 'breakPact'; readonly with: PlayerId; readonly mode: BreakMode }
  | {
      readonly type: 'trade';
      readonly to: PlayerId;
      readonly money: number;
      readonly troops: number;
    }
  /**
   * Phrase enregistrée ou emoji (GDD § Communication) : à un joueur (`to`), ou à tous (`null`).
   * Relayé tout de suite, hors des ordres du tour.
   */
  | { readonly type: 'say'; readonly phrase: PhraseId; readonly to: PlayerId | null }
  | { readonly type: 'emoji'; readonly emoji: EmojiId; readonly to: PlayerId | null }
  /** Ping sur la carte, vu de ses alliés seulement, avec une phrase d'ordre facultative. */
  | { readonly type: 'ping'; readonly cell: CellCoord; readonly phrase: PhraseId | null };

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
  | 'replaced'
  | 'spectator'
  | 'pingCooldown'
  | 'messageCooldown'
  | 'invalidRecipient'
  | 'colorTaken'
  | 'invalidOptions'
  /** Erreur interne du serveur (un bug), journalisée ; la partie continue. */
  | 'internal';

export type RoomPhase = 'lobby' | 'placement' | 'playing' | 'ended';

export interface RoomPlayerView {
  readonly id: PlayerId;
  readonly name: string;
  /**
   * Indice de couleur (0 à 7, ordre du GDD) choisi par le joueur, unique dans le salon. Il suit
   * le joueur, pas sa place (DÉFAUT Q93).
   */
  readonly color: number;
  readonly connected: boolean;
  /** Placement : QG validé. Ne dit jamais où. */
  readonly ready: boolean;
  /** A quitté la partie. */
  readonly left: boolean;
  /** Bot de jeu (signalé comme tel dans l'interface), `null` pour un humain. */
  readonly bot: BotProfile | null;
}

export interface RoomView extends RoomOptions {
  readonly id: string;
  readonly mode: GameMode;
  readonly phase: RoomPhase;
  readonly creator: PlayerId;
  readonly you: PlayerId;
  readonly players: readonly RoomPlayerView[];
  /** Temps restant de la phase en cours (placement ou tour), en millisecondes réelles. */
  readonly phaseEndsInMs: number | null;
  /**
   * Heure de la fin de la phase (millisecondes depuis l'époque Unix, horloge du jeu, accélérée en
   * développement) : le client en tire l'heure de Paris affichée en asynchrone (jalon M9).
   */
  readonly phaseEndsAt: number | null;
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
  /** Tour de l'élimination, -1 en jeu. */
  readonly eliminatedTurn: number;
  /** Tours de dernier souffle restants, -1 avec du territoire. */
  readonly lastStand: number;
  /** Compteur de trahisons (badge « traître »). */
  readonly betrayals: number;
  /** Relation avec le joueur qui reçoit la vue (`none` pour lui-même). */
  readonly relation: Relation;
  /** Absent, joué par le bot gardien : son partenaire peut quitter le pacte sans malus. */
  readonly inactive: boolean;
}

/** Bataillon allié : vu en entier, à chaque micro-tick (vision partagée). */
export interface AllyBattalionView {
  readonly id: number;
  readonly owner: number;
  readonly men: Composition;
  readonly cell: number;
  readonly posture: Posture;
  readonly routed: boolean;
  readonly track: readonly number[];
}

/** Diplomatie vue par un joueur. Les tours sont des numéros de tour (1 à 36). */
export interface DiplomacyView {
  /** Pactes en cours (publics). `lastTurn` : dernier tour de paix d'un PNA dénoncé, -1 sinon. */
  readonly pacts: readonly {
    readonly a: number;
    readonly b: number;
    readonly kind: PactKind;
    readonly sinceTurn: number;
    readonly lastTurn: number;
  }[];
  readonly betrayals: readonly number[];
  /** Propositions reçues et faites par le joueur ; `lastTurn` : dernier tour pour répondre. */
  readonly proposals: readonly {
    readonly from: number;
    readonly to: number;
    readonly kind: PactKind;
    readonly lastTurn: number;
  }[];
  /** Prochain tour où le joueur peut refaire une proposition à ce joueur. */
  readonly nextProposalTurns: readonly { readonly player: number; readonly turn: number }[];
  /** Après une trahison : premier tour où un pacte redevient possible avec ce joueur. */
  readonly cooldowns: readonly { readonly player: number; readonly turn: number }[];
  /** Malus de trahison et bonus de victime (publics) ; `lastTurn` : dernier tour d'effet. */
  readonly modifiers: readonly (Pick<ModifierState, 'player' | 'reason' | 'attack' | 'defense'> & {
    readonly lastTurn: number;
  })[];
  /** Délais de départ qui concernent le joueur ; `lastTurn` : dernier tour pour partir. */
  readonly graces: readonly {
    readonly guest: number;
    readonly host: number;
    readonly lastTurn: number;
  }[];
  /** Ce que le joueur peut encore envoyer ce tour. */
  readonly allowance: { readonly money: number; readonly troops: number } | null;
}

/** Seuil de victoire (GDD § Information publique : prochain palier et temps restant). */
export interface VictoryView {
  /** Seuil du tour qui se joue. */
  readonly threshold: number;
  readonly next: { readonly share: number; readonly fromTurn: number } | null;
  readonly turnsLeft: number;
  readonly alertShares: readonly number[];
}

/** Ressources du joueur qui reçoit la vue. */
export interface OwnView {
  readonly index: number;
  readonly reserve: number;
  readonly reserveCap: number;
  readonly money: number;
  /** Troupes engagées : poussées en cours et hommes des bataillons. */
  readonly engaged: number;
  /** Entretien de ses bataillons au prochain tour, en Argent (dépôts compris). */
  readonly upkeep: number;
  readonly limits: OwnLimitsView;
}

/** Un de ses propres bataillons : tout est connu. */
export interface OwnBattalionView {
  readonly id: number;
  readonly men: Composition;
  readonly cell: number;
  /** Itinéraire restant, prochaine cellule en tête. */
  readonly path: readonly number[];
  readonly posture: Posture;
  readonly experience: number;
  readonly disorganization: number;
  /** Cellule à chaque micro-tick du dernier tour (une seule si le bataillon vient d'apparaître). */
  readonly track: readonly number[];
  readonly arrivalPosture: Posture | null;
  readonly withdraw: WithdrawCondition;
  /** Lieu de repli (cellule), -1 : le lieu ami le plus proche. */
  readonly retreatTo: number;
  /** En déroute : n'obéit plus jusqu'à son lieu de repli. */
  readonly routed: boolean;
  /** Tours consécutifs au contact (0 : hors combat). */
  readonly contactTurns: number;
  /** Tours tenus sans bouger (bonus de défense, retranché à partir de 2). */
  readonly holdingTurns: number;
  /** Effectif au début du combat en cours (0 hors combat). */
  readonly combatStartMen: number;
  /** Cellule de la structure qu'il démolit (-1 : aucune). */
  readonly demolishTarget: number;
  /**
   * Rapport de force estimé contre les ennemis vus à portée à la fin du tour (puissance ennemie ÷
   * la sienne), en fourchette ; `null` si aucun ennemi n'est vu à portée (DÉFAUT Q64).
   */
  readonly estimate: ForceRange | null;
}

/** Fourchette d'une estimation (bornes basse et haute). */
export interface ForceRange {
  readonly low: number;
  readonly high: number;
}

/**
 * Bataillon ennemi vu (DÉFAUT Q55) : seulement une taille approximative et le type dominant,
 * et sa cellule aux micro-ticks où il était vu (-1 sinon). Jamais sa composition exacte.
 */
export interface SeenBattalionView {
  readonly id: number;
  readonly owner: number;
  readonly approxStrength: number;
  readonly dominantType: BattalionType;
  readonly track: readonly number[];
  /**
   * Puissance estimée (hommes × attaque), en fourchette : plus large s'il n'était plus vu à la fin
   * du tour (DÉFAUT Q64).
   */
  readonly power: ForceRange;
  /** Posture « tenir » depuis au moins 2 tours ou en forêt : une charge échouerait (vu seulement). */
  readonly entrenched: boolean;
  /** En déroute (vu). */
  readonly routed: boolean;
}

/**
 * Évènement de combat du dernier tour, tel que le joueur le connaît (DÉFAUT Q63) : ses propres
 * pertes exactes ; celles d'un ennemi arrondies à 5 hommes et son effectif approximatif.
 */
export interface BattalionCombatView {
  readonly kind: 'battalion';
  readonly battalion: number;
  readonly owner: number;
  readonly cell: number;
  /** Effectif au début du tour (approximatif pour un ennemi). */
  readonly menBefore: number;
  readonly dominantType: BattalionType;
  /** Pertes du tour (arrondies pour un ennemi). */
  readonly lost: number;
  readonly enemies: readonly number[];
  readonly outcome: CombatOutcome;
  readonly ambushed: boolean;
  readonly flanked: boolean;
  readonly failedCharge: boolean;
  readonly shelled: boolean;
}

export type CombatEventView = BattalionCombatView | SiegeReport;

/**
 * Bâtiment lourd connu du joueur (DÉFAUT Q66) : les siens toujours, ceux des autres quand leur
 * cellule est vue à la fin du tour.
 */
export interface BuildingView {
  readonly id: number;
  readonly type: HeavyBuildingType;
  readonly owner: number;
  readonly cell: number;
  readonly level: number;
  /** Solidité restante et maximale (200 par niveau). */
  readonly hp: number;
  readonly buildTurnsLeft: number;
  /** Tours de chantier du niveau en cours (pour la jauge), 0 sans chantier. */
  readonly buildTurns: number;
  readonly razing: number;
  readonly ruined: boolean;
}

/** Structure légère connue du joueur (mêmes règles de vision que les bâtiments). */
export interface StructureView {
  readonly id: number;
  readonly type: LightStructureType;
  /** -1 : pont réel de la carte endommagé. */
  readonly owner: number;
  readonly cells: readonly number[];
  readonly progress: number;
  readonly hp: number;
  readonly maxHp: number;
  /** Bataillon du chantier (seulement pour les siens, -1 sinon). */
  readonly builder: number;
  readonly razing: number;
}

/** Limites du joueur données par ses bâtiments (camp, atelier, postes de commandement). */
export interface OwnLimitsView {
  readonly maxStrength: number;
  readonly maxPushes: number;
  readonly lockedTypes: readonly BattalionType[];
  /** Démolitions en cours, et le maximum simultané. */
  readonly razes: number;
  readonly maxRazes: number;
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
  /** Ses bataillons. */
  readonly battalions: readonly OwnBattalionView[];
  /** Bataillons ennemis vus pendant le dernier tour (brouillard : `viewFor` seul en décide). */
  readonly seen: readonly SeenBattalionView[];
  /** Combats du dernier tour qui le concernent ou qu'il a vus. */
  readonly combats: readonly CombatEventView[];
  /** Bâtiments et structures connus (les siens, et ceux vus à la fin du tour). */
  readonly buildings: readonly BuildingView[];
  readonly structures: readonly StructureView[];
  /** Cellules des ponts réels détruits (redevenus rivière), connues de tous comme le territoire. */
  readonly brokenBridges: readonly number[];
  /** Chantiers finis, structures prises ou détruites du dernier tour qui le concernent ou vues. */
  readonly structureEvents: readonly StructureEvent[];
  /** Joueur éliminé ou hors de la partie : il voit tout. */
  readonly spectator: boolean;
  readonly allies: readonly AllyBattalionView[];
  readonly diplomacy: DiplomacyView;
  /** Journal d'événements public, du plus ancien au plus récent. */
  readonly log: readonly PublicEvent[];
  readonly outcome: GameOutcome | null;
  readonly victory: VictoryView;
}

/**
 * Ordre accepté, en attente du prochain tour. Pour un déplacement, `path` est l'itinéraire
 * calculé par le serveur, à afficher tout de suite.
 */
export type PendingOrderView =
  | { readonly type: 'expand'; readonly target: CellCoord; readonly share: number }
  | { readonly type: 'recruit'; readonly men: Composition; readonly at: CellCoord | null }
  | { readonly type: 'build'; readonly building: HeavyBuildingType; readonly at: CellCoord }
  | {
      readonly type: 'buildLight';
      readonly battalion: number;
      readonly structure: LightStructureType;
      readonly at: CellCoord;
    }
  | { readonly type: 'demolish'; readonly at: CellCoord; readonly battalion: number | null }
  | { readonly type: 'cancel'; readonly at: CellCoord; readonly battalion: number | null }
  | {
      readonly type: 'move';
      readonly battalion: number;
      readonly path: readonly number[];
      readonly arrivalPosture: Posture | null;
    }
  | {
      readonly type: 'setWithdraw';
      readonly battalion: number;
      readonly withdraw: WithdrawCondition;
      readonly retreatTo: number;
    }
  | {
      readonly type: 'split';
      readonly battalion: number;
      readonly share: number;
      readonly types: readonly BattalionType[];
    }
  | { readonly type: 'merge'; readonly battalion: number; readonly into: number }
  | { readonly type: 'setPosture'; readonly battalion: number; readonly posture: Posture }
  | { readonly type: 'proposePact'; readonly to: PlayerId; readonly pact: PactKind }
  | { readonly type: 'answerPact'; readonly from: PlayerId; readonly accept: boolean }
  | { readonly type: 'breakPact'; readonly with: PlayerId; readonly mode: BreakMode }
  | {
      readonly type: 'trade';
      readonly to: PlayerId;
      readonly money: number;
      readonly troops: number;
    };

/** Message reçu d'un joueur (phrase, emoji ou ping), relayé par le serveur. */
export type ChatView =
  | {
      readonly kind: 'say';
      readonly from: PlayerId;
      readonly phrase: PhraseId;
      /** Destinataire, `null` pour tous. */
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
      readonly cell: CellCoord;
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
  /** Réponse à `placeHq` : la cellule retenue (l'ancienne si refusée). */
  | {
      readonly type: 'placement';
      readonly result: 'accepted' | 'refused';
      readonly hq: CellCoord | null;
    }
  | {
      readonly type: 'game';
      readonly view: GameView;
      /** Temps avant la prochaine résolution, en millisecondes réelles. */
      readonly nextTurnInMs: number | null;
      /** Heure de la prochaine résolution (horloge du jeu, comme `RoomView.phaseEndsAt`). */
      readonly nextTurnAt: number | null;
      /** Heure du jeu à l'envoi : le client en déduit « demain à 9 h 00 ». */
      readonly now: number;
      readonly pending: readonly PendingOrderView[];
      /** Ordres refusés à la résolution du dernier tour. */
      readonly rejected: readonly OrderErrorCode[];
    }
  | { readonly type: 'order'; readonly result: 'accepted' }
  | { readonly type: 'order'; readonly result: 'rejected'; readonly code: OrderErrorCode }
  | { readonly type: 'chat'; readonly chat: ChatView }
  | { readonly type: 'left' }
  | { readonly type: 'error'; readonly code: ServerErrorCode };
