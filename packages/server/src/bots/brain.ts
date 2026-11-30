/**
 * Bots (jalon M9, GDD § Inactifs et bots). Un bot ne triche pas : il ne lit que la vue que
 * `viewFor` donnerait à un humain à sa place, plus la carte publique, et ne produit que des
 * messages que le client pourrait envoyer. Il est sans mémoire : tout se décide sur la vue du
 * tour, si bien qu'un redémarrage du serveur ne lui fait rien perdre. Pas de hasard non plus :
 * à vue égale, mêmes ordres (tests sur des états fabriqués).
 *
 * - Le **gardien** joue un humain absent : il laisse courir les ordres en cours, défend ses lieux,
 *   ne signe ni ne rompt aucun pacte, n'attaque jamais (aucune poussée, aucun déplacement hors de
 *   son territoire).
 * - Les **bots de jeu** ont une personnalité (diplomatie, choix de la cible) et une difficulté
 *   (qualité militaire seulement, DÉFAUT Q79, Q80).
 */
import {
  BATTALION_TYPES,
  cellCoord,
  cellDistance,
  decodeRuns,
  forEachNeighbor,
  gameConfig,
  type BotProfile,
  type ClientMessage,
  type Composition,
  type GameView,
  type OwnBattalionView,
  type PactKind,
  type PlayerId,
  type SimMap,
} from '@rip/shared';

export type BotRole = 'guardian' | BotProfile;

export type BotOrder = Extract<
  ClientMessage,
  {
    type:
      | 'expand'
      | 'recruit'
      | 'move'
      | 'setPosture'
      | 'merge'
      | 'proposePact'
      | 'answerPact'
      | 'breakPact';
  }
>;

const config = gameConfig.bots;

/** Ce que le bot comprend de sa vue, calculé une fois par tour. */
interface Reading {
  readonly map: SimMap;
  readonly view: GameView;
  readonly me: number;
  /** Numéro du tour qui se joue (1 à 36), comme dans `DiplomacyView`. */
  readonly turn: number;
  readonly owners: Uint8Array;
  /** Distance (en pas) de chaque cellule à son territoire, -1 : inaccessible. */
  readonly reach: Int32Array;
  /** Cellules de contact avec chaque joueur (voisins de son territoire). */
  readonly contact: readonly number[];
  /** Cellules des lieux qu'il tient (QG compris). */
  readonly ownPlaces: readonly number[];
}

/** Ordres du tour pour un bot, à partir de la seule vue du joueur qu'il incarne. */
export function decide(map: SimMap, view: GameView, role: BotRole): BotOrder[] {
  const { own } = view;
  if (!own || view.over || view.spectator) return [];
  const reading = read(map, view, own.index);
  if (role === 'guardian') return guard(reading);
  const target = targetOf(reading, role);
  const orders: BotOrder[] = [...diplomacy(reading, role)];
  orders.push(...expand(reading, target.player));
  const recruit = recruitment(reading, role, config.difficulty[role.difficulty].maxBattalions);
  if (recruit) orders.push(recruit);
  orders.push(...command(reading, role, target.player));
  return orders;
}

// ---------------------------------------------------------------------------------------------
// Lecture de la vue
// ---------------------------------------------------------------------------------------------

function read(map: SimMap, view: GameView, me: number): Reading {
  const owners = decodeRuns(view.ownerRuns, map.size) ?? new Uint8Array(map.size);
  const mine = me + 1;
  const reach = new Int32Array(map.size).fill(-1);
  const queue: number[] = [];
  const contact = view.players.map(() => 0);
  for (let cell = 0; cell < map.size; cell++) {
    if (owners[cell] !== mine) continue;
    reach[cell] = 0;
    queue.push(cell);
    forEachNeighbor(map, cell, (next) => {
      const owner = owners[next] ?? 0;
      if (owner !== 0 && owner !== mine) contact[owner - 1] = (contact[owner - 1] ?? 0) + 1;
    });
  }
  for (let head = 0; head < queue.length; head++) {
    const cell = queue[head] ?? 0;
    const step = (reach[cell] ?? 0) + 1;
    forEachNeighbor(map, cell, (next) => {
      if (reach[next] !== -1 || map.neutralCost[next] === null) return;
      reach[next] = step;
      queue.push(next);
    });
  }
  const ownPlaces = view.places.filter((p) => owners[p.cell] === mine).map((p) => p.cell);
  const hq = view.players[me]?.hqCell ?? -1;
  if (hq >= 0 && owners[hq] === mine && !ownPlaces.includes(hq)) ownPlaces.push(hq);
  return { map, view, me, turn: view.turn + 1, owners, reach, contact, ownPlaces };
}

const alive = (r: Reading, i: number) => i !== r.me && (r.view.players[i]?.eliminatedTurn ?? 0) < 0;
const shareOf = (r: Reading, i: number) => r.view.players[i]?.territoryShare ?? 0;
const relationTo = (r: Reading, i: number) => r.view.players[i]?.relation ?? 'none';
const idOf = (r: Reading, i: number) => r.view.players[i]?.id ?? ('' as PlayerId);
const others = (r: Reading) => r.view.players.map((_, i) => i).filter((i) => alive(r, i));
const neighbours = (r: Reading) => others(r).filter((i) => (r.contact[i] ?? 0) > 0);

/** Le joueur hostile le plus faible, parmi les voisins d'abord. */
function weakestHostile(r: Reading, below = Infinity): number | null {
  const hostile = (list: number[]) =>
    list
      .filter((i) => relationTo(r, i) === 'none' && shareOf(r, i) < below)
      .sort((a, b) => shareOf(r, a) - shareOf(r, b) || a - b)[0] ?? null;
  return hostile(neighbours(r)) ?? hostile(others(r));
}

/** Le meneur : la plus grande part de territoire parmi les autres joueurs en jeu. */
function leaderOf(r: Reading): number | null {
  return others(r).sort((a, b) => shareOf(r, b) - shareOf(r, a) || a - b)[0] ?? null;
}

// ---------------------------------------------------------------------------------------------
// Personnalités : cible et diplomatie
// ---------------------------------------------------------------------------------------------

interface Target {
  /** Joueur à attaquer, `null` : expansion en terrain neutre et défense. */
  readonly player: number | null;
  /** Partenaire à trahir ce tour (opportuniste). */
  readonly betray: number | null;
}

function nearThreshold(r: Reading): boolean {
  return shareOf(r, r.me) >= config.personalities.opportunistBetrayAt * r.view.victory.threshold;
}

/** Le stratège est-il distancé par un meneur (coalition contre lui) ? */
function leaderToFight(r: Reading): number | null {
  const leader = leaderOf(r);
  if (leader === null) return null;
  const lead = shareOf(r, leader) >= config.personalities.strategistLeaderLead * shareOf(r, r.me);
  return lead && shareOf(r, leader) > 0 ? leader : null;
}

function targetOf(r: Reading, profile: BotProfile): Target {
  switch (profile.personality) {
    case 'pacifist':
      return { player: null, betray: null };
    case 'warmonger':
      return { player: weakestHostile(r), betray: null };
    case 'opportunist': {
      if (nearThreshold(r)) {
        // Le partenaire au plus long front commun : c'est là que la trahison rapporte.
        const partner = neighbours(r)
          .filter((i) => relationTo(r, i) !== 'none')
          .sort((a, b) => (r.contact[b] ?? 0) - (r.contact[a] ?? 0) || a - b)[0];
        if (partner !== undefined) return { player: partner, betray: partner };
      }
      return { player: weakestHostile(r, shareOf(r, r.me)), betray: null };
    }
    case 'strategist': {
      const leader = leaderToFight(r);
      if (leader !== null) {
        return { player: relationTo(r, leader) === 'none' ? leader : null, betray: null };
      }
      return { player: weakestHostile(r, shareOf(r, r.me)), betray: null };
    }
  }
}

/** Accepte-t-il une proposition de pacte ? */
function accepts(r: Reading, profile: BotProfile, from: number): boolean {
  switch (profile.personality) {
    case 'pacifist':
    case 'opportunist':
      return true;
    case 'warmonger':
      return false;
    case 'strategist': {
      const leader = leaderToFight(r);
      return leader !== from;
    }
  }
}

function canPropose(r: Reading, to: number, kind: PactKind): boolean {
  const relation = relationTo(r, to);
  if (relation === 'alliance' || relation === kind) return false;
  const { diplomacy } = r.view;
  const pending = diplomacy.proposals.some(
    (p) => (p.from === r.me && p.to === to) || (p.from === to && p.to === r.me),
  );
  const wait = diplomacy.nextProposalTurns.find((n) => n.player === to);
  const cooldown = diplomacy.cooldowns.find((c) => c.player === to);
  return !pending && (wait?.turn ?? 0) <= r.turn && (cooldown?.turn ?? 0) <= r.turn && alive(r, to);
}

/** Propositions voulues par la personnalité : (cible, pacte), par ordre de préférence. */
function wishes(r: Reading, profile: BotProfile): [number, PactKind][] {
  switch (profile.personality) {
    case 'warmonger':
      return [];
    case 'pacifist':
      return neighbours(r).flatMap((i): [number, PactKind][] => {
        if (relationTo(r, i) === 'none') return [[i, 'nonAggression']];
        const pact = r.view.diplomacy.pacts.find(
          (p) => (p.a === r.me && p.b === i) || (p.a === i && p.b === r.me),
        );
        const old =
          pact && r.turn - pact.sinceTurn >= config.personalities.pacifistAllianceAfterTurns;
        return relationTo(r, i) === 'nonAggression' && old ? [[i, 'alliance']] : [];
      });
    case 'opportunist':
      // Se couvre auprès des voisins plus forts que lui.
      return neighbours(r)
        .filter((i) => shareOf(r, i) >= shareOf(r, r.me) && relationTo(r, i) === 'none')
        .map((i): [number, PactKind] => [i, 'nonAggression']);
    case 'strategist': {
      const leader = leaderToFight(r);
      if (leader === null) {
        return neighbours(r)
          .filter((i) => relationTo(r, i) === 'none')
          .map((i): [number, PactKind] => [i, 'nonAggression']);
      }
      // Coalition : une alliance avec chacun des autres, contre le meneur.
      return others(r)
        .filter((i) => i !== leader)
        .map((i): [number, PactKind] => [i, 'alliance']);
    }
  }
}

function diplomacy(r: Reading, profile: BotProfile): BotOrder[] {
  const orders: BotOrder[] = [];
  for (const proposal of r.view.diplomacy.proposals) {
    if (proposal.to !== r.me) continue;
    orders.push({
      type: 'answerPact',
      from: idOf(r, proposal.from),
      accept: accepts(r, profile, proposal.from),
    });
  }
  const answered = new Set(
    r.view.diplomacy.proposals.filter((p) => p.to === r.me).map((p) => p.from),
  );
  let proposals = 0;
  for (const [to, kind] of wishes(r, profile)) {
    if (proposals >= config.personalities.maxProposalsPerTurn) break;
    if (answered.has(to) || !canPropose(r, to, kind)) continue;
    orders.push({ type: 'proposePact', to: idOf(r, to), pact: kind });
    proposals++;
  }
  const brk = breakOrder(r, profile);
  if (brk) orders.push(brk);
  return orders;
}

function breakOrder(r: Reading, profile: BotProfile): BotOrder | null {
  if (profile.personality === 'opportunist') {
    const { betray } = targetOf(r, profile);
    return betray === null ? null : { type: 'breakPact', with: idOf(r, betray), mode: 'betray' };
  }
  if (profile.personality === 'strategist') {
    // Il sort loyalement d'un pacte avec le meneur, jamais par trahison.
    const leader = leaderToFight(r);
    if (leader === null) return null;
    const relation = relationTo(r, leader);
    if (relation === 'alliance')
      return { type: 'breakPact', with: idOf(r, leader), mode: 'downgrade' };
    const pact = r.view.diplomacy.pacts.find(
      (p) => (p.a === r.me && p.b === leader) || (p.a === leader && p.b === r.me),
    );
    if (relation === 'nonAggression' && pact && pact.lastTurn < 0) {
      return { type: 'breakPact', with: idOf(r, leader), mode: 'notice' };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Économie : expansion et recrutement
// ---------------------------------------------------------------------------------------------

/** Poussées du tour : autant que de créneaux libres, chacune vers une cellule distincte. */
function expand(r: Reading, target: number | null): BotOrder[] {
  const own = r.view.own;
  const self = r.view.players[r.me];
  if (!own || !self) return [];
  const { expansion } = config;
  const orders: BotOrder[] = [];
  const pushed = self.pushes.map((p) => p.targetCell);
  let reserve = own.reserve;
  for (let slot = self.pushes.length; slot < own.limits.maxPushes; slot++) {
    if (reserve < expansion.minReserve) break;
    const cell = (target !== null ? enemyCell(r, target, pushed) : null) ?? neutralCell(r, pushed);
    if (cell === null) break;
    const share =
      reserve >= expansion.richReserveShare * own.reserveCap
        ? expansion.richShare
        : expansion.share;
    orders.push({ type: 'expand', target: cellCoord(r.map, cell), share });
    pushed.push(cell);
    reserve -= reserve * share;
  }
  return orders;
}

/** Une cible trop proche d'une poussée en cours ferait double emploi. */
function nearPush(r: Reading, cell: number, pushed: readonly number[]): boolean {
  const { x, y } = cellCoord(r.map, cell);
  return pushed.some((other) => {
    const o = cellCoord(r.map, other);
    return Math.max(Math.abs(o.x - x), Math.abs(o.y - y)) < config.expansion.pushSpacing;
  });
}

/** Cellule de l'ennemi la plus proche de son territoire, ses lieux en premier. */
function enemyCell(r: Reading, enemy: number, pushed: readonly number[]): number | null {
  let best: number | null = null;
  let bestScore = Infinity;
  const places = new Set(r.view.places.map((p) => p.cell));
  for (let cell = 0; cell < r.map.size; cell++) {
    if (r.owners[cell] !== enemy + 1 || pushed.includes(cell)) continue;
    const reach = r.reach[cell] ?? -1;
    if (reach < 1) continue;
    const score = reach - (places.has(cell) ? 4 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

/** Lieu neutre le plus proche, sinon une cellule neutre à quelques pas, au terrain le moins cher. */
function neutralCell(r: Reading, pushed: readonly number[]): number | null {
  const { placeRadius, openGround } = config.expansion;
  let place: number | null = null;
  for (const p of r.view.places) {
    const reach = r.reach[p.cell] ?? -1;
    if (r.owners[p.cell] !== 0 || nearPush(r, p.cell, pushed) || reach < 1 || reach > placeRadius)
      continue;
    if (place === null || reach < (r.reach[place] ?? 0)) place = p.cell;
  }
  if (place !== null) return place;
  let best: number | null = null;
  let bestScore = Infinity;
  for (let cell = 0; cell < r.map.size; cell++) {
    const reach = r.reach[cell] ?? -1;
    if (reach < 1 || r.owners[cell] !== 0 || nearPush(r, cell, pushed)) continue;
    const score = Math.abs(reach - openGround) * 4 + (r.map.neutralCost[cell] ?? 9);
    if (score < bestScore) {
      bestScore = score;
      best = cell;
    }
  }
  return best;
}

function recruitment(r: Reading, role: BotRole, maxBattalions: number): BotOrder | null {
  const own = r.view.own;
  if (!own || r.view.battalions.length >= maxBattalions) return null;
  const { reserveShare, minMen } = config.recruitment;
  const types = gameConfig.battalions.types;
  const parts =
    role === 'guardian'
      ? config.difficulty.easy.composition
      : config.difficulty[role.difficulty].composition;
  // Types verrouillés (atelier) : leur part revient à l'infanterie.
  const shares: number[] = BATTALION_TYPES.map((t) =>
    own.limits.lockedTypes.includes(t) ? 0 : parts[t],
  );
  const infantry = BATTALION_TYPES.indexOf('infantry');
  shares[infantry] = (shares[infantry] ?? 0) + 1 - shares.reduce((a, b) => a + b, 0);
  const moneyPerMan = BATTALION_TYPES.reduce(
    (sum, t, i) => sum + (shares[i] ?? 0) * types[t].moneyCost,
    0,
  );
  const men = Math.floor(
    Math.min(own.limits.maxStrength, own.reserve * reserveShare, own.money / moneyPerMan),
  );
  if (men < minMen) return null;
  const counts = BATTALION_TYPES.map((_, i) => Math.floor(men * (shares[i] ?? 0)));
  counts[infantry] = (counts[infantry] ?? 0) + men - counts.reduce((a, b) => a + b, 0);
  const composition = Object.fromEntries(
    BATTALION_TYPES.map((t, i) => [t, counts[i] ?? 0]),
  ) as unknown as Composition;
  return { type: 'recruit', men: composition };
}

// ---------------------------------------------------------------------------------------------
// Bataillons
// ---------------------------------------------------------------------------------------------

const menOf = (b: OwnBattalionView) => BATTALION_TYPES.reduce((sum, t) => sum + b.men[t], 0);
const idle = (b: OwnBattalionView) => b.path.length === 0 && !b.routed;

/** Dernière cellule connue des bataillons ennemis vus (hostiles seulement). */
function threats(r: Reading): number[] {
  return r.view.seen
    .filter((s) => relationTo(r, s.owner) === 'none' && !s.routed)
    .map((s) => [...s.track].reverse().find((c) => c >= 0) ?? -1)
    .filter((c) => c >= 0);
}

/** Lieu à soi le plus menacé (ennemi vu le plus près), `null` sans menace à portée. */
function threatenedPlace(r: Reading): number | null {
  const seen = threats(r);
  let best: number | null = null;
  let bestDistance = config.guardian.threatRadius + 1;
  for (const place of r.ownPlaces) {
    for (const enemy of seen) {
      const d = cellDistance(r.map, place, enemy);
      if (d < bestDistance) {
        bestDistance = d;
        best = place;
      }
    }
  }
  return best;
}

/** Défense : les bataillons libres vont tenir le lieu menacé, ou tiennent sur place. */
function defend(r: Reading, battalions: readonly OwnBattalionView[]): BotOrder[] {
  const place = threatenedPlace(r);
  const mine = r.me + 1;
  return battalions.filter(idle).flatMap((b): BotOrder[] => {
    // Un bataillon au contact reste où il se bat.
    if (place !== null && b.cell !== place && r.owners[place] === mine && b.contactTurns === 0) {
      return [
        {
          type: 'move',
          battalion: b.id,
          destination: cellCoord(r.map, place),
          waypoints: [],
          arrivalPosture: 'hold',
        },
      ];
    }
    return b.posture === 'hold' ? [] : [{ type: 'setPosture', battalion: b.id, posture: 'hold' }];
  });
}

/** Le gardien : défense seulement ; il recrute de quoi tenir si l'ennemi approche. */
function guard(r: Reading): BotOrder[] {
  const orders = defend(r, r.view.battalions);
  if (threatenedPlace(r) !== null) {
    const recruit = recruitment(r, 'guardian', config.guardian.maxBattalions);
    if (recruit) orders.push(recruit);
  }
  return orders;
}

/** Objectif d'attaque : le lieu de l'ennemi le plus proche du bataillon, son QG compris. */
function objective(
  r: Reading,
  enemy: number,
  from: number,
  avoid: ReadonlySet<number>,
): number | null {
  const cells = r.view.places.map((p) => p.cell).filter((c) => r.owners[c] === enemy + 1);
  const hq = r.view.players[enemy]?.hqCell ?? -1;
  if (hq >= 0 && r.owners[hq] === enemy + 1) cells.push(hq);
  const ranked = cells
    .filter((c) => !avoid.has(c))
    .sort((a, b) => cellDistance(r.map, from, a) - cellDistance(r.map, from, b) || a - b);
  return ranked[0] ?? null;
}

function command(r: Reading, profile: BotProfile, target: number | null): BotOrder[] {
  const level = config.difficulty[profile.difficulty];
  const orders: BotOrder[] = [];
  let battalions = r.view.battalions;
  if (level.merge) {
    // Regroupe deux bataillons libres d'une même cellule (le plus petit dans le plus grand).
    const free = battalions.filter((b) => idle(b) && b.contactTurns === 0);
    for (const b of free) {
      const other = free.find((o) => o !== b && o.cell === b.cell && menOf(o) >= menOf(b));
      if (other && menOf(b) + menOf(other) <= (r.view.own?.limits.maxStrength ?? 0)) {
        orders.push({ type: 'merge', battalion: b.id, into: other.id });
        battalions = battalions.filter((x) => x !== b && x !== other);
        break;
      }
    }
  }
  if (target === null) return [...orders, ...defend(r, battalions)];
  // Positions retranchées vues : un bon général ne les charge pas.
  const entrenched = new Set(
    level.avoidEntrenched
      ? r.view.seen
          .filter((s) => s.entrenched)
          .map((s) => [...s.track].reverse().find((c) => c >= 0) ?? -1)
      : [],
  );
  const home = r.view.players[r.me]?.hqCell ?? -1;
  const reserve: OwnBattalionView[] = [];
  for (const b of battalions) {
    if (b.routed) continue;
    const ratio = level.maxAttackRatio;
    if (ratio !== null && b.estimate && b.estimate.low > ratio && home >= 0 && b.cell !== home) {
      // Trop fort pour lui : il rentre au QG.
      orders.push({
        type: 'move',
        battalion: b.id,
        destination: cellCoord(r.map, home),
        waypoints: [],
        arrivalPosture: 'hold',
      });
      continue;
    }
    if (!idle(b) || menOf(b) < level.minAttackMen) {
      reserve.push(b);
      continue;
    }
    const goal = objective(r, target, b.cell, entrenched);
    if (goal === null) {
      reserve.push(b);
      continue;
    }
    orders.push({
      type: 'move',
      battalion: b.id,
      destination: cellCoord(r.map, goal),
      waypoints: [],
      arrivalPosture: level.arrivalPosture,
      ...(level.withdraw ? { withdraw: level.withdraw } : {}),
    });
  }
  return [...orders, ...defend(r, reserve)];
}
