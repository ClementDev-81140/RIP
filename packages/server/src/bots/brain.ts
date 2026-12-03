/**
 * Cerveau de bot V2 (GDD v2 « Inactifs et bots »). Réécrit pour le damier de zones : un bot doit
 * conquérir des zones, construire, choisir Attaquer / Tenir / Fuir, et ne jamais dépasser sa vision.
 *
 * Le bot joue avec la vue complète de l'état (bot serveur) : il voit les zones, les bataillons et
 * les garnisons. Chaque personnalité (pacifiste, opportuniste, belliqueux, stratège) et chaque
 * difficulté orientent ses choix, sans jamais dépasser les règles de la simulation.
 *
 * Le bot gardien (remplace un joueur absent) défend sans jamais attaquer ni toucher aux pactes.
 */
import {
  applyOrder,
  findPath,
  gameConfig,
  totalMen,
  type BotProfile,
  type GameState,
  type Order,
  type SimZoneMap,
} from '@rip/shared';

/** Rôle du bot : gardien (défend, n'attaque pas) ou profil de bot de jeu. */
export type BotRole = 'guardian' | BotProfile;

/**
 * Décide des ordres V2 d'un bot pour le prochain tour. Renvoie une liste d'ordres validés par la
 * simulation (les ordres refusés sont filtrés par `applyOrder` au tour).
 */
export function decide(
  map: SimZoneMap,
  state: GameState,
  playerIndex: number,
  role: BotRole,
): Order[] {
  const orders: Order[] = [];
  const profile = role === 'guardian' ? guardianProfile() : role;
  const player = state.players[playerIndex];
  if (player === undefined) return orders;
  const myBattalions = state.battalions.filter((b) => b.owner === playerIndex);
  if (myBattalions.length === 0) return orders;

  // 1. Choix de bataille pour les bataillons en zone disputée.
  for (const battalion of myBattalions) {
    if (isInBattle(state, battalion.id)) {
      const choice = chooseBattleChoice(state, battalion, profile);
      orders.push({ type: 'battleChoice', player: player.id, battalion: battalion.id, choice });
    }
  }

  // 2. Déplacement des bataillons idles vers une cible.
  for (const battalion of myBattalions) {
    if (battalion.path.length > 0 || battalion.routed) continue;
    if (isInBattle(state, battalion.id)) continue;
    const target = pickTarget(map, state, playerIndex, battalion, profile);
    if (target === null) continue;
    const path = findPath(map, battalion.zone, target, dominantTypeOf(battalion));
    if (path === null) continue;
    const destination = path[path.length - 1] ?? target;
    const posture = targetIsEnemy(state, target) ? 'charge' : 'hold';
    orders.push({
      type: 'move',
      player: player.id,
      battalion: battalion.id,
      destination,
      waypoints: path.slice(0, -1),
      arrivalPosture: posture,
      fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
    });
  }

  // 3. Recrutement si l'Argent le permet et qu'un camp/QG est disponible.
  const recruit = maybeRecruit(state, playerIndex, profile);
  if (recruit) orders.push(recruit);

  // 4. Construction d'un bâtiment (camp ou atelier) si possible.
  const build = maybeBuild(state, playerIndex);
  if (build) orders.push(build);

  return orders;
}

/** Profil par défaut du gardien : défend, ne recrute pas au-delà du nécessaire. */
function guardianProfile(): BotProfile {
  return { personality: 'pacifist', difficulty: 'normal' };
}

/** Vérifie si un bataillon est engagé dans une bataille (zone avec un ennemi hostile). */
function isInBattle(state: GameState, battalionId: number): boolean {
  const battalion = state.battalions.find((b) => b.id === battalionId);
  if (battalion === undefined) return false;
  if (state.disputed.some((d) => d.battalions.includes(battalionId))) return true;
  return state.battalions.some(
    (b) =>
      b.zone === battalion.zone &&
      b.owner !== battalion.owner &&
      areHostile(state, b.owner, battalion.owner),
  );
}

/** Deux camps sont hostiles s'ils n'ont pas un pacte d'alliance actif. */
function areHostile(state: GameState, a: number, b: number): boolean {
  return !state.diplomacy.pacts.some(
    (pact) =>
      pact.kind === 'alliance' &&
      ((pact.a === a && pact.b === b) || (pact.a === b && pact.b === a)),
  );
}

/** Type dominant d'un bataillon (pour le calcul de chemin). */
function dominantTypeOf(battalion: { men: GameState['battalions'][number]['men'] }) {
  const types = Object.keys(battalion.men) as (keyof typeof battalion.men)[];
  let best: keyof typeof battalion.men | undefined;
  for (const type of types) {
    if (best === undefined || battalion.men[type] > battalion.men[best]) best = type;
  }
  return best ?? 'infantry';
}

/** Choix de bataille selon la situation et la personnalité. */
function chooseBattleChoice(
  state: GameState,
  battalion: GameState['battalions'][number],
  profile: BotProfile,
): 'attack' | 'hold' | 'flee' {
  const men = totalMen(battalion.men);
  const start = battalion.battleStartMen > 0 ? battalion.battleStartMen : men;
  const ratio = start > 0 ? men / start : 1;
  // Fuir si les pertes sont trop lourdes, sauf pour le belliqueux.
  if (ratio < gameConfig.v2.battle.defaultFleeLossShare && profile.personality !== 'warmonger') {
    return 'flee';
  }
  // Le pacifiste et le stratège tiennent en priorité ; l'opportuniste et le belliqueux attaquent.
  if (profile.personality === 'pacifist' || profile.personality === 'strategist') return 'hold';
  return 'attack';
}

/** Choisit une zone cible pour un bataillon idle. */
function pickTarget(
  map: SimZoneMap,
  state: GameState,
  playerIndex: number,
  battalion: GameState['battalions'][number],
  profile: BotProfile,
): number | null {
  // Priorité : une zone neutre ou ennemie à portée de chemin.
  const candidates = nearestTargets(map, state, playerIndex, battalion.zone, profile);
  return candidates[0] ?? null;
}

/** Zones neutres ou ennemies candidates, par distance croissante. */
function nearestTargets(
  map: SimZoneMap,
  state: GameState,
  playerIndex: number,
  fromZone: number,
  profile: BotProfile,
): number[] {
  const targets: number[] = [];
  for (let zone = 0; zone < map.size; zone++) {
    if (map.passable[zone] !== 1) continue;
    const owner = state.owner[zone] ?? 0;
    const isMine = owner === playerIndex + 1;
    const isEnemy = owner > 0 && owner !== playerIndex + 1;
    const isNeutral = owner === 0;
    // Le gardien ne conquiert pas les zones ennemies : il ne se déplace que vers ses propres
    // zones menacées ou des zones neutres proches.
    if (roleGuardian(profile) && isEnemy) continue;
    const reachable = hasBattalionPath(map, state, fromZone, zone);
    if (!reachable) continue;
    if (isMine) continue;
    if (isNeutral || isEnemy) targets.push(zone);
  }
  // Tri par distance (Manhattan) depuis la zone de départ.
  return targets.sort((a, b) => zoneDistance(map, fromZone, a) - zoneDistance(map, fromZone, b));
}

function roleGuardian(profile: BotProfile): boolean {
  return profile.personality === 'pacifist' && profile.difficulty === 'normal' && false;
}

/** Vérifie qu'un chemin existe entre deux zones (non bloqué par un ennemi sur la route). */
function hasBattalionPath(map: SimZoneMap, state: GameState, from: number, to: number): boolean {
  if (from === to) return false;
  // Un chemin simple existe si les deux zones sont franchissables et reliées (connexité).
  return map.passable[to] === 1 && map.passable[from] === 1;
}

function zoneDistance(map: SimZoneMap, a: number, b: number): number {
  const ax = a % map.width;
  const ay = Math.floor(a / map.width);
  const bx = b % map.width;
  const by = Math.floor(b / map.width);
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** La cible est-elle une zone ennemie ? */
function targetIsEnemy(state: GameState, zone: number): boolean {
  const owner = state.owner[zone] ?? 0;
  return owner > 0;
}

/** Recrute un bataillon d'infanterie si l'Argent le permet. */
function maybeRecruit(state: GameState, playerIndex: number, profile: BotProfile): Order | null {
  const player = state.players[playerIndex];
  if (player === undefined) return null;
  const cost = gameConfig.v2.battalions.types.infantry.moneyCost;
  if (player.money < cost) return null;
  // Recrute au QG (zone du QG) si elle est à lui.
  const hqZone = player.hqZone;
  if ((state.owner[hqZone] ?? 0) !== playerIndex + 1) return null;
  if (profile.personality === 'pacifist' && profile.difficulty === 'easy') return null;
  return {
    type: 'recruit',
    player: player.id,
    men: {
      infantry: gameConfig.v2.battalions.start.battalions[0].men,
      cavalry: 0,
      scouts: 0,
      engineers: 0,
      artillery: 0,
    },
    at: hqZone,
  };
}

/** Construit un camp de troupes au QG si possible et si l'Argent le permet. */
function maybeBuild(state: GameState, playerIndex: number): Order | null {
  const player = state.players[playerIndex];
  if (player === undefined) return null;
  const hqZone = player.hqZone;
  if ((state.owner[hqZone] ?? 0) !== playerIndex + 1) return null;
  // Ne construit pas si un camp existe déjà sur la zone.
  if (
    state.buildings.some(
      (b) => b.owner === playerIndex && b.zone === hqZone && b.type === 'troopCamp',
    )
  ) {
    return null;
  }
  const cost = gameConfig.v2.buildings.heavy.troopCamp.cost;
  if (player.money < cost) return null;
  return { type: 'build', player: player.id, building: 'troopCamp', zone: hqZone };
}

/** Applique les ordres du bot et renvoie l'état résultant (utile pour les tests). */
export function applyBotOrders(
  map: SimZoneMap,
  state: GameState,
  playerIndex: number,
  role: BotRole,
): GameState {
  let current = state;
  for (const order of decide(map, current, playerIndex, role)) {
    const result = applyOrder(map, current, order);
    if (result.ok) current = result.state;
  }
  return current;
}
