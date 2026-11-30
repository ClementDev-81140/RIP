/**
 * Diplomatie (GDD « Diplomatie » : Trois états entre deux joueurs, Sortir d'un pacte, Malus de
 * trahison, Ce qui se partage entre alliés, Cas limites).
 *
 * Les ordres de diplomatie passent par `applyOrder` comme les autres : ils sont appliqués au début
 * de la résolution du tour, donc **avant** les combats. Une proposition faite pendant le tour T est
 * visible au tour T + 1 ; acceptée pendant ce tour, le pacte vaut dès la résolution de T + 1.
 *
 * Toute règle entre deux camps lit `relationOf` : « sans pacte » est hostile, un PNA ou une
 * alliance ne l'est pas ; seule l'alliance partage la vision, le passage et le ravitaillement.
 */
import { gameConfig } from '../gameConfig.ts';
import { speedOn, strength } from './battalions.ts';
import type { SimMap } from './simMap.ts';
import type {
  AnswerPactOrder,
  BreakPactOrder,
  DiplomacyOrder,
  DiplomacyState,
  GameState,
  GraceState,
  ModifierState,
  OrderError,
  OrderResult,
  PactKind,
  PactProposal,
  Pact,
  PlayerState,
  ProposePactOrder,
  PublicEvent,
  Relation,
  TradeOrder,
} from './state.ts';
import type { World } from './world.ts';

const EPSILON = 1e-9;
const { diplomacy: config, communication } = gameConfig;

const reject = (code: OrderError['code'], message: string): OrderResult => ({
  ok: false,
  error: { code, message },
});

const ordered = (a: number, b: number): [number, number] => (a < b ? [a, b] : [b, a]);

const samePair = (entry: { readonly a: number; readonly b: number }, x: number, y: number) => {
  const [a, b] = ordered(x, y);
  return entry.a === a && entry.b === b;
};

/** Ce que chaque joueur peut envoyer pendant le tour qui commence (GDD § Échanges). */
export const allowancesFor = (
  players: readonly Pick<PlayerState, 'money' | 'reserve'>[],
): DiplomacyState['allowances'] =>
  players.map((player) => ({
    money: player.money * config.transfers.money.maxShareOfBalancePerTurn,
    troops: player.reserve * config.transfers.troops.maxShareOfReservePerTurn,
  }));

/** Diplomatie d'une partie neuve : aucun pacte. */
export function initialDiplomacy(
  players: readonly Pick<PlayerState, 'money' | 'reserve'>[],
): DiplomacyState {
  return {
    pacts: [],
    proposals: [],
    lastProposals: [],
    cooldowns: [],
    modifiers: [],
    graces: [],
    betrayals: players.map(() => 0),
    allowances: allowancesFor(players),
    inactive: players.map(() => false),
  };
}

/** Marque un joueur inactif (bot gardien) ou de retour. Rien ne change s'il l'était déjà. */
export function setInactive(state: GameState, player: number, inactive: boolean): GameState {
  const { diplomacy } = state;
  if ((diplomacy.inactive[player] ?? false) === inactive) return state;
  const flags = state.players.map((_, i) =>
    i === player ? inactive : (diplomacy.inactive[i] ?? false),
  );
  return { ...state, diplomacy: { ...diplomacy, inactive: flags } };
}

export function pactOf(
  diplomacy: Pick<DiplomacyState, 'pacts'>,
  a: number,
  b: number,
): Pact | undefined {
  return diplomacy.pacts.find((pact) => samePair(pact, a, b));
}

/** Relation entre deux joueurs (indices) ; un joueur n'a pas de relation avec lui-même. */
export function relationOf(
  diplomacy: Pick<DiplomacyState, 'pacts'>,
  a: number,
  b: number,
): Relation {
  return pactOf(diplomacy, a, b)?.kind ?? 'none';
}

/** Deux camps ennemis : deux joueurs différents sans pacte. */
export const hostileIn =
  (diplomacy: Pick<DiplomacyState, 'pacts'>) =>
  (a: number, b: number): boolean =>
    a !== b && relationOf(diplomacy, a, b) === 'none';

/** Le joueur lui-même ou un allié (vision, passage, ravitaillement, empilement). */
export const friendlyIn =
  (diplomacy: Pick<DiplomacyState, 'pacts'>) =>
  (a: number, b: number): boolean =>
    a === b || relationOf(diplomacy, a, b) === 'alliance';

/** Alliés d'un joueur (indices), sans lui-même. */
export const alliesOf = (diplomacy: Pick<DiplomacyState, 'pacts'>, player: number): number[] =>
  diplomacy.pacts
    .filter((pact) => pact.kind === 'alliance' && (pact.a === player || pact.b === player))
    .map((pact) => (pact.a === player ? pact.b : pact.a));

/**
 * Multiplicateurs d'attaque et de défense d'un joueur pendant la résolution qui part de `turn`
 * tours résolus : malus de trahison et bonus de victime se cumulent (produit).
 */
export function modifiersOf(
  diplomacy: Pick<DiplomacyState, 'modifiers'>,
  player: number,
  turn: number,
): { attack: number; defense: number } {
  let attack = 1;
  let defense = 1;
  for (const modifier of diplomacy.modifiers) {
    if (modifier.player !== player || turn >= modifier.until) continue;
    attack *= modifier.attack;
    defense *= modifier.defense;
  }
  return { attack, defense };
}

const withPacts = (pacts: readonly Pact[]): Pact[] =>
  [...pacts].sort((x, y) => x.a - y.a || x.b - y.b);

const isOut = (state: GameState, index: number) =>
  (state.players[index]?.eliminatedTurn ?? -1) >= 0;

/** Tour en cours (1 à 36) : celui que la prochaine résolution va jouer. */
const playedTurn = (state: GameState) => state.turn + 1;

function target(state: GameState, id: string, playerIndex: number): number | OrderError {
  const index = state.players.findIndex((player) => player.id === id);
  if (index < 0) return { code: 'unknownPlayer', message: `Joueur inconnu : ${id}.` };
  if (index === playerIndex) {
    return { code: 'selfTarget', message: 'On ne peut pas viser soi-même.' };
  }
  if (isOut(state, index)) return { code: 'eliminated', message: 'Ce joueur est éliminé.' };
  return index;
}

const isError = (value: number | OrderError): value is OrderError => typeof value !== 'number';

function propose(state: GameState, order: ProposePactOrder, from: number): OrderResult {
  const to = target(state, order.to, from);
  if (isError(to)) return { ok: false, error: to };
  const { diplomacy } = state;
  const current = relationOf(diplomacy, from, to);
  const upgrade = current === 'nonAggression' && order.pact === 'alliance';
  if (current !== 'none' && !upgrade) {
    return reject('pactExists', 'Ce pacte existe déjà.');
  }
  const cooldown = diplomacy.cooldowns.find((timer) => samePair(timer, from, to));
  if (cooldown && state.turn < cooldown.until) {
    return reject(
      'pactCooldown',
      `Pas de nouveau pacte avec ce joueur avant le tour ${String(cooldown.until + 1)}.`,
    );
  }
  const last = diplomacy.lastProposals.find((p) => p.from === from && p.to === to);
  if (last && state.turn - last.turn < communication.pactProposalCooldownTurns) {
    return reject(
      'proposalCooldown',
      `Une seule proposition à ce joueur tous les ${String(communication.pactProposalCooldownTurns)} tours.`,
    );
  }
  const proposal: PactProposal = { from, to, kind: order.pact, turn: state.turn };
  return {
    ok: true,
    state: {
      ...state,
      diplomacy: {
        ...diplomacy,
        proposals: [...diplomacy.proposals.filter((p) => p.from !== from || p.to !== to), proposal],
        lastProposals: [
          ...diplomacy.lastProposals.filter((p) => p.from !== from || p.to !== to),
          proposal,
        ],
      },
    },
  };
}

/**
 * Bataillons de `guest` sur le territoire de `host` : délai de départ (DÉFAUT Q70), quand un PNA
 * est signé ou qu'une alliance redevient PNA.
 */
function gracesFor(state: GameState, a: number, b: number): GraceState[] {
  const until = state.turn + config.allianceExitGraceTurns;
  const graces: GraceState[] = [];
  for (const [guest, host] of [
    [a, b],
    [b, a],
  ] as const) {
    const inside = state.battalions.some(
      (battalion) => battalion.owner === guest && state.owner[battalion.cell] === host + 1,
    );
    if (inside) graces.push({ guest, host, until });
  }
  return graces;
}

const withoutGraces = (graces: readonly GraceState[], a: number, b: number) =>
  graces.filter((g) => !samePair({ a: g.guest, b: g.host }, a, b));

function answer(state: GameState, order: AnswerPactOrder, to: number): OrderResult {
  const from = target(state, order.from, to);
  if (isError(from)) return { ok: false, error: from };
  const { diplomacy } = state;
  const proposal = diplomacy.proposals.find((p) => p.from === from && p.to === to);
  if (!proposal) return reject('noProposal', 'Aucune proposition de ce joueur.');
  const proposals = diplomacy.proposals.filter((p) => p !== proposal);
  if (!order.accept) {
    return { ok: true, state: { ...state, diplomacy: { ...diplomacy, proposals } } };
  }
  const current = relationOf(diplomacy, from, to);
  if (current === 'alliance' || current === proposal.kind) {
    return { ok: true, state: { ...state, diplomacy: { ...diplomacy, proposals } } };
  }
  const [a, b] = ordered(from, to);
  const pact: Pact = { a, b, kind: proposal.kind, since: state.turn, endsAt: -1 };
  const event: PublicEvent = {
    kind: 'pactSigned',
    turn: playedTurn(state),
    a,
    b,
    pact: proposal.kind,
  };
  // Un PNA signé entre ennemis laisse 2 tours aux troupes de chacun chez l'autre ; une alliance
  // efface tout délai de départ entre eux.
  const graces =
    proposal.kind === 'alliance'
      ? withoutGraces(diplomacy.graces, a, b)
      : [...withoutGraces(diplomacy.graces, a, b), ...gracesFor(state, a, b)];
  return {
    ok: true,
    state: {
      ...state,
      diplomacy: {
        ...diplomacy,
        pacts: withPacts([...diplomacy.pacts.filter((p) => !samePair(p, a, b)), pact]),
        // La proposition inverse devient sans objet.
        proposals: proposals.filter((p) => !(p.from === to && p.to === from)),
        graces,
      },
      log: [...state.log, event],
    },
  };
}

function breakPact(state: GameState, order: BreakPactOrder, by: number): OrderResult {
  const other = target(state, order.with, by);
  if (isError(other)) return { ok: false, error: other };
  const { diplomacy } = state;
  const pact = pactOf(diplomacy, by, other);
  if (!pact) return reject('noPact', 'Aucun pacte avec ce joueur.');
  const turn = playedTurn(state);
  const others = diplomacy.pacts.filter((p) => p !== pact);
  switch (order.mode) {
    case 'downgrade': {
      if (pact.kind !== 'alliance') {
        return reject('invalidBreak', 'Seule une alliance redevient un PNA.');
      }
      const downgraded: Pact = { ...pact, kind: 'nonAggression', since: state.turn };
      return {
        ok: true,
        state: {
          ...state,
          diplomacy: {
            ...diplomacy,
            pacts: withPacts([...others, downgraded]),
            graces: [
              ...withoutGraces(diplomacy.graces, pact.a, pact.b),
              ...gracesFor(state, pact.a, pact.b),
            ],
          },
          log: [...state.log, { kind: 'allianceEnded', turn, by, other }],
        },
      };
    }
    case 'notice': {
      if (pact.kind !== 'nonAggression' || pact.endsAt >= 0) {
        return reject('invalidBreak', 'Le préavis ne vaut que pour un PNA, une seule fois.');
      }
      const endsAt = state.turn + config.nonAggressionNoticeTurns;
      return {
        ok: true,
        state: {
          ...state,
          diplomacy: { ...diplomacy, pacts: withPacts([...others, { ...pact, endsAt }]) },
          log: [...state.log, { kind: 'noticeGiven', turn, by, other, lastTurn: endsAt }],
        },
      };
    }
    case 'betray': {
      const rules = config.betrayal;
      const penalty = pact.kind === 'alliance' ? rules.alliance : rules.nonAggression;
      const modifiers: ModifierState[] = [
        ...diplomacy.modifiers,
        {
          player: by,
          reason: 'traitor',
          attack: 1 - penalty.penalty,
          defense: 1 - penalty.penalty,
          until: state.turn + penalty.turns,
        },
        {
          player: other,
          reason: 'victim',
          attack: 1,
          defense: 1 + rules.victimDefenseBonus,
          until: state.turn + rules.victimBonusTurns,
        },
      ];
      return {
        ok: true,
        state: {
          ...state,
          diplomacy: {
            ...diplomacy,
            pacts: others,
            proposals: diplomacy.proposals.filter(
              (p) => !samePair({ a: p.from, b: p.to }, by, other),
            ),
            cooldowns: [
              ...diplomacy.cooldowns.filter((c) => !samePair(c, by, other)),
              { a: pact.a, b: pact.b, until: state.turn + rules.repactCooldownTurns },
            ],
            modifiers,
            graces: withoutGraces(diplomacy.graces, pact.a, pact.b),
            betrayals: diplomacy.betrayals.map((count, i) => (i === by ? count + 1 : count)),
          },
          log: [
            ...state.log,
            { kind: 'betrayal', turn, traitor: by, victim: other, pact: pact.kind },
          ],
        },
      };
    }
    case 'abandon': {
      if (!(diplomacy.inactive[other] ?? false)) {
        return reject('invalidBreak', 'On ne quitte ainsi qu’un partenaire inactif.');
      }
      return {
        ok: true,
        state: {
          ...state,
          diplomacy: {
            ...diplomacy,
            pacts: others,
            proposals: diplomacy.proposals.filter(
              (p) => !samePair({ a: p.from, b: p.to }, by, other),
            ),
            graces: withoutGraces(diplomacy.graces, pact.a, pact.b),
          },
          log: [...state.log, { kind: 'pactAbandoned', turn, by, other }],
        },
      };
    }
    default:
      return reject('invalidBreak', 'Sortie de pacte inconnue.');
  }
}

function trade(state: GameState, order: TradeOrder, from: number): OrderResult {
  const to = target(state, order.to, from);
  if (isError(to)) return { ok: false, error: to };
  if (relationOf(state.diplomacy, from, to) !== 'alliance') {
    return reject('notAllied', 'Les échanges se font entre alliés.');
  }
  const valid = (value: number) => Number.isFinite(value) && value >= 0;
  if (!valid(order.money) || !valid(order.troops) || order.money + order.troops <= 0) {
    return reject('invalidTrade', 'Montant invalide.');
  }
  const sender = state.players[from];
  const allowance = state.diplomacy.allowances[from];
  if (!sender || !allowance) return reject('unknownPlayer', 'Joueur inconnu.');
  if (order.money > sender.money + EPSILON) return reject('noMoney', 'Pas assez d’Argent.');
  if (order.troops > sender.reserve + EPSILON) {
    return reject('noTroops', 'Pas assez de troupes en réserve.');
  }
  if (order.money > allowance.money + EPSILON || order.troops > allowance.troops + EPSILON) {
    return reject(
      'tradeLimit',
      'Plafond du tour : 50 % de l’Argent et 30 % de la réserve du début du tour.',
    );
  }
  const { money, troops } = config.transfers;
  const players = state.players.map((player, i) => {
    if (i === from) {
      return {
        ...player,
        money: Math.max(0, player.money - order.money),
        reserve: Math.max(0, player.reserve - order.troops),
      };
    }
    if (i === to) {
      return {
        ...player,
        money: player.money + order.money * (1 - money.fee),
        reserve: player.reserve + order.troops * (1 - troops.fee),
      };
    }
    return player;
  });
  const allowances = state.diplomacy.allowances.map((entry, i) =>
    i === from
      ? {
          money: Math.max(0, entry.money - order.money),
          troops: Math.max(0, entry.troops - order.troops),
        }
      : entry,
  );
  return { ok: true, state: { ...state, players, diplomacy: { ...state.diplomacy, allowances } } };
}

export function applyDiplomacyOrder(
  state: GameState,
  order: DiplomacyOrder,
  playerIndex: number,
): OrderResult {
  switch (order.type) {
    case 'proposePact':
      return propose(state, order, playerIndex);
    case 'answerPact':
      return answer(state, order, playerIndex);
    case 'breakPact':
      return breakPact(state, order, playerIndex);
    case 'trade':
      return trade(state, order, playerIndex);
  }
}

/**
 * Début de la résolution, après les ordres : les PNA dont le préavis est échu tombent (événement
 * public). Renvoie le nouvel état.
 */
export function expireNotices(state: GameState): GameState {
  const ended = state.diplomacy.pacts.filter((p) => p.endsAt >= 0 && state.turn >= p.endsAt);
  if (ended.length === 0) return state;
  return {
    ...state,
    diplomacy: {
      ...state.diplomacy,
      pacts: state.diplomacy.pacts.filter((p) => !ended.includes(p)),
    },
    log: [
      ...state.log,
      ...ended.map((p): PublicEvent => ({
        kind: 'pactEnded',
        turn: playedTurn(state),
        a: p.a,
        b: p.b,
      })),
    ],
  };
}

/** Paires passées de « sans pacte » à un PNA pendant les ordres du tour (cessez-le-feu). */
export function ceasefirePairs(
  before: Pick<DiplomacyState, 'pacts'>,
  after: Pick<DiplomacyState, 'pacts'>,
): [number, number][] {
  return after.pacts
    .filter((p) => p.kind === 'nonAggression' && relationOf(before, p.a, p.b) === 'none')
    .map((p) => [p.a, p.b]);
}

const chebyshev = (map: SimMap, a: number, b: number) =>
  Math.max(
    Math.abs((a % map.width) - (b % map.width)),
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width)),
  );

/** Cellules voisines (8) praticables pour une composition. */
function passableNeighbours(map: SimMap, cell: number, men: World['battalions'][number]['men']) {
  const x = cell % map.width;
  const y = Math.floor(cell / map.width);
  const cells: number[] = [];
  for (let ny = Math.max(0, y - 1); ny <= Math.min(map.height - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(map.width - 1, x + 1); nx++) {
      const next = ny * map.width + nx;
      const terrain = map.terrain[next];
      if (next !== cell && terrain !== undefined && speedOn(men, terrain) !== null)
        cells.push(next);
    }
  }
  return cells;
}

/** Un bataillon quitte le combat et s'arrête (cessez-le-feu, reconduite). */
function standDown(battalion: World['battalions'][number], cell: number): void {
  battalion.cell = cell;
  battalion.path = [];
  battalion.progress = 0;
  battalion.contactTurns = 0;
  battalion.holdTurns = 0;
  battalion.arrivalPosture = null;
  if (battalion.posture === 'charge' || battalion.posture === 'retreat')
    battalion.posture = 'march';
}

/**
 * Cessez-le-feu en plein combat (GDD § Cas limites, DÉFAUT Q70) : quand deux joueurs au contact
 * signent un PNA, chaque bataillon au contact de l'autre camp recule d'une cellule
 * (`combat.ceasefireSeparationCells`), vers la voisine praticable la plus éloignée de l'autre camp
 * (de préférence chez lui), sans tir de poursuite puisque les deux camps ne sont plus ennemis.
 */
export function separateCeasefire(world: World, pairs: readonly (readonly [number, number])[]) {
  const { map } = world;
  const contact = gameConfig.combat.contactDistanceCells;
  for (const [p, q] of pairs) {
    const start = world.battalions.map((battalion) => battalion.cell);
    const moves: [number, number][] = [];
    world.battalions.forEach((battalion, i) => {
      if (battalion.owner !== p && battalion.owner !== q) return;
      const enemy = battalion.owner === p ? q : p;
      const enemyCells = world.battalions
        .map((other, j) => (other.owner === enemy && strength(other.men) > 0 ? start[j] : -1))
        .filter((cell): cell is number => cell !== undefined && cell >= 0);
      const nearest = (cell: number) =>
        Math.min(Infinity, ...enemyCells.map((other) => chebyshev(map, cell, other)));
      const from = start[i] ?? battalion.cell;
      if (nearest(from) > contact) return;
      let steps = gameConfig.combat.ceasefireSeparationCells;
      let cell = from;
      while (steps-- > 0) {
        let best = cell;
        let bestKey = -Infinity;
        for (const next of passableNeighbours(map, cell, battalion.men)) {
          const key = nearest(next) * 2 + (world.owner[next] === battalion.owner + 1 ? 1 : 0);
          if (key > bestKey || (key === bestKey && next < best)) {
            best = next;
            bestKey = key;
          }
        }
        if (nearest(best) <= nearest(cell)) break;
        cell = best;
      }
      moves.push([i, cell]);
    });
    for (const [i, cell] of moves) {
      const battalion = world.battalions[i];
      if (battalion) standDown(battalion, cell);
    }
  }
}

/**
 * Délais de départ échus (GDD § Sortir d'un pacte, DÉFAUT Q70) : un bataillon encore sur le
 * territoire de l'ancien allié (ou du nouveau partenaire de PNA) est reconduit à la cellule
 * praticable la plus proche hors de ce territoire. Renvoie les délais encore en cours.
 */
export function expelGuests(
  world: World,
  graces: readonly GraceState[],
  turn: number,
): GraceState[] {
  const { map } = world;
  const remaining: GraceState[] = [];
  for (const grace of graces) {
    if (turn < grace.until) {
      remaining.push(grace);
      continue;
    }
    // Redevenus alliés ou ennemis entre-temps : plus rien à faire.
    if (world.relation(grace.guest, grace.host) !== 'nonAggression') continue;
    for (const battalion of world.battalions) {
      if (battalion.owner !== grace.guest || world.owner[battalion.cell] !== grace.host + 1) {
        continue;
      }
      const seen = new Uint8Array(map.size);
      seen[battalion.cell] = 1;
      const queue = [battalion.cell];
      let exit = -1;
      for (let head = 0; head < queue.length && exit < 0; head++) {
        for (const next of passableNeighbours(map, queue[head] ?? 0, battalion.men)) {
          if (seen[next] === 1) continue;
          seen[next] = 1;
          if (world.owner[next] !== grace.host + 1) {
            exit = next;
            break;
          }
          queue.push(next);
        }
      }
      if (exit >= 0) standDown(battalion, exit);
    }
  }
  return remaining;
}

/**
 * Un bataillon peut-il entrer dans cette cellule ? Le territoire d'un partenaire de PNA est fermé
 * (GDD § Trois états : pas de passage), sauf pour un bataillon qui s'y trouve déjà et en sort
 * (DÉFAUT Q70). Le territoire allié est ouvert (libre passage), celui d'un ennemi aussi (attaque).
 */
export function mayEnter(world: World, owner: number, from: number, to: number): boolean {
  const host = (world.owner[to] ?? 0) - 1;
  if (host < 0 || host === owner || world.relation(owner, host) !== 'nonAggression') return true;
  return world.owner[from] === host + 1;
}

/**
 * Fin de la résolution : propositions, malus et délais échus disparaissent, les plafonds
 * d'échange repartent de l'Argent et de la réserve de fin de tour, les joueurs éliminés sortent de
 * toute relation.
 */
export function tidyDiplomacy(state: GameState): DiplomacyState {
  const { diplomacy, turn } = state;
  const out = new Set(
    state.players.flatMap((player, i) => (player.eliminatedTurn >= 0 ? [i] : [])),
  );
  const live = (...players: number[]) => players.every((p) => !out.has(p));
  return {
    ...diplomacy,
    pacts: diplomacy.pacts.filter((p) => live(p.a, p.b)),
    proposals: diplomacy.proposals.filter(
      (p) => live(p.from, p.to) && turn - p.turn <= communication.pactProposalValidityTurns,
    ),
    lastProposals: diplomacy.lastProposals.filter(
      (p) => turn - p.turn < communication.pactProposalCooldownTurns,
    ),
    cooldowns: diplomacy.cooldowns.filter((c) => turn < c.until),
    modifiers: diplomacy.modifiers.filter((m) => turn < m.until),
    graces: diplomacy.graces.filter((g) => live(g.guest, g.host)),
    allowances: allowancesFor(state.players),
  };
}

export type { PactKind };
