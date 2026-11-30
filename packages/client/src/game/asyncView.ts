/**
 * Textes et calculs du mode asynchrone et des bots (jalon M9), sans React ni Pixi : heure du
 * prochain tour (heure de Paris), durée restante, durée du rejeu, ordres durables en attente,
 * étiquettes des bots, notification de nouveau tour.
 */
import {
  BOT_DIFFICULTIES,
  BOT_PERSONALITIES,
  gameConfig,
  strength,
  type BotDifficulty,
  type BotPersonality,
  type BotProfile,
  type CellCoord,
  type GameMode,
  type PendingOrderView,
  type Posture,
} from '@rip/shared';
import { HEAVY_NAMES, LIGHT_NAMES } from './buildingView.ts';

const TIME_ZONE = gameConfig.clock.async.timeZone;

const clockFormat = new Intl.DateTimeFormat('fr-FR', {
  timeZone: TIME_ZONE,
  hour: 'numeric',
  minute: '2-digit',
  hourCycle: 'h23',
});
const dayFormat = new Intl.DateTimeFormat('fr-FR', { timeZone: TIME_ZONE, weekday: 'long' });
const dateKey = new Intl.DateTimeFormat('fr-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

/** Heure de Paris, à la française : « 9 h 00 », « 15 h 00 ». */
export function clockText(at: number): string {
  const parts = clockFormat.formatToParts(at);
  const hour = parts.find((p) => p.type === 'hour')?.value ?? '0';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  return `${String(Number(hour))} h ${minute}`;
}

/**
 * Moment d'un tour par rapport à `now` (deux instants de l'horloge du jeu) : « à 15 h 00 »,
 * « demain à 9 h 00 », « mardi à 9 h 00 » au-delà.
 */
export function whenText(at: number, now: number): string {
  const days = Math.round(
    (Date.parse(dateKey.format(at)) - Date.parse(dateKey.format(now))) / 86_400_000,
  );
  const time = clockText(at);
  if (days <= 0) return `à ${time}`;
  if (days === 1) return `demain à ${time}`;
  return `${dayFormat.format(at)} à ${time}`;
}

/** Durée restante lisible : « 12 s », « 42 min », « 10 h 05 ». */
export function durationText(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  if (s < 60) return `${String(s)} s`;
  const minutes = Math.ceil(s / 60);
  if (minutes < 60) return `${String(minutes)} min`;
  const h = Math.floor(minutes / 60);
  return `${String(h)} h ${String(minutes % 60).padStart(2, '0')}`;
}

/**
 * Bandeau du minuteur. Temps réel : les secondes. Asynchrone : l'heure du prochain tour et le
 * temps restant (`nowGame` : heure du jeu à la réception, pour dire « demain »).
 */
export function turnClock(
  mode: GameMode,
  secondsLeft: number | null,
  nextTurnAt: number | null,
  nowGame: number | null,
): string | null {
  if (secondsLeft === null) return null;
  if (mode === 'realtime' || nextTurnAt === null) return `${String(secondsLeft)} s`;
  const when = whenText(nextTurnAt, nowGame ?? nextTurnAt);
  return `Prochain tour ${when} · dans ${durationText(secondsLeft)}`;
}

/** Le rejeu du tour dure au plus ce temps en asynchrone (secondes réelles). */
export const ASYNC_REPLAY_SECONDS = 20;

/**
 * Durée du rejeu des 60 micro-ticks. Temps réel : tout le tour (on voit le tour précédent se
 * dérouler pendant qu'on joue le suivant). Asynchrone : 20 s, pour qu'un joueur qui revient au
 * bout d'une heure voie le tour sans l'attendre. Sans échéance (fin de partie) : 20 s aussi.
 */
export function replayLengthMs(mode: GameMode, untilNextTurnMs: number | null): number {
  const cap = ASYNC_REPLAY_SECONDS * 1000;
  if (untilNextTurnMs === null) return cap;
  return mode === 'realtime' ? untilNextTurnMs : Math.min(cap, untilNextTurnMs);
}

const POSTURES: Record<Posture, string> = {
  march: 'marche',
  charge: 'charge',
  hold: 'tenir',
  retreat: 'repli',
};

const at = (cell: CellCoord) => `(${String(cell.x)}, ${String(cell.y)})`;
const battalion = (id: number) => `bataillon ${String(id)}`;

/** Ordres durables en attente du prochain tour, en une ligne chacun. */
export function pendingLines(
  pending: readonly PendingOrderView[],
  place: (cell: number) => string,
): string[] {
  return pending.map((order) => {
    switch (order.type) {
      case 'expand':
        return `Poussée vers ${at(order.target)}, ${percent.format(order.share)} de la réserve`;
      case 'recruit':
        return `Recrutement de ${String(strength(order.men))} hommes`;
      case 'build':
        return `${HEAVY_NAMES[order.building]} en ${at(order.at)}`;
      case 'buildLight':
        return `${LIGHT_NAMES[order.structure]} en ${at(order.at)} (${battalion(order.battalion)})`;
      case 'demolish':
        return `Démolition en ${at(order.at)}`;
      case 'cancel':
        return `Annulation du chantier en ${at(order.at)}`;
      case 'move': {
        const end = order.path.at(-1);
        const to = end === undefined ? '' : ` vers ${place(end)}`;
        const posture = order.arrivalPosture
          ? `, ${POSTURES[order.arrivalPosture]} à l’arrivée`
          : '';
        return `Déplacement du ${battalion(order.battalion)}${to}${posture}`;
      }
      case 'setWithdraw':
        return `Condition de repli du ${battalion(order.battalion)}`;
      case 'split':
        return `Division du ${battalion(order.battalion)}`;
      case 'merge':
        return `Fusion du ${battalion(order.battalion)} dans le ${battalion(order.into)}`;
      case 'setPosture':
        return `Posture du ${battalion(order.battalion)} : ${POSTURES[order.posture]}`;
      default:
        return 'Ordre en attente';
    }
  });
}

export const PERSONALITY_NAMES: Record<BotPersonality, string> = {
  pacifist: 'Pacifiste',
  opportunist: 'Opportuniste',
  warmonger: 'Belliqueux',
  strategist: 'Stratège',
};

export const PERSONALITY_HINTS: Record<BotPersonality, string> = {
  pacifist: 'Cherche la paix : propose des PNA puis des alliances, accepte tout, ne trahit jamais.',
  opportunist: 'Signe avec les plus forts, attaque les plus faibles, trahit près du seuil.',
  warmonger: 'Refuse tout pacte et attaque le voisin le plus faible.',
  strategist: 'Forme une coalition contre le meneur et le quitte loyalement.',
};

export const DIFFICULTY_NAMES: Record<BotDifficulty, string> = {
  easy: 'Facile',
  normal: 'Normal',
  hard: 'Difficile',
};

/** Étiquette d'un bot : « Bot · Belliqueux, difficile ». */
export function botLabel(bot: BotProfile): string {
  return `Bot · ${PERSONALITY_NAMES[bot.personality]}, ${DIFFICULTY_NAMES[bot.difficulty].toLowerCase()}`;
}

/** Bots proposés à l'ouverture de l'écran solo : trois adversaires de caractères différents. */
export const DEFAULT_BOTS: readonly BotProfile[] = [
  { personality: 'opportunist', difficulty: 'normal' },
  { personality: 'warmonger', difficulty: 'normal' },
  { personality: 'strategist', difficulty: 'normal' },
];

/** Bot ajouté à la liste : la personnalité suivante, à la difficulté du dernier. */
export function nextBot(bots: readonly BotProfile[]): BotProfile {
  const last = bots.at(-1);
  const index = last ? BOT_PERSONALITIES.indexOf(last.personality) + 1 : 0;
  return {
    personality: BOT_PERSONALITIES[index % BOT_PERSONALITIES.length] ?? 'pacifist',
    difficulty: last?.difficulty ?? BOT_DIFFICULTIES[1],
  };
}

/** Bots possibles dans une partie solo : de 1 à 7 (8 joueurs au plus, soi compris). */
export const MAX_BOTS = gameConfig.players.max - 1;

/** Notification d'un nouveau tour (onglet en arrière-plan). */
export function turnNotice(
  turn: number,
  when: string | null,
  alerts: readonly string[],
): { title: string; body: string } {
  const next = when === null ? 'Partie terminée.' : `Prochain tour ${when}.`;
  return {
    title: `RIP · tour ${String(turn)} résolu`,
    body: [...alerts.slice(0, 2), next].join(' '),
  };
}
