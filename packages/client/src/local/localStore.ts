/**
 * Sauvegarde du solo hors ligne dans le `localStorage` : une seule partie, son salon, son dernier
 * tour (environ 90 ko de JSON pour 8 joueurs) et l'heure de jeu. Implémente le `GameStore` du
 * serveur, que le `RoomManager` du navigateur remplit comme une base de données ; seul le dernier
 * tour est gardé (pas d'historique ni de journal séparé : l'état contient le journal public).
 */
import { isMapId, type MapId, type PublicEvent } from '@rip/shared';
import type { GameStore, StoredRoom, StoredTurn } from '../../../server/src/store.ts';

/** Le sous-ensemble du `Storage` du navigateur dont on a besoin (remplaçable dans les tests). */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ROOM_KEY = 'rip.v2.solo.room';
const TURN_KEY = 'rip.v2.solo.turn';
const CLOCK_KEY = 'rip.v2.solo.clock';
const SESSION_KEY = 'rip.v2.solo.session';

function read(storage: KeyValueStorage, key: string): unknown {
  try {
    return JSON.parse(storage.getItem(key) ?? 'null') as unknown;
  } catch {
    return null;
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

export class LocalGameStore implements GameStore {
  private readonly storage: KeyValueStorage;
  private readonly now: () => number;

  constructor(storage: KeyValueStorage, now: () => number) {
    this.storage = storage;
    this.now = now;
  }

  saveRoom(room: Omit<StoredRoom, 'state'>): Promise<void> {
    this.storage.setItem(ROOM_KEY, JSON.stringify(room));
    this.saveClock();
    return Promise.resolve();
  }

  saveTurn(roomId: string, turn: StoredTurn): Promise<void> {
    this.storage.setItem(TURN_KEY, JSON.stringify({ roomId, turn }));
    this.saveClock();
    return Promise.resolve();
  }

  loadRooms(): Promise<StoredRoom[]> {
    const room = read(this.storage, ROOM_KEY);
    if (!isRecord(room) || typeof room['id'] !== 'string') return Promise.resolve([]);
    const turn = this.turnOf(room['id']);
    return Promise.resolve([{ ...(room as unknown as StoredRoom), state: turn?.state ?? null }]);
  }

  loadTurns(roomId: string): Promise<StoredTurn[]> {
    const turn = this.turnOf(roomId);
    return Promise.resolve(turn ? [turn] : []);
  }

  loadEvents(roomId: string): Promise<PublicEvent[]> {
    return Promise.resolve([...(this.turnOf(roomId)?.state.log ?? [])]);
  }

  deleteRoom(roomId: string): Promise<void> {
    const room = read(this.storage, ROOM_KEY);
    if (isRecord(room) && room['id'] === roomId) clearLocalSave(this.storage);
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }

  /** Heure de jeu, pour que la partie reprenne là où elle s'est arrêtée. */
  saveClock(): void {
    this.storage.setItem(CLOCK_KEY, String(this.now()));
  }

  private turnOf(roomId: string): StoredTurn | null {
    const saved = read(this.storage, TURN_KEY);
    if (!isRecord(saved) || saved['roomId'] !== roomId || !isRecord(saved['turn'])) return null;
    return saved['turn'] as unknown as StoredTurn;
  }
}

/** Heure de jeu sauvegardée, `null` sans partie. */
export function loadLocalClock(storage: KeyValueStorage): number | null {
  const value = Number(storage.getItem(CLOCK_KEY));
  return storage.getItem(CLOCK_KEY) !== null && Number.isFinite(value) ? value : null;
}

/** Session du joueur dans la partie hors ligne (gardée d'une visite à l'autre). */
export interface LocalSession {
  readonly roomId: string;
  readonly token: string;
}

export function loadLocalSession(storage: KeyValueStorage): LocalSession | null {
  const value = read(storage, SESSION_KEY);
  if (!isRecord(value)) return null;
  const { roomId, token } = value;
  return typeof roomId === 'string' && typeof token === 'string' ? { roomId, token } : null;
}

export function saveLocalSession(storage: KeyValueStorage, session: LocalSession | null): void {
  if (session === null) storage.removeItem(SESSION_KEY);
  else storage.setItem(SESSION_KEY, JSON.stringify(session));
}

/** Carte de la sauvegarde V2, sans interpréter une ancienne sauvegarde V1. */
export function localSaveMap(storage: KeyValueStorage): MapId | null {
  const room = read(storage, ROOM_KEY);
  return isRecord(room) && isMapId(room.map) ? room.map : null;
}

/** Y a-t-il une partie hors ligne à reprendre ? */
export function hasLocalSave(storage: KeyValueStorage): boolean {
  return loadLocalSession(storage) !== null && read(storage, ROOM_KEY) !== null;
}

/** Efface la partie hors ligne (abandon, fin, nouvelle partie). */
export function clearLocalSave(storage: KeyValueStorage): void {
  for (const key of [ROOM_KEY, TURN_KEY, CLOCK_KEY, SESSION_KEY]) storage.removeItem(key);
}
