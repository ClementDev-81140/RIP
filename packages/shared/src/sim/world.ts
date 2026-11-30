/**
 * Copie de travail d'un état, modifiable pendant la résolution d'un tour, et règles
 * d'expansion qui la lisent (GDD « Expansion par clic »). Rien de ce module n'est
 * exposé dans l'état : `toState` reconstruit un `GameState` neuf.
 */
import { gameConfig } from '../gameConfig.ts';
import type {
  BattalionType,
  HeavyBuildingType,
  LightStructureType,
  PlaceType,
  PlayerId,
  Posture,
} from '../types.ts';
import { friendlyIn, hostileIn, modifiersOf, relationOf } from './diplomacy.ts';
import { forEachNeighbor, type SimMap } from './simMap.ts';
import type {
  BattalionState,
  BuildingState,
  GameState,
  PushState,
  Relation,
  StructureState,
  WithdrawCondition,
} from './state.ts';

export interface WorkPush {
  id: number;
  targetCell: number;
  troops: number;
}

export interface WorkPlayer {
  id: PlayerId;
  reserve: number;
  money: number;
  hqCell: number;
  pushes: WorkPush[];
  lastStand: number;
  eliminatedTurn: number;
}

export interface WorkPlace {
  cell: number;
  type: PlaceType;
  garrison: number;
}

export interface WorkBattalion {
  id: number;
  owner: number;
  men: Record<BattalionType, number>;
  cell: number;
  path: number[];
  progress: number;
  posture: Posture;
  experience: number;
  disorganization: number;
  holdTurns: number;
  arrivalPosture: Posture | null;
  withdraw: WithdrawCondition;
  retreatTo: number;
  contactTurns: number;
  holdingTurns: number;
  combatStartMen: number;
  routed: boolean;
  pendingLoss: number;
  demolishTarget: number;
}

export interface WorkBuilding {
  id: number;
  type: HeavyBuildingType;
  owner: number;
  cell: number;
  level: number;
  hp: number;
  buildTurnsLeft: number;
  razing: number;
  ruined: boolean;
}

export interface WorkStructure {
  id: number;
  type: LightStructureType;
  owner: number;
  cells: number[];
  progress: number;
  hp: number;
  builder: number;
  razing: number;
  natural: boolean;
}

export interface World {
  readonly map: SimMap;
  owner: number[];
  cutTurns: number[];
  players: WorkPlayer[];
  places: WorkPlace[];
  /** Nombre de cellules de chaque joueur. */
  cellCount: number[];
  /** Index dans `places` du lieu à garnison de chaque cellule qui en porte un. */
  placeAt: Map<number, number>;
  battalions: WorkBattalion[];
  buildings: WorkBuilding[];
  structures: WorkStructure[];
  brokenBridges: number[];
  nextStructureId: number;
  /** Relation du tour entre deux joueurs (indices), lue dans `state.diplomacy` (jalon M8). */
  readonly relation: (a: number, b: number) => Relation;
  /** Deux joueurs ennemis : différents et sans pacte. Toute règle entre deux camps passe par ici. */
  readonly hostile: (a: number, b: number) => boolean;
  /** Le joueur lui-même ou un allié. */
  readonly friendly: (a: number, b: number) => boolean;
  /** Multiplicateurs d'attaque et de défense de chaque joueur (malus de trahison, bonus de victime). */
  readonly attackMod: readonly number[];
  readonly defenseMod: readonly number[];
}

const toWorkBattalion = (battalion: BattalionState): WorkBattalion => ({
  ...battalion,
  men: { ...battalion.men },
  path: [...battalion.path],
});

export function toWorld(map: SimMap, state: GameState): World {
  if (state.mapId !== map.id) {
    throw new Error(`Carte différente de celle de la partie (${state.mapId} ≠ ${map.id}).`);
  }
  const cellCount = new Array<number>(state.players.length).fill(0);
  for (const owner of state.owner) {
    if (owner > 0) cellCount[owner - 1] = (cellCount[owner - 1] ?? 0) + 1;
  }
  const places = state.places.map((place) => ({ ...place }));
  const modifiers = state.players.map((_, i) => modifiersOf(state.diplomacy, i, state.turn));
  return {
    map,
    relation: (a, b) => (a === b ? 'alliance' : relationOf(state.diplomacy, a, b)),
    hostile: hostileIn(state.diplomacy),
    friendly: friendlyIn(state.diplomacy),
    attackMod: modifiers.map((m) => m.attack),
    defenseMod: modifiers.map((m) => m.defense),
    owner: [...state.owner],
    cutTurns: [...state.cutTurns],
    players: state.players.map((player) => ({
      ...player,
      pushes: player.pushes.map((push) => ({ ...push })),
    })),
    places,
    cellCount,
    placeAt: new Map(places.map((place, index) => [place.cell, index])),
    battalions: state.battalions.map(toWorkBattalion),
    buildings: state.buildings.map((building) => ({ ...building })),
    structures: state.structures.map((structure) => ({
      ...structure,
      cells: [...structure.cells],
    })),
    brokenBridges: [...state.brokenBridges],
    nextStructureId: state.nextStructureId,
  };
}

export function toState(world: World, base: GameState, changes: Partial<GameState>): GameState {
  return {
    ...base,
    owner: world.owner,
    cutTurns: world.cutTurns,
    players: world.players.map((player) => ({
      id: player.id,
      reserve: player.reserve,
      money: player.money,
      hqCell: player.hqCell,
      pushes: player.pushes.map((push): PushState => ({ ...push })),
      lastStand: player.lastStand,
      eliminatedTurn: player.eliminatedTurn,
    })),
    places: world.places.map((place) => ({ ...place })),
    battalions: world.battalions.map((battalion): BattalionState => ({
      id: battalion.id,
      owner: battalion.owner,
      men: { ...battalion.men },
      cell: battalion.cell,
      path: [...battalion.path],
      progress: battalion.progress,
      posture: battalion.posture,
      experience: battalion.experience,
      disorganization: battalion.disorganization,
      holdTurns: battalion.holdTurns,
      arrivalPosture: battalion.arrivalPosture,
      withdraw: { ...battalion.withdraw },
      retreatTo: battalion.retreatTo,
      contactTurns: battalion.contactTurns,
      holdingTurns: battalion.holdingTurns,
      combatStartMen: battalion.combatStartMen,
      routed: battalion.routed,
      pendingLoss: battalion.pendingLoss,
      demolishTarget: battalion.demolishTarget,
    })),
    buildings: world.buildings.map((building): BuildingState => ({ ...building })),
    structures: world.structures.map((structure): StructureState => ({
      ...structure,
      cells: [...structure.cells],
    })),
    brokenBridges: [...world.brokenBridges],
    nextStructureId: world.nextStructureId,
    ...changes,
  };
}

/** Densité locale de défense d'un joueur (DÉFAUT Q21). */
export function defenseDensity(world: World, playerIndex: number): number {
  const cells = world.cellCount[playerIndex] ?? 0;
  const reserve = world.players[playerIndex]?.reserve ?? 0;
  return cells > 0 ? (gameConfig.expansion.defenseDensityReserveShare * reserve) / cells : 0;
}

/**
 * Coût en troupes de la capture d'une cellule par un joueur, ou `null` si elle ne peut pas
 * être capturée par une poussée.
 */
export function captureCost(world: World, cell: number, playerIndex: number): number | null {
  const terrainCost = world.map.neutralCost[cell] ?? null;
  const owner = world.owner[cell] ?? 0;
  if (terrainCost === null || owner === playerIndex + 1) {
    return null;
  }
  const placeIndex = world.placeAt.get(cell);
  const place = placeIndex === undefined ? undefined : world.places[placeIndex];
  if (owner === 0) {
    // Lieu neutre : sa garnison se défend (DÉFAUT Q39).
    return terrainCost + (place?.garrison ?? 0);
  }
  // Territoire d'un allié ou d'un partenaire de PNA : intouchable (GDD § Diplomatie).
  if (!world.hostile(playerIndex, owner - 1)) {
    return null;
  }
  // Lieu ennemi tenu : infranchissable pour une poussée (DÉFAUT Q22).
  if (place && place.garrison > 0) {
    return null;
  }
  return (
    gameConfig.expansion.enemyCellCostMultiplier * terrainCost + defenseDensity(world, owner - 1)
  );
}

/** Nombre de voisines (par un côté) de la cellule qui appartiennent au joueur. */
export function ownedNeighbors(world: World, cell: number, playerIndex: number): number {
  let count = 0;
  forEachNeighbor(world.map, cell, (n) => {
    if (world.owner[n] === playerIndex + 1) count++;
  });
  return count;
}

/** Cellules hors du territoire du joueur et voisines de celui-ci par un côté. */
export function frontierCells(world: World, playerIndex: number): Set<number> {
  const frontier = new Set<number>();
  world.owner.forEach((owner, cell) => {
    if (owner === playerIndex + 1) {
      forEachNeighbor(world.map, cell, (n) => {
        if (world.owner[n] !== playerIndex + 1) frontier.add(n);
      });
    }
  });
  return frontier;
}

/** Fait passer une cellule au joueur, avec les effets sur le décompte des cellules et le lieu éventuel. */
export function transferCell(world: World, cell: number, playerIndex: number): void {
  const previous = world.owner[cell] ?? 0;
  if (previous > 0) {
    // La réserve du défenseur ne perd rien quand il perd une cellule (DÉFAUT Q41).
    world.cellCount[previous - 1] = (world.cellCount[previous - 1] ?? 0) - 1;
  }
  const placeIndex = world.placeAt.get(cell);
  const place = placeIndex === undefined ? undefined : world.places[placeIndex];
  if (place) {
    // La garnison a été payée par la poussée : le lieu change de main sans garnison (DÉFAUT Q39).
    place.garrison = 0;
  }
  world.owner[cell] = playerIndex + 1;
  world.cutTurns[cell] = 0;
  world.cellCount[playerIndex] = (world.cellCount[playerIndex] ?? 0) + 1;
}
