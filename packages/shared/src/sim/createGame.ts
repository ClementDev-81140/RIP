/**
 * Création de partie V2 (GDD v2 « Joueurs, départ et placement », « Forces de départ »).
 *
 * Le placement n'est plus secret : les positions de départ sont prédéfinies et visibles de tous.
 * Le joueur choisit une position libre (premier arrivé, premier servi) ou la tire au sort.
 * Chaque joueur part avec 4 bataillons sur sa zone de QG, 200 Argent, le territoire du QG et ses
 * 4 voisines, et une garnison de 200 hommes au QG.
 */
import { createRng } from '../rng.ts';
import { gameConfig } from '../gameConfig.ts';
import type { PlayerId, ZoneState } from '../types.ts';
import { emptyComposition } from './battalions.ts';
import { forEachZoneNeighbor, type SimZoneMap } from './zoneMap.ts';
import {
  GAME_STATE_VERSION_,
  type PlayerState,
  type SetupError,
  type SetupResult,
  type GarrisonState,
} from './state.ts';
/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}

/**
 * Crée l'état initial d'une partie V2. Lève une erreur typée (pas d'exception) pour une donnée
 * de joueur invalide. Le placement des QG se fait sur les positions de départ prédéfinies.
 */
export function createGame(
  map: SimZoneMap,
  players: readonly { readonly id: PlayerId; readonly startIndex: number }[],
  seed: number,
  options: { readonly turnLimit: number | null; readonly combatRandomness: boolean } = {
    turnLimit: null,
    combatRandomness: gameConfig.v2.battle.randomness.enabledByDefault,
  },
): SetupResult {
  const error = validateSetup(map, players, seed);
  if (error !== null) {
    return { ok: false, error };
  }

  const rng = createRng(seed);
  const numPlayers = players.length;

  // Propriétaire de chaque zone (0 neutre) et état de zone (GDD v2 « Conquête »).
  const owner = new Array<number>(map.size).fill(0);
  const zoneState: ZoneState[] = new Array<ZoneState>(map.size).fill('neutral');
  const cutTurns = new Array<number>(map.size).fill(0);

  // Attribution des propriétaires : joueur d'indice i -> i + 1. Territoire de départ = zone du
  // QG et ses 4 voisines (GDD v2 « Forces de départ »).
  const playersState: PlayerState[] = [];
  for (let i = 0; i < players.length; i++) {
    const hqZone = at(map.startPositions, at(players, i).startIndex).zone;
    const ownerId = i + 1;
    owner[hqZone] = ownerId;
    zoneState[hqZone] = 'owned';
    forEachZoneNeighbor(map, hqZone, (n) => {
      if (owner[n] === 0) {
        owner[n] = ownerId;
        zoneState[n] = 'owned';
      }
    });
    playersState.push({
      id: at(players, i).id,
      money: gameConfig.v2.battalions.start.money,
      hqZone,
      lastStand: -1,
      dominationTurns: 0,
      victoryPoints: 0,
      eliminatedTurn: -1,
      startIndex: at(players, i).startIndex,
    });
  }

  // Bataillons de départ : la configuration décrit la composition d'un joueur (2 infanterie,
  // 1 cavalerie, 1 éclaireurs). On la répète pour chacun sur sa zone de QG.
  const allBattalions = [];
  let id = 0;
  for (let i = 0; i < players.length; i++) {
    const hqZone = at(map.startPositions, at(players, i).startIndex).zone;
    for (const entry of gameConfig.v2.battalions.start.battalions) {
      const type = entry.type;
      const men = emptyComposition();
      men[type] = entry.men;
      allBattalions.push({
        id: id++,
        owner: i,
        men,
        zone: hqZone,
        path: [],
        progress: 0,
        movementLeft: 0,
        arrivalPosture: null,
        lastChoice: null,
        defaultChoice: 'attack' as const,
        fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
        routed: false,
        holdingTurns: 0,
        battleStartMen: entry.men,
        pendingLoss: 0,
        experience: 0,
        disorganized: false,
      });
    }
  }

  // Garnisons des lieux (GDD v2 « Lieux et garnisons ») : chaque lieu a une milice.
  const garrisons: GarrisonState[] = playersState.map((player) => ({
    zone: player.hqZone,
    type: 'hq',
    men: gameConfig.v2.battalions.start.hqGarrison,
    max: gameConfig.v2.battalions.start.hqGarrison,
  }));
  for (const place of map.places) {
    const max = gameConfig.v2.conquest.garrison[place.type];
    garrisons.push({ zone: place.zone, type: place.type, men: max, max });
  }

  return {
    ok: true,
    state: {
      version: GAME_STATE_VERSION_,
      mapId: map.id,
      turn: 0,
      seed,
      rngState: rng.getState(),
      players: playersState,
      owner,
      zoneState,
      cutTurns,
      battalions: allBattalions,
      nextBattalionId: id,
      buildings: [],
      nextBuildingId: 0,
      structures: [],
      nextStructureId: 0,
      garrisons,
      disputed: [],
      recruits: [],
      moves: [],
      diplomacy: {
        pacts: [],
        proposals: [],
        proposalCooldowns: [],
        betrayalCooldowns: [],
        betrayals: new Array(numPlayers).fill(0),
        inactive: new Array(numPlayers).fill(false),
        betrayalPenalties: [],
      },
      log: [],
      outcome: null,
      turnLimit: options.turnLimit,
      combatRandomness: options.combatRandomness,
    },
  };
}

/** Vérifie la configuration de la partie. Renvoie la première erreur, ou `null` si tout va bien. */
function validateSetup(
  map: SimZoneMap,
  players: readonly { readonly id: PlayerId; readonly startIndex: number }[],
  seed: number,
): SetupError | null {
  if (!Number.isInteger(seed) || seed < 0) {
    return { code: 'invalidSeed', message: 'Graine invalide.' };
  }
  if (players.length < gameConfig.players.min || players.length > gameConfig.players.max) {
    return {
      code: 'playerCount',
      message: `Nombre de joueurs hors limites (${String(players.length)}).`,
    };
  }
  const seen = new Set<PlayerId>();
  for (const player of players) {
    if (seen.has(player.id)) {
      return { code: 'duplicatePlayer', message: 'Joueur en double.' };
    }
    seen.add(player.id);
  }
  for (const player of players) {
    if (map.startPositions[player.startIndex] === undefined) {
      return { code: 'invalidStart', message: 'Position de départ inexistante.' };
    }
  }
  // Capacité : le nombre de positions de départ doit suffire (GDD v2 « Positions »).
  if (players.length > map.startPositions.length) {
    return { code: 'capacity', message: 'Trop de joueurs pour les positions de départ.' };
  }
  return null;
}
