/**
 * Résolution de partie V2 (GDD v2 « Résolution d'un tour »).
 *
 * Fonctions pures et déterministes : `applyOrder` valide et applique un ordre, `advanceTurn`
 * résout un tour complet (chantiers, recrues, Argent, déplacement pas par pas, artillerie,
 * batailles par zone disputée, conquête au tour suivant, ravitaillement, victoire). Elles ne
 * modifient jamais l'état reçu : elles renvoient un nouvel état ou une erreur typée.
 */
import { createRng } from '../rng.ts';
import { gameConfig } from '../gameConfig.ts';
import { BATTALION_TYPES, type BattleChoice, type Composition, type PlayerId } from '../types.ts';
import {
  attackPower,
  defensePower,
  dominantType,
  frontWidth,
  totalMen,
  terrainDefense,
  zoneMovementCost,
} from './battalions.ts';
import { findPath, stepCost } from './pathfinding.ts';
import { forEachZoneNeighbor, type SimZoneMap } from './zoneMap.ts';
import type {
  BattleReport,
  DisputedZone,
  GameOutcome,
  GameState,
  MoveOrder,
  OrderErrorCode,
  OrderError,
  OrderResult,
  Order,
  TurnResult,
} from './state.ts';
/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}

/** État mutable pour la résolution d'un tour. */
interface Mutable {
  state: GameState;
  owner: number[];
  zoneState: ('neutral' | 'owned' | 'disputed')[];
  cutTurns: number[];
  battalions: {
    id: number;
    owner: number;
    men: Record<string, number>;
    zone: number;
    path: readonly number[];
    progress: number;
    movementLeft: number;
    arrivalPosture: 'march' | 'charge' | 'hold' | 'retreat' | null;
    lastChoice: BattleChoice | null;
    nextChoice?: BattleChoice | null;
    defaultChoice: BattleChoice;
    fleeThreshold: number;
    routed: boolean;
    holdingTurns: number;
    battleStartMen: number;
    pendingLoss: number;
    experience: number;
    disorganized: boolean;
  }[];
  buildings: GameState['buildings'];
  structures: GameState['structures'];
  garrisons: {
    zone: number;
    type: 'hamlet' | 'village' | 'town' | 'vaour' | 'hq';
    men: number;
    max: number;
  }[];
  disputed: DisputedZone[];
  players: {
    id: PlayerId;
    money: number;
    hqZone: number;
    lastStand: number;
    dominationTurns: number;
    victoryPoints: number;
    eliminatedTurn: number;
    startIndex: number;
  }[];
  money: number[];
  recruits: GameState['recruits'];
  moves: GameState['moves'];
  log: GameState['log'];
  betrayals: number[];
  inactive: boolean[];
  pacts: GameState['diplomacy']['pacts'];
  exitGraces: NonNullable<GameState['diplomacy']['exitGraces']>;
  proposals: GameState['diplomacy']['proposals'];
  proposalCooldowns: GameState['diplomacy']['proposalCooldowns'];
  betrayalCooldowns: GameState['diplomacy']['betrayalCooldowns'];
  betrayalPenalties: GameState['diplomacy']['betrayalPenalties'];
  nextBattalionId: number;
  nextBuildingId: number;
  captured: { zone: number; by: number; from: number }[];
}

/** Construit un état mutable à partir de l'état immuable. */
function toMutable(state: GameState): Mutable {
  // Les sauvegardes antérieures n'avaient pas encore ces deux tableaux.
  const legacy = state.diplomacy as Partial<GameState['diplomacy']>;
  return {
    state,
    owner: Array.from(state.owner),
    zoneState: Array.from(state.zoneState),
    cutTurns: Array.from(state.cutTurns),
    battalions: state.battalions.map((b) => ({ ...b, men: { ...b.men } })),
    buildings: state.buildings.map((b) => ({ ...b })),
    structures: state.structures.map((s) => ({ ...s })),
    garrisons: state.garrisons.map((g) => ({ zone: g.zone, type: g.type, men: g.men, max: g.max })),
    disputed: state.disputed.map((d) => ({ ...d, battalions: [...d.battalions] })),
    players: state.players.map((p) => ({
      id: p.id,
      money: p.money,
      hqZone: p.hqZone,
      lastStand: p.lastStand,
      dominationTurns: p.dominationTurns ?? 0,
      victoryPoints: p.victoryPoints ?? 0,
      eliminatedTurn: p.eliminatedTurn,
      startIndex: p.startIndex,
    })),
    money: state.players.map((p) => p.money),
    recruits: [...state.recruits],
    moves: [...state.moves],
    log: [...state.log],
    betrayals: [...state.diplomacy.betrayals],
    inactive: [...state.diplomacy.inactive],
    pacts: [...state.diplomacy.pacts],
    exitGraces: [...(legacy.exitGraces ?? [])],
    proposals: [...(legacy.proposals ?? [])],
    proposalCooldowns: [...(legacy.proposalCooldowns ?? [])],
    betrayalCooldowns: [...(legacy.betrayalCooldowns ?? [])],
    betrayalPenalties: [...state.diplomacy.betrayalPenalties],
    // Les anciennes sauvegardes pouvaient conserver un compteur périmé : ne pas réattribuer un ID vivant.
    nextBattalionId: state.battalions.reduce(
      (next, b) => Math.max(next, b.id + 1),
      state.nextBattalionId,
    ),
    nextBuildingId: state.buildings.reduce(
      (next, b) => Math.max(next, b.id + 1),
      state.nextBuildingId,
    ),
    captured: [],
  };
}

/** Rend un état mutable immuable. */
function freeze(m: Mutable, overrides: Partial<GameState> = {}): GameState {
  return {
    ...m.state,
    ...overrides,
    owner: m.owner,
    zoneState: m.zoneState,
    cutTurns: m.cutTurns,
    battalions: m.battalions as unknown as GameState['battalions'],
    nextBattalionId: m.nextBattalionId,
    buildings: m.buildings,
    nextBuildingId: m.nextBuildingId,
    structures: m.structures,
    garrisons: m.garrisons,
    disputed: m.disputed,
    players: m.players.map((p, i) => ({ ...p, money: at(m.money, i) })),
    recruits: m.recruits,
    moves: m.moves,
    log: m.log,
    diplomacy: {
      pacts: m.pacts,
      exitGraces: m.exitGraces,
      proposals: m.proposals,
      proposalCooldowns: m.proposalCooldowns,
      betrayalCooldowns: m.betrayalCooldowns,
      betrayals: m.betrayals,
      inactive: m.inactive,
      betrayalPenalties: m.betrayalPenalties,
    },
  };
}

/** Erreur d'ordre générique. */
const err = (code: OrderErrorCode, message: string): OrderError => ({ code, message });

/** Deux camps sont hostiles sauf s'ils ont un pacte en cours (PNA ou alliance, GDD v2). */
function areHostile(m: Mutable, a: number, b: number): boolean {
  if (a === b) return false;
  const pact = m.pacts.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a));
  return !pact;
}

/** L'alliance seule permet le partage du front et les replis sur territoire allié. */
function areAllied(m: Mutable, a: number, b: number): boolean {
  return (
    a === b ||
    m.pacts.some(
      (p) => p.kind === 'alliance' && ((p.a === a && p.b === b) || (p.a === b && p.b === a)),
    )
  );
}

/** Délai bilatéral de sortie, non transitif (DÉFAUT Q70). */
function startExitGrace(m: Mutable, a: number, b: number): void {
  m.exitGraces = [
    ...m.exitGraces.filter(
      (grace) => !((grace.a === a && grace.b === b) || (grace.a === b && grace.b === a)),
    ),
    { a, b, until: m.state.turn + gameConfig.diplomacy.allianceExitGraceTurns },
  ];
}
function clearExitGrace(m: Mutable, a: number, b: number): void {
  m.exitGraces = m.exitGraces.filter(
    (grace) => !((grace.a === a && grace.b === b) || (grace.a === b && grace.b === a)),
  );
}

/** Le partenaire d'un PNA peut quitter sa zone mais ne peut y entrer de nouveau (Q70). */
function mayEnterZone(m: Mutable, from: number, to: number, player: number): boolean {
  const territory = (m.owner[to] ?? 0) - 1;
  if (territory < 0 || territory === player) return true;
  const pact = m.pacts.find(
    (p) => (p.a === player && p.b === territory) || (p.b === player && p.a === territory),
  );
  return pact?.kind !== 'nonAggression' || m.owner[from] === territory + 1;
}

/** Coût en Argent d'une composition. */
function moneyCost(men: Composition): number {
  let cost = 0;
  for (const type of Object.keys(men) as (keyof Composition)[]) {
    cost += men[type] * gameConfig.v2.battalions.types[type].moneyCost;
  }
  return cost;
}

/**
 * Applique un ordre de diplomatie (GDD v2 « Diplomatie et trahison »).
 * - `propose` : propose un PNA ou une alliance, sans effet avant acceptation.
 * - `betray` : rupture brutale du pacte en cours, avec malus de trahison.
 */
function applyDiplomacyOrder(
  m: Mutable,
  order: {
    readonly type: 'diplomacy';
    readonly player: PlayerId;
    readonly target: PlayerId;
    readonly action: 'propose' | 'accept' | 'reject' | 'notice' | 'downgrade' | 'betray';
    readonly kind?: 'nonAggression' | 'alliance';
  },
  playerIndex: number,
): OrderResult {
  const targetIndex = m.players.findIndex((p) => p.id === order.target);
  if (targetIndex === -1)
    return { ok: false, error: err('unknownPlayer', 'Joueur ciblé inconnu.') };
  if (targetIndex === playerIndex)
    return { ok: false, error: err('invalidChoice', 'On ne pacte pas avec soi-même.') };

  const findPact = () =>
    m.pacts.find(
      (p) =>
        (p.a === playerIndex && p.b === targetIndex) ||
        (p.a === targetIndex && p.b === playerIndex),
    );

  if (order.action === 'downgrade') {
    const pact = findPact();
    if (!pact || pact.kind !== 'alliance')
      return { ok: false, error: err('noPact', 'Aucune alliance à quitter.') };
    m.pacts = m.pacts.map((entry) =>
      entry === pact ? { ...entry, kind: 'nonAggression' as const } : entry,
    );
    startExitGrace(m, playerIndex, targetIndex);
    m.log = [
      ...m.log,
      { kind: 'allianceDowngraded', turn: m.state.turn + 1, by: playerIndex, other: targetIndex },
    ];
    return { ok: true, state: freeze(m) };
  }

  if (order.action === 'notice') {
    const pact = findPact();
    if (!pact) return { ok: false, error: err('noPact', 'Pas de pacte en cours.') };
    if (pact.kind !== 'nonAggression' || pact.noticeEndsAt !== undefined)
      return {
        ok: false,
        error: err('invalidChoice', 'Le préavis exige un PNA sans préavis en cours.'),
      };
    const noticeEndsAt = m.state.turn + gameConfig.diplomacy.nonAggressionNoticeTurns;
    m.pacts = m.pacts.map((entry) => (entry === pact ? { ...entry, noticeEndsAt } : entry));
    m.log = [
      ...m.log,
      {
        kind: 'noticeGiven',
        turn: m.state.turn + 1,
        by: playerIndex,
        other: targetIndex,
        endsAt: noticeEndsAt,
      },
    ];
    return { ok: true, state: freeze(m) };
  }

  if (order.action === 'betray') {
    const pact = findPact();
    if (pact === undefined)
      return { ok: false, error: err('noPact', 'Pas de pacte en cours à trahir.') };
    m.pacts = m.pacts.filter((p) => p !== pact);
    clearExitGrace(m, playerIndex, targetIndex);
    m.betrayals[playerIndex] = (m.betrayals[playerIndex] ?? 0) + 1;
    m.proposals = m.proposals.filter(
      (proposal) =>
        !(
          (proposal.from === playerIndex && proposal.to === targetIndex) ||
          (proposal.from === targetIndex && proposal.to === playerIndex)
        ),
    );
    m.betrayalCooldowns = [
      ...m.betrayalCooldowns.filter(
        (entry) =>
          !(
            (entry.a === playerIndex && entry.b === targetIndex) ||
            (entry.b === playerIndex && entry.a === targetIndex)
          ),
      ),
      {
        a: playerIndex,
        b: targetIndex,
        until: m.state.turn + gameConfig.diplomacy.betrayal.repactCooldownTurns,
      },
    ];
    // Malus de trahison (GDD v2 « Sortir d'un pacte »).
    const kind = pact.kind;
    const penalty = gameConfig.diplomacy.betrayal[kind];
    const attack = -penalty.penalty;
    const defense = -penalty.penalty;
    const victimDefense = gameConfig.diplomacy.betrayal.victimDefenseBonus;
    const turns = penalty.turns;
    m.betrayalPenalties = [
      ...m.betrayalPenalties.filter(
        (bp) => !(bp.traitor === playerIndex && bp.victim === targetIndex),
      ),
      {
        traitor: playerIndex,
        victim: targetIndex,
        turnsLeft: turns,
        attack,
        defense,
        victimDefense,
        victimTurnsLeft: gameConfig.diplomacy.betrayal.victimBonusTurns,
      },
    ];
    m.log = [
      ...m.log,
      {
        kind: 'betrayal',
        turn: m.state.turn,
        traitor: playerIndex,
        victim: targetIndex,
      },
    ];
    return { ok: true, state: freeze(m) };
  }

  if (
    m.betrayalCooldowns.some(
      (entry) =>
        ((entry.a === playerIndex && entry.b === targetIndex) ||
          (entry.b === playerIndex && entry.a === targetIndex)) &&
        m.state.turn < entry.until,
    )
  )
    return {
      ok: false,
      error: err('pactCooldown', 'Pacte impossible après une trahison récente.'),
    };

  if (order.action === 'propose') {
    const kind = order.kind ?? 'nonAggression';
    if (findPact()?.kind === kind)
      return { ok: false, error: err('alreadyPacted', 'Ce pacte existe déjà.') };
    const cooldown = m.proposalCooldowns.find(
      (entry) => entry.from === playerIndex && entry.to === targetIndex,
    );
    if (
      cooldown &&
      m.state.turn - cooldown.turn < gameConfig.communication.pactProposalCooldownTurns
    )
      return { ok: false, error: err('pactCooldown', 'Proposition trop récente.') };
    m.proposals = m.proposals.filter(
      (entry) => !(entry.from === playerIndex && entry.to === targetIndex),
    );
    m.proposals = [
      ...m.proposals,
      {
        from: playerIndex,
        to: targetIndex,
        kind,
        lastTurn: m.state.turn + gameConfig.communication.pactProposalValidityTurns,
      },
    ];
    m.proposalCooldowns = [
      ...m.proposalCooldowns.filter(
        (entry) => !(entry.from === playerIndex && entry.to === targetIndex),
      ),
      { from: playerIndex, to: targetIndex, turn: m.state.turn },
    ];
    return { ok: true, state: freeze(m) };
  }

  const proposal = m.proposals.find(
    (entry) =>
      entry.from === targetIndex && entry.to === playerIndex && entry.lastTurn >= m.state.turn,
  );
  if (!proposal) return { ok: false, error: err('noPact', 'Aucune proposition en cours.') };
  m.proposals = m.proposals.filter((entry) => entry !== proposal);
  if (order.action === 'reject') return { ok: true, state: freeze(m) };

  const existing = findPact();
  if (existing) m.pacts = m.pacts.filter((pact) => pact !== existing);
  if (proposal.kind === 'nonAggression') startExitGrace(m, playerIndex, targetIndex);
  else clearExitGrace(m, playerIndex, targetIndex);
  m.pacts = [
    ...m.pacts,
    {
      a: targetIndex,
      b: playerIndex,
      kind: proposal.kind,
      since: m.state.turn,
      endsAt: m.state.turn + gameConfig.diplomacy.pactDurationTurns,
    },
  ];
  m.log = [
    ...m.log,
    { kind: 'pactSigned', turn: m.state.turn, a: targetIndex, b: playerIndex, pact: proposal.kind },
  ];
  return { ok: true, state: freeze(m) };
}

/**
 * Valide et applique un ordre immédiat (GDD v2 « Les ordres »). Les ordres de déplacement sont
 * stockés pour être résolus au tour suivant ; les autres sont appliqués directement.
 */
export function applyOrder(map: SimZoneMap, state: GameState, order: Order): OrderResult {
  if (state.outcome !== null) return { ok: false, error: err('gameOver', 'La partie est finie.') };
  if (state.mapId !== map.id) return { ok: false, error: err('wrongMap', 'Carte inexacte.') };

  const playerIndex = state.players.findIndex((p) => p.id === order.player);
  if (playerIndex === -1) return { ok: false, error: err('unknownPlayer', 'Joueur inconnu.') };
  if (at(state.players, playerIndex).eliminatedTurn !== -1) {
    return { ok: false, error: err('eliminated', 'Joueur éliminé.') };
  }

  const m = toMutable(state);
  let result: OrderResult;
  switch (order.type) {
    case 'move':
      result = applyMoveOrder(map, m, order, playerIndex);
      break;
    case 'recruit':
      result = applyRecruitOrder(m, order, playerIndex);
      break;
    case 'battleChoice':
      result = applyBattleChoiceOrder(map, m, order, playerIndex);
      break;
    case 'build':
      result = applyBuildOrder(m, order, playerIndex);
      break;
    case 'buildLight':
      result = {
        ok: false,
        error: err('notEngineer', 'Structure légère non implémentée dans cette étape.'),
      };
      break;
    case 'demolish':
      result = {
        ok: false,
        error: err('nothingToDemolish', 'Démolition non implémentée dans cette étape.'),
      };
      break;
    case 'merge':
      result = applyMergeOrder(m, order, playerIndex);
      break;
    case 'split':
      result = {
        ok: false,
        error: err('invalidComposition', 'Détachement non implémenté dans cette étape.'),
      };
      break;
    case 'diplomacy':
      result = applyDiplomacyOrder(m, order, playerIndex);
      break;
    default:
      result = { ok: false, error: err('invalidChoice', 'Ordre inconnu.') };
  }
  return result;
}

/** Applique un ordre de déplacement : stocke le chemin et le déplacement continu (GDD v2). */
function applyMoveOrder(
  map: SimZoneMap,
  m: Mutable,
  order: MoveOrder,
  playerIndex: number,
): OrderResult {
  const battalion = m.battalions.find((item) => item.id === order.battalion);
  if (battalion === undefined)
    return { ok: false, error: err('unknownBattalion', 'Bataillon inconnu.') };
  if (battalion.owner !== playerIndex)
    return { ok: false, error: err('notYourBattalion', 'Bataillon adverse.') };
  if (battalion.routed) return { ok: false, error: err('routed', 'Bataillon en déroute.') };
  if (order.destination < 0 || order.destination >= map.size) {
    return { ok: false, error: err('invalidDestination', 'Destination hors carte.') };
  }
  if (order.waypoints.length > gameConfig.v2.movement.maxWaypoints) {
    return { ok: false, error: err('tooManyWaypoints', 'Trop de points de passage.') };
  }
  // Limite de 3 bataillons par zone (V6), avec les alliés.
  const occupants = m.battalions.filter(
    (b) => b.zone === order.destination && !areHostile(m, b.owner, playerIndex),
  );
  if (occupants.length >= gameConfig.v2.battalions.maxPerZone) {
    return { ok: false, error: err('tooManyPerZone', 'Trop de bataillons dans la zone.') };
  }
  const type = dominantType(battalion.men as Composition);
  // Chemin à travers les points de passage, puis vers la destination.
  const fullPath: number[] = [];
  let cursor = battalion.zone;
  for (const wp of order.waypoints) {
    if (wp < 0 || wp >= map.size)
      return { ok: false, error: err('invalidDestination', 'Point hors carte.') };
    const segment = findPath(map, cursor, wp, type);
    if (segment === null) return { ok: false, error: err('noPath', 'Pas de chemin.') };
    fullPath.push(...segment);
    cursor = wp;
  }
  const last = findPath(map, cursor, order.destination, type);
  if (last === null) return { ok: false, error: err('noPath', 'Pas de chemin.') };
  fullPath.push(...last);
  let previous = battalion.zone;
  for (const step of fullPath) {
    if (!mayEnterZone(m, previous, step, playerIndex))
      return { ok: false, error: err('noPath', 'Le territoire du partenaire de PNA est fermé.') };
    previous = step;
  }
  // Stocke le déplacement continu.
  m.moves = [
    ...m.moves.filter((mv) => mv.battalion !== order.battalion),
    { battalion: order.battalion, destination: order.destination, waypoints: order.waypoints },
  ];
  battalion.path = fullPath;
  battalion.progress = 0;
  battalion.arrivalPosture = order.arrivalPosture;
  battalion.fleeThreshold = order.fleeThreshold;
  battalion.battleStartMen = totalMen(battalion.men as Composition);
  battalion.holdingTurns = order.arrivalPosture === 'hold' ? battalion.holdingTurns : 0;
  return { ok: true, state: freeze(m) };
}

/** Applique un ordre de recrutement : le bataillon apparaît au tour suivant (GDD v2 « Recruter »). */
function applyRecruitOrder(
  m: Mutable,
  order: {
    readonly type: 'recruit';
    readonly player: PlayerId;
    readonly men: Composition;
    readonly at: number;
  },
  playerIndex: number,
): OrderResult {
  // Un camp réduit le prix de recrutement de 20 % (GDD v2 « Bâtiments lourds »).
  const hasCamp = m.buildings.some(
    (b) => b.owner === playerIndex && b.type === 'troopCamp' && b.buildTurnsLeft === 0,
  );
  const cost =
    Math.round(
      moneyCost(order.men) *
        (hasCamp ? 1 - gameConfig.v2.buildings.heavy.troopCamp.recruitCostReduction : 1) *
        100,
    ) / 100;
  if (at(m.money, playerIndex) < cost)
    return { ok: false, error: err('noMoney', 'Argent insuffisant.') };
  // Verrouillage des types sans atelier (GDD v2 « Bâtiments lourds »).
  const hasWorkshop = m.buildings.some((b) => b.owner === playerIndex && b.type === 'workshop');
  for (const type of gameConfig.v2.battalions.lockedTypes) {
    if (order.men[type] > 0 && !hasWorkshop) {
      return {
        ok: false,
        error: err('typeLocked', `Le type ${type} est verrouillé (atelier requis).`),
      };
    }
  }
  if (order.at < 0 || order.at >= m.owner.length) {
    return { ok: false, error: err('invalidSpawn', "Zone d'apparition invalide.") };
  }
  if (m.owner[order.at] !== playerIndex + 1) {
    return { ok: false, error: err('invalidSpawn', 'Recrutement hors de son territoire.') };
  }
  m.money[playerIndex] = at(m.money, playerIndex) - cost;
  m.recruits = [...m.recruits, { owner: playerIndex, men: { ...order.men }, zone: order.at }];
  return { ok: true, state: freeze(m) };
}

/** Applique un choix de bataille (GDD v2 « Les trois choix »). */
function applyBattleChoiceOrder(
  map: SimZoneMap,
  m: Mutable,
  order: {
    readonly type: 'battleChoice';
    readonly player: PlayerId;
    readonly battalion: number;
    readonly choice: BattleChoice;
  },
  playerIndex: number,
): OrderResult {
  const battalion = m.battalions.find((item) => item.id === order.battalion);
  if (battalion === undefined)
    return { ok: false, error: err('unknownBattalion', 'Bataillon inconnu.') };
  if (battalion.owner !== playerIndex)
    return { ok: false, error: err('notYourBattalion', 'Bataillon adverse.') };
  if (battalion.routed) return { ok: false, error: err('routed', 'Bataillon en déroute.') };
  if (!isInBattle(m, order.battalion))
    return { ok: false, error: err('notInBattle', 'Pas de bataille en cours.') };
  if (order.choice === 'flee' && retreatDestination(map, m, battalion, new Map()) === null) {
    return { ok: false, error: err('invalidChoice', 'Aucune zone libre pour fuir.') };
  }
  battalion.nextChoice = order.choice;
  return { ok: true, state: freeze(m) };
}

/** Applique un ordre de construction de bâtiment lourd (GDD v2 « Bâtiments lourds »). */
function applyBuildOrder(
  m: Mutable,
  order: {
    readonly type: 'build';
    readonly player: PlayerId;
    readonly building: 'market' | 'farm' | 'depot' | 'troopCamp' | 'workshop' | 'commandPost';
    readonly zone: number;
  },
  playerIndex: number,
): OrderResult {
  const cfg = gameConfig.v2.buildings.heavy[order.building];
  if (at(m.money, playerIndex) < cfg.cost)
    return { ok: false, error: err('noMoney', 'Argent insuffisant.') };
  if (m.owner[order.zone] !== playerIndex + 1)
    return { ok: false, error: err('invalidBuildZone', 'Zone non à soi.') };
  if (m.zoneState[order.zone] === 'disputed')
    return { ok: false, error: err('invalidBuildZone', 'Zone disputée.') };
  if (m.buildings.some((b) => b.zone === order.zone)) {
    return { ok: false, error: err('invalidBuildZone', 'Déjà un bâtiment sur la zone.') };
  }
  m.money[playerIndex] = at(m.money, playerIndex) - cfg.cost;
  m.buildings = [
    ...m.buildings,
    {
      id: m.nextBuildingId,
      type: order.building,
      owner: playerIndex,
      zone: order.zone,
      level: 0,
      hp: 0,
      buildTurnsLeft: cfg.buildTurns,
      levelsLost: 0,
      ruined: false,
    },
  ];
  m.nextBuildingId++;
  return { ok: true, state: freeze(m) };
}

/** Applique un ordre de fusion (GDD v2 « Fusion »). */
function applyMergeOrder(
  m: Mutable,
  order: {
    readonly type: 'merge';
    readonly player: PlayerId;
    readonly battalion: number;
    readonly into: number;
  },
  playerIndex: number,
): OrderResult {
  const a = m.battalions.find((item) => item.id === order.battalion);
  const b = m.battalions.find((item) => item.id === order.into);
  if (a === undefined || b === undefined)
    return { ok: false, error: err('unknownBattalion', 'Bataillon inconnu.') };
  if (a.owner !== playerIndex || b.owner !== playerIndex)
    return { ok: false, error: err('notYourBattalion', 'Bataillon adverse.') };
  if (a.zone !== b.zone)
    return { ok: false, error: err('notSameZone', 'Bataillons sur des zones différentes.') };
  for (const type of Object.keys(a.men) as (keyof Composition)[]) {
    b.men[type] = Math.min(
      gameConfig.v2.battalions.maxStrength,
      (b.men[type] ?? 0) + (a.men[type] ?? 0),
    );
  }
  b.experience = b.experience * gameConfig.v2.conquest.mergeExperienceRetention;
  m.battalions = m.battalions.filter((x) => x.id !== a.id);
  return { ok: true, state: freeze(m) };
}

/** Vérifie si un bataillon est engagé dans une bataille (zone avec un ennemi hostile). */
function isInBattle(m: Mutable, battalionId: number): boolean {
  const b = m.battalions.find((item) => item.id === battalionId);
  if (b === undefined) return false;
  if (m.disputed.some((d) => d.battalions.includes(battalionId))) return true;
  return m.battalions.some(
    (x) => x.zone === b.zone && x.owner !== b.owner && areHostile(m, x.owner, b.owner),
  );
}

/**
 * Résolution d'un tour complet (GDD v2 « Résolution d'un tour »).
 */
export function advanceTurn(
  map: SimZoneMap,
  state: GameState,
  orders: readonly Order[],
): TurnResult {
  if (state.outcome !== null) {
    return { state, rejected: [], battles: [], captured: [] };
  }
  const rng = createRng(state.rngState);
  const m = toMutable(state);
  const rejected: { order: Order; error: OrderError }[] = [];

  // Expiration avant les ordres et combats : aucune reconduction tacite (DÉFAUT Q93).
  const expired = m.pacts.filter(
    (pact) =>
      (pact.endsAt >= 0 && pact.endsAt <= state.turn) ||
      (pact.noticeEndsAt !== undefined && pact.noticeEndsAt <= state.turn),
  );
  m.pacts = m.pacts.filter((pact) => !expired.includes(pact));
  for (const pact of expired) if (pact.kind === 'alliance') startExitGrace(m, pact.a, pact.b);
  m.log = [
    ...m.log,
    ...expired.map((pact) => ({
      kind:
        pact.noticeEndsAt !== undefined &&
        pact.noticeEndsAt <= state.turn &&
        pact.noticeEndsAt <= pact.endsAt
          ? ('noticeEnded' as const)
          : ('pactExpired' as const),
      turn: state.turn + 1,
      a: pact.a,
      b: pact.b,
    })),
  ];
  m.state = freeze(m);

  // La diplomatie est résolue avant les autres ordres du tour.
  const ordered = [
    ...orders.filter((order) => order.type === 'diplomacy'),
    ...orders.filter((order) => order.type !== 'diplomacy'),
  ];
  for (const order of ordered) {
    const result = applyOrder(map, m.state, order);
    if (result.ok) {
      Object.assign(m, toMutable(result.state));
    } else {
      rejected.push({ order, error: result.error });
    }
  }

  // Q70 : reconduite après les deux tours, avant déplacements et batailles.
  escortExpiredGuests(map, m);

  // 2. Chantiers, recrues et Argent. Les malus restent actifs pendant les combats du tour.
  advanceBuildings(m);
  advanceRecruits(m);
  collectIncome(map, m);

  // 3. Déplacement pas par pas.
  moveBattalions(map, m);

  // 4-5. Batailles par zone disputée (l'artillerie tire dans la résolution).
  const battles = resolveBattles(map, m, rng, state.turn + 1);
  expireBetrayalPenalties(m);

  // 6. Conquête au tour suivant, ravitaillement, renforts, victoire.
  applyConquest(map, m);
  recomputeSupply(map, m);
  applyReinforcements(map, m);
  regenerateGarrisons(m, battles);
  updateEliminations(m, state.turn + 1);
  // GDD v2 « Victoire et fin de partie » : douze tours consécutifs au seuil, jamais cumulés.
  updateDomination(map, m);
  accumulateVictoryPoints(map, m);
  const outcome = checkVictory(map, m, state.turn + 1);

  for (let i = 0; i < m.players.length; i++) {
    at(m.players, i).money = at(m.money, i);
  }

  m.proposals = m.proposals.filter((proposal) => proposal.lastTurn >= state.turn + 1);
  const nextState = freeze(m, {
    turn: state.turn + 1,
    rngState: rng.getState(),
    outcome,
  });

  return { state: nextState, rejected, battles, captured: m.captured };
}

/** Fait avancer les chantiers (GDD v2 étape 2). */
function advanceBuildings(m: Mutable): void {
  m.buildings = m.buildings.map((b) => {
    if (b.buildTurnsLeft <= 0) return b;
    const nextTurns = b.buildTurnsLeft - 1;
    if (nextTurns <= 0) {
      return {
        ...b,
        buildTurnsLeft: 0,
        level: 1,
        hp: gameConfig.v2.buildings.durability.heavyPerLevel,
      };
    }
    return { ...b, buildTurnsLeft: nextTurns };
  });
}

/** Fait apparaître les recrues au tour suivant (GDD v2 « Recruter »). */
function advanceRecruits(m: Mutable): void {
  for (let i = 0; i < m.recruits.length; i++) {
    const r = at(m.recruits, i);
    m.battalions.push({
      id: m.nextBattalionId + i,
      owner: r.owner,
      men: { ...r.men },
      zone: r.zone,
      path: [],
      progress: 0,
      movementLeft: 0,
      arrivalPosture: null,
      lastChoice: null,
      defaultChoice: 'attack',
      fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
      routed: false,
      holdingTurns: 0,
      battleStartMen: totalMen(r.men),
      pendingLoss: 0,
      experience: 0,
      disorganized: false,
    });
  }
  m.nextBattalionId += m.recruits.length;
  m.recruits = [];
}

/** Encaisse les revenus du tour (GDD v2 « Économie »). */
function collectIncome(map: SimZoneMap, m: Mutable): void {
  for (let p = 0; p < m.players.length; p++) {
    let income = 0;
    for (let z = 0; z < map.size; z++) {
      if (m.owner[z] === p + 1 && m.zoneState[z] === 'owned' && m.cutTurns[z] === 0) {
        income += gameConfig.v2.economy.zoneIncome;
      }
    }
    for (const g of m.garrisons) {
      if (m.owner[g.zone] === p + 1 && m.cutTurns[g.zone] === 0) {
        income += gameConfig.v2.economy.placeIncome[g.type];
      }
    }
    const hqTrophies = m.players.filter((pl, i) => i !== p && m.owner[pl.hqZone] === p + 1).length;
    income *=
      1 +
      Math.min(
        hqTrophies * gameConfig.v2.economy.hqTrophy.incomeBonusPerHq,
        gameConfig.v2.economy.hqTrophy.maxIncomeBonus,
      );
    m.money[p] = at(m.money, p) + income;
  }
}

/** Reconduit sans combat les bataillons restés chez leur ancien partenaire (Q70). */
function escortExpiredGuests(map: SimZoneMap, m: Mutable): void {
  const stillWaiting: Array<NonNullable<GameState['diplomacy']['exitGraces']>[number]> = [];
  for (const grace of m.exitGraces) {
    if (grace.until > m.state.turn) {
      stillWaiting.push(grace);
      continue;
    }
    let blocked = false;
    for (const b of m.battalions) {
      const partner = b.owner === grace.a ? grace.b : b.owner === grace.b ? grace.a : -1;
      if (partner < 0 || m.owner[b.zone] !== partner + 1) continue;
      const type = dominantType(b.men as Composition);
      const queue = [b.zone];
      const visited = new Uint8Array(map.size);
      visited[b.zone] = 1;
      let destination = -1;
      for (let head = 0; head < queue.length && destination < 0; head++) {
        const zone = at(queue, head);
        const otherUnits = m.battalions.filter((unit) => unit.id !== b.id && unit.zone === zone);
        const owner = (m.owner[zone] ?? 0) - 1;
        if (
          owner !== partner &&
          (owner < 0 || owner === b.owner) &&
          otherUnits.length < gameConfig.v2.battalions.maxPerZone &&
          otherUnits.every((unit) => !areHostile(m, unit.owner, b.owner)) &&
          !m.garrisons.some((g) => g.zone === zone && g.men > 0 && owner !== b.owner)
        ) {
          destination = zone;
          break;
        }
        forEachZoneNeighbor(map, zone, (neighbor) => {
          if (visited[neighbor] || stepCost(map, zone, neighbor, type) === null) return;
          const occupant = (m.owner[neighbor] ?? 0) - 1;
          if (occupant >= 0 && occupant !== partner && occupant !== b.owner) return;
          visited[neighbor] = 1;
          queue.push(neighbor);
        });
      }
      if (destination < 0) {
        blocked = true;
        continue;
      }
      b.zone = destination;
      b.path = [];
      b.progress = 0;
      m.moves = m.moves.filter((move) => move.battalion !== b.id);
      m.disputed = m.disputed.map((battle) => ({
        ...battle,
        battalions: battle.battalions.filter((id) => id !== b.id),
      }));
    }
    if (blocked) stillWaiting.push(grace);
  }
  m.exitGraces = stillWaiting;
}

/** Déplacement pas par pas (GDD v2 étape 3). */
function moveBattalions(map: SimZoneMap, m: Mutable): void {
  for (const b of m.battalions) {
    if (b.routed && b.path.length === 0) {
      const path = automaticRetreatPath(map, m, b);
      if (path && path.length > 0) {
        b.path = path;
        b.arrivalPosture = 'retreat';
      }
    }
    if (b.arrivalPosture === 'retreat' && b.path.length > 0) {
      const next = b.path[0];
      if (next !== undefined && retreatStepIsFree(map, m, b, b.zone, next)) {
        b.zone = next;
        b.path = b.path.slice(1);
        if (b.path.length === 0) {
          b.routed = false;
          b.arrivalPosture = null;
        }
      } else {
        b.path = [];
      }
      continue;
    }
    if (
      b.routed ||
      b.path.length === 0 ||
      m.disputed.some((battle) => battle.battalions.includes(b.id))
    )
      continue;
    const type = dominantType(b.men as Composition);
    const pm = gameConfig.v2.battalions.types[type].movementPoints;
    let remaining = pm;
    while (b.path.length > 0 && remaining > 0) {
      const next = at(b.path, 0);
      if (!mayEnterZone(m, b.zone, next, b.owner)) {
        b.path = [];
        break;
      }
      const cost = zoneMovementCost(map, next, type);
      if (cost === null) break;
      if (cost > remaining && remaining < pm) break;
      b.zone = next;
      b.path = b.path.slice(1);
      b.progress = 0;
      remaining -= cost;
      const enemy = m.battalions.some(
        (x) => x.zone === b.zone && x.owner !== b.owner && areHostile(m, x.owner, b.owner),
      );
      const owner = (m.owner[b.zone] ?? 0) - 1;
      const hostileGarrison =
        m.garrisons.some((g) => g.zone === b.zone && g.men > 0) &&
        (owner < 0 || areHostile(m, owner, b.owner));
      if (enemy || hostileGarrison) break;
    }
  }
  m.moves = m.moves.filter((mv) => {
    const b = m.battalions.find((item) => item.id === mv.battalion);
    return b !== undefined && b.path.length > 0;
  });
}

/** Zone de repli voisine, libre d'ennemis et de garnison hostile, en privilégiant son territoire. */
function retreatDestination(
  map: SimZoneMap,
  m: Mutable,
  b: Mutable['battalions'][number],
  reserved: ReadonlyMap<number, number>,
): number | null {
  const candidates: number[] = [];
  forEachZoneNeighbor(map, b.zone, (zone) => {
    if (
      map.passable[zone] !== 1 ||
      stepCost(map, b.zone, zone, dominantType(b.men as Composition)) === null ||
      !mayEnterZone(m, b.zone, zone, b.owner)
    )
      return;
    const present = m.battalions.filter(
      (other) => other.zone === zone && totalMen(other.men as Composition) > 0,
    );
    if (present.some((other) => areHostile(m, b.owner, other.owner))) return;
    if (present.length + (reserved.get(zone) ?? 0) >= gameConfig.v2.battalions.maxPerZone) return;
    const owner = (m.owner[zone] ?? 0) - 1;
    if (
      (owner < 0 || areHostile(m, b.owner, owner)) &&
      m.garrisons.some((g) => g.zone === zone && g.men > 0)
    )
      return;
    candidates.push(zone);
  });
  candidates.sort(
    (a, bZone) =>
      Number(m.owner[bZone] === b.owner + 1) - Number(m.owner[a] === b.owner + 1) || a - bZone,
  );
  return candidates[0] ?? null;
}

/** Une retraite ne traverse jamais un ennemi ou une milice hostile. */
function retreatStepIsFree(
  map: SimZoneMap,
  m: Mutable,
  b: Mutable['battalions'][number],
  from: number,
  zone: number,
): boolean {
  if (
    map.passable[zone] !== 1 ||
    stepCost(map, from, zone, dominantType(b.men as Composition)) === null ||
    !mayEnterZone(m, from, zone, b.owner)
  )
    return false;
  const present = m.battalions.filter(
    (other) => other.id !== b.id && other.zone === zone && totalMen(other.men as Composition) > 0,
  );
  if (
    present.length >= gameConfig.v2.battalions.maxPerZone ||
    present.some((other) => areHostile(m, b.owner, other.owner))
  )
    return false;
  const owner = (m.owner[zone] ?? 0) - 1;
  return !(
    m.garrisons.some((g) => g.zone === zone && g.men > 0) &&
    (owner < 0 || areHostile(m, owner, b.owner))
  );
}

/** Plus court chemin en zones vers un territoire personnel ou allié, sans traverser d'ennemi. */
function automaticRetreatPath(
  map: SimZoneMap,
  m: Mutable,
  b: Mutable['battalions'][number],
): number[] | null {
  const visited = new Uint8Array(map.size);
  const queue: { zone: number; path: number[] }[] = [{ zone: b.zone, path: [] }];
  visited[b.zone] = 1;
  for (let head = 0; head < queue.length; head++) {
    const current = at(queue, head);
    const owner = (m.owner[current.zone] ?? 0) - 1;
    if (current.path.length > 0 && owner >= 0 && areAllied(m, b.owner, owner)) return current.path;
    forEachZoneNeighbor(map, current.zone, (next) => {
      if (visited[next] || !retreatStepIsFree(map, m, b, current.zone, next)) return;
      visited[next] = 1;
      queue.push({ zone: next, path: [...current.path, next] });
    });
  }
  return null;
}

/** Vitesse du composant vivant le plus lent (GDD v2 « Bataillons »). */
function retreatSpeed(men: Composition): number {
  const speeds = BATTALION_TYPES.filter((type) => men[type] > 0).map(
    (type) => gameConfig.v2.battalions.types[type].movementPoints,
  );
  return speeds.length > 0 ? Math.min(...speeds) : 0;
}

/** Résolution des batailles par zone disputée (GDD v2 étape 5). */
function resolveBattles(
  map: SimZoneMap,
  m: Mutable,
  rng: ReturnType<typeof createRng>,
  turn: number,
): BattleReport[] {
  const battles: BattleReport[] = [];
  const nextDisputed: DisputedZone[] = [];
  // Une bataille éteinte ne laisse pas une case perpétuellement disputée.
  for (const previous of m.disputed) {
    m.zoneState[previous.zone] = (m.owner[previous.zone] ?? 0) === 0 ? 'neutral' : 'owned';
  }
  for (let z = 0; z < map.size; z++) {
    const occupants = m.battalions.filter(
      (b) => b.zone === z && totalMen(b.men as Composition) > 0,
    );
    const owners = new Set(occupants.map((b) => b.owner));
    const garrisons = m.garrisons.filter((g) => g.zone === z && g.men > 0);
    const owner = (m.owner[z] ?? 0) - 1;
    const hostilePair = [...owners].some((a) =>
      [...owners].some((b) => b !== a && areHostile(m, a, b)),
    );
    const vsGarrison =
      garrisons.length > 0 && occupants.some((b) => owner < 0 || areHostile(m, b.owner, owner));
    if (!hostilePair && !vsGarrison) continue;
    const existing = m.disputed.find((d) => d.zone === z);
    const battle = resolveOneBattle(map, m, z, existing, rng, turn);
    battles.push(battle);
    const survivors = m.battalions.filter(
      (b) => b.zone === z && totalMen(b.men as Composition) > 0,
    );
    const liveOwners = new Set(survivors.map((b) => b.owner));
    const pairRemains = [...liveOwners].some((a) =>
      [...liveOwners].some((b) => b !== a && areHostile(m, a, b)),
    );
    const garrisonRemains = m.garrisons.some((g) => g.zone === z && g.men > 0);
    const militiaRemains =
      garrisonRemains && survivors.some((b) => owner < 0 || areHostile(m, b.owner, owner));
    if (pairRemains || militiaRemains) {
      m.zoneState[z] = 'disputed';
      nextDisputed.push({
        zone: z,
        defender: existing?.defender ?? owner,
        battalions: survivors.map((b) => b.id),
        garrison: m.garrisons.findIndex((g) => g.zone === z && g.men > 0),
        turns: (existing?.turns ?? 0) + 1,
      });
    } else if (liveOwners.size === 1 && !garrisonRemains) {
      const winner = at([...liveOwners], 0);
      if (
        winner !== owner &&
        canCaptureHq(
          m,
          z,
          survivors.filter((b) => b.owner === winner),
        )
      ) {
        m.captured.push({ zone: z, by: winner, from: owner });
      }
    }
    m.battalions = m.battalions.filter((b) => totalMen(b.men as Composition) > 0);
  }
  m.disputed = nextDisputed;
  m.moves = m.moves.filter((move) => m.battalions.some((b) => b.id === move.battalion));
  return battles;
}

/** Résout une bataille dans une zone (GDD v2 « Pertes », « Les trois choix »). */
function resolveOneBattle(
  map: SimZoneMap,
  m: Mutable,
  zone: number,
  existing: DisputedZone | undefined,
  rng: ReturnType<typeof createRng>,
  turn: number,
): BattleReport {
  const occupants = m.battalions.filter((b) => b.zone === zone);
  const garrisons = m.garrisons.filter((g) => g.zone === zone && g.men > 0);
  const garrisonOwner = (m.owner[zone] ?? 0) - 1;
  const garrisonBefore = garrisons.reduce((sum, garrison) => sum + garrison.men, 0);
  const hostileToGarrison = (owner: number) =>
    garrisonOwner < 0 || areHostile(m, owner, garrisonOwner);
  const reserved = new Map<number, number>();
  const combattants = occupants.map((b) => {
    let choice: BattleChoice = b.routed
      ? 'attack'
      : (b.nextChoice ?? (m.owner[zone] === b.owner + 1 ? 'hold' : 'attack'));
    const retreat = choice === 'flee' ? retreatDestination(map, m, b, reserved) : null;
    if (choice === 'flee' && retreat === null)
      choice = m.owner[zone] === b.owner + 1 ? 'hold' : 'attack';
    if (retreat !== null) reserved.set(retreat, (reserved.get(retreat) ?? 0) + 1);
    return {
      b,
      before: { ...b.men },
      routedBefore: b.routed,
      choice,
      retreat,
      owner: b.owner,
      terrainDef: terrainDefense(map, zone),
      ownerBonus: m.owner[zone] === b.owner + 1 ? gameConfig.v2.conquest.ownerDefenseBonus : 0,
    };
  });

  // Cas simple : front partagé au prorata entre bataillons d'un même joueur ou alliés.
  const strength = (c: (typeof combattants)[number]) => totalMen(c.before as Composition);
  const friendlyStrength = (owner: number) =>
    combattants
      .filter((c) => areAllied(m, owner, c.owner))
      .reduce((sum, c) => sum + strength(c), 0) +
    (garrisonBefore > 0 && garrisonOwner >= 0 && areAllied(m, owner, garrisonOwner)
      ? garrisonBefore
      : 0);
  const engagedFraction = (owner: number) =>
    Math.min(1, frontWidth(map, zone) / Math.max(1, friendlyStrength(owner)));
  const attackOf = (c: (typeof combattants)[number]) => {
    const penalty = m.betrayalPenalties.find((bp) => bp.traitor === c.owner);
    const power = attackPower(
      c.before as Composition,
      gameConfig.v2.battle.choices[c.choice].attack *
        (1 + (penalty?.attack ?? 0)) *
        (1 + c.b.experience) *
        (c.routedBefore ? gameConfig.v2.battle.routAttackMultiplier : 1),
    );
    return power * engagedFraction(c.owner);
  };

  const reports: {
    id: number;
    owner: number;
    choice: BattleChoice;
    menBefore: number;
    menAfter: number;
    outcome: 'fled' | 'routed' | 'destroyed' | 'won';
  }[] = [];
  for (const c of combattants) {
    const enemies = combattants.filter(
      (e) => e.owner !== c.owner && areHostile(m, e.owner, c.owner),
    );
    // Malus de trahison : le traitre est affaibli, la victime est renforcée (GDD v2).
    const traitorMalus = m.betrayalPenalties.find((bp) => bp.traitor === c.owner);
    const victimBonus = m.betrayalPenalties.find((bp) => bp.victim === c.owner);
    const cDefenseMult = 1 + (traitorMalus?.defense ?? 0) + (victimBonus?.victimDefense ?? 0);
    let powerSum = 0;
    for (const e of enemies) {
      powerSum += attackOf(e);
    }
    if (garrisonBefore > 0 && hostileToGarrison(c.owner)) {
      powerSum +=
        garrisonBefore *
        gameConfig.v2.battalions.types.infantry.attack *
        gameConfig.v2.battle.choices.hold.attack *
        (garrisonOwner >= 0
          ? engagedFraction(garrisonOwner)
          : Math.min(1, frontWidth(map, zone) / garrisonBefore));
    }
    const holdBonus =
      c.choice === 'hold'
        ? Math.min(
            c.b.holdingTurns * gameConfig.v2.battle.choices.hold.defenseBonusPerTurn,
            gameConfig.v2.battle.choices.hold.maxDefenseBonus,
          )
        : 0;
    const defenseMult =
      gameConfig.v2.battle.choices[c.choice].defense *
      (1 + holdBonus) *
      c.terrainDef *
      (1 + c.ownerBonus) *
      (c.b.disorganized ? gameConfig.v2.conquest.disorganizedCombatMultiplier : 1) *
      cDefenseMult;
    const defense = defensePower(c.before as Composition, defenseMult);
    const front = frontWidth(map, zone);
    const engaged = Math.min(totalMen(c.before as Composition), front);
    let losses = 0;
    if (powerSum > 0 && defense > 0) {
      const friendlyTotal = friendlyStrength(c.owner);
      const share = friendlyTotal > 0 ? strength(c) / friendlyTotal : 1;
      losses = (gameConfig.v2.battle.lossCoefficient * powerSum * share) / defense;
      losses = Math.min(losses, engaged);
      if (m.state.combatRandomness) {
        losses *= 1 + (rng.nextFloat() * 2 - 1) * gameConfig.v2.battle.randomness.lossVariance;
      }
    }
    if (!existing?.battalions.includes(c.b.id))
      c.b.battleStartMen = totalMen(c.before as Composition);
    if (c.choice === 'flee' && c.retreat !== null) {
      const enemiesSpeed = enemies.map((enemy) => retreatSpeed(enemy.before as Composition));
      if (garrisonBefore > 0 && hostileToGarrison(c.owner))
        enemiesSpeed.push(gameConfig.v2.battalions.types.infantry.movementPoints);
      const lossFreeTypes: readonly string[] = gameConfig.v2.battle.lossFreeDisengageTypes;
      const scoutsOnly = BATTALION_TYPES.every(
        (type) => (c.before[type] ?? 0) === 0 || lossFreeTypes.includes(type),
      );
      const faster =
        enemiesSpeed.length > 0 &&
        retreatSpeed(c.before as Composition) > Math.max(...enemiesSpeed);
      const forest = map.zoneType[c.retreat] === 'forest';
      const cavalry = enemies.some((enemy) => (enemy.before.cavalry ?? 0) > 0);
      losses *=
        scoutsOnly || faster || forest
          ? 0
          : gameConfig.v2.battle.pursuitLossShare *
            (cavalry ? gameConfig.v2.battle.pursuitVsCavalryMultiplier : 1);
    }
    applyLosses(c.b.men, losses);
    c.b.lastChoice = c.choice;
    c.b.nextChoice = null;
    c.b.holdingTurns = c.choice === 'hold' ? c.b.holdingTurns + 1 : 0;
    const after = totalMen(c.b.men as Composition);
    const routed =
      c.b.battleStartMen > 0 &&
      after <= c.b.battleStartMen * gameConfig.v2.battle.routStrengthThreshold;
    if (routed) c.b.routed = true;
    reports.push({
      id: c.b.id,
      owner: c.owner,
      choice: c.choice,
      menBefore: totalMen(c.before as Composition),
      menAfter: after,
      outcome: after <= 0 ? 'destroyed' : routed ? 'routed' : c.choice === 'flee' ? 'fled' : 'won',
    });
  }

  // Les pertes étant simultanées, les retraits commencent seulement après leur calcul.
  for (const c of combattants) {
    const men = totalMen(c.b.men as Composition);
    if (men <= 0) continue;
    const thresholdReached =
      c.b.battleStartMen > 0 && men <= c.b.battleStartMen * (1 - c.b.fleeThreshold);
    if (c.choice === 'flee' && c.retreat !== null) {
      c.b.zone = c.retreat;
      c.b.path = [];
      c.b.routed = false;
      c.b.arrivalPosture = null;
    } else if (c.b.routed || thresholdReached) {
      const path = automaticRetreatPath(map, m, c.b);
      if (!path || path.length === 0) continue;
      c.b.zone = at(path, 0);
      c.b.path = path.slice(1);
      c.b.arrivalPosture = c.b.path.length > 0 ? 'retreat' : null;
      if (c.b.path.length === 0) c.b.routed = false;
      const report = reports.find((r) => r.id === c.b.id);
      if (report && report.outcome !== 'routed') report.outcome = 'fled';
    } else continue;
    c.b.progress = 0;
    m.moves = m.moves.filter((move) => move.battalion !== c.b.id);
  }

  let garrisonReport: BattleReport['garrison'] = null;
  const attackers = combattants.filter((c) => hostileToGarrison(c.owner));
  if (garrisonBefore > 0 && attackers.length > 0) {
    const power = attackers.reduce((sum, c) => sum + attackOf(c), 0);
    const defenderBonus = garrisonOwner >= 0 ? gameConfig.v2.conquest.ownerDefenseBonus : 0;
    const hqDefense = garrisons.some((garrison) => garrison.type === 'hq')
      ? gameConfig.v2.battalions.start.hqDefenseMultiplier
      : 1;
    const composition: Composition = {
      infantry: garrisonBefore,
      cavalry: 0,
      scouts: 0,
      engineers: 0,
      artillery: 0,
    };
    const defense = defensePower(
      composition,
      gameConfig.v2.battle.choices.hold.defense *
        terrainDefense(map, zone) *
        (1 + defenderBonus) *
        hqDefense,
    );
    let losses =
      defense > 0
        ? Math.min(
            garrisonBefore,
            (gameConfig.v2.battle.lossCoefficient *
              power *
              (garrisonOwner >= 0
                ? garrisonBefore / Math.max(1, friendlyStrength(garrisonOwner))
                : 1)) /
              defense,
          )
        : 0;
    for (const garrison of garrisons) {
      const applied = Math.min(garrison.men, losses);
      garrison.men -= applied;
      losses -= applied;
    }
    garrisonReport = {
      menBefore: garrisonBefore,
      menAfter: garrisons.reduce((sum, garrison) => sum + garrison.men, 0),
    };
  }
  const live = combattants.filter((c) => c.b.zone === zone && totalMen(c.b.men as Composition) > 0);
  const remainingOwners = new Set(live.map((c) => c.owner));
  const stillFighting =
    [...remainingOwners].some((a) =>
      [...remainingOwners].some((b) => a !== b && areHostile(m, a, b)),
    ) ||
    (garrisons.some((garrison) => garrison.men > 0) &&
      live.some((c) => hostileToGarrison(c.owner)));
  const capturedBy =
    !stillFighting &&
    remainingOwners.size === 1 &&
    !garrisons.some((garrison) => garrison.men > 0) &&
    canCaptureHq(
      m,
      zone,
      live.map((combatant) => combatant.b),
    )
      ? at([...remainingOwners], 0)
      : -1;
  return { zone, turn, battalions: reports, garrison: garrisonReport, capturedBy };
}

/** Applique des pertes à une composition (répartition proportionnelle par type). */
function applyLosses(men: Record<string, number>, losses: number): void {
  const total = totalMen(men as Composition);
  if (total <= 0 || losses <= 0) return;
  const loss = Math.min(losses, total);
  for (const type of Object.keys(men)) {
    const share = (men[type] ?? 0) / total;
    men[type] = Math.max(0, Math.round((men[type] ?? 0) - loss * share));
  }
}

/** Un QG ne peut pas être pris par de l'infanterie seule (GDD v2 « Lieux et garnisons »). */
function canCaptureHq(
  m: Mutable,
  zone: number,
  units: readonly Mutable['battalions'][number][],
): boolean {
  if (!m.players.some((player) => player.hqZone === zone)) return true;
  return units.some((unit) =>
    BATTALION_TYPES.some((type) => type !== 'infantry' && (unit.men[type] ?? 0) > 0),
  );
}

/** Applique la conquête au tour suivant (GDD v2 étape 6). */
function applyConquest(map: SimZoneMap, m: Mutable): void {
  // Les zones disputées résolues : le vainqueur prend la zone au tour suivant.
  for (const cap of m.captured) {
    m.owner[cap.zone] = cap.by + 1;
    m.zoneState[cap.zone] = 'owned';
  }
  // Une zone sans ennemi ni garnison où un bataillon finit seul est conquise.
  for (let z = 0; z < map.size; z++) {
    if (m.zoneState[z] === 'disputed') continue;
    const occupants = m.battalions.filter(
      (b) => b.zone === z && totalMen(b.men as Composition) > 0,
    );
    if (occupants.length !== 1) continue;
    const attacker = at(occupants, 0).owner;
    const owner = (m.owner[z] ?? 0) - 1;
    if (owner === attacker || (owner >= 0 && !areHostile(m, attacker, owner))) continue;
    // Une garnison vivante, y compris une milice neutre, empêche la prise.
    if (m.garrisons.some((garrison) => garrison.zone === z && garrison.men > 0)) continue;
    if (!canCaptureHq(m, z, occupants)) continue;
    m.owner[z] = attacker + 1;
    m.zoneState[z] = 'owned';
  }
}

/** Recalcule le ravitaillement et le territoire coupé (GDD v2 « Territoire coupé »). */
function recomputeSupply(map: SimZoneMap, m: Mutable): void {
  const attachmentTypes = gameConfig.v2.conquest.attachmentPlaceTypes as readonly string[];
  for (let p = 0; p < m.players.length; p++) {
    const ownerId = p + 1;
    const seeds: number[] = [];
    for (let z = 0; z < map.size; z++) {
      if (m.owner[z] !== ownerId) continue;
      const place = m.garrisons.find((g) => g.zone === z && attachmentTypes.includes(g.type));
      if (place !== undefined) seeds.push(z);
      if (z === at(m.players, p).hqZone) seeds.push(z);
    }
    const connected = new Uint8Array(map.size);
    const queue = [...seeds];
    for (const s of seeds) connected[s] = 1;
    for (let head = 0; head < queue.length; head++) {
      const z = at(queue, head);
      forEachZoneNeighbor(map, z, (n) => {
        if (connected[n] === 0 && m.owner[n] === ownerId) {
          connected[n] = 1;
          queue.push(n);
        }
      });
    }
    for (let z = 0; z < map.size; z++) {
      if (m.owner[z] === ownerId) {
        if (connected[z] === 1) {
          m.cutTurns[z] = 0;
        } else {
          m.cutTurns[z] = (m.cutTurns[z] ?? 0) + 1;
          if (at(m.cutTurns, z) >= gameConfig.v2.conquest.cutOffTurnsToNeutral) {
            m.owner[z] = 0;
            m.zoneState[z] = 'neutral';
          }
        }
      }
    }
  }
  for (const b of m.battalions) {
    const ownerId = b.owner + 1;
    const onNetwork = m.cutTurns[b.zone] === 0 && m.owner[b.zone] === ownerId;
    const nearDepot = m.buildings.some(
      (bd) =>
        bd.owner === b.owner &&
        bd.type === 'depot' &&
        zoneDistance(map, b.zone, bd.zone) <= gameConfig.v2.conquest.depotSupplyRadiusZones,
    );
    b.disorganized = !onNetwork && !nearDepot;
  }
}

/** Garnison d'un lieu ravitaillé, hors bataille : reconstitution (GDD v2 « Lieux et garnisons »). */
function regenerateGarrisons(m: Mutable, battles: readonly BattleReport[]): void {
  for (const garrison of m.garrisons) {
    if (
      (m.owner[garrison.zone] ?? 0) <= 0 ||
      m.cutTurns[garrison.zone] !== 0 ||
      m.zoneState[garrison.zone] === 'disputed' ||
      battles.some((battle) => battle.zone === garrison.zone)
    )
      continue;
    garrison.men = Math.min(
      garrison.max,
      garrison.men + garrison.max * gameConfig.v2.conquest.garrisonRegenPerTurn,
    );
  }
}

/** Décroît les malus de trahison en fin de tour (GDD v2 « Sortir d'un pacte »). */
function expireBetrayalPenalties(m: Mutable): void {
  let next: typeof m.betrayalPenalties = [];
  for (const bp of m.betrayalPenalties) {
    const remaining = bp.turnsLeft - 1;
    const victimTurnsLeft = Math.max(0, (bp.victimTurnsLeft ?? bp.turnsLeft) - 1);
    if (remaining > 0 || victimTurnsLeft > 0) {
      next = next.concat([
        {
          ...bp,
          turnsLeft: remaining,
          attack: remaining > 0 ? bp.attack : 0,
          defense: remaining > 0 ? bp.defense : 0,
          victimDefense: victimTurnsLeft > 0 ? bp.victimDefense : 0,
          victimTurnsLeft,
        },
      ]);
    }
  }
  m.betrayalPenalties = next;
}

/**
 * Renforts de fin de tour (GDD v2 « Recrutement »).
 * Chaque bataillon non dispersé (ravitaillé) gagne un renfort de 10 hommes
 * (infanterie) en fin de tour, plafonné à la force maximale. Le renfort est
 * limité aux bataillons près d'un camp (V10, zone du camp ou voisine).
 */
function applyReinforcements(map: SimZoneMap, m: Mutable): void {
  const perReinforce = gameConfig.v2.conquest.reinforcementMenPerTurn;
  for (const b of m.battalions) {
    if ((b.men.infantry ?? 0) >= gameConfig.v2.battalions.maxStrength) continue;
    if (b.disorganized) continue;
    // Renfort : zone du camp actif (fini de construction) ou voisine immédiate (GDD v2).
    const nearCamp = m.buildings.some(
      (bd) =>
        bd.owner === b.owner &&
        bd.type === 'troopCamp' &&
        bd.buildTurnsLeft === 0 &&
        zoneDistance(map, b.zone, bd.zone) <= 1,
    );
    if (!nearCamp) continue;
    b.men.infantry = Math.min(
      gameConfig.v2.battalions.maxStrength,
      (b.men.infantry ?? 0) + perReinforce,
    );
  }
}

/** Distance en zones (pas de diagonale). */
function zoneDistance(map: SimZoneMap, a: number, b: number): number {
  return (
    Math.abs((a % map.width) - (b % map.width)) +
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width))
  );
}

/** Dernier souffle et élimination (GDD v2 « Élimination »). */
function updateEliminations(m: Mutable, turn: number): void {
  for (let index = 0; index < m.players.length; index++) {
    const player = at(m.players, index);
    if (player.eliminatedTurn >= 0) continue;
    if (countZones(m, player.id) > 0) {
      player.lastStand = -1;
      continue;
    }
    if (hasBattalion(m, player.id)) {
      if (player.lastStand < 0) {
        player.lastStand = 1;
        m.log = [...m.log, { kind: 'lastStand', turn, player: index }];
      } else player.lastStand++;
      if (player.lastStand < gameConfig.v2.victory.lastStandMaxTurns) continue;
    }
    player.eliminatedTurn = turn;
    m.battalions = m.battalions.filter((unit) => unit.owner !== index);
    m.moves = m.moves.filter((move) => m.battalions.some((unit) => unit.id === move.battalion));
    m.recruits = m.recruits.filter((recruit) => recruit.owner !== index);
    m.log = [...m.log, { kind: 'eliminated', turn, player: index }];
  }
}

/** Compte les zones franchissables tenues à la fin de chaque résolution. */
function updateDomination(map: SimZoneMap, m: Mutable): void {
  for (let p = 0; p < m.players.length; p++) {
    let zones = 0;
    for (let z = 0; z < map.size; z++) {
      if (map.passable[z] === 1 && m.owner[z] === p + 1) zones++;
    }
    const player = at(m.players, p);
    const share = map.passableZones > 0 ? zones / map.passableZones : 0;
    player.dominationTurns =
      share >= gameConfig.v2.victory.domination.zoneShare ? player.dominationTurns + 1 : 0;
  }
}

/** Vérifie les quatre conditions de victoire (GDD v2 « Victoire et fin de partie »). */
function checkVictory(map: SimZoneMap, m: Mutable, turn: number): GameOutcome | null {
  const numPlayers = m.players.length;
  // 1. Tous les QG (priorité existante si les conditions sont simultanées ; voir Q96).
  for (let p = 0; p < numPlayers; p++) {
    if (at(m.players, p).eliminatedTurn >= 0) continue;
    let allHq = true;
    for (let q = 0; q < numPlayers; q++) {
      if (q === p) continue;
      if (m.owner[at(m.players, q).hqZone] !== p + 1) {
        allHq = false;
        break;
      }
    }
    if (allHq) return makeOutcome(m, p, 'allHqs', turn);
  }
  // 2. Dernier en jeu.
  const alive = m.players.flatMap((player, index) => (player.eliminatedTurn < 0 ? [index] : []));
  if (alive.length === 1) return makeOutcome(m, at(alive, 0), 'lastStanding', turn);
  // 3. Domination : 60 % pendant 12 résolutions consécutives (GDD v2 « Domination »).
  for (let p = 0; p < numPlayers; p++) {
    if (at(m.players, p).dominationTurns >= gameConfig.v2.victory.domination.consecutiveTurns) {
      return makeOutcome(m, p, 'domination', turn);
    }
  }
  // 4. Points de victoire.
  for (let p = 0; p < numPlayers; p++) {
    const pts = at(m.players, p).victoryPoints;
    const target = victoryTarget(map);
    if (target > 0 && pts >= target) return makeOutcome(m, p, 'victoryPoints', turn);
  }
  return null;
}

/** Barème des lieux de la carte ; les QG sont comptés séparément. */
function placeVictoryPoints(type: SimZoneMap['places'][number]['type']): number {
  return type === 'hq' ? 0 : gameConfig.v2.victory.placePoints[type];
}

/** Cible : 25 × somme des lieux de la carte, sans compter les QG (GDD v2 « Points de victoire »). */
function victoryTarget(map: SimZoneMap): number {
  return Math.ceil(
    map.places.reduce((sum, place) => sum + placeVictoryPoints(place.type), 0) *
      gameConfig.v2.victory.targetMultiple,
  );
}

/** Ajoute les points des lieux et QG adverses tenus et reliés après la résolution du tour. */
function accumulateVictoryPoints(map: SimZoneMap, m: Mutable): void {
  for (const place of map.places) {
    const owner = (m.owner[place.zone] ?? 0) - 1;
    if (owner >= 0 && owner < m.players.length && m.cutTurns[place.zone] === 0) {
      at(m.players, owner).victoryPoints += placeVictoryPoints(place.type);
    }
  }
  for (let p = 0; p < m.players.length; p++) {
    const hq = at(m.players, p).hqZone;
    const owner = (m.owner[hq] ?? 0) - 1;
    if (owner >= 0 && owner < m.players.length && owner !== p && m.cutTurns[hq] === 0) {
      at(m.players, owner).victoryPoints += gameConfig.v2.victory.placePoints.enemyHq;
    }
  }
}

function countZones(m: Mutable, playerId: PlayerId): number {
  const idx = m.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return 0;
  return m.owner.filter((o) => o === idx + 1).length;
}

function hasBattalion(m: Mutable, playerId: PlayerId): boolean {
  const idx = m.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return false;
  return m.battalions.some((b) => b.owner === idx && totalMen(b.men as Composition) > 0);
}

function makeOutcome(
  m: Mutable,
  playerIndex: number,
  reason: 'allHqs' | 'lastStanding' | 'domination' | 'victoryPoints',
  turn: number,
): GameOutcome {
  const ranking = m.players.map((p, i) => ({
    playerId: p.id,
    rank: i + 1,
    zoneShare: m.owner.filter((o) => o === i + 1).length / Math.max(1, m.owner.length),
    hqs: 0,
    victoryPoints: p.victoryPoints,
    eliminatedTurn: p.eliminatedTurn,
  }));
  return { winner: playerIndex, reason, turn, ranking };
}
