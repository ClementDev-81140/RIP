/**
 * État de partie V2 — damier de zones (docs/GDD-v2.md).
 *
 * L'état est entièrement sérialisable en JSON : objets simples, tableaux et nombres, sans classe,
 * `Map` ni `Set`. Les fonctions de la simulation ne le modifient jamais : elles renvoient un nouvel
 * état. Une zone est repérée par son index `y × zoneWidth + x` (même convention que v1, mais à
 * l'échelle des zones de 100 m).
 *
 * Contrairement à v1 : pas de réserve de troupes, pas d'expansion par clic, pas de micro-ticks.
 * Un bataillon occupe une zone ; la conquête se fait par présence ; la bataille dure plusieurs
 * tours avec les choix Attaquer / Tenir / Fuir.
 */
import type {
  BattleChoice,
  Composition,
  PactState,
  PlaceType,
  PlayerId,
  Posture,
  ZoneState,
  ZoneType,
} from '../types.ts';
import type { SimZoneMap } from './zoneMap.ts';

/** Version de l'état V2 : les anciennes parties sauvegardées (v1) sont refusées (migration claire). */
export const GAME_STATE_VERSION_ = 6;

/** État de présence d'un bataillon dans une zone. */
export type BattalionPosture = Posture;

/**
 * Bataillon V2 (GDD v2 « Bataillons »). Il occupe une seule zone, avance par points de mouvement,
 * et participe à une bataille qui dure avec un choix secret Attaquer / Tenir / Fuir.
 */
export interface BattalionState {
  readonly id: number;
  readonly owner: number;
  readonly men: Composition;
  /** Zone où se trouve le bataillon (index). */
  readonly zone: number;
  /** Zones restantes du chemin vers la destination, la prochaine en tête (GDD v2 « Les ordres »). */
  readonly path: readonly number[];
  /** Part du chemin déjà parcourue vers `path[0]`, de 0 à 1 (0 : pas encore engagé le pas). */
  readonly progress: number;
  /** Points de mouvement restants pour le pas en cours (GDD v2 « Déplacement »). */
  readonly movementLeft: number;
  /** Posture à l'arrivée (Attaquer ou Tenir) ; `null` : inchangée. */
  readonly arrivalPosture: Posture | null;
  /** Choix de bataille du dernier tour résolu (GDD v2 « Les trois choix »). */
  readonly lastChoice: BattleChoice | null;
  /** Choix privé pour la prochaine résolution, absent dans les anciennes sauvegardes. */
  readonly nextChoice?: BattleChoice | null;
  /** Choix par défaut en asynchrone si le joueur n'a pas répondu (GDD v2 V4). */
  readonly defaultChoice: BattleChoice;
  /** Condition de fuite automatique : seuil de pertes (part de l'effectif du début de combat). */
  readonly fleeThreshold: number;
  /** Déroute : ordres bloqués, fuite vers le lieu ami le plus proche, attaque réduite. */
  readonly routed: boolean;
  /** Tours consécutifs en posture « tenir » sans bouger (bonus de défense, retranchement). */
  readonly holdingTurns: number;
  /** Effectif au début de la bataille en cours (base du repli et de la déroute). */
  readonly battleStartMen: number;
  /** Pertes déjà subies mais pas encore retirées (fraction d'homme, 0 à 1). */
  readonly pendingLoss: number;
  /** Expérience : bonus d'attaque acquis par les victoires (GDD v2 « Expérience »). */
  readonly experience: number;
  /** Démobilisable : hors ravitaillement (GDD v2 « Hors ravitaillement »). */
  readonly disorganized: boolean;
}

/**
 * Bâtiment lourd sur une zone (GDD v2 « Bâtiments lourds ») : niveau 1 à 3 une fois bâti,
 * 0 pendant le premier chantier ou en ruine.
 */
export interface BuildingState {
  readonly id: number;
  readonly type: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
  readonly owner: number;
  readonly zone: number;
  readonly level: number;
  /** Solidité restante (200 par niveau). */
  readonly hp: number;
  /** Tours de chantier restants avant le niveau suivant (0 : pas de chantier). */
  readonly buildTurnsLeft: number;
  /** Niveaux déjà perdus par démolition. */
  readonly levelsLost: number;
  /** Ruine : rasée, reconstruite à moitié prix. */
  readonly ruined: boolean;
}

/** Structure légère du génie (GDD v2 « Structures légères »). */
export interface StructureState {
  readonly id: number;
  readonly type: 'fortifiedPost' | 'roadblock' | 'woodenWall' | 'bridge';
  readonly owner: number;
  readonly zone: number;
  /** Avancement du chantier, de 0 à 1 (1 : bâtie). */
  readonly progress: number;
  readonly hp: number;
  /** Bataillon de génie du chantier (-1 : aucun). */
  readonly builder: number;
  /** Pont bâti sur une zone de rivière : rend franchissable la zone. */
  readonly bridge: boolean;
}

/** Garnison d'un lieu (GDD v2 « Lieux et garnisons ») : défend en position Tenir. */
export interface GarrisonState {
  readonly zone: number;
  readonly type: PlaceType;
  readonly men: number;
  /** Limite de l'effectif (garnison maximale du lieu). */
  readonly max: number;
}

/** Poussée de déplacement en cours : un ordre continue d'un tour à l'autre jusqu'à l'arrivée. */
export interface MoveOrderState {
  readonly battalion: number;
  /** Destination (zone). */
  readonly destination: number;
  /** Points de passage (zones), dans l'ordre. */
  readonly waypoints: readonly number[];
}

/** Recrutement en cours : le bataillon apparaît au tour suivant (GDD v2 « Recruter »). */
export interface RecruitState {
  readonly owner: number;
  readonly men: Composition;
  /** Zone d'apparition (QG ou zone avec camp). */
  readonly zone: number;
}

/** Zone disputée : bataille en cours entre camps hostiles (GDD v2 « Zone disputée »). */
export interface DisputedZone {
  readonly zone: number;
  /** Owner au début de la bataille (indice, -1 si neutre). */
  readonly defender: number;
  /** Bataillons engagés, par identifiant croissant. */
  readonly battalions: readonly number[];
  /** Garrison engagée (si la zone a un lieu), -1 sinon. */
  readonly garrison: number;
  /** Tours de bataille déjà résolus. */
  readonly turns: number;
}

export interface PlayerState {
  readonly id: PlayerId;
  /** Argent (ressource unique, GDD v2 « Économie »). */
  readonly money: number;
  /** Zone du QG (index). Le QG ne se reconstruit pas et se capture ensuite chez les autres. */
  readonly hqZone: number;
  /** Dernier souffle : tours sans zone mais avec un bataillon vivant, -1 s'il a des zones. */
  readonly lastStand: number;
  /** Tours consécutifs à au moins 60 % des zones franchissables (absent dans les anciennes sauvegardes). */
  readonly dominationTurns?: number;
  /** Points de victoire accumulés en fin de tour ; zéro pour une sauvegarde antérieure. */
  readonly victoryPoints?: number;
  /** Tour où le joueur a été éliminé, -1 s'il est encore en jeu. */
  readonly eliminatedTurn: number;
  /** Position de départ choisie (index dans `SimZoneMap.startPositions`), -1 si non choisie. */
  readonly startIndex: number;
}

/** Pacte entre deux joueurs (conservé de v1, GDD v2 « Diplomatie et trahison »). */
export interface Pact {
  readonly a: number;
  readonly b: number;
  readonly kind: 'nonAggression' | 'alliance';
  readonly since: number;
  /** Tour d'état à partir duquel le pacte expire, avant la prochaine résolution. */
  readonly endsAt: number;
  /** Échéance anticipée du préavis, s’il existe. */
  readonly noticeEndsAt?: number;
}

export interface DiplomacyState {
  readonly pacts: readonly Pact[];
  /** Délai de sortie après signature d'un PNA ou fin d'une alliance (Q70). */
  readonly exitGraces?: readonly {
    readonly a: number;
    readonly b: number;
    readonly until: number;
  }[];
  /** Propositions privées ; absentes dans les sauvegardes antérieures à cette extension. */
  readonly proposals: readonly {
    readonly from: number;
    readonly to: number;
    readonly kind: 'nonAggression' | 'alliance';
    readonly lastTurn: number;
  }[];
  readonly proposalCooldowns: readonly {
    readonly from: number;
    readonly to: number;
    readonly turn: number;
  }[];
  readonly betrayalCooldowns: readonly {
    readonly a: number;
    readonly b: number;
    readonly until: number;
  }[];
  /** Compteur de trahisons de chaque joueur (badge « traître »). */
  readonly betrayals: readonly number[];
  /** Joueurs inactifs, joués par le bot gardien. */
  readonly inactive: readonly boolean[];
  /**
   * Malus de trahison actifs (GDD v2 « Sortir d'un pacte »).
   * - Le traitre subit `attack` / `defense` (négatifs, en fraction).
   * - La victime gagne `victimDefense` (positif, en fraction).
   */
  readonly betrayalPenalties: readonly {
    readonly traitor: number;
    readonly victim: number;
    readonly turnsLeft: number;
    readonly attack: number;
    readonly defense: number;
    readonly victimDefense: number;
    /** Durée indépendante du bonus de la victime. */
    readonly victimTurnsLeft?: number;
  }[];
}

/** Événement du journal public (GDD v2 « Communication et information publique »). */
export type PublicEvent =
  | {
      readonly kind: 'placeCaptured';
      readonly turn: number;
      readonly zone: number;
      readonly by: number;
      readonly from: number;
    }
  | {
      readonly kind: 'pactSigned';
      readonly turn: number;
      readonly a: number;
      readonly b: number;
      readonly pact: 'nonAggression' | 'alliance';
    }
  | { readonly kind: 'pactExpired'; readonly turn: number; readonly a: number; readonly b: number }
  | {
      readonly kind: 'noticeGiven';
      readonly turn: number;
      readonly by: number;
      readonly other: number;
      readonly endsAt: number;
    }
  | {
      readonly kind: 'allianceDowngraded';
      readonly turn: number;
      readonly by: number;
      readonly other: number;
    }
  | { readonly kind: 'noticeEnded'; readonly turn: number; readonly a: number; readonly b: number }
  | {
      readonly kind: 'betrayal';
      readonly turn: number;
      readonly traitor: number;
      readonly victim: number;
    }
  | {
      readonly kind: 'thresholdAlert';
      readonly turn: number;
      readonly player: number;
      readonly level: number;
      readonly threshold: number;
    }
  | { readonly kind: 'lastStand'; readonly turn: number; readonly player: number }
  | { readonly kind: 'eliminated'; readonly turn: number; readonly player: number }
  | {
      readonly kind: 'victory';
      readonly turn: number;
      readonly player: number;
      readonly reason: VictoryReason;
    };

/** Raison de la fin (GDD v2 « Victoire et fin de partie ») : quatre conditions. */
export type VictoryReason = 'allHqs' | 'lastStanding' | 'domination' | 'victoryPoints';

export interface RankingEntry {
  readonly playerId: PlayerId;
  readonly rank: number;
  /** Part des zones franchissables tenues. */
  readonly zoneShare: number;
  readonly hqs: number;
  /** Points de victoire accumulés. */
  readonly victoryPoints: number;
  readonly eliminatedTurn: number;
}

export interface GameOutcome {
  readonly winner: number;
  readonly reason: VictoryReason;
  readonly turn: number;
  readonly ranking: readonly RankingEntry[];
}

export interface GameState {
  readonly version: number;
  /** Identifiant de la carte (`SimZoneMap.id`). */
  readonly mapId: string;
  readonly turn: number;
  readonly seed: number;
  /** État du générateur `createRng`, pour reprendre la suite au même point. */
  readonly rngState: number;
  readonly players: readonly PlayerState[];
  /**
   * Propriétaire de chaque zone : 0 neutre, i + 1 pour le joueur d'indice i.
   * Le propriétaire est public, même sous le brouillard (GDD v2 « Propriétaires publics »).
   */
  readonly owner: readonly number[];
  /** État de chaque zone : neutre, à un joueur, ou disputée (GDD v2 « Conquête »). */
  readonly zoneState: readonly ZoneState[];
  /** Nombre de tours consécutifs où chaque zone coupée est hors réseau (GDD v2 « Territoire coupé »). */
  readonly cutTurns: readonly number[];
  /** Bataillons de tous les joueurs, par identifiant croissant. */
  readonly battalions: readonly BattalionState[];
  readonly nextBattalionId: number;
  /** Bâtiments lourds, par identifiant croissant. */
  readonly buildings: readonly BuildingState[];
  readonly nextBuildingId: number;
  /** Structures légères, par identifiant croissant. */
  readonly structures: readonly StructureState[];
  readonly nextStructureId: number;
  /** Garnisons des lieux (GDD v2 « Lieux et garnisons »). */
  readonly garrisons: readonly GarrisonState[];
  /** Zones disputées avec bataille en cours. */
  readonly disputed: readonly DisputedZone[];
  /** Recrutements en cours (apparaissent au tour suivant). */
  readonly recruits: readonly RecruitState[];
  /** Déplacements en cours (ordres continus). */
  readonly moves: readonly MoveOrderState[];
  /** Diplomatie (conservée de v1, adaptée aux zones). */
  readonly diplomacy: DiplomacyState;
  /** Journal d'événements public. */
  readonly log: readonly PublicEvent[];
  /** Fin de partie, `null` tant qu'elle continue. */
  readonly outcome: GameOutcome | null;
  /** Limite de tours optionnelle (GDD v2 « Limite de tours »), `null` si désactivée. */
  readonly turnLimit: number | null;
  /** Hasard sur les pertes (±10 %), désactivable (mode tournoi). */
  readonly combatRandomness: boolean;
}

/** Joueur et position de départ choisie, fournis à la création de la partie. */
export interface PlayerSetup {
  readonly id: PlayerId;
  /** Index dans `SimZoneMap.startPositions`. */
  readonly startIndex: number;
}

/** Ordre de déplacement (GDD v2 « Les ordres ») : destination + points de passage éventuels. */
export interface MoveOrder {
  readonly type: 'move';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly destination: number;
  readonly waypoints: readonly number[];
  /** Posture à l'arrivée : Attaquer ou Tenir. */
  readonly arrivalPosture: Posture;
  /** Seuil de pertes pour la fuite automatique (part de l'effectif du début du combat). */
  readonly fleeThreshold: number;
}

/** Recrute un bataillon à un camp ou au QG (GDD v2 « Recruter »). */
export interface RecruitOrder {
  readonly type: 'recruit';
  readonly player: PlayerId;
  readonly men: Composition;
  readonly at: number;
}

/** Choix de bataille secret et simultané (GDD v2 « Les trois choix »). */
export interface BattleChoiceOrder {
  readonly type: 'battleChoice';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly choice: BattleChoice;
}

/** Construit un bâtiment lourd (GDD v2 « Bâtiments lourds »). */
export interface BuildOrder {
  readonly type: 'build';
  readonly player: PlayerId;
  readonly building: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
  readonly zone: number;
}

/** Fait bâtir une structure légère par un bataillon de génie (GDD v2 « Structures légères »). */
export interface BuildLightOrder {
  readonly type: 'buildLight';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly structure: 'fortifiedPost' | 'roadblock' | 'woodenWall' | 'bridge';
  readonly zone: number;
}

/** Démolit un bâtiment ou une structure (GDD v2 « Destruction »). */
export interface DemolishOrder {
  readonly type: 'demolish';
  readonly player: PlayerId;
  readonly zone: number;
  readonly battalion?: number;
}

/** Fusionne deux bataillons de la même zone (GDD v2 « Fusion »). */
export interface MergeOrder {
  readonly type: 'merge';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly into: number;
}

/** Détache une part des hommes en un nouveau bataillon (GDD v2 « Bataillons »). */
export interface SplitOrder {
  readonly type: 'split';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly share: number;
}

/**
 * Signe un pacte ou trahit (GDD v2 « Diplomatie et trahison »).
 * - `propose` : propose un PNA ou une alliance à un joueur (valable 3 tours).
 * - `betray` : rupture brutale d'un pacte en cours, avec malus.
 */
export interface DiplomacyOrder {
  readonly type: 'diplomacy';
  readonly player: PlayerId;
  readonly target: PlayerId;
  readonly action: 'propose' | 'accept' | 'reject' | 'notice' | 'downgrade' | 'betray';
  readonly kind?: 'nonAggression' | 'alliance';
}

export type Order =
  | MoveOrder
  | RecruitOrder
  | BattleChoiceOrder
  | BuildOrder
  | BuildLightOrder
  | DemolishOrder
  | MergeOrder
  | SplitOrder
  | DiplomacyOrder;

export type OrderErrorCode =
  | 'wrongMap'
  | 'gameOver'
  | 'unknownPlayer'
  | 'eliminated'
  | 'unknownBattalion'
  | 'notYourBattalion'
  | 'invalidDestination'
  | 'noPath'
  | 'blockedZone'
  | 'tooManyWaypoints'
  | 'invalidPosture'
  | 'routed'
  | 'tooManyPerZone'
  | 'invalidComposition'
  | 'tooManyMen'
  | 'noMoney'
  | 'typeLocked'
  | 'invalidSpawn'
  | 'invalidBuildZone'
  | 'notEngineer'
  | 'nothingToDemolish'
  | 'notSameZone'
  | 'notInBattle'
  | 'invalidChoice'
  | 'noPact'
  | 'alreadyPacted'
  | 'pactCooldown';

export interface OrderError {
  readonly code: OrderErrorCode;
  readonly message: string;
}

export type OrderResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: OrderError };

export interface SetupError {
  readonly code: 'invalidSeed' | 'playerCount' | 'duplicatePlayer' | 'invalidStart' | 'capacity';
  readonly message: string;
}

export type SetupResult =
  | { readonly ok: true; readonly state: GameState }
  | { readonly ok: false; readonly error: SetupError };

/** Rapport de tour (GDD v2 « Résolution d'un tour »). */
export interface TurnResult {
  readonly state: GameState;
  readonly rejected: readonly { readonly order: Order; readonly error: OrderError }[];
  /** Combats du tour : pertes et choix par zone disputée. */
  readonly battles: readonly BattleReport[];
  /** Zones prises ce tour (effet au tour suivant). */
  readonly captured: readonly {
    readonly zone: number;
    readonly by: number;
    readonly from: number;
  }[];
}

/** Rapport d'une bataille de zone résolue (GDD v2 « Bataille »). */
export interface BattleReport {
  readonly zone: number;
  readonly turn: number;
  /** Bataillons engagés, par identifiant. */
  readonly battalions: readonly {
    readonly id: number;
    readonly owner: number;
    readonly choice: BattleChoice;
    readonly menBefore: number;
    readonly menAfter: number;
    readonly outcome: 'fled' | 'routed' | 'destroyed' | 'won';
  }[];
  /** Garrison engagée (si lieu), `null` sinon. */
  readonly garrison: { readonly menBefore: number; readonly menAfter: number } | null;
  /** Nouveau propriétaire après la bataille, -1 si reste neutre. */
  readonly capturedBy: number;
}

/** Types réexportés pour la commodité des modules qui consomment l'état V2. */
export type { ZoneType, ZoneState, PactState, Composition };
export type { SimZoneMap };
