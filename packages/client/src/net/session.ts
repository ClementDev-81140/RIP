/**
 * Session du joueur dans l'onglet : lien du salon dans l'adresse (`?salle=…`) et jeton dans le
 * `sessionStorage`, propre à l'onglet. Un rechargement reprend la partie ; deux onglets du même
 * navigateur peuvent jouer deux joueurs différents.
 */
import { isRoomId } from '@rip/shared';

const STORAGE_KEY = 'rip.session';
const NAME_KEY = 'rip.name';
const ROOM_PARAM = 'salle';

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
