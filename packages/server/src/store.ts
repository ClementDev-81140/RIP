/**
 * Persistance des parties V2 (GDD v2 « Persistance »). `RoomManager` reste en mémoire et
 * synchrone ; il écrit ses changements dans un `GameStore` et relit tout au démarrage.
 * Implémentation en mémoire (tests, CI, développement sans base) ; une implémentation PostgreSQL
 * par Prisma suit le même modèle (`prismaStore.ts`, production).
 *
 * Ce qui est gardé : le salon, ses options et ses joueurs avec leur couleur (empreinte du jeton
 * seulement, jamais le jeton), les ordres en attente, l'état de partie V2 sérialisé après chaque
 * tour (de quoi reprendre et rejouer), et le journal public.
 */
import type {
  BotProfile,
  GameMode,
  MapId,
  Order,
  OrderErrorCode,
  PlayerId,
  PublicEvent,
  RoomPhase,
} from '@rip/shared';

export interface StoredPlayer {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
  /** Empreinte SHA-256 du jeton de session ; `null` après un départ. */
  readonly tokenDigest: string | null;
  /** Index de la position de départ choisie, -1 si non choisie. */
  readonly startIndex: number;
  readonly ready: boolean;
  readonly left: boolean;
  readonly lastSeenAt: number | null;
  readonly bot: BotProfile | null;
}

/** Ce qu'il faut du dernier tour résolu pour le montrer (combats, refus). */
export interface StoredLastTurn {
  readonly battles: readonly import('@rip/shared').BattleReport[];
  readonly rejected: Readonly<Record<string, readonly OrderErrorCode[]>>;
}

export interface StoredRoom {
  readonly id: string;
  readonly seed: number;
  readonly mode: GameMode;
  readonly map: MapId;
  readonly maxPlayers: number;
  readonly turnSeconds: number;
  readonly phase: RoomPhase;
  readonly creator: PlayerId;
  readonly nextPlayerNumber: number;
  readonly phaseEndsAt: number | null;
  readonly players: readonly StoredPlayer[];
  /** Ordres acceptés pour le prochain tour, dans l'ordre d'arrivée. */
  readonly pending: readonly Order[];
  readonly lastTurn: StoredLastTurn | null;
  readonly pings: Readonly<Record<string, number>>;
  readonly endedAt: number | null;
  /** État courant : le dernier tour enregistré par `saveTurn`. */
  readonly state: import('@rip/shared').GameState | null;
}

/** Un tour enregistré : l'état après sa résolution (tour 0 : état initial) et ses ordres. */
export interface StoredTurn {
  readonly turn: number;
  readonly state: import('@rip/shared').GameState;
  readonly orders: readonly Order[];
}

export interface GameStore {
  saveRoom(room: Omit<StoredRoom, 'state'>): Promise<void>;
  saveTurn(roomId: string, turn: StoredTurn, events: readonly PublicEvent[]): Promise<void>;
  loadRooms(): Promise<StoredRoom[]>;
  loadTurns(roomId: string): Promise<StoredTurn[]>;
  loadEvents(roomId: string): Promise<PublicEvent[]>;
  deleteRoom(roomId: string): Promise<void>;
  close(): Promise<void>;
}

/** Copie par JSON : ce que la base garderait, sans partage de référence avec l'appelant. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Implémentation en mémoire : tests, CI et développement sans base de données. */
export class MemoryGameStore implements GameStore {
  private readonly rooms = new Map<string, Omit<StoredRoom, 'state'>>();
  private readonly turns = new Map<string, StoredTurn[]>();
  private readonly events = new Map<string, PublicEvent[]>();
  /** Nombre d'écritures (tests). */
  writes = 0;

  saveRoom(room: Omit<StoredRoom, 'state'>): Promise<void> {
    this.writes++;
    this.rooms.set(room.id, copy(room));
    return Promise.resolve();
  }

  saveTurn(roomId: string, turn: StoredTurn, events: readonly PublicEvent[]): Promise<void> {
    this.writes++;
    const turns = (this.turns.get(roomId) ?? []).filter((t) => t.turn !== turn.turn);
    this.turns.set(
      roomId,
      [...turns, copy(turn)].sort((a, b) => a.turn - b.turn),
    );
    this.events.set(roomId, [...(this.events.get(roomId) ?? []), ...copy(events)]);
    return Promise.resolve();
  }

  loadRooms(): Promise<StoredRoom[]> {
    return Promise.resolve(
      [...this.rooms.values()].map((room) => ({
        ...copy(room),
        state: copy(this.turns.get(room.id)?.at(-1)?.state ?? null),
      })),
    );
  }

  loadTurns(roomId: string): Promise<StoredTurn[]> {
    return Promise.resolve(copy(this.turns.get(roomId) ?? []));
  }

  loadEvents(roomId: string): Promise<PublicEvent[]> {
    return Promise.resolve(copy(this.events.get(roomId) ?? []));
  }

  deleteRoom(roomId: string): Promise<void> {
    this.writes++;
    this.rooms.delete(roomId);
    this.turns.delete(roomId);
    this.events.delete(roomId);
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
