/**
 * Banc d'essai des salons V2 sans réseau : connexions fictives, horloge manuelle, boîte de
 * réception par connexion. Partagé par `roomsV2.test.ts`.
 */
import {
  gameConfig,
  type ClientMessageV2,
  type GameMode,
  type GameViewV2,
  type RoomViewV2,
  type ServerMessageV2,
} from '@rip/shared';
import { ManualClock, scaledClock } from '../clock.ts';
import { loadMapsV2 } from '../mapV2.ts';
import { RoomManagerV2 } from '../roomsV2.ts';
import { nodeSecurity } from '../security.ts';
import { MemoryGameStoreV2, type GameStoreV2 } from '../storeV2.ts';

/** Toutes les cartes V2, chargées une fois pour tous les tests ; `map` : Vaour, celle par défaut. */
export const mapsV2 = loadMapsV2();
export const map = mapsV2.vaour;
/** Options d'un salon créé sans rien choisir : Vaour, 8 joueurs, 30 s, première couleur. */
export const DEFAULT_ROOM_V2 = {
  map: 'vaour',
  maxPlayers: gameConfig.players.max,
  turnSeconds: gameConfig.clock.realtime.turnSeconds,
  color: 0,
} as const;
export const TURN_MS_V2 = gameConfig.clock.realtime.turnSeconds * 1000;
export const PLACEMENT_MS_V2 = gameConfig.server.placementSeconds * 1000;

export type OfV2<T extends ServerMessageV2['type']> = Extract<ServerMessageV2, { type: T }>;

export class HarnessV2 {
  readonly clock: ManualClock;
  readonly inbox = new Map<string, ServerMessageV2[]>();
  readonly rooms: RoomManagerV2;
  readonly store: MemoryGameStoreV2;
  readonly mode: GameMode;
  private nextConnection = 1;

  constructor(
    seed = 1234,
    options: {
      mode?: GameMode;
      store?: GameStoreV2;
      start?: number;
      clock?: ManualClock;
      scale?: number;
    } = {},
  ) {
    this.mode = options.mode ?? 'realtime';
    this.clock = options.clock ?? new ManualClock(options.start ?? 0);
    this.store = options.store instanceof MemoryGameStoreV2 ? options.store : new MemoryGameStoreV2();
    this.rooms = new RoomManagerV2({
      maps: mapsV2,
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

  send(connection: string, message: ClientMessageV2): void {
    this.rooms.handle(connection, message);
  }

  messages(connection: string): ServerMessageV2[] {
    return this.inbox.get(connection) ?? [];
  }

  last<T extends ServerMessageV2['type']>(connection: string, type: T): OfV2<T> | undefined {
    return this.messages(connection)
      .filter((m): m is OfV2<T> => m.type === type)
      .at(-1);
  }

  room(connection: string): RoomViewV2 {
    const room = this.last(connection, 'room')?.room;
    if (!room) throw new Error(`Pas de salon pour ${connection}.`);
    return room;
  }

  game(connection: string): GameViewV2 {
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
