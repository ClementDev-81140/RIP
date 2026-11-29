/**
 * Validation de forme des messages reçus par le serveur. Un message invalide donne `null` ; un
 * message valide est recopié champ par champ, sans les champs inconnus. Les règles de jeu
 * (cellule franchissable, part de réserve permise…) restent dans la simulation.
 */
import { gameConfig } from '../gameConfig.ts';
import type { CellCoord } from '../types.ts';
import type { ClientMessage } from './protocol.ts';

/** Borne large des coordonnées : la simulation vérifie ensuite qu'elles sont dans la carte. */
const MAX_COORDINATE = 1 << 16;

/** Identifiants aléatoires en base64url (lien de salon, jeton de session). */
const isRandomId = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' &&
  value.length === Math.ceil((bytes * 4) / 3) &&
  /^[A-Za-z0-9_-]+$/.test(value);

export const isRoomId = (value: unknown): value is string =>
  isRandomId(value, gameConfig.server.roomIdBytes);

const isToken = (value: unknown): value is string =>
  isRandomId(value, gameConfig.server.sessionTokenBytes);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function parseCell(value: unknown): CellCoord | null {
  if (!isRecord(value)) return null;
  const { x, y } = value;
  if (!Number.isInteger(x) || !Number.isInteger(y)) return null;
  const cell = { x: x as number, y: y as number };
  return Math.abs(cell.x) <= MAX_COORDINATE && Math.abs(cell.y) <= MAX_COORDINATE ? cell : null;
}

/** Nom de joueur nettoyé : espaces réduits, sans caractère de contrôle, longueur bornée. */
export function cleanPlayerName(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4 * gameConfig.server.playerNameMaxLength) {
    return null;
  }
  // Caractères de contrôle (\p{Cc}) retirés, espaces réduits ; longueur en points de code.
  const name = value
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const length = Array.from(name).length;
  return length >= 1 && length <= gameConfig.server.playerNameMaxLength ? name : null;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'createRoom': {
      const name = cleanPlayerName(raw.name);
      return name === null ? null : { type: 'createRoom', name };
    }
    case 'joinRoom': {
      const name = cleanPlayerName(raw.name);
      return name === null || !isRoomId(raw.roomId)
        ? null
        : { type: 'joinRoom', roomId: raw.roomId, name };
    }
    case 'resume':
      return isRoomId(raw.roomId) && isToken(raw.token)
        ? { type: 'resume', roomId: raw.roomId, token: raw.token }
        : null;
    case 'leaveRoom':
      return { type: 'leaveRoom' };
    case 'launch':
      return { type: 'launch' };
    case 'placeHq': {
      const cell = parseCell(raw.cell);
      return cell === null ? null : { type: 'placeHq', cell };
    }
    case 'setReady':
      return typeof raw.ready === 'boolean' ? { type: 'setReady', ready: raw.ready } : null;
    case 'expand': {
      const target = parseCell(raw.target);
      const { share } = raw;
      return target === null || typeof share !== 'number' || !Number.isFinite(share)
        ? null
        : { type: 'expand', target, share };
    }
    default:
      return null;
  }
}
