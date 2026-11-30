/**
 * Banc d'essai des salons sans réseau : connexions fictives, horloge manuelle, boîte de réception
 * par connexion. Partagé par `rooms.test.ts` et `rooms.async.test.ts`.
 */
import {
  canPlaceHq,
  cellCoord,
  cellIndex,
  gameConfig,
  type CellCoord,
  type ClientMessage,
  type GameMode,
  type GameView,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { ManualClock, scaledClock } from '../clock.ts';
import { loadMaps } from '../map.ts';
import { RoomManager } from '../rooms.ts';
import { nodeSecurity } from '../security.ts';
import type { GameStore } from '../store.ts';

/** Toutes les cartes, chargées une fois pour tous les tests ; `map` : Vaour, celle par défaut. */
export const maps = loadMaps();
export const map = maps.vaour;
/** Options d'un salon créé sans rien choisir : Vaour, 8 joueurs, 30 s, première couleur. */
export const DEFAULT_ROOM = {
  map: 'vaour',
  maxPlayers: gameConfig.players.max,
  turnSeconds: gameConfig.clock.realtime.turnSeconds,
  color: 0,
} as const;
export const TURN_MS = gameConfig.clock.realtime.turnSeconds * 1000;
export const PLACEMENT_MS = gameConfig.server.placementSeconds * 1000;
export const MIN_HQ_DISTANCE = gameConfig.start.minHqDistanceMeters / gameConfig.map.cellSizeMeters;

/** Première cellule où un QG peut être posé, en balayant depuis `from`. */
export function validHq(from: CellCoord, others: readonly number[] = []): CellCoord {
  for (let i = cellIndex(map, from); i < map.size; i++) {
    if (canPlaceHq(map, cellCoord(map, i), others)) return cellCoord(map, i);
  }
  throw new Error('Aucune cellule valide.');
}

export const HQ_A = validHq({ x: 30, y: 30 });
export const HQ_B = validHq({ x: 30, y: 105 }, [cellIndex(map, HQ_A)]);
/** Cellule valide en soi, mais trop près du QG de A. */
export const NEAR_A = validHq({ x: HQ_A.x + 3, y: HQ_A.y + 3 });

export type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

export class Harness {
  readonly clock: ManualClock;
  readonly inbox = new Map<string, ServerMessage[]>();
  readonly rooms: RoomManager;
  readonly mode: GameMode;
  private nextConnection = 1;

  constructor(
    seed = 1234,
    options: {
      mode?: GameMode;
      store?: GameStore;
      start?: number;
      clock?: ManualClock;
      /** Horloge accélérée (`scaledClock`) au-dessus de l'horloge manuelle. */
      scale?: number;
    } = {},
  ) {
    this.mode = options.mode ?? 'realtime';
    this.clock = options.clock ?? new ManualClock(options.start ?? 0);
    this.rooms = new RoomManager({
      maps,
      security: nodeSecurity,
      clock: options.scale ? scaledClock(this.clock, options.scale) : this.clock,
      store: options.store,
      seed: () => seed,
      send: (connection, message) => {
        this.inbox.get(connection)?.push(message);
      },
    });
  }

  connect(): string {
    const connection = `c${String(this.nextConnection++)}`;
    this.inbox.set(connection, []);
    this.rooms.connect(connection);
    return connection;
  }

  send(connection: string, message: ClientMessage): void {
    this.rooms.handle(connection, message);
  }

  messages(connection: string): ServerMessage[] {
    return this.inbox.get(connection) ?? [];
  }

  last<T extends ServerMessage['type']>(connection: string, type: T): Of<T> | undefined {
    return this.messages(connection)
      .filter((m): m is Of<T> => m.type === type)
      .at(-1);
  }

  room(connection: string): RoomView {
    const room = this.last(connection, 'room')?.room;
    if (!room) throw new Error(`Pas de salon pour ${connection}.`);
    return room;
  }

  game(connection: string): GameView {
    const view = this.last(connection, 'game')?.view;
    if (!view) throw new Error(`Pas de partie pour ${connection}.`);
    return view;
  }

  errors(connection: string): string[] {
    return this.messages(connection).flatMap((m) => (m.type === 'error' ? [m.code] : []));
  }

  /** Salon de deux joueurs : A le crée, B le rejoint. */
  lobby(): { a: string; b: string; roomId: string } {
    const a = this.connect();
    this.send(a, { type: 'createRoom', name: 'Ana', mode: this.mode, ...DEFAULT_ROOM });
    const roomId = this.room(a).id;
    const b = this.connect();
    this.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
    return { a, b, roomId };
  }

  /** Salon lancé, QG posés et validés : la partie commence. */
  started(): { a: string; b: string; roomId: string } {
    const players = this.lobby();
    this.send(players.a, { type: 'launch' });
    this.send(players.a, { type: 'placeHq', cell: HQ_A });
    this.send(players.b, { type: 'placeHq', cell: HQ_B });
    this.send(players.a, { type: 'setReady', ready: true });
    this.send(players.b, { type: 'setReady', ready: true });
    return players;
  }
}
