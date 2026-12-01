/**
 * Ordres de construction et de démolition (GDD « Bâtiments et structures légères », « Destruction
 * et terre brûlée », jalon M7) : `build` (bâtiment lourd, amélioration, ruine relevée),
 * `buildLight` (structure du génie), `demolish` (terre brûlée, ou bataillon qui frappe une
 * structure), `cancel`. Chaque ordre est validé contre l'état courant ; erreur typée, jamais
 * d'exception. L'Argent est dépensé au lancement.
 */
import { gameConfig } from '../gameConfig.ts';
import { relationOf } from './diplomacy.ts';
import { HEAVY_BUILDING_TYPES, LIGHT_STRUCTURE_TYPES } from '../types.ts';
import {
  chebyshev,
  copiesOf,
  hasDemolitionTarget,
  isActive,
  isBuilt,
  liveMap,
  newBuildingCost,
  razesOf,
  structureCovers,
} from './buildings.ts';
import { cellIndex, isInside, type SimMap } from './simMap.ts';
import type {
  BuildLightOrder,
  BuildOrder,
  BuildingOrder,
  BuildingState,
  CancelOrder,
  DemolishOrder,
  GameState,
  OrderError,
  OrderResult,
  StructureState,
} from './state.ts';
import { toWorld } from './world.ts';

const config = gameConfig.buildings;
const EPSILON = 1e-9;

const reject = (code: OrderError['code'], message: string): OrderResult => ({
  ok: false,
  error: { code, message },
});

const spend = (state: GameState, playerIndex: number, money: number) =>
  state.players.map((p, i) => (i === playerIndex ? { ...p, money: p.money + money } : p));

export function applyBuildingOrder(
  map: SimMap,
  state: GameState,
  order: BuildingOrder,
  playerIndex: number,
): OrderResult {
  if (!isInside(map, order.at)) {
    return reject('targetOutsideMap', 'La cellule est hors de la carte.');
  }
  const live = liveMap(map, state);
  const cell = cellIndex(map, order.at);
  switch (order.type) {
    case 'build':
      return build(live, state, order, cell, playerIndex);
    case 'buildLight':
      return buildLight(live, state, order, cell, playerIndex);
    case 'demolish':
      return demolish(map, live, state, order, cell, playerIndex);
    case 'cancel':
      return cancel(state, order, cell, playerIndex);
  }
}

/**
 * Ce qu'il faut savoir de la partie pour juger un chantier : l'état du serveur, ou ce que le
 * client en sait (sa vue et ses ordres en attente), pour avertir avant d'envoyer l'ordre.
 */
export type BuildSiteState = Pick<GameState, 'structures' | 'brokenBridges'> & {
  readonly buildings: readonly Omit<BuildingState, 'id' | 'hp'>[];
  readonly owner: ArrayLike<number>;
  /** Le client ne le connaît pas : tableau vide, le serveur tranche. */
  readonly cutTurns: ArrayLike<number>;
  readonly places: readonly { readonly cell: number }[];
};

/** Prix d'un ordre `build` sur cette cellule, ou l'erreur qui l'empêche (aussi pour le client). */
export function buildQuote(
  map: SimMap,
  state: BuildSiteState,
  type: BuildOrder['building'],
  cell: number,
  playerIndex: number,
  /** Carte vivante déjà calculée (le client juge toutes ses cellules d'un coup). */
  live: SimMap = liveMap(map, state),
): { cost: number; turns: number; kind: 'new' | 'upgrade' | 'rebuild' } | OrderError {
  const existing = state.buildings.find((b) => b.cell === cell);
  const base = config.heavy[type];
  if (existing) {
    if (existing.owner !== playerIndex || existing.type !== type) {
      return { code: 'invalidBuildSite', message: 'Un autre bâtiment occupe déjà cette cellule.' };
    }
    if (existing.buildTurnsLeft > 0 || existing.razing >= 0) {
      return {
        code: 'invalidBuildSite',
        message: 'Ce bâtiment est déjà en chantier ou en démolition.',
      };
    }
    if (existing.ruined) {
      return {
        cost: newBuildingCost(state.buildings, playerIndex, type) * config.ruinRebuildCostFactor,
        turns: base.buildTurns,
        kind: 'rebuild',
      };
    }
    if (existing.level >= config.maxLevel) {
      return { code: 'buildLimit', message: `Niveau ${String(config.maxLevel)} au plus.` };
    }
    return { cost: base.cost * config.upgradeCostFactor, turns: base.buildTurns, kind: 'upgrade' };
  }
  if (state.owner[cell] !== playerIndex + 1) {
    return { code: 'invalidBuildSite', message: 'On bâtit sur son propre territoire.' };
  }
  if ((state.cutTurns[cell] ?? 0) > 0) {
    return { code: 'invalidBuildSite', message: 'Cette cellule est coupée de tes lieux.' };
  }
  const terrain = live.terrain[cell];
  if (terrain === 'river' || terrain === 'bridge' || state.places.some((p) => p.cell === cell)) {
    return { code: 'invalidBuildSite', message: 'Ni sur un lieu, ni sur l’eau, ni sur un pont.' };
  }
  if (structureCovers(state.structures, cell)) {
    return { code: 'invalidBuildSite', message: 'Une structure occupe déjà cette cellule.' };
  }
  const tooClose = state.buildings.some(
    (b) =>
      Math.hypot(
        (b.cell % map.width) - (cell % map.width),
        Math.floor(b.cell / map.width) - Math.floor(cell / map.width),
      ) <
      config.minSpacingCells - EPSILON,
  );
  if (tooClose) {
    return {
      code: 'tooCloseToBuilding',
      message: `Au moins ${String(config.minSpacingCells)} cellules entre deux bâtiments.`,
    };
  }
  if (
    type === 'commandPost' &&
    copiesOf(state.buildings, playerIndex, type) >= config.commandPost.maxCount
  ) {
    return {
      code: 'buildLimit',
      message: `${String(config.commandPost.maxCount)} postes de commandement au plus.`,
    };
  }
  return {
    cost: newBuildingCost(state.buildings, playerIndex, type),
    turns: base.buildTurns,
    kind: 'new',
  };
}

function build(
  map: SimMap,
  state: GameState,
  order: BuildOrder,
  cell: number,
  playerIndex: number,
): OrderResult {
  if (!(HEAVY_BUILDING_TYPES as readonly string[]).includes(order.building)) {
    return reject('invalidBuildSite', 'Bâtiment inconnu.');
  }
  const quote = buildQuote(map, state, order.building, cell, playerIndex);
  if ('code' in quote) return { ok: false, error: quote };
  const player = state.players[playerIndex];
  if (!player || quote.cost > player.money + EPSILON) {
    return reject('noMoney', 'Pas assez d’Argent.');
  }
  const existing = state.buildings.find((b) => b.cell === cell);
  const buildings: BuildingState[] = existing
    ? state.buildings.map((b) =>
        b === existing ? { ...b, buildTurnsLeft: quote.turns, razing: -1 } : b,
      )
    : [
        ...state.buildings,
        {
          id: state.nextStructureId,
          type: order.building,
          owner: playerIndex,
          cell,
          level: 0,
          hp: 0,
          buildTurnsLeft: quote.turns,
          razing: -1,
          ruined: false,
        },
      ];
  return {
    ok: true,
    state: {
      ...state,
      buildings,
      players: spend(state, playerIndex, -quote.cost),
      nextStructureId: existing ? state.nextStructureId : state.nextStructureId + 1,
    },
  };
}

/** Cellules d'un nouveau pont : la rivière depuis `cell` dans l'axe du bataillon, jusqu'à la rive. */
export function bridgeSpan(map: SimMap, from: number, cell: number): number[] | null {
  const dx = (cell % map.width) - (from % map.width);
  const dy = Math.floor(cell / map.width) - Math.floor(from / map.width);
  if (Math.abs(dx) + Math.abs(dy) !== 1) return null;
  const cells: number[] = [];
  let x = cell % map.width;
  let y = Math.floor(cell / map.width);
  for (let k = 0; k <= config.bridge.maxSpanCells; k++) {
    if (x < 0 || y < 0 || x >= map.width || y >= map.height) return null;
    const at = y * map.width + x;
    const terrain = map.terrain[at];
    if (terrain !== 'river') {
      // Rive opposée : franchissable à pied (« si les deux rives sont accessibles »).
      return cells.length > 0 && terrain !== undefined ? cells : null;
    }
    cells.push(at);
    x += dx;
    y += dy;
  }
  return null;
}

/** Bataillon de génie, tel que le serveur le connaît ou tel que son joueur le voit. */
export interface EngineerBattalion {
  readonly id: number;
  readonly cell: number;
  readonly routed: boolean;
  readonly men: { readonly engineers: number };
}

/**
 * Prix et cellules d'un ordre `buildLight` (0 pour reprendre son propre chantier), ou l'erreur qui
 * l'empêche, hors Argent (aussi pour le client). `map` : la carte vivante.
 */
export function lightQuote(
  map: SimMap,
  state: Pick<GameState, 'structures'> & { readonly owner: ArrayLike<number> },
  structure: BuildLightOrder['structure'],
  battalion: EngineerBattalion,
  cell: number,
  playerIndex: number,
): { cost: number; cells: readonly number[]; resume: StructureState | null } | OrderError {
  if (!(LIGHT_STRUCTURE_TYPES as readonly string[]).includes(structure)) {
    return { code: 'invalidBuildSite', message: 'Structure inconnue.' };
  }
  if (battalion.routed) {
    return { code: 'routed', message: 'Ce bataillon est en déroute : il n’obéit plus.' };
  }
  if (battalion.men.engineers <= 0) {
    return {
      code: 'notEngineer',
      message: 'Seul un bataillon avec du génie construit des structures.',
    };
  }
  // Reprise d'un chantier laissé par un autre bataillon de génie : rien à payer.
  const site = state.structures.find(
    (s) => s.cells.includes(cell) && s.owner === playerIndex && !isBuilt(s) && s.type === structure,
  );
  if (site) return { cost: 0, cells: site.cells, resume: site };
  let cells: number[];
  if (structure === 'bridge') {
    if (map.terrain[cell] !== 'river') {
      return {
        code: 'invalidBuildSite',
        message: 'Un pont se lance sur une rivière, à côté du bataillon.',
      };
    }
    const span = bridgeSpan(map, battalion.cell, cell);
    if (span === null) {
      return {
        code: 'invalidBuildSite',
        message: `Pas de rive accessible en face (travée de ${String(config.bridge.maxSpanCells)} cellules au plus).`,
      };
    }
    cells = span;
  } else {
    if (cell !== battalion.cell) {
      return { code: 'invalidBuildSite', message: 'Le génie construit sur sa propre cellule.' };
    }
    if (structure === 'roadblock' && map.terrain[cell] !== 'road') {
      return { code: 'invalidBuildSite', message: 'Un barrage se pose sur une route.' };
    }
    cells = [cell];
  }
  const anchor = structure === 'bridge' ? battalion.cell : cell;
  const owner = (state.owner[anchor] ?? 0) - 1;
  if (owner >= 0 && owner !== playerIndex) {
    return { code: 'invalidBuildSite', message: 'Jamais sur un territoire ennemi tenu.' };
  }
  if (cells.some((c) => structureCovers(state.structures, c))) {
    return { code: 'invalidBuildSite', message: 'Une structure occupe déjà cette cellule.' };
  }
  return { cost: config.light[structure].cost, cells, resume: null };
}

function buildLight(
  map: SimMap,
  state: GameState,
  order: BuildLightOrder,
  cell: number,
  playerIndex: number,
): OrderResult {
  const battalion = state.battalions.find((b) => b.id === order.battalion);
  if (!battalion) return reject('unknownBattalion', 'Bataillon inconnu.');
  if (battalion.owner !== playerIndex) {
    return reject('notYourBattalion', 'Ce bataillon n’est pas le tien.');
  }
  const quote = lightQuote(map, state, order.structure, battalion, cell, playerIndex);
  if ('code' in quote) return { ok: false, error: quote };
  const { resume: site, cells } = quote;
  if (site) {
    return {
      ok: true,
      state: {
        ...state,
        structures: state.structures.map((s) => (s === site ? { ...s, builder: battalion.id } : s)),
      },
    };
  }
  const cost = quote.cost;
  const player = state.players[playerIndex];
  if (!player || cost > player.money + EPSILON) return reject('noMoney', 'Pas assez d’Argent.');
  const structure: StructureState = {
    id: state.nextStructureId,
    type: order.structure,
    owner: playerIndex,
    cells,
    progress: 0,
    hp: 0,
    builder: battalion.id,
    razing: -1,
    natural: false,
  };
  return {
    ok: true,
    state: {
      ...state,
      structures: [...state.structures, structure],
      players: spend(state, playerIndex, -cost),
      nextStructureId: state.nextStructureId + 1,
    },
  };
}

function demolish(
  map: SimMap,
  live: SimMap,
  state: GameState,
  order: DemolishOrder,
  cell: number,
  playerIndex: number,
): OrderResult {
  if (order.battalion !== undefined) {
    const battalion = state.battalions.find((b) => b.id === order.battalion);
    if (!battalion) return reject('unknownBattalion', 'Bataillon inconnu.');
    if (battalion.owner !== playerIndex) {
      return reject('notYourBattalion', 'Ce bataillon n’est pas le tien.');
    }
    if (battalion.routed) return reject('routed', 'Ce bataillon est en déroute : il n’obéit plus.');
    if (!hasDemolitionTarget(toWorld(map, state), live, cell)) {
      return reject('nothingToDemolish', 'Rien à démolir ici (le QG est indestructible).');
    }
    // Les structures d'un allié ou d'un partenaire de PNA sont intouchables (GDD § Diplomatie).
    const holder =
      state.structures.find((s) => s.cells.includes(cell))?.owner ??
      state.buildings.find((b) => b.cell === cell)?.owner ??
      -1;
    if (
      holder >= 0 &&
      holder !== playerIndex &&
      relationOf(state.diplomacy, playerIndex, holder) !== 'none'
    ) {
      return reject(
        'nothingToDemolish',
        'Cette structure appartient à un joueur en pacte avec toi.',
      );
    }
    return {
      ok: true,
      state: {
        ...state,
        battalions: state.battalions.map((b) =>
          b === battalion ? { ...b, demolishTarget: cell } : b,
        ),
      },
    };
  }
  const building = state.buildings.find(
    (b) => b.cell === cell && b.owner === playerIndex && isActive(b) && b.razing < 0,
  );
  const structure = state.structures.find(
    (s) => s.cells.includes(cell) && s.owner === playerIndex && isBuilt(s) && s.razing < 0,
  );
  if (!building && !structure) {
    return reject('nothingToDemolish', 'Aucun de tes bâtiments ou structures ici.');
  }
  if (razesOf(state, playerIndex) >= config.maxConcurrentRazes) {
    return reject(
      'tooManyRazes',
      `On ne rase pas tout d’un coup : ${String(config.maxConcurrentRazes)} démolitions à la fois.`,
    );
  }
  return {
    ok: true,
    state: building
      ? {
          ...state,
          buildings: state.buildings.map((b) =>
            b === building ? { ...b, razing: 0, buildTurnsLeft: 0 } : b,
          ),
        }
      : {
          ...state,
          structures: state.structures.map((s) => (s === structure ? { ...s, razing: 0 } : s)),
        },
  };
}

function cancel(
  state: GameState,
  order: CancelOrder,
  cell: number,
  playerIndex: number,
): OrderResult {
  if (order.battalion !== undefined) {
    const battalion = state.battalions.find(
      (b) => b.id === order.battalion && b.owner === playerIndex && b.demolishTarget >= 0,
    );
    if (!battalion) return reject('nothingToCancel', 'Ce bataillon ne démolit rien.');
    return {
      ok: true,
      state: {
        ...state,
        battalions: state.battalions.map((b) =>
          b === battalion ? { ...b, demolishTarget: -1 } : b,
        ),
      },
    };
  }
  const refund = config.cancelRefundShare;
  const building = state.buildings.find((b) => b.cell === cell && b.owner === playerIndex);
  if (building && (building.buildTurnsLeft > 0 || building.razing >= 0)) {
    if (building.razing >= 0) {
      return {
        ok: true,
        state: {
          ...state,
          buildings: state.buildings.map((b) => (b === building ? { ...b, razing: -1 } : b)),
        },
      };
    }
    // Chantier annulé : moitié du prix rendue. Un premier chantier disparaît, une ruine le reste.
    const kind = building.ruined ? 'rebuild' : building.level === 0 ? 'new' : 'upgrade';
    const paid =
      kind === 'upgrade'
        ? config.heavy[building.type].cost * config.upgradeCostFactor
        : kind === 'rebuild'
          ? newBuildingCost(state.buildings, playerIndex, building.type) *
            config.ruinRebuildCostFactor
          : newBuildingCost(
              state.buildings.filter((b) => b !== building),
              playerIndex,
              building.type,
            );
    const buildings =
      kind === 'new'
        ? state.buildings.filter((b) => b !== building)
        : state.buildings.map((b) => (b === building ? { ...b, buildTurnsLeft: 0 } : b));
    return {
      ok: true,
      state: { ...state, buildings, players: spend(state, playerIndex, paid * refund) },
    };
  }
  const structure = state.structures.find(
    (s) => s.cells.includes(cell) && s.owner === playerIndex && (!isBuilt(s) || s.razing >= 0),
  );
  if (!structure) return reject('nothingToCancel', 'Aucun chantier ni démolition à annuler ici.');
  if (structure.razing >= 0) {
    return {
      ok: true,
      state: {
        ...state,
        structures: state.structures.map((s) => (s === structure ? { ...s, razing: -1 } : s)),
      },
    };
  }
  return {
    ok: true,
    state: {
      ...state,
      structures: state.structures.filter((s) => s !== structure),
      players: spend(state, playerIndex, config.light[structure.type].cost * refund),
    },
  };
}

/** Distance d'un bataillon à une structure, pour l'interface (en cases). */
export const distanceToCells = (map: SimMap, from: number, cells: readonly number[]): number =>
  Math.min(...cells.map((c) => chebyshev(map, from, c)));
