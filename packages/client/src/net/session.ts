/**
 * Session du joueur dans l'onglet : lien du salon dans l'adresse (`?salle=…`) et jeton dans le
 * `sessionStorage`, propre à l'onglet. Un rechargement reprend la partie ; deux onglets du même
 * navigateur peuvent jouer deux joueurs différents.
 *
 * Depuis le jalon M9, les parties du navigateur sont aussi gardées dans le `localStorage`
 * (« Mes parties ») : une partie asynchrone dure deux jours et demi, on ferme le navigateur et on
 * la reprend depuis l'accueil. Pas de compte avant M10 : le jeton est la seule clé.
 */
import { GAME_MODES, isRoomId, type GameMode } from '@rip/shared';

const STORAGE_KEY = 'rip.session';
const NAME_KEY = 'rip.name';
const ROOM_PARAM = 'salle';
const GAMES_KEY = 'rip.games';
/** Parties gardées (les plus récentes). */
const KEPT_GAMES = 8;

export interface StoredSession {
  readonly roomId: string;
  readonly token: string;
}

export function loadSession(): StoredSession | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? 'null') as unknown;
    if (typeof value !== 'object' || value === null) return null;
    const { roomId, token } = value as Record<string, unknown>;
    return isRoomId(roomId) && typeof token === 'string' ? { roomId, token } : null;
  } catch {
    return null;
  }
}

export function saveSession(session: StoredSession | null): void {
  if (session === null) sessionStorage.removeItem(STORAGE_KEY);
  else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(session));
}

/** Salon indiqué dans l'adresse, s'il a la forme d'un lien de salon. */
export function roomFromUrl(): string | null {
  const id = new URLSearchParams(window.location.search).get(ROOM_PARAM);
  return isRoomId(id) ? id : null;
}

/** Met (ou retire) le salon dans l'adresse, sans recharger la page. */
export function setRoomInUrl(roomId: string | null): void {
  const url = new URL(window.location.href);
  if (roomId === null) url.searchParams.delete(ROOM_PARAM);
  else url.searchParams.set(ROOM_PARAM, roomId);
  window.history.replaceState(null, '', url);
}

/** Lien à partager pour rejoindre le salon. */
export function roomLink(roomId: string): string {
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set(ROOM_PARAM, roomId);
  return url.toString();
}

/** Extrait l'identifiant d'un lien collé (ou l'identifiant seul). */
export function roomIdFromInput(input: string): string | null {
  const trimmed = input.trim();
  if (isRoomId(trimmed)) return trimmed;
  try {
    const id = new URL(trimmed).searchParams.get(ROOM_PARAM);
    return isRoomId(id) ? id : null;
  } catch {
    return null;
  }
}

/** Dernier nom saisi (confort, rien de secret). */
export const loadName = (): string => localStorage.getItem(NAME_KEY) ?? '';
export const saveName = (name: string): void => {
  localStorage.setItem(NAME_KEY, name);
};

/** Une partie du navigateur, pour la reprendre depuis l'accueil. */
export interface SavedGame extends StoredSession {
  readonly name: string;
  readonly mode: GameMode;
  /** Partie solo (contre des bots). */
  readonly solo: boolean;
  /** Dernière visite (`Date.now()`). */
  readonly savedAt: number;
}

function isSavedGame(value: unknown): value is SavedGame {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    isRoomId(v.roomId) &&
    typeof v.token === 'string' &&
    typeof v.name === 'string' &&
    GAME_MODES.includes(v.mode as GameMode) &&
    typeof v.solo === 'boolean' &&
    typeof v.savedAt === 'number'
  );
}

/** Parties gardées, de la plus récente à la plus ancienne. */
export function loadGames(): SavedGame[] {
  try {
    const value = JSON.parse(localStorage.getItem(GAMES_KEY) ?? '[]') as unknown;
    return Array.isArray(value)
      ? value.filter(isSavedGame).sort((a, b) => b.savedAt - a.savedAt)
      : [];
  } catch {
    return [];
  }
}

/** Ajoute ou met à jour une partie (même salon : la plus récente remplace l'ancienne). */
export function rememberGame(game: SavedGame): void {
  const games = [game, ...loadGames().filter((g) => g.roomId !== game.roomId)];
  localStorage.setItem(GAMES_KEY, JSON.stringify(games.slice(0, KEPT_GAMES)));
}

/** Oublie une partie (quittée, ou que le serveur ne connaît plus). */
export function forgetGame(roomId: string): void {
  localStorage.setItem(GAMES_KEY, JSON.stringify(loadGames().filter((g) => g.roomId !== roomId)));
}
