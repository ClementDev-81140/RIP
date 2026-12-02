/**
 * Persistance des parties (jalon M9). `RoomManager` reste en mémoire et synchrone ; il écrit ses
 * changements dans un `GameStore` et relit tout au démarrage. Deux implémentations : en mémoire
 * (tests, CI, développement sans base) et PostgreSQL par Prisma (`prismaStore.ts`, production).
 *
 * Ce qui est gardé : le salon, ses options (carte, joueurs au plus, durée du tour) et ses joueurs
 * avec leur couleur (empreinte du jeton seulement, jamais le jeton), les
 * ordres en attente, l'état de partie sérialisé après chaque tour (de quoi reprendre et rejouer)
 * avec les ordres résolus, et le journal public.
 */
import type {
  BattalionTrack,
  BotProfile,
  CombatReport,
  GameMode,
  GameState,
  MapId,
  Order,
  OrderErrorCode,
  PlayerId,
  PublicEvent,
  RoomPhase,
  StructureEvent,
} from '@rip/shared';

export interface StoredPlayer {
  readonly id: PlayerId;
  readonly name: string;
  /** Couleur choisie (0 à 7, jalon M10-bis). */
  readonly color: number;
  /** Empreinte SHA-256 du jeton de session, en hexadécimal ; `null` après un départ. */
  readonly tokenDigest: string | null;
  readonly hq: number | null;
  readonly ready: boolean;
  readonly left: boolean;
  /** Dernière déconnexion connue (ms depuis l'époque), `null` si jamais vu déconnecté. */
  readonly lastSeenAt: number | null;
  /** Bot de jeu et sa configuration, `null` pour un humain. */
  readonly bot: BotProfile | null;
}

/** Ce qu'il faut du dernier tour résolu pour le montrer (rejeu, combats, refus). */
export interface StoredLastTurn {
  readonly tracks: readonly BattalionTrack[];
  readonly combats: readonly CombatReport[];
  readonly structureEvents: readonly StructureEvent[];
  readonly rejected: Readonly<Record<string, readonly OrderErrorCode[]>>;
}

export interface StoredRoom {
  readonly id: string;
  readonly seed: number;
  readonly mode: GameMode;
  /** Options de partie (jalon M10-bis) : carte, joueurs au plus, durée d'un tour en temps réel. */
  readonly map: MapId;
  readonly maxPlayers: number;
  readonly turnSeconds: number;
  readonly phase: RoomPhase;
  readonly creator: PlayerId;
  readonly nextPlayerNumber: number;
  /** Fin de la phase en cours (ms depuis l'époque). */
  readonly phaseEndsAt: number | null;
  readonly players: readonly StoredPlayer[];
  /** Ordres acceptés pour le prochain tour, dans l'ordre d'arrivée. */
  readonly pending: readonly Order[];
  readonly lastTurn: StoredLastTurn | null;
  /** Pings déjà posés ce tour-ci, par joueur (asynchrone : 3 par tour). */
  readonly pings: Readonly<Record<string, number>>;
  readonly endedAt: number | null;
  /** État courant : le dernier tour enregistré par `saveTurn` (relu par `loadRooms`). */
  readonly state: GameState | null;
}

/** Un tour enregistré : l'état après sa résolution (tour 0 : état initial) et ses ordres. */
export interface StoredTurn {
  readonly turn: number;
  readonly state: GameState;
  readonly orders: readonly Order[];
}

export interface GameStore {
  /** Salon, joueurs et ordres en attente (l'état de partie passe par `saveTurn`). */
  saveRoom(room: Omit<StoredRoom, 'state'>): Promise<void>;
  /** Enregistre un tour et les nouvelles lignes du journal public. */
  saveTurn(roomId: string, turn: StoredTurn, events: readonly PublicEvent[]): Promise<void>;
  /** Tous les salons gardés, avec leur dernier état. */
  loadRooms(): Promise<StoredRoom[]>;
  /** Historique d'une partie, du tour 0 au dernier (rejeu, outils). */
  loadTurns(roomId: string): Promise<StoredTurn[]>;
  /** Journal public complet d'une partie. */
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
