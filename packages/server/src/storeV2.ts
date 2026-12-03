/**
 * Persistance des parties V2 (GDD v2 « Persistance »). `RoomManagerV2` reste en mémoire et
 * synchrone ; il écrit ses changements dans un `GameStoreV2` et relit tout au démarrage.
 * Implémentation en mémoire (tests, CI, développement sans base) ; une implémentation PostgreSQL
 * par Prisma suit le même modèle (`prismaStoreV2.ts`, production).
 *
 * Ce qui est gardé : le salon, ses options et ses joueurs avec leur couleur (empreinte du jeton
 * seulement, jamais le jeton), les ordres en attente, l'état de partie V2 sérialisé après chaque
 * tour (de quoi reprendre et rejouer), et le journal public.
 */
import type {
  BotProfile,
  GameMode,
  MapId,
  OrderV2,
  OrderErrorCodeV2,
  PlayerId,
  PublicEventV2,
  RoomPhase,
} from '@rip/shared';

export interface StoredPlayerV2 {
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
export interface StoredLastTurnV2 {
  readonly battles: readonly import('@rip/shared').BattleReportV2[];
  readonly rejected: Readonly<Record<string, readonly OrderErrorCodeV2[]>>;
}

export interface StoredRoomV2 {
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
  readonly players: readonly StoredPlayerV2[];
  /** Ordres acceptés pour le prochain tour, dans l'ordre d'arrivée. */
  readonly pending: readonly OrderV2[];
  readonly lastTurn: StoredLastTurnV2 | null;
  readonly pings: Readonly<Record<string, number>>;
  readonly endedAt: number | null;
  /** État courant : le dernier tour enregistré par `saveTurn`. */
  readonly state: import('@rip/shared').GameStateV2 | null;
}

/** Un tour enregistré : l'état après sa résolution (tour 0 : état initial) et ses ordres. */
export interface StoredTurnV2 {
  readonly turn: number;
  readonly state: import('@rip/shared').GameStateV2;
  readonly orders: readonly OrderV2[];
}

export interface GameStoreV2 {
  saveRoom(room: Omit<StoredRoomV2, 'state'>): Promise<void>;
  saveTurn(roomId: string, turn: StoredTurnV2, events: readonly PublicEventV2[]): Promise<void>;
  loadRooms(): Promise<StoredRoomV2[]>;
  loadTurns(roomId: string): Promise<StoredTurnV2[]>;
  loadEvents(roomId: string): Promise<PublicEventV2[]>;
  deleteRoom(roomId: string): Promise<void>;
  close(): Promise<void>;
}

/** Copie par JSON : ce que la base garderait, sans partage de référence avec l'appelant. */
function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

/** Implémentation en mémoire : tests, CI et développement sans base de données. */
export class MemoryGameStoreV2 implements GameStoreV2 {
  private readonly rooms = new Map<string, Omit<StoredRoomV2, 'state'>>();
  private readonly turns = new Map<string, StoredTurnV2[]>();
  private readonly events = new Map<string, PublicEventV2[]>();
  /** Nombre d'écritures (tests). */
  writes = 0;

  saveRoom(room: Omit<StoredRoomV2, 'state'>): Promise<void> {
    this.writes++;
    this.rooms.set(room.id, copy(room));
    return Promise.resolve();
  }

  saveTurn(roomId: string, turn: StoredTurnV2, events: readonly PublicEventV2[]): Promise<void> {
    this.writes++;
    const turns = (this.turns.get(roomId) ?? []).filter((t) => t.turn !== turn.turn);
    this.turns.set(
      roomId,
      [...turns, copy(turn)].sort((a, b) => a.turn - b.turn),
    );
    this.events.set(roomId, [...(this.events.get(roomId) ?? []), ...copy(events)]);
    return Promise.resolve();
  }

  loadRooms(): Promise<StoredRoomV2[]> {
    return Promise.resolve(
      [...this.rooms.values()].map((room) => ({
        ...copy(room),
        state: copy(this.turns.get(room.id)?.at(-1)?.state ?? null),
      })),
    );
  }

  loadTurns(roomId: string): Promise<StoredTurnV2[]> {
    return Promise.resolve(copy(this.turns.get(roomId) ?? []));
  }

  loadEvents(roomId: string): Promise<PublicEventV2[]> {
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
