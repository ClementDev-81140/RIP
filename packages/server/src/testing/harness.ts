/**
 * Banc d'essai des salons V2 sans réseau : connexions fictives, horloge manuelle, boîte de
 * réception par connexion. Partagé par `rooms.test.ts`.
 */
import {
  gameConfig,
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
import { MemoryGameStore, type GameStore } from '../store.ts';

/** Toutes les cartes V2, chargées une fois pour tous les tests ; `map` : Vaour, celle par défaut. */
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

export type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

export class Harness {
  readonly clock: ManualClock;
  readonly inbox = new Map<string, ServerMessage[]>();
  readonly rooms: RoomManager;
  readonly store: MemoryGameStore;
  readonly mode: GameMode;
  private nextConnection = 1;

  constructor(
    seed = 1234,
    options: {
      mode?: GameMode;
      store?: GameStore;
      start?: number;
      clock?: ManualClock;
      scale?: number;
    } = {},
  ) {
    this.mode = options.mode ?? 'realtime';
    this.clock = options.clock ?? new ManualClock(options.start ?? 0);
    this.store = options.store instanceof MemoryGameStore ? options.store : new MemoryGameStore();
    this.rooms = new RoomManager({
      maps: maps,
      security: nodeSecurity,
      clock: options.scale ? scaledClock(this.clock, options.scale) : this.clock,
      store: this.store,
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

  /** Avance l'horloge et déclenche les minuteries échues (résolution des tours). */
  advance(ms: number): void {
    this.clock.advance(ms);
  }
}
