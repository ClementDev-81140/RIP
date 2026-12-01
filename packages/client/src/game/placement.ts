/**
 * Placement d'un bâtiment ou d'une structure sur la carte (retour de bêta). Deux parties :
 *
 * - l'état du mode : menu BÂTIR (fermé, ouvert, replié) et cible en attente d'une cellule ;
 * - l'avertissement : la cellule survolée est-elle possible, et sinon pourquoi. On appelle les
 *   règles du serveur (`buildQuote`, `lightQuote` de `@rip/shared`) sur ce que le joueur sait :
 *   sa vue plus ses ordres en attente (le serveur juge un ordre après ceux déjà acceptés). Le
 *   client n'invente aucune règle et le serveur reste seul juge (il connaît en plus les cellules
 *   coupées et les bâtiments ennemis cachés).
 */
import {
  buildQuote,
  gameConfig,
  lightQuote,
  liveMap,
  type BuildSiteState,
  type GameView,
  type HeavyBuildingType,
  type LightStructureType,
  type OwnBattalionView,
  type PendingOrderView,
  type SimMap,
  type StructureState,
} from '@rip/shared';

const EPSILON = 1e-9;

// --- État du mode ---------------------------------------------------------------------------

export type PlacementTarget =
  | { readonly kind: 'heavy'; readonly building: HeavyBuildingType }
  | {
      readonly kind: 'light';
      readonly structure: LightStructureType;
      readonly battalion: number;
    };

export interface PlacementState {
  readonly menu: 'closed' | 'open' | 'collapsed';
  readonly target: PlacementTarget | null;
}

export const NO_PLACEMENT: PlacementState = { menu: 'closed', target: null };

export type PlacementAction =
  /** Bouton BÂTIR de la barre du bas. */
  | { readonly type: 'toggleMenu' }
  /** × du menu (ou Échap sur le menu). Le type choisi reste : le bandeau le montre. */
  | { readonly type: 'closeMenu' }
  | { readonly type: 'collapseMenu'; readonly collapsed: boolean }
  /** Un bâtiment du menu, ou une structure de la fiche du bataillon (même geste). */
  | { readonly type: 'choose'; readonly target: PlacementTarget }
  /** Ordre envoyé ; `keep` : Maj + clic, on en pose un autre. */
  | { readonly type: 'placed'; readonly keep: boolean }
  /** Échap, clic droit ou « Annuler » : on sort du mode, le menu BÂTIR se rouvre. */
  | { readonly type: 'cancel' }
  /** Autre chose prend la main (bataillon choisi, fin de partie). */
  | { readonly type: 'reset' };

const sameTarget = (a: PlacementTarget | null, b: PlacementTarget): boolean =>
  a !== null &&
  (a.kind === 'heavy'
    ? b.kind === 'heavy' && a.building === b.building
    : b.kind === 'light' && a.structure === b.structure && a.battalion === b.battalion);

export function placementReducer(state: PlacementState, action: PlacementAction): PlacementState {
  switch (action.type) {
    case 'toggleMenu':
      return state.menu === 'closed'
        ? { menu: 'open', target: state.target?.kind === 'heavy' ? state.target : null }
        : { ...state, menu: 'closed' };
    case 'closeMenu':
      return state.menu === 'closed' ? state : { ...state, menu: 'closed' };
    case 'collapseMenu':
      return state.menu === 'closed'
        ? state
        : { ...state, menu: action.collapsed ? 'collapsed' : 'open' };
    case 'choose':
      // Recliquer le type choisi le désélectionne.
      if (sameTarget(state.target, action.target)) {
        return { menu: action.target.kind === 'heavy' ? 'open' : state.menu, target: null };
      }
      return {
        menu:
          action.target.kind === 'heavy'
            ? state.menu === 'closed'
              ? 'closed'
              : 'collapsed'
            : state.menu === 'closed'
              ? 'closed'
              : state.menu,
        target: action.target,
      };
    case 'placed':
      return action.keep ? state : { ...state, target: null };
    case 'cancel':
      if (state.target === null) return state;
      return state.target.kind === 'heavy'
        ? { menu: 'open', target: null }
        : { ...state, target: null };
    case 'reset':
      return state === NO_PLACEMENT ? state : NO_PLACEMENT;
  }
}

// --- Avertissement ----------------------------------------------------------------------------

/** Ce que le joueur sait du terrain : sa vue, plus ses ordres de construction en attente. */
export interface SiteContext {
  readonly map: SimMap;
  readonly live: SimMap;
  readonly site: BuildSiteState;
  readonly me: number;
  /** Argent après les chantiers déjà commandés pour ce tour. */
  readonly money: number;
}

type SiteBuilding = BuildSiteState['buildings'][number];

const cellOf = (at: { readonly x: number; readonly y: number }, width: number) =>
  at.y * width + at.x;

/**
 * Contexte de placement. `owners` : propriétaire de chaque cellule (indice de joueur + 1), tel
 * que `decodeRuns(view.ownerRuns)`. `null` pour un spectateur.
 */
export function siteContext(
  view: GameView,
  owners: ArrayLike<number> | null,
  map: SimMap,
  pending: readonly PendingOrderView[],
): SiteContext | null {
  const own = view.own;
  if (!own || !owners || view.spectator) return null;
  const me = own.index;
  let buildings: SiteBuilding[] = view.buildings.map((b) => ({
    type: b.type,
    owner: b.owner,
    cell: b.cell,
    level: b.level,
    buildTurnsLeft: b.buildTurnsLeft,
    razing: b.razing,
    ruined: b.ruined,
  }));
  let structures: StructureState[] = view.structures.map((s) => ({
    id: s.id,
    type: s.type,
    owner: s.owner,
    cells: s.cells,
    progress: s.progress,
    hp: s.hp,
    builder: s.builder,
    razing: s.razing,
    natural: s.owner < 0,
  }));
  let money = own.money;
  const site = (): BuildSiteState => ({
    buildings,
    structures,
    owner: owners,
    cutTurns: [],
    places: view.places,
    brokenBridges: view.brokenBridges,
  });
  // Comme le serveur : chaque ordre en attente est appliqué, dans l'ordre, avant le suivant.
  for (const order of pending) {
    if (order.type === 'build') {
      const cell = cellOf(order.at, map.width);
      const quote = buildQuote(map, site(), order.building, cell, me);
      if ('code' in quote) continue;
      money -= quote.cost;
      buildings = buildings.some((b) => b.cell === cell)
        ? buildings.map((b) =>
            b.cell === cell ? { ...b, buildTurnsLeft: quote.turns, razing: -1 } : b,
          )
        : [
            ...buildings,
            {
              type: order.building,
              owner: me,
              cell,
              level: 0,
              buildTurnsLeft: quote.turns,
              razing: -1,
              ruined: false,
            },
          ];
    } else if (order.type === 'buildLight') {
      const battalion = view.battalions.find((b) => b.id === order.battalion);
      if (!battalion) continue;
      const live = liveMap(map, site());
      const cell = cellOf(order.at, map.width);
      const quote = lightQuote(live, site(), order.structure, battalion, cell, me);
      if ('code' in quote || quote.resume) continue;
      money -= quote.cost;
      structures = [
        ...structures,
        {
          id: -1 - structures.length,
          type: order.structure,
          owner: me,
          cells: quote.cells,
          progress: 0,
          hp: 0,
          builder: battalion.id,
          razing: -1,
          natural: false,
        },
      ];
    }
  }
  const final = site();
  return { map, live: liveMap(map, final), site: final, me, money };
}

/** Verdict sur une cellule : possible (prix, cellules couvertes) ou raison du refus. */
export type PlacementCheck =
  | { readonly ok: true; readonly cost: number; readonly cells: readonly number[] }
  | { readonly ok: false; readonly reason: string; readonly cells: readonly number[] };

export const REASONS = {
  outside: 'Hors de ton territoire',
  tooClose: `Trop près d’un autre bâtiment (${String(gameConfig.buildings.minSpacingCells)} cellules au moins)`,
  noMoney: 'Pas assez d’Argent',
} as const;

const money = (cost: number) =>
  `${REASONS.noMoney} (${new Intl.NumberFormat('fr-FR').format(Math.ceil(cost))} A)`;
const trimDot = (message: string) => message.replace(/\.$/, '');

export function heavyCheck(
  ctx: SiteContext,
  building: HeavyBuildingType,
  cell: number,
): PlacementCheck {
  const cells = [cell];
  const quote = buildQuote(ctx.map, ctx.site, building, cell, ctx.me, ctx.live);
  if ('code' in quote) {
    if (quote.code === 'tooCloseToBuilding') return { ok: false, reason: REASONS.tooClose, cells };
    const occupied = ctx.site.buildings.some((b) => b.cell === cell);
    if (!occupied && ctx.site.owner[cell] !== ctx.me + 1) {
      return { ok: false, reason: REASONS.outside, cells };
    }
    return { ok: false, reason: trimDot(quote.message), cells };
  }
  if (quote.cost > ctx.money + EPSILON) return { ok: false, reason: money(quote.cost), cells };
  return { ok: true, cost: quote.cost, cells };
}

export function lightCheck(
  ctx: SiteContext,
  structure: LightStructureType,
  battalion: OwnBattalionView,
  cell: number,
): PlacementCheck {
  const quote = lightQuote(ctx.live, ctx.site, structure, battalion, cell, ctx.me);
  if ('code' in quote) return { ok: false, reason: trimDot(quote.message), cells: [cell] };
  if (quote.cost > ctx.money + EPSILON) {
    return { ok: false, reason: money(quote.cost), cells: quote.cells };
  }
  return { ok: true, cost: quote.cost, cells: quote.cells };
}

/** Verdict pour la cible du mode. */
export function placementCheck(
  ctx: SiteContext,
  target: PlacementTarget,
  battalions: readonly OwnBattalionView[],
  cell: number,
): PlacementCheck {
  if (target.kind === 'heavy') return heavyCheck(ctx, target.building, cell);
  const battalion = battalions.find((b) => b.id === target.battalion);
  if (!battalion) return { ok: false, reason: 'Bataillon introuvable', cells: [cell] };
  return lightCheck(ctx, target.structure, battalion, cell);
}

/**
 * Cellules en surbrillance : celles où la cible est possible. Bâtiment : son territoire et ses
 * bâtiments ; structure : la cellule du bataillon et ses voisines (rive d'un pont).
 */
export function placementCells(
  ctx: SiteContext,
  target: PlacementTarget,
  battalions: readonly OwnBattalionView[],
): Uint8Array {
  const { map } = ctx;
  const cells = new Uint8Array(map.size);
  if (target.kind === 'heavy') {
    const own = new Set(ctx.site.buildings.filter((b) => b.owner === ctx.me).map((b) => b.cell));
    for (let cell = 0; cell < map.size; cell++) {
      if (ctx.site.owner[cell] !== ctx.me + 1 && !own.has(cell)) continue;
      if (heavyCheck(ctx, target.building, cell).ok) cells[cell] = 1;
    }
    return cells;
  }
  const battalion = battalions.find((b) => b.id === target.battalion);
  if (!battalion) return cells;
  const x = battalion.cell % map.width;
  const y = Math.floor(battalion.cell / map.width);
  for (const [dx, dy] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) continue;
    const cell = ny * map.width + nx;
    if (lightCheck(ctx, target.structure, battalion, cell).ok) cells[cell] = 1;
  }
  return cells;
}
