/**
 * Validation de forme des messages reçus par le serveur. Un message invalide donne `null` ; un
 * message valide est recopié champ par champ, sans les champs inconnus. Les règles de jeu
 * (cellule franchissable, part de réserve permise…) restent dans la simulation.
 */
import { gameConfig } from '../gameConfig.ts';
import type { Composition, WithdrawCondition } from '../sim/state.ts';
import {
  BATTALION_TYPES,
  HEAVY_BUILDING_TYPES,
  LIGHT_STRUCTURE_TYPES,
  POSTURES,
  type BattalionType,
  type CellCoord,
  type Posture,
} from '../types.ts';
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

/** Identifiant de bataillon : entier positif. */
const isBattalionId = (value: unknown): value is number =>
  Number.isSafeInteger(value) && (value as number) > 0;

/** Composition : un entier borné par type, rien d'autre. */
function parseComposition(value: unknown): Composition | null {
  if (!isRecord(value)) return null;
  const men: Partial<Record<BattalionType, number>> = {};
  for (const type of BATTALION_TYPES) {
    const count = value[type] ?? 0;
    if (!Number.isInteger(count) || (count as number) < 0 || (count as number) > MAX_COORDINATE) {
      return null;
    }
    men[type] = count as number;
  }
  return men as Composition;
}

function parseTypes(value: unknown): BattalionType[] | null {
  if (!Array.isArray(value) || value.length > BATTALION_TYPES.length) return null;
  const types: BattalionType[] = [];
  for (const item of value as unknown[]) {
    const type = BATTALION_TYPES.find((t) => t === item);
    if (type === undefined || types.includes(type)) return null;
    types.push(type);
  }
  return types;
}

function parseWaypoints(value: unknown): CellCoord[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > gameConfig.battalions.movement.maxWaypoints) {
    return null;
  }
  const cells: CellCoord[] = [];
  for (const item of value as unknown[]) {
    const cell = parseCell(item);
    if (cell === null) return null;
    cells.push(cell);
  }
  return cells;
}

const parsePosture = (value: unknown): Posture | null =>
  POSTURES.find((posture) => posture === value) ?? null;

/** Condition de repli bien formée (les bornes sont vérifiées par la simulation). */
function parseWithdraw(value: unknown): WithdrawCondition | null {
  if (!isRecord(value)) return null;
  if (value.kind === 'losses') {
    const share = value.remainingShare;
    return typeof share === 'number' && Number.isFinite(share)
      ? { kind: 'losses', remainingShare: share }
      : null;
  }
  if (value.kind === 'ratio') {
    const { ratio } = value;
    return typeof ratio === 'number' && Number.isFinite(ratio) ? { kind: 'ratio', ratio } : null;
  }
  return null;
}

/** Lieu de repli : une cellule, ou `null` pour le lieu ami le plus proche. */
const parseRetreatTo = (value: unknown): CellCoord | null | undefined =>
  value === null ? null : (parseCell(value) ?? undefined);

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
    case 'recruit': {
      const men = parseComposition(raw.men);
      if (men === null) return null;
      if (raw.at === undefined) return { type: 'recruit', men };
      const at = parseCell(raw.at);
      return at === null ? null : { type: 'recruit', men, at };
    }
    case 'build': {
      const at = parseCell(raw.at);
      const building = HEAVY_BUILDING_TYPES.find((type) => type === raw.building);
      return at === null || building === undefined ? null : { type: 'build', building, at };
    }
    case 'buildLight': {
      const at = parseCell(raw.at);
      const structure = LIGHT_STRUCTURE_TYPES.find((type) => type === raw.structure);
      return at === null || structure === undefined || !isBattalionId(raw.battalion)
        ? null
        : { type: 'buildLight', battalion: raw.battalion, structure, at };
    }
    case 'demolish':
    case 'cancel': {
      const at = parseCell(raw.at);
      if (at === null) return null;
      if (raw.battalion === undefined) return { type: raw.type, at };
      return isBattalionId(raw.battalion) ? { type: raw.type, at, battalion: raw.battalion } : null;
    }
    case 'move': {
      const destination = parseCell(raw.destination);
      const waypoints = parseWaypoints(raw.waypoints);
      if (!isBattalionId(raw.battalion) || destination === null || waypoints === null) return null;
      const move: Extract<ClientMessage, { type: 'move' }> = {
        type: 'move',
        battalion: raw.battalion,
        destination,
        waypoints,
      };
      let arrivalPosture: Posture | undefined;
      if (raw.arrivalPosture !== undefined) {
        const posture = parsePosture(raw.arrivalPosture);
        if (posture === null) return null;
        arrivalPosture = posture;
      }
      let withdraw: WithdrawCondition | undefined;
      if (raw.withdraw !== undefined) {
        const parsed = parseWithdraw(raw.withdraw);
        if (parsed === null) return null;
        withdraw = parsed;
      }
      let retreatTo: CellCoord | null | undefined;
      if (raw.retreatTo !== undefined) {
        retreatTo = parseRetreatTo(raw.retreatTo);
        if (retreatTo === undefined) return null;
      }
      return {
        ...move,
        ...(arrivalPosture === undefined ? {} : { arrivalPosture }),
        ...(withdraw === undefined ? {} : { withdraw }),
        ...(retreatTo === undefined ? {} : { retreatTo }),
      };
    }
    case 'setWithdraw': {
      const withdraw = parseWithdraw(raw.withdraw);
      const retreatTo = parseRetreatTo(raw.retreatTo);
      return !isBattalionId(raw.battalion) || withdraw === null || retreatTo === undefined
        ? null
        : { type: 'setWithdraw', battalion: raw.battalion, withdraw, retreatTo };
    }
    case 'split': {
      const types = parseTypes(raw.types ?? []);
      const { share } = raw;
      return !isBattalionId(raw.battalion) ||
        types === null ||
        typeof share !== 'number' ||
        !Number.isFinite(share)
        ? null
        : { type: 'split', battalion: raw.battalion, share, types };
    }
    case 'merge':
      return isBattalionId(raw.battalion) && isBattalionId(raw.into)
        ? { type: 'merge', battalion: raw.battalion, into: raw.into }
        : null;
    case 'setPosture': {
      const posture = parsePosture(raw.posture);
      return !isBattalionId(raw.battalion) || posture === null
        ? null
        : { type: 'setPosture', battalion: raw.battalion, posture };
    }
    default:
      return null;
  }
}
