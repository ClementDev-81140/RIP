/** Sessions du navigateur pour reprendre un salon en ligne, sans compte (Q82). */
import { isMapId, gameConfig, type GameMode, type MapId } from '@rip/shared';

const KEY = 'rip.v2.games';
const LIMIT = 8;
export interface SavedGame {
  readonly roomId: string;
  readonly token: string;
  readonly name: string;
  readonly map: MapId;
  readonly mode: GameMode;
  readonly savedAt: number;
}
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}
function valid(value: unknown): value is SavedGame {
  if (!value || typeof value !== 'object') return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.roomId === 'string' &&
    v.roomId.length === Math.ceil((gameConfig.server.roomIdBytes * 4) / 3) &&
    /^[A-Za-z0-9_-]+$/.test(v.roomId) &&
    typeof v.token === 'string' &&
    typeof v.name === 'string' &&
    isMapId(v.map) &&
    (v.mode === 'realtime' || v.mode === 'async') &&
    typeof v.savedAt === 'number'
  );
}
export function loadGames(storage: StorageLike): SavedGame[] {
  try {
    const data: unknown = JSON.parse(storage.getItem(KEY) ?? '[]');
    return Array.isArray(data) ? data.filter(valid).sort((a, b) => b.savedAt - a.savedAt) : [];
  } catch {
    return [];
  }
}
export function rememberGame(storage: StorageLike, game: SavedGame): SavedGame[] {
  const games = [game, ...loadGames(storage).filter((item) => item.roomId !== game.roomId)].slice(
    0,
    LIMIT,
  );
  storage.setItem(KEY, JSON.stringify(games));
  return games;
}
export function forgetGame(storage: StorageLike, roomId: string): SavedGame[] {
  const games = loadGames(storage).filter((item) => item.roomId !== roomId);
  storage.setItem(KEY, JSON.stringify(games));
  return games;
}
