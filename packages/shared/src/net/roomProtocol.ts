/**
 * Protocole de salon conservé de la v1 (GDD v2 « À conserver » : protocole de salon et options de
 * création). Ces types sont partagés par le protocole V2 (`protocol.ts`) et la validation.
 */
import type { PlayerId } from '../types.ts';
import type { MapId } from '../maps.ts';

/** Horloge d'une partie (GDD § Horloge et modes de jeu) : 30 s par tour, ou une heure de 8 h à 22 h. */
export type GameMode = 'realtime' | 'async';
export const GAME_MODES: readonly GameMode[] = ['realtime', 'async'];

/**
 * Personnalités des bots de jeu (GDD § Inactifs et bots). Le bot gardien n'en est pas une : il
 * remplace un joueur absent, il ne se choisit pas.
 */
export const BOT_PERSONALITIES = ['pacifist', 'opportunist', 'warmonger', 'strategist'] as const;
export type BotPersonality = (typeof BOT_PERSONALITIES)[number];
/** Difficulté : qualité du jeu militaire seulement, jamais l'honnêteté du bot. */
export const BOT_DIFFICULTIES = ['easy', 'normal', 'hard'] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

export interface BotProfile {
  readonly personality: BotPersonality;
  readonly difficulty: BotDifficulty;
}

/** Options d'un salon choisies par son créateur : carte, nombre de joueurs au plus, durée d'un tour. */
export interface RoomOptions {
  readonly map: MapId;
  readonly maxPlayers: number;
  readonly turnSeconds: number;
}

export type RoomPhase = 'lobby' | 'placement' | 'playing' | 'ended';

export interface RoomPlayerView {
  readonly id: PlayerId;
  readonly name: string;
  /** Indice de couleur (0 à 7) choisi par le joueur, unique dans le salon. */
  readonly color: number;
  readonly connected: boolean;
  /** Placement : QG validé. Ne dit jamais où. */
  readonly ready: boolean;
  /** A quitté la partie. */
  readonly left: boolean;
  /** Bot de jeu, `null` pour un humain. */
  readonly bot: BotProfile | null;
}
