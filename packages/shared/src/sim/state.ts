/**
 * État d'une partie (GDD « Départ, économie et expansion par clic », « Territoire coupé »).
 *
 * L'état est entièrement sérialisable en JSON : uniquement des objets simples,
 * des tableaux et des nombres, sans classe, `Map` ni `Set`. Les fonctions de la
 * simulation ne le modifient jamais : elles renvoient un nouvel état.
 */
import type {
  BattalionType,
  CellCoord,
  HeavyBuildingType,
  LightStructureType,
  PactState,
  PlaceType,
  PlayerId,
  Posture,
} from '../types.ts';

export const GAME_STATE_VERSION = 5;

/** Hommes d'un bataillon par type (GDD « Types et coûts »). */
export type Composition = Readonly<Record<BattalionType, number>>;

/**
 * Condition de repli automatique (GDD § Ordres du joueur) : sur les pertes (l'effectif tombe à
 * `remainingShare` de celui du début du combat) ou sur le rapport de force (la puissance ennemie
 * au contact atteint `ratio` fois la sienne).
 */
export type WithdrawCondition =
  | { readonly kind: 'losses'; readonly remainingShare: number }
  | { readonly kind: 'ratio'; readonly ratio: number };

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
  /** Posture prise à l'arrivée au bout de l'itinéraire (`null` : inchangée). */
  readonly arrivalPosture: Posture | null;
  /** Condition de repli automatique. */
  readonly withdraw: WithdrawCondition;
  /** Lieu de repli (cellule), ou -1 pour le lieu ami le plus proche. */
  readonly retreatTo: number;
  /** Tours consécutifs terminés au contact de l'ennemi (0 : pas en combat). */
  readonly contactTurns: number;
  /** Tours consécutifs en posture « tenir » sans bouger (bonus de défense, retranchement). */
  readonly holdingTurns: number;
  /** Effectif au début du combat en cours (0 hors combat) : base du repli et de la déroute. */
  readonly combatStartMen: number;
  /** En déroute : ordres bloqués, repli automatique, attaque réduite. */
  readonly routed: boolean;
  /** Pertes déjà subies mais pas encore retirées (fraction d'homme, de 0 à 1). */
  readonly pendingLoss: number;
  /** Cellule de la structure qu'il démolit quand il est à côté (-1 : aucune ; jalon M7). */
  readonly demolishTarget: number;
}

/**
 * Bâtiment lourd (GDD « Bâtiments lourds », « Destruction et terre brûlée », « Solidité ») :
 * niveau 1 à 3 une fois bâti, 0 pendant le premier chantier ou en ruine.
 */
export interface BuildingState {
  readonly id: number;
  readonly type: HeavyBuildingType;
  /** Indice du joueur propriétaire, -1 si la cellule est redevenue neutre. */
  readonly owner: number;
  readonly cell: number;
  readonly level: number;
  /** Solidité restante (200 par niveau). */
  readonly hp: number;
  /** Tours de chantier restants avant le niveau suivant (0 : pas de chantier). */
  readonly buildTurnsLeft: number;
  /** Tours de démolition par le propriétaire déjà faits (-1 : pas de démolition). */
  readonly razing: number;
  /** Ruine : rasée, reconstruite à moitié prix. */
  readonly ruined: boolean;
}

/** Structure légère du génie (GDD « Structures légères »), ou pont réel de la carte endommagé. */
export interface StructureState {
  readonly id: number;
  readonly type: LightStructureType;
  /** Indice du joueur propriétaire, -1 pour un pont réel de la carte. */
  readonly owner: number;
  /** Cellules couvertes : une seule, ou la travée d'un pont. */
  readonly cells: readonly number[];
  /** Avancement du chantier, de 0 à 1 (1 : bâtie). */
  readonly progress: number;
  readonly hp: number;
  /** Bataillon de génie du chantier (-1 : aucun). */
  readonly builder: number;
  /** Tours de démolition par le propriétaire déjà faits (-1 : pas de démolition). */
  readonly razing: number;
  /** Pont réel de la carte (seulement s'il a été attaqué). */
  readonly natural: boolean;
}

/** Options de la partie, fixées à la création. */
export interface GameOptions {
  /** Hasard de ±10 % sur les pertes d'un tour (désactivé en mode tournoi). */
  readonly combatRandomness: boolean;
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
  /**
   * Dernier souffle (GDD § Élimination) : tours qui restent au joueur sans territoire pour en
   * reprendre, -1 s'il a du territoire.
   */
  readonly lastStand: number;
  /** Tour (1 à 36) où le joueur a été éliminé, -1 s'il est encore en jeu. */
  readonly eliminatedTurn: number;
}

/** Pacte entre deux joueurs (GDD § Diplomatie) ; « sans pacte » n'est pas stocké. */
export type PactKind = 'nonAggression' | 'alliance';

/** Relation entre deux joueurs (`PactState` de `types.ts`). */
export type Relation = PactState;

export interface Pact {
  /** Indices des deux joueurs, `a` < `b`. */
  readonly a: number;
  readonly b: number;
  readonly kind: PactKind;
  /** Tours résolus à la signature. */
  readonly since: number;
  /**
   * Préavis d'un PNA (GDD § Sortir d'un pacte) : le pacte tombe au début de la résolution qui
   * part de ce nombre de tours résolus ; -1 sans préavis.
   */
  readonly endsAt: number;
}

export interface PactProposal {
  readonly from: number;
  readonly to: number;
  readonly kind: PactKind;
  /** Tours résolus quand la proposition a été faite. */
  readonly turn: number;
}

/** Délai entre deux joueurs : pas de nouveau pacte (après trahison) avant `until` tours résolus. */
export interface PairTimer {
  readonly a: number;
  readonly b: number;
  readonly until: number;
}

/** Malus ou bonus temporaire d'un joueur (GDD § Malus de trahison). */
export interface ModifierState {
  readonly player: number;
  readonly reason: 'traitor' | 'victim';
  /** Multiplicateurs d'attaque et de défense (0,75 = −25 %). */
  readonly attack: number;
  readonly defense: number;
  /** Actif tant que le nombre de tours résolus est inférieur. */
  readonly until: number;
}

/**
 * Délai de départ (GDD § Sortir d'un pacte) : les bataillons de `guest` sur le territoire de
 * `host` ont jusqu'à `until` tours résolus pour partir ; ensuite ils sont reconduits hors du
 * territoire (DÉFAUT Q70).
 */
export interface GraceState {
  readonly guest: number;
  readonly host: number;
  readonly until: number;
}

export interface DiplomacyState {
  /** Pactes en cours, triés par `a` puis `b`. */
  readonly pacts: readonly Pact[];
  readonly proposals: readonly PactProposal[];
  /** Dernière proposition de chaque joueur à chaque cible (une par cible tous les 2 tours). */
  readonly lastProposals: readonly PactProposal[];
  readonly cooldowns: readonly PairTimer[];
  readonly modifiers: readonly ModifierState[];
  readonly graces: readonly GraceState[];
  /** Compteur de trahisons de chaque joueur (badge « traître »). */
  readonly betrayals: readonly number[];
  /**
   * Ce que chaque joueur peut encore envoyer ce tour (GDD § Échanges) : 50 % de l'Argent et 30 %
   * de la réserve du début du tour.
   */
  readonly allowances: readonly { readonly money: number; readonly troops: number }[];
  /**
   * Joueurs inactifs, joués par le bot gardien (GDD § Inactifs et bots) : fixé par le serveur, qui
   * seul connaît les connexions, et public. Leur partenaire peut sortir du pacte sans malus.
   */
  readonly inactive: readonly boolean[];
}

/** Événement du journal public (GDD § Information publique). `turn` : tour de 1 à 36. */
export type PublicEvent =
  | {
      readonly kind: 'pactSigned';
      readonly turn: number;
      readonly a: number;
      readonly b: number;
      readonly pact: PactKind;
    }
  | {
      readonly kind: 'allianceEnded';
      readonly turn: number;
      readonly by: number;
      readonly other: number;
    }
  | {
      readonly kind: 'noticeGiven';
      readonly turn: number;
      readonly by: number;
      readonly other: number;
      /** Dernier tour de paix. */
      readonly lastTurn: number;
    }
  | { readonly kind: 'pactEnded'; readonly turn: number; readonly a: number; readonly b: number }
  /** Sortie d'un pacte avec un joueur inactif, sans préavis ni malus (GDD § Inactifs et bots). */
  | {
      readonly kind: 'pactAbandoned';
      readonly turn: number;
      readonly by: number;
      readonly other: number;
    }
  | {
      readonly kind: 'betrayal';
      readonly turn: number;
      readonly traitor: number;
      readonly victim: number;
      readonly pact: PactKind;
    }
  | {
      readonly kind: 'placeCaptured';
      readonly turn: number;
      readonly cell: number;
      readonly placeType: PlaceType;
      readonly by: number;
      /** Ancien propriétaire, -1 s'il était neutre. */
      readonly from: number;
      /** Pour un QG : le joueur dont c'était le QG de départ, -1 sinon. */
      readonly hqOf: number;
    }
  | {
      readonly kind: 'thresholdAlert';
      readonly turn: number;
      readonly player: number;
      /** Part du seuil atteinte : 0,85 ou 0,95. */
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

/**
 * Raison de la fin : seuil de territoire, tous les QG, dernier joueur en jeu, classement au
 * dernier tour, ou égalité parfaite au classement (DÉFAUT Q71).
 */
export type VictoryReason = 'threshold' | 'allHqs' | 'lastStanding' | 'ranking' | 'draw';

/** Ligne du classement (GDD § Seuil dégressif, ligne « Fin »). */
export interface RankingEntry {
  readonly playerId: PlayerId;
  /** Rang, à partir de 1 ; deux joueurs à égalité sur tous les critères ont le même rang. */
  readonly rank: number;
  readonly territoryShare: number;
  readonly hqs: number;
  readonly villages: number;
  /**
   * Lieu clé de la carte tenu (1 ou 0) : « Vaour » du GDD, le lieu clé sur les autres cartes (Q50,
   * Q89). Le nom du champ reste `vaour`, comme le type de lieu dans les fichiers de carte.
   */
  readonly vaour: number;
  readonly eliminatedTurn: number;
}

export interface GameOutcome {
  /** Indice du gagnant, -1 en cas d'égalité parfaite. */
  readonly winner: number;
  readonly reason: VictoryReason;
  /** Tour (1 à 36) de la fin. */
  readonly turn: number;
  readonly ranking: readonly RankingEntry[];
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
  readonly options: GameOptions;
  /** Bâtiments lourds, par identifiant croissant (jalon M7). */
  readonly buildings: readonly BuildingState[];
  /** Structures légères et ponts réels attaqués, par identifiant croissant. */
  readonly structures: readonly StructureState[];
  readonly nextStructureId: number;
  /** Cellules de ponts réels détruits : redevenues rivière. */
  readonly brokenBridges: readonly number[];
  /** Pactes, propositions, malus et échanges (jalon M8). */
  readonly diplomacy: DiplomacyState;
  /** Journal d'événements public. */
  readonly log: readonly PublicEvent[];
  /** Fin de la partie, `null` tant qu'elle continue. */
  readonly outcome: GameOutcome | null;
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

/**
 * Recrute un bataillon : il apparaît à un de ses camps de troupes (`at`, ou le premier), ou au QG
 * tant que le joueur n'a aucun camp (DÉFAUT Q8 et Q51).
 */
export interface RecruitOrder {
  readonly type: 'recruit';
  readonly player: PlayerId;
  readonly men: Composition;
  readonly at?: CellCoord | undefined;
}

/** Lance un bâtiment lourd, l'améliore d'un niveau ou relève une ruine (GDD § Bâtiments lourds). */
export interface BuildOrder {
  readonly type: 'build';
  readonly player: PlayerId;
  readonly building: HeavyBuildingType;
  readonly at: CellCoord;
}

/** Fait bâtir une structure légère par un bataillon de génie sur place (GDD § Structures légères). */
export interface BuildLightOrder {
  readonly type: 'buildLight';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly structure: LightStructureType;
  /** Cellule du bataillon, ou cellule de rivière voisine pour un pont. */
  readonly at: CellCoord;
}

/**
 * Démolit : sans bataillon, un de ses bâtiments ou une de ses structures (terre brûlée) ; avec un
 * bataillon, celui-ci frappe la structure de la cellule quand il est à côté.
 */
export interface DemolishOrder {
  readonly type: 'demolish';
  readonly player: PlayerId;
  readonly at: CellCoord;
  readonly battalion?: number | undefined;
}

/** Annule un chantier, une démolition, ou la cible de démolition d'un bataillon. */
export interface CancelOrder {
  readonly type: 'cancel';
  readonly player: PlayerId;
  readonly at: CellCoord;
  readonly battalion?: number | undefined;
}

export type BuildingOrder = BuildOrder | BuildLightOrder | DemolishOrder | CancelOrder;

/**
 * Déplace un bataillon vers une destination, par des points de passage éventuels (GDD § Ordres
 * du joueur : avec la posture à l'arrivée, la condition de repli et le lieu de repli).
 */
export interface MoveOrder {
  readonly type: 'move';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly destination: CellCoord;
  readonly waypoints: readonly CellCoord[];
  readonly arrivalPosture?: Posture | undefined;
  readonly withdraw?: WithdrawCondition | undefined;
  /** Lieu de repli ; `null` : le lieu ami le plus proche. */
  readonly retreatTo?: CellCoord | null | undefined;
}

/** Fixe la condition et le lieu de repli d'un bataillon. */
export interface WithdrawOrder {
  readonly type: 'setWithdraw';
  readonly player: PlayerId;
  readonly battalion: number;
  readonly withdraw: WithdrawCondition;
  readonly retreatTo: CellCoord | null;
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

export type BattalionOrder =
  RecruitOrder | MoveOrder | SplitOrder | MergeOrder | PostureOrder | WithdrawOrder;

/** Propose un PNA ou une alliance (GDD § Trois états entre deux joueurs). */
export interface ProposePactOrder {
  readonly type: 'proposePact';
  readonly player: PlayerId;
  readonly to: PlayerId;
  readonly pact: PactKind;
}

/** Accepte ou refuse une proposition reçue. */
export interface AnswerPactOrder {
  readonly type: 'answerPact';
  readonly player: PlayerId;
  readonly from: PlayerId;
  readonly accept: boolean;
}

/**
 * Sort d'un pacte (GDD § Sortir d'un pacte) : `downgrade` (alliance vers PNA, immédiat),
 * `notice` (PNA vers sans pacte, préavis de 2 tours) ou `betray` (rupture brutale).
 */
/**
 * `downgrade` : alliance → PNA ; `notice` : préavis d'un PNA ; `betray` : trahison ; `abandon` :
 * sortie immédiate et sans malus d'un pacte avec un joueur inactif.
 */
export type BreakMode = 'downgrade' | 'notice' | 'betray' | 'abandon';

export interface BreakPactOrder {
  readonly type: 'breakPact';
  readonly player: PlayerId;
  readonly with: PlayerId;
  readonly mode: BreakMode;
}

/** Envoie de l'Argent ou des troupes de réserve à un allié (GDD § Échanges). */
export interface TradeOrder {
  readonly type: 'trade';
  readonly player: PlayerId;
  readonly to: PlayerId;
  readonly money: number;
  readonly troops: number;
}

export type DiplomacyOrder = ProposePactOrder | AnswerPactOrder | BreakPactOrder | TradeOrder;

export type Order = ExpandOrder | BattalionOrder | BuildingOrder | DiplomacyOrder;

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
  | 'notSameCell'
  | 'routed'
  | 'invalidWithdraw'
  | 'invalidRetreatPlace'
  | 'invalidSpawn'
  | 'invalidBuildSite'
  | 'tooCloseToBuilding'
  | 'buildLimit'
  | 'notEngineer'
  | 'nothingToDemolish'
  | 'nothingToCancel'
  | 'tooManyRazes'
  | 'eliminated'
  | 'selfTarget'
  | 'pactExists'
  | 'pactCooldown'
  | 'proposalCooldown'
  | 'noProposal'
  | 'noPact'
  | 'invalidBreak'
  | 'notAllied'
  | 'invalidTrade'
  | 'tradeLimit'
  | 'noPassage'
  /** Refus du serveur : trop d'ordres en attente ce tour (DÉFAUT Q86). */
  | 'tooManyOrders';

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

/**
 * Ce qui s'est passé pour un bataillon ou un lieu pendant le tour (journal de combat). `viewFor`
 * filtre ces rapports selon ce que chaque joueur voit.
 */
export type CombatOutcome = 'fighting' | 'retreated' | 'routed' | 'destroyed' | 'won';

export interface BattalionCombatReport {
  readonly kind: 'battalion';
  readonly battalion: number;
  readonly owner: number;
  /** Cellule à la fin du tour (ou de sa destruction). */
  readonly cell: number;
  readonly menBefore: number;
  /** Type dominant au début du tour (déjà montré par la vue pour un ennemi vu). */
  readonly dominantType: BattalionType;
  readonly lost: number;
  /** Joueurs adverses rencontrés pendant le tour. */
  readonly enemies: readonly number[];
  readonly outcome: CombatOutcome;
  /** A frappé en embuscade (non vu au début du tour, DÉFAUT Q61). */
  readonly ambushed: boolean;
  /** A subi un flanc, un échec de charge, un tir d'artillerie. */
  readonly flanked: boolean;
  readonly failedCharge: boolean;
  readonly shelled: boolean;
}

export interface SiegeReport {
  readonly kind: 'siege';
  readonly placeCell: number;
  /** Propriétaire du lieu au début du tour (indice), -1 s'il était neutre. */
  readonly defender: number;
  readonly attackers: readonly number[];
  readonly garrisonBefore: number;
  readonly garrisonLost: number;
  /** Joueur qui prend le lieu ce tour, ou -1. */
  readonly capturedBy: number;
}

export type CombatReport = BattalionCombatReport | SiegeReport;
/** Ce qu'une structure a subi ou gagné pendant le tour (journal des chantiers). */
export interface StructureEvent {
  readonly kind: 'built' | 'destroyed' | 'captured' | 'damaged' | 'levelLost';
  readonly structure: HeavyBuildingType | LightStructureType;
  readonly owner: number;
  readonly cell: number;
  /** Joueur à l'origine (capture, destruction), -1 sinon. */
  readonly by: number;
}

export interface TurnResult {
  readonly state: GameState;
  /** Ordres refusés pendant le tour, avec la raison. */
  readonly rejected: readonly RejectedOrder[];
  /** Trajet des bataillons pendant le tour, pour l'affichage et la vision au fil du tour. */
  readonly tracks: readonly BattalionTrack[];
  /** Combats et sièges du tour. */
  readonly combats: readonly CombatReport[];
  /** Chantiers finis, structures prises, abîmées ou détruites pendant le tour. */
  readonly structures: readonly StructureEvent[];
}
