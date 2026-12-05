/**
 * Validation de forme des messages V2 reçus par le serveur. Un message invalide donne `null` ; un
 * message valide est recopié champ par champ, sans les champs inconnus. Les règles de jeu (zone
 * franchissable, chemin, Argent…) restent dans la simulation V2.
 *
 * Les coordonnées sont des **indices de zone** (entiers), pas des cellules (GDD v2 « Carte et
 * damier »).
 */
import { DEFAULT_MAP_ID, isMapId, isPlayerColor, isTurnSeconds, mapCapacity } from '../maps.ts';
import { gameConfig } from '../gameConfig.ts';
import {
  BATTALION_TYPES,
  BATTLE_CHOICES,
  POSTURES,
  type BattalionType,
  type BattleChoice,
  type PlayerId,
  type Posture,
  type Composition,
} from '../types.ts';
import { EMOJIS, PHRASE_IDS, type EmojiId, type PhraseId } from './phrases.ts';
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

/** Identifiant de joueur du salon (`p1`, `p2`…). */
const isPlayerId = (value: unknown): value is PlayerId =>
  typeof value === 'string' && /^p[0-9]{1,4}$/.test(value);

/** Destinataire d'une phrase : un joueur, ou `null` pour tous. */
const parseRecipient = (value: unknown): PlayerId | null | undefined =>
  value === null || value === undefined ? null : isPlayerId(value) ? value : undefined;

/** Joueur destinataire obligatoire (diplomatie) : pas `null`. */
const parsePlayerId = (value: unknown): PlayerId | undefined =>
  isPlayerId(value) ? value : undefined;

/** Indice de zone : entier positif borné ; la simulation vérifie ensuite qu'il est dans la carte. */
const isZoneIndex = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 1 << 16;

/** Parcours de chemin : tableau d'indices de zone. */
const parseZoneList = (value: unknown): readonly number[] | undefined => {
  if (!Array.isArray(value)) return undefined;
  const zones: number[] = [];
  for (const zone of value) {
    if (!isZoneIndex(zone)) return undefined;
    zones.push(zone);
  }
  return zones;
};

/** Composition V2 : chaque type de bataillon est un nombre fini ≥ 0. */
function parseComposition(value: unknown): Composition | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const men = {} as Record<BattalionType, number>;
  for (const type of BATTALION_TYPES) {
    const raw = record[type];
    if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0 || raw > 1e6) return undefined;
    men[type] = raw;
  }
  return men;
}

const isPosture = (value: unknown): value is Posture =>
  typeof value === 'string' && (POSTURES as readonly string[]).includes(value);

const isBattleChoice = (value: unknown): value is BattleChoice =>
  typeof value === 'string' && (BATTLE_CHOICES as readonly string[]).includes(value);

const isPhrase = (value: unknown): value is PhraseId =>
  typeof value === 'string' && (PHRASE_IDS as readonly string[]).includes(value);

const isEmoji = (value: unknown): value is EmojiId =>
  typeof value === 'string' && (EMOJIS as readonly string[]).includes(value);

/** Seuil de fuite : nombre fini entre 0 et 1. */
const isFleeThreshold = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;

/** Nombre fini positif (part de détachement, part de troupes). */
const isAmount = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1e9;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Bâtiments lourds V2 (clés de `gameConfig.v2.buildings.heavy`). */
const HEAVY_BUILDING_TYPES_ = [
  'market',
  'farm',
  'depot',
  'troopCamp',
  'workshop',
  'commandPost',
] as const;
/** Structures légères V2 (clés de `gameConfig.v2.buildings.light`). */
const LIGHT_STRUCTURE_TYPES_ = ['fortifiedPost', 'roadblock', 'woodenWall', 'bridge'] as const;

/** Options de salon valides. */
function parseRoomOptions(value: unknown): RoomOptions | undefined {
  if (!isRecord(value)) return undefined;
  const map = value.map;
  if (!isMapId(map)) return undefined;
  const maxPlayers = value.maxPlayers;
  if (typeof maxPlayers !== 'number' || !Number.isInteger(maxPlayers) || maxPlayers < 1)
    return undefined;
  if (maxPlayers > mapCapacity(map)) return undefined;
  const turnSeconds = value.turnSeconds;
  if (!isTurnSeconds(turnSeconds)) return undefined;
  return { map, maxPlayers, turnSeconds };
}

function parseBotProfile(value: unknown): BotProfile | undefined {
  if (!isRecord(value)) return undefined;
  const personality = value.personality;
  if (
    typeof personality !== 'string' ||
    !(BOT_PERSONALITIES as readonly string[]).includes(personality)
  ) {
    return undefined;
  }
  const difficulty = value.difficulty;
  if (
    typeof difficulty !== 'string' ||
    !(BOT_DIFFICULTIES as readonly string[]).includes(difficulty)
  ) {
    return undefined;
  }
  return { personality: personality as BotPersonality, difficulty: difficulty as BotDifficulty };
}

const isMode = (value: unknown): value is GameMode =>
  typeof value === 'string' && (GAME_MODES as readonly string[]).includes(value);

/**
 * Parse un message client V2. Renvoie le message typé, ou `null` si la forme est invalide. Les
 * règles de jeu (zones accessibles, chemin, Argent, propriété) sont vérifiées par la simulation.
 */

const isRandomId = (value: unknown, bytes: number): value is string =>
  typeof value === 'string' &&
  value.length === Math.ceil((bytes * 4) / 3) &&
  /^[A-Za-z0-9_-]+$/.test(value);

/** Identifiant de salon : un identifiant aléatoire de `gameConfig.server.roomIdBytes` octets. */
export const isRoomId = (value: unknown): value is string =>
  isRandomId(value, gameConfig.server.roomIdBytes);

/** Nom de joueur nettoyé : contrôles de caractères, longueur, retour `null` si invalide. */
export function cleanPlayerName(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4 * gameConfig.server.playerNameMaxLength) {
    return null;
  }
  const name = value
    .replace(/\p{Cc}/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
  const length = Array.from(name).length;
  return length >= 1 && length <= gameConfig.server.playerNameMaxLength ? name : null;
}

export function parseClientMessage(raw: unknown): ClientMessage | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (typeof type !== 'string') return null;

  switch (type) {
    case 'createRoom': {
      const options = parseRoomOptions(raw);
      if (!options) return null;
      const name = cleanPlayerName(raw.name);
      const mode = raw.mode;
      if (!name || !isMode(mode)) return null;
      const color = raw.color;
      if (!isPlayerColor(color)) return null;
      return { type, name, mode, color, ...options };
    }
    case 'createSolo': {
      const name = cleanPlayerName(raw.name);
      const mode = raw.mode;
      if (!name || !isMode(mode)) return null;
      const map = raw.map;
      if (!isMapId(map)) return null;
      const turnSeconds = raw.turnSeconds;
      if (!isTurnSeconds(turnSeconds)) return null;
      const color = raw.color;
      if (!isPlayerColor(color)) return null;
      const bots = raw.bots;
      if (
        !Array.isArray(bots) ||
        bots.length < gameConfig.players.min - 1 ||
        bots.length > mapCapacity(map) - 1
      )
        return null;
      const profiles: BotProfile[] = [];
      for (const bot of bots) {
        const profile = parseBotProfile(bot);
        if (!profile) return null;
        profiles.push(profile);
      }
      return { type, name, mode, bots: profiles, map, turnSeconds, color };
    }
    case 'setRoomOptions': {
      const options = parseRoomOptions(raw);
      return options ? { type, ...options } : null;
    }
    case 'setColor': {
      const color = raw.color;
      return isPlayerColor(color) ? { type, color } : null;
    }
    case 'joinRoom': {
      const roomId = raw.roomId;
      const name = cleanPlayerName(raw.name);
      if (!isRoomId(roomId) || !name) return null;
      return { type, roomId, name };
    }
    case 'resume': {
      const roomId = raw.roomId;
      const token = raw.token;
      if (!isRoomId(roomId)) return null;
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]+$/.test(token)) return null;
      return { type, roomId, token };
    }
    case 'leaveRoom':
      return { type };
    case 'launch':
      return { type };
    case 'chooseStart': {
      const startIndex = raw.startIndex;
      if (typeof startIndex !== 'number' || !Number.isInteger(startIndex) || startIndex < 0)
        return null;
      return { type, startIndex };
    }
    case 'setReady': {
      const ready = raw.ready;
      return typeof ready === 'boolean' ? { type, ready } : null;
    }
    case 'move': {
      const battalion = raw.battalion;
      const destination = raw.destination;
      const waypoints = parseZoneList(raw.waypoints);
      const arrivalPosture = raw.arrivalPosture;
      const fleeThreshold = raw.fleeThreshold;
      if (typeof battalion !== 'number' || !Number.isInteger(battalion)) return null;
      if (!isZoneIndex(destination)) return null;
      if (waypoints === undefined) return null;
      if (!isPosture(arrivalPosture)) return null;
      if (!isFleeThreshold(fleeThreshold)) return null;
      return { type, battalion, destination, waypoints, arrivalPosture, fleeThreshold };
    }
    case 'recruit': {
      const men = parseComposition(raw.men);
      const at = raw.at;
      if (!men || !isZoneIndex(at)) return null;
      return { type, men, at };
    }
    case 'battleChoice': {
      const battalion = raw.battalion;
      const choice = raw.choice;
      if (typeof battalion !== 'number' || !Number.isInteger(battalion)) return null;
      if (!isBattleChoice(choice)) return null;
      return { type, battalion, choice };
    }
    case 'build': {
      const building = raw.building;
      const zone = raw.zone;
      if (typeof building !== 'string') return null;
      if (!(HEAVY_BUILDING_TYPES_ as readonly string[]).includes(building)) return null;
      if (!isZoneIndex(zone)) return null;
      return { type, building: building as (typeof HEAVY_BUILDING_TYPES_)[number], zone };
    }
    case 'buildLight': {
      const battalion = raw.battalion;
      const structure = raw.structure;
      const zone = raw.zone;
      if (typeof battalion !== 'number' || !Number.isInteger(battalion)) return null;
      if (typeof structure !== 'string') return null;
      if (!(LIGHT_STRUCTURE_TYPES_ as readonly string[]).includes(structure)) return null;
      if (!isZoneIndex(zone)) return null;
      return {
        type,
        battalion,
        structure: structure as (typeof LIGHT_STRUCTURE_TYPES_)[number],
        zone,
      };
    }
    case 'demolish': {
      const zone = raw.zone;
      const battalion = raw.battalion;
      if (!isZoneIndex(zone)) return null;
      if (
        battalion !== undefined &&
        (typeof battalion !== 'number' || !Number.isInteger(battalion))
      )
        return null;
      return { type, zone, battalion };
    }
    case 'merge': {
      const battalion = raw.battalion;
      const into = raw.into;
      if (typeof battalion !== 'number' || !Number.isInteger(battalion)) return null;
      if (typeof into !== 'number' || !Number.isInteger(into)) return null;
      return { type, battalion, into };
    }
    case 'split': {
      const battalion = raw.battalion;
      const share = raw.share;
      if (typeof battalion !== 'number' || !Number.isInteger(battalion)) return null;
      if (!isAmount(share)) return null;
      return { type, battalion, share };
    }
    case 'proposePact': {
      const to = parsePlayerId(raw.to);
      const pact = raw.pact;
      if (to === undefined) return null;
      if (pact !== 'nonAggression' && pact !== 'alliance') return null;
      return { type, to, pact };
    }
    case 'answerPact': {
      const from = parsePlayerId(raw.from);
      const accept = raw.accept;
      if (from === undefined) return null;
      if (typeof accept !== 'boolean') return null;
      return { type, from, accept };
    }
    case 'breakPact': {
      const withPlayer = parsePlayerId(raw.with);
      if (withPlayer === undefined) return null;
      if (
        raw.mode !== undefined &&
        raw.mode !== 'betray' &&
        raw.mode !== 'notice' &&
        raw.mode !== 'downgrade'
      )
        return null;
      return raw.mode === undefined
        ? { type, with: withPlayer }
        : { type, with: withPlayer, mode: raw.mode };
    }
    case 'say': {
      const phrase = raw.phrase;
      const to = parseRecipient(raw.to);
      if (!isPhrase(phrase)) return null;
      if (to === undefined) return null;
      return { type, phrase, to };
    }
    case 'emoji': {
      const emoji = raw.emoji;
      const to = parseRecipient(raw.to);
      if (!isEmoji(emoji)) return null;
      if (to === undefined) return null;
      return { type, emoji, to };
    }
    case 'ping': {
      const zone = raw.zone;
      const phrase = raw.phrase;
      if (!isZoneIndex(zone)) return null;
      if (phrase !== null && phrase !== undefined && !isPhrase(phrase)) return null;
      return { type, zone, phrase: isPhrase(phrase) ? phrase : null };
    }
    default:
      return null;
  }
}

/** Map id par défaut, pour le repli serveur. */
export { DEFAULT_MAP_ID };
