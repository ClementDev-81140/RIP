/**
 * Bataillons et brouillard à l'écran (jalon M5) : ce que la vue envoyée par le serveur donne à
 * dessiner à un instant du tour. Aucune règle ici : positions et visibilité des ennemis viennent
 * de `viewFor` ; le brouillard affiché est la vision du joueur, calculée par les fonctions de
 * `@rip/shared` à partir de ses propres troupes.
 *
 * Lecture du tour : le serveur envoie le trajet du dernier tour résolu, micro-tick par micro-tick.
 * Le client le rejoue pendant le tour en cours, si bien que chaque bataillon atteint sa position
 * de fin de tour au moment où le tour suivant se résout.
 */
import {
  BATTALION_TYPES,
  gameConfig,
  visionRange,
  type BattalionType,
  type GameView,
  type PendingOrderView,
  type Viewer,
} from '@rip/shared';
import type { Point } from '../scene/polylines.ts';
import { pendingLosses, type LossReplay } from './combatView.ts';

const TICKS = gameConfig.clock.microTicksPerTurn;

/** Centre d'une cellule (index), en cellules. */
export const cellCenter = (cell: number, width: number): Point => ({
  x: (cell % width) + 0.5,
  y: Math.floor(cell / width) + 0.5,
});

/** Micro-tick (fractionnaire, 0 à 60) atteint à l'instant `now` d'un tour commencé à `start`. */
export function playbackTick(now: number, start: number, length: number): number {
  if (length <= 0) return TICKS;
  return Math.min(TICKS, Math.max(0, ((now - start) / length) * TICKS));
}

/**
 * Position sur un trajet au micro-tick `tick`, interpolée entre deux micro-ticks ; `null` si la
 * position n'est pas connue à cet instant (ennemi hors de vue : -1).
 */
export function trackPosition(track: readonly number[], tick: number, width: number): Point | null {
  if (track.length === 0) return null;
  const last = track.length - 1;
  const at = Math.min(last, Math.max(0, tick * (last / TICKS || 0)));
  const i = Math.floor(at);
  const a = track[i] ?? -1;
  if (a < 0) return null;
  const b = track[Math.min(last, i + 1)] ?? -1;
  const pa = cellCenter(a, width);
  if (b < 0 || b === a) return pa;
  const pb = cellCenter(b, width);
  const f = at - i;
  return { x: pa.x + (pb.x - pa.x) * f, y: pa.y + (pb.y - pa.y) * f };
}

/** Dernière cellule vue d'un trajet jusqu'au micro-tick `tick` inclus, ou `null`. */
export function lastSeenCell(track: readonly number[], tick: number): number | null {
  const last = track.length - 1;
  const upTo = Math.min(last, Math.floor(tick * (last / TICKS || 0)));
  for (let i = upTo; i >= 0; i--) {
    const cell = track[i] ?? -1;
    if (cell >= 0) return cell;
  }
  return null;
}

export interface BlockGroup {
  readonly type: BattalionType;
  readonly count: number;
}

/** Bloc de points d'un bataillon : un point par homme, sous-blocs par type (GDD § Bataillons). */
export interface BattalionBlock {
  /** Clé stable : `o12` pour un des siens, `e7` pour un ennemi, `g7` pour un fantôme. */
  readonly key: string;
  readonly id: number;
  /** Couleur de 1 à 8. */
  readonly player: number;
  readonly center: Point;
  readonly groups: readonly BlockGroup[];
  readonly own: boolean;
  readonly selected: boolean;
  /** Dernière position connue d'un ennemi qui n'est plus vu. */
  readonly ghost: boolean;
  /** En déroute (les siens, ou un ennemi vu). */
  readonly routed?: boolean | undefined;
  /** Retranché : tient depuis 2 tours ou en forêt (ennemi vu), ou tient depuis 2 tours (siens). */
  readonly entrenched?: boolean | undefined;
  /** Bataillon anéanti pendant le tour : ses derniers hommes tombent pendant la lecture. */
  readonly fading?: boolean | undefined;
}

/** Fantôme d'un ennemi : dernière position connue, gardée par le client (choix du client, Q55). */
export interface Ghost {
  readonly id: number;
  readonly owner: number;
  readonly cell: number;
  readonly approxStrength: number;
  readonly dominantType: BattalionType;
  readonly turn: number;
}

const ownGroups = (men: Readonly<Record<BattalionType, number>>): BlockGroup[] =>
  BATTALION_TYPES.filter((type) => men[type] > 0).map((type) => ({ type, count: men[type] }));

/**
 * Met à jour les fantômes avec une nouvelle vue : chaque ennemi vu laisse sa dernière position
 * connue ; les fantômes plus vieux que `maxAgeTurns` disparaissent.
 */
export function updateGhosts(
  ghosts: ReadonlyMap<number, Ghost>,
  view: GameView,
  maxAgeTurns: number,
): Map<number, Ghost> {
  const next = new Map<number, Ghost>();
  for (const [id, ghost] of ghosts) {
    if (view.turn - ghost.turn <= maxAgeTurns) next.set(id, ghost);
  }
  for (const seen of view.seen) {
    const cell = lastSeenCell(seen.track, TICKS);
    if (cell === null) continue;
    next.set(seen.id, {
      id: seen.id,
      owner: seen.owner,
      cell,
      approxStrength: seen.approxStrength,
      dominantType: seen.dominantType,
      turn: view.turn,
    });
  }
  return next;
}

/** Ajoute à un bloc les hommes qui tombent encore pendant la lecture (type dominant). */
function withFalling(groups: BlockGroup[], replay: LossReplay | undefined, tick: number) {
  const falling = replay ? pendingLosses(replay.lost, tick) : 0;
  if (falling <= 0 || !replay) return groups;
  const index = groups.findIndex((group) => group.type === replay.type);
  if (index < 0) return [...groups, { type: replay.type, count: falling }];
  return groups.map((group, i) =>
    i === index ? { ...group, count: group.count + falling } : group,
  );
}

/**
 * Blocs à dessiner au micro-tick `tick` : les siens, les ennemis vus, puis les fantômes.
 * `losses` (jalon M6) : pertes du tour rejoué, que les points perdent au fil de la lecture.
 */
export function battalionBlocks(
  view: GameView,
  colors: readonly number[],
  tick: number,
  width: number,
  selected: number | null,
  ghosts: ReadonlyMap<number, Ghost>,
  losses: ReadonlyMap<string, LossReplay> = new Map(),
): BattalionBlock[] {
  const blocks: BattalionBlock[] = [];
  const ownColor = view.own ? (colors[view.own.index] ?? 1) : 1;
  const entrenchedAfter = gameConfig.combat.failedCharge.entrenchedAfterHoldTurns;
  for (const battalion of view.battalions) {
    const center = trackPosition(battalion.track, tick, width) ?? cellCenter(battalion.cell, width);
    const key = `o${String(battalion.id)}`;
    blocks.push({
      key,
      id: battalion.id,
      player: ownColor,
      center,
      groups: withFalling(ownGroups(battalion.men), losses.get(key), tick),
      own: true,
      selected: battalion.id === selected,
      ghost: false,
      routed: battalion.routed,
      entrenched: battalion.posture === 'hold' && battalion.holdingTurns >= entrenchedAfter,
    });
  }
  // Anéantis pendant le tour : leurs derniers hommes tombent sur place pendant la lecture.
  for (const [key, replay] of losses) {
    if (!replay.destroyed || tick >= TICKS) continue;
    blocks.push({
      key: `d${key}`,
      id: -1,
      player: colors[replay.owner] ?? 1,
      center: cellCenter(replay.cell, width),
      groups: withFalling([], replay, tick),
      own: false,
      selected: false,
      ghost: false,
      fading: true,
    });
  }
  // Alliés (jalon M8) : vus en entier à chaque micro-tick, dans leur couleur, non sélectionnables.
  for (const ally of view.allies) {
    const key = `a${String(ally.id)}`;
    blocks.push({
      key,
      id: ally.id,
      player: colors[ally.owner] ?? 1,
      center: trackPosition(ally.track, tick, width) ?? cellCenter(ally.cell, width),
      groups: withFalling(ownGroups(ally.men), losses.get(key), tick),
      own: false,
      selected: false,
      ghost: false,
      routed: ally.routed,
    });
  }
  const shown = new Set<number>();
  for (const seen of view.seen) {
    const player = colors[seen.owner] ?? 1;
    const groups = withFalling(
      [{ type: seen.dominantType, count: seen.approxStrength }],
      losses.get(`e${String(seen.id)}`),
      tick,
    );
    const center = trackPosition(seen.track, tick, width);
    if (center) {
      shown.add(seen.id);
      blocks.push({
        key: `e${String(seen.id)}`,
        id: seen.id,
        player,
        center,
        groups,
        own: false,
        selected: false,
        ghost: false,
        routed: seen.routed,
        entrenched: seen.entrenched,
      });
      continue;
    }
    // Pas encore vu à cet instant du tour : dernière position vue plus tôt dans le tour.
    const cell = lastSeenCell(seen.track, tick);
    if (cell !== null) {
      shown.add(seen.id);
      blocks.push({
        key: `g${String(seen.id)}`,
        id: seen.id,
        player,
        center: cellCenter(cell, width),
        groups,
        own: false,
        selected: false,
        ghost: true,
      });
    }
  }
  for (const ghost of ghosts.values()) {
    if (shown.has(ghost.id) || ghost.turn >= view.turn) continue;
    blocks.push({
      key: `g${String(ghost.id)}`,
      id: ghost.id,
      player: colors[ghost.owner] ?? 1,
      center: cellCenter(ghost.cell, width),
      groups: [{ type: ghost.dominantType, count: ghost.approxStrength }],
      own: false,
      selected: false,
      ghost: true,
    });
  }
  return blocks;
}

/** Itinéraire d'un de ses bataillons à dessiner : pointillé, points de passage, flèche. */
export interface RouteLine {
  readonly id: number;
  /** Du bataillon (position affichée) à la destination, en cellules. */
  readonly points: readonly Point[];
  readonly waypoints: readonly Point[];
  /** Ordre accepté, pas encore appliqué. */
  readonly pending: boolean;
}

/** Retire les doublons consécutifs d'une liste de cellules. */
const dedupe = (cells: readonly number[]): number[] =>
  cells.filter((cell, i) => i === 0 || cell !== cells[i - 1]);

/**
 * Itinéraires de ses bataillons au micro-tick `tick` : la fin du trajet du tour en cours de
 * lecture, puis l'itinéraire restant (ou celui d'un ordre en attente, qui part de la position de
 * fin de tour). `waypoints` : points de passage d'un ordre en préparation pour `selected`.
 */
export function battalionRoutes(
  view: GameView,
  pending: readonly PendingOrderView[],
  tick: number,
  width: number,
  draft: { readonly battalion: number; readonly waypoints: readonly Point[] } | null,
): RouteLine[] {
  const pendingMoves = new Map<number, readonly number[]>();
  for (const order of pending) {
    if (order.type === 'move') pendingMoves.set(order.battalion, order.path);
  }
  const routes: RouteLine[] = [];
  for (const battalion of view.battalions) {
    const start = trackPosition(battalion.track, tick, width) ?? cellCenter(battalion.cell, width);
    const last = battalion.track.length - 1;
    const from = Math.min(last, Math.floor(tick * (last / TICKS || 0)) + 1);
    const rest = battalion.track.slice(from);
    if (draft?.battalion === battalion.id && draft.waypoints.length > 0) {
      // Ordre en préparation : aperçu en ligne droite par les points de passage posés.
      const waypoints = draft.waypoints.map((p) => ({ x: p.x + 0.5, y: p.y + 0.5 }));
      routes.push({ id: battalion.id, points: [start, ...waypoints], waypoints, pending: true });
      continue;
    }
    const pendingPath = pendingMoves.get(battalion.id);
    const after = pendingPath ?? battalion.path;
    if (after.length === 0) continue;
    const cells = dedupe([...rest, ...after]);
    routes.push({
      id: battalion.id,
      points: [start, ...cells.map((cell) => cellCenter(cell, width))],
      waypoints: [],
      pending: pendingPath !== undefined,
    });
  }
  return routes;
}

/**
 * Guetteurs du joueur au micro-tick `tick`, pour dessiner le brouillard : ses bataillons à leur
 * position du moment, ceux de ses alliés et les garnisons des lieux (DÉFAUT Q54). `owners` : propriétaire brut de
 * chaque cellule (indice de joueur + 1), décodé de la vue.
 */
export function ownViewers(
  view: GameView,
  owners: ArrayLike<number> | null,
  tick: number,
): Viewer[] {
  if (!view.own) return [];
  const at = (track: readonly number[]): number | undefined =>
    track[Math.min(track.length - 1, Math.round(tick * ((track.length - 1) / TICKS || 0)))];
  const viewers: Viewer[] = [...view.battalions, ...view.allies].map((battalion) => ({
    cell: at(battalion.track) ?? battalion.cell,
    range: visionRange(battalion.men),
  }));
  if (owners) {
    const range = gameConfig.battalions.types[gameConfig.vision.garrisonVisionType].vision;
    // Ses garnisons et celles de ses alliés (vision partagée, jalon M8).
    const friends = new Set([view.own.index + 1]);
    view.players.forEach((player, i) => {
      if (player.relation === 'alliance') friends.add(i + 1);
    });
    for (const place of view.places) {
      if (place.garrison > 0 && friends.has(owners[place.cell] ?? 0))
        viewers.push({ cell: place.cell, range });
    }
  }
  return viewers;
}

/** Hommes de chaque type dans ses bataillons (compteurs de la barre basse). */
export function menByType(view: GameView): Record<BattalionType, number> {
  const totals: Record<BattalionType, number> = {
    infantry: 0,
    cavalry: 0,
    scouts: 0,
    engineers: 0,
    artillery: 0,
  };
  for (const battalion of view.battalions) {
    for (const type of BATTALION_TYPES) totals[type] += battalion.men[type];
  }
  return totals;
}

/** Son bataillon le plus proche de la cellule cliquée, à moins de `radius` cellules. */
export function battalionAt(
  blocks: readonly BattalionBlock[],
  cell: Point,
  radius: number,
): number | null {
  let best: number | null = null;
  let bestDistance = radius;
  for (const block of blocks) {
    if (!block.own) continue;
    const distance = Math.hypot(block.center.x - (cell.x + 0.5), block.center.y - (cell.y + 0.5));
    if (distance <= bestDistance) {
      best = block.id;
      bestDistance = distance;
    }
  }
  return best;
}
