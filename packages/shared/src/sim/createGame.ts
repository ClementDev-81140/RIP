/**
 * Création d'une partie (GDD « Départ, économie et expansion par clic », « Départ d'un joueur »).
 */
import { gameConfig } from '../gameConfig.ts';
import { initialDiplomacy } from './diplomacy.ts';
import { createRng } from '../rng.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { cellDistance, cellIndex, forEachNeighbor, isInside, type SimMap } from './simMap.ts';
import {
  GAME_STATE_VERSION,
  type GameOptions,
  type PlaceState,
  type PlayerSetup,
  type PlayerState,
  type SetupError,
  type SetupResult,
} from './state.ts';

const fail = (code: SetupError['code'], message: string): SetupResult => ({
  ok: false,
  error: { code, message },
});

/**
 * Territoire de départ : les `territoryCells` cellules franchissables les plus proches du QG
 * (distance euclidienne), d'un seul tenant. Les lieux à garnison neutres en sont exclus : il faut
 * les capturer (DÉFAUT Q39).
 */
export function startTerritory(
  map: SimMap,
  hq: number,
  blocked: (index: number) => boolean,
): number[] | null {
  const target = gameConfig.start.territoryCells;
  const taken = new Set<number>([hq]);
  const frontier = new Set<number>();
  const addNeighbors = (index: number) => {
    forEachNeighbor(map, index, (n) => {
      if (!taken.has(n) && !blocked(n)) frontier.add(n);
    });
  };
  addNeighbors(hq);
  const cells = [hq];
  while (cells.length < target) {
    let best = -1;
    let bestDistance = Infinity;
    for (const index of frontier) {
      const distance = cellDistance(map, hq, index);
      if (distance < bestDistance || (distance === bestDistance && index < best)) {
        best = index;
        bestDistance = distance;
      }
    }
    if (best < 0) {
      return null;
    }
    frontier.delete(best);
    taken.add(best);
    cells.push(best);
    addNeighbors(best);
  }
  return cells;
}

/** Erreurs d'emplacement d'un QG, dans l'ordre où elles sont vérifiées. */
export type HqSiteError = Extract<
  SetupError['code'],
  'hqOutsideMap' | 'hqImpassable' | 'hqOnPlace' | 'hqTooClose'
>;

const HQ_ERROR_MESSAGES: Record<HqSiteError, (id: string) => string> = {
  hqOutsideMap: (id) => `Le QG de ${id} est hors de la carte.`,
  hqImpassable: (id) => `Le QG de ${id} est sur une cellule infranchissable.`,
  hqOnPlace: (id) => `Le QG de ${id} est sur un lieu de la carte.`,
  hqTooClose: (id) =>
    `Le QG de ${id} est à moins de ${String(gameConfig.start.minHqDistanceMeters)} m d'un autre QG.`,
};

/**
 * Vérifie l'emplacement d'un QG : dans la carte, franchissable, hors d'un lieu de la carte et à
 * au moins `minHqDistanceMeters` de chacun des QG `otherHqCells` (GDD § Départ).
 */
export function hqSiteError(
  map: SimMap,
  hq: CellCoord,
  otherHqCells: readonly number[],
): HqSiteError | null {
  if (!isInside(map, hq)) return 'hqOutsideMap';
  const cell = cellIndex(map, hq);
  if (map.neutralCost[cell] === null) return 'hqImpassable';
  if (map.isLocality[cell] === 1 || map.places.some((place) => place.cell === cell)) {
    return 'hqOnPlace';
  }
  const minDistance = gameConfig.start.minHqDistanceMeters / gameConfig.map.cellSizeMeters;
  if (otherHqCells.some((other) => cellDistance(map, cell, other) < minDistance)) {
    return 'hqTooClose';
  }
  return null;
}

/**
 * Crée une partie : valide les QG fournis par l'appelant, attribue le territoire de départ et
 * les ressources initiales. Fonction pure : aucune exception pour une donnée invalide.
 */
export function createGame(
  map: SimMap,
  players: readonly PlayerSetup[],
  seed: number,
  options: GameOptions = { combatRandomness: gameConfig.randomness.enabledByDefault },
): SetupResult {
  if (!Number.isInteger(seed)) {
    return fail('invalidSeed', 'La graine doit être un entier.');
  }
  if (players.length < 1 || players.length > gameConfig.players.max) {
    return fail(
      'playerCount',
      `Une partie compte de 1 à ${String(gameConfig.players.max)} joueurs.`,
    );
  }
  const ids = new Set<PlayerId>(players.map((p) => p.id));
  if (ids.size !== players.length) {
    return fail('duplicatePlayer', 'Deux joueurs ont le même identifiant.');
  }

  const placeCells = new Set(map.places.map((place) => place.cell));
  const hqCells: number[] = [];
  for (const player of players) {
    const error = hqSiteError(map, player.hq, hqCells);
    if (error !== null) {
      return fail(error, HQ_ERROR_MESSAGES[error](player.id));
    }
    hqCells.push(cellIndex(map, player.hq));
  }

  const owner = new Array<number>(map.size).fill(0);
  for (const [i, player] of players.entries()) {
    const hq = hqCells[i] ?? 0;
    const cells = startTerritory(
      map,
      hq,
      (index) => map.neutralCost[index] === null || placeCells.has(index) || owner[index] !== 0,
    );
    if (cells === null) {
      return fail(
        'hqTooEnclosed',
        `Le QG de ${player.id} n'a pas ${String(gameConfig.start.territoryCells)} cellules accessibles autour de lui.`,
      );
    }
    for (const cell of cells) {
      owner[cell] = i + 1;
    }
  }

  const { garrison } = gameConfig.troops;
  const places: PlaceState[] = [
    ...map.places.map((place) => ({
      cell: place.cell,
      type: place.type,
      garrison: garrison[place.type] * gameConfig.expansion.neutralPlaceGarrisonShare,
    })),
    ...hqCells.map((cell) => ({ cell, type: 'hq' as const, garrison: garrison.hq })),
  ];
  const playerStates: PlayerState[] = players.map((player, i) => ({
    id: player.id,
    reserve: gameConfig.start.reserveTroops,
    money: gameConfig.start.money,
    hqCell: hqCells[i] ?? 0,
    pushes: [],
    lastStand: -1,
    eliminatedTurn: -1,
  }));

  return {
    ok: true,
    state: {
      version: GAME_STATE_VERSION,
      mapId: map.id,
      controllableCells: map.controllableCells,
      turn: 0,
      seed,
      rngState: createRng(seed).getState(),
      players: playerStates,
      owner,
      cutTurns: new Array<number>(map.size).fill(0),
      places,
      nextPushId: 1,
      battalions: [],
      nextBattalionId: 1,
      buildings: [],
      structures: [],
      nextStructureId: 1,
      brokenBridges: [],
      options: { combatRandomness: options.combatRandomness },
      diplomacy: initialDiplomacy(playerStates),
      log: [],
      outcome: null,
    },
  };
}
