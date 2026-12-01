/**
 * Validation de forme des messages reçus par le serveur. Un message invalide donne `null` ; un
 * message valide est recopié champ par champ, sans les champs inconnus. Les règles de jeu
 * (cellule franchissable, part de réserve permise…) restent dans la simulation.
 */
import { gameConfig } from '../gameConfig.ts';
import {
  DEFAULT_MAP_ID,
  isMapId,
  isPlayerColor,
  isTurnSeconds,
  mapCapacity,
  type MapId,
} from '../maps.ts';
import type { Composition, WithdrawCondition } from '../sim/state.ts';
import {
  BATTALION_TYPES,
  HEAVY_BUILDING_TYPES,
  LIGHT_STRUCTURE_TYPES,
  POSTURES,
  type BattalionType,
  type CellCoord,
  type PlayerId,
  type Posture,
} from '../types.ts';
import { EMOJIS, PHRASE_IDS, PING_PHRASES, type EmojiId, type PhraseId } from './phrases.ts';
import {
  BOT_DIFFICULTIES,
  BOT_PERSONALITIES,
  GAME_MODES,
  type BotDifficulty,
  type BotPersonality,
  type BotProfile,
  type ClientMessage,
  type GameMode,
  type RoomOptions,
} from './protocol.ts';

/** Identifiant de joueur du salon (`p1`, `p2`…) ; la simulation vérifie qu'il existe. */
const isPlayerId = (value: unknown): value is PlayerId =>
  typeof value === 'string' && /^p[0-9]{1,4}$/.test(value);

/** Destinataire d'une phrase : un joueur, ou `null` pour tous. */
const parseRecipient = (value: unknown): PlayerId | null | undefined =>
  value === null || value === undefined ? null : isPlayerId(value) ? value : undefined;

/** Montant d'un échange : nombre fini, positif ou nul, borné. */
const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9;

const isPhrase = (value: unknown): value is PhraseId =>
  typeof value === 'string' && (PHRASE_IDS as readonly string[]).includes(value);

const isEmoji = (value: unknown): value is EmojiId =>
  typeof value === 'string' && (EMOJIS as readonly string[]).includes(value);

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

/**
 * 1 bot à la capacité de la carte moins un (8 joueurs au plus sur Vaour, 4 sur les cartes de
 * 2 km : DÉFAUT Q92), chacun avec une personnalité et une difficulté.
 */
function parseBots(raw: unknown, map: MapId): BotProfile[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > mapCapacity(map) - 1) return null;
  const bots: BotProfile[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) return null;
    const { personality, difficulty } = entry;
    if (!BOT_PERSONALITIES.includes(personality as BotPersonality)) return null;
    if (!BOT_DIFFICULTIES.includes(difficulty as BotDifficulty)) return null;
    bots.push({
      personality: personality as BotPersonality,
      difficulty: difficulty as BotDifficulty,
    });
  }
  return bots;
}

/** Valeur absente (client antérieur au jalon M10-bis) : la valeur par défaut. */
const orDefault = (value: unknown, fallback: unknown): unknown => value ?? fallback;

/** Carte connue ; absente : Vaour. */
const parseMap = (value: unknown): MapId | null => {
  const map = orDefault(value, DEFAULT_MAP_ID);
  return isMapId(map) ? map : null;
};

/** Durée de tour de la liste (DÉFAUT Q91) ; absente : 30 s, celle du GDD. */
const parseTurnSeconds = (value: unknown): number | null => {
  const seconds = orDefault(value, gameConfig.clock.realtime.turnSeconds);
  return isTurnSeconds(seconds) ? seconds : null;
};

/** Couleur des 8 du GDD ; absente : la première (le créateur est seul dans son salon). */
const parseColor = (value: unknown): number | null => {
  const color = orDefault(value, 0);
  return isPlayerColor(color) ? color : null;
};

/**
 * Options d'un salon : carte connue, 2 joueurs à la capacité de la carte, durée de la liste. Le
 * nombre de joueurs absent vaut la capacité de la carte.
 */
function parseRoomOptions(raw: Record<string, unknown>): RoomOptions | null {
  const map = parseMap(raw.map);
  const turnSeconds = parseTurnSeconds(raw.turnSeconds);
  if (map === null || turnSeconds === null) return null;
  const maxPlayers = orDefault(raw.maxPlayers, mapCapacity(map));
  if (
    !Number.isInteger(maxPlayers) ||
    (maxPlayers as number) < gameConfig.players.min ||
    (maxPlayers as number) > mapCapacity(map)
  ) {
    return null;
  }
  return { map, maxPlayers: maxPlayers as number, turnSeconds };
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw)) return null;
  switch (raw.type) {
    case 'createRoom': {
      const name = cleanPlayerName(raw.name);
      // Sans mode (clients antérieurs au jalon M9) : temps réel.
      const mode = raw.mode ?? 'realtime';
      const options = parseRoomOptions(raw);
      const color = parseColor(raw.color);
      return name === null ||
        options === null ||
        color === null ||
        !GAME_MODES.includes(mode as GameMode)
        ? null
        : { type: 'createRoom', name, mode: mode as GameMode, color, ...options };
    }
    case 'createSolo': {
      const name = cleanPlayerName(raw.name);
      const mode = raw.mode ?? 'realtime';
      const map = parseMap(raw.map);
      const turnSeconds = parseTurnSeconds(raw.turnSeconds);
      const color = parseColor(raw.color);
      const bots = map === null ? null : parseBots(raw.bots, map);
      return name === null ||
        map === null ||
        bots === null ||
        turnSeconds === null ||
        color === null ||
        !GAME_MODES.includes(mode as GameMode)
        ? null
        : { type: 'createSolo', name, mode: mode as GameMode, bots, map, turnSeconds, color };
    }
    case 'setRoomOptions': {
      // Ici, rien n'est implicite : le créateur envoie les trois options.
      if (raw.map === undefined || raw.maxPlayers === undefined || raw.turnSeconds === undefined) {
        return null;
      }
      const options = parseRoomOptions(raw);
      return options === null ? null : { type: 'setRoomOptions', ...options };
    }
    case 'setColor':
      return isPlayerColor(raw.color) ? { type: 'setColor', color: raw.color } : null;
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
    case 'proposePact':
      return isPlayerId(raw.to) && (raw.pact === 'nonAggression' || raw.pact === 'alliance')
        ? { type: 'proposePact', to: raw.to, pact: raw.pact }
        : null;
    case 'answerPact':
      return isPlayerId(raw.from) && typeof raw.accept === 'boolean'
        ? { type: 'answerPact', from: raw.from, accept: raw.accept }
        : null;
    case 'breakPact':
      return isPlayerId(raw.with) &&
        (raw.mode === 'downgrade' ||
          raw.mode === 'notice' ||
          raw.mode === 'betray' ||
          raw.mode === 'abandon')
        ? { type: 'breakPact', with: raw.with, mode: raw.mode }
        : null;
    case 'trade': {
      const money = raw.money ?? 0;
      const troops = raw.troops ?? 0;
      return isPlayerId(raw.to) && isAmount(money) && isAmount(troops)
        ? { type: 'trade', to: raw.to, money, troops }
        : null;
    }
    case 'say': {
      const to = parseRecipient(raw.to);
      return isPhrase(raw.phrase) && to !== undefined
        ? { type: 'say', phrase: raw.phrase, to }
        : null;
    }
    case 'emoji': {
      const to = parseRecipient(raw.to);
      return isEmoji(raw.emoji) && to !== undefined
        ? { type: 'emoji', emoji: raw.emoji, to }
        : null;
    }
    case 'ping': {
      const cell = parseCell(raw.cell);
      const phrase = raw.phrase ?? null;
      if (cell === null) return null;
      if (phrase !== null && !(isPhrase(phrase) && PING_PHRASES.includes(phrase))) return null;
      return { type: 'ping', cell, phrase };
    }
    default:
      return null;
  }
}
