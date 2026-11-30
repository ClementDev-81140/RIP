/**
 * Calendrier du mode asynchrone (jalon M9, GDD § Horloge et modes de jeu) : un tour par heure de
 * 8 h à 22 h, heure de Paris (DÉFAUT Q28), nuit gelée de 22 h à 8 h. Les tours se résolvent à
 * l'heure pile : le premier de la journée à 9 h (planifié depuis 8 h), le dernier à 22 h, soit
 * 14 tours par jour et 36 tours en un peu plus de 2,5 jours.
 *
 * Tout passe par des instants en millisecondes depuis l'époque Unix ; l'heure locale vient de
 * `Intl` (changements d'heure compris), jamais du fuseau du serveur.
 */
import { gameConfig } from '@rip/shared';

export interface DaySchedule {
  readonly turnMinutes: number;
  readonly dayStartHour: number;
  readonly dayEndHour: number;
  readonly timeZone: string;
}

const MINUTE_MS = 60_000;

export const asyncSchedule: DaySchedule = gameConfig.clock.async;

const formatters = new Map<string, Intl.DateTimeFormat>();

/** Heure et minute locales d'un instant dans le fuseau `timeZone`. */
export function localTime(at: number, timeZone: string): { hour: number; minute: number } {
  let format = formatters.get(timeZone);
  if (!format) {
    format = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
    formatters.set(timeZone, format);
  }
  let hour = 0;
  let minute = 0;
  for (const part of format.formatToParts(at)) {
    if (part.type === 'hour') hour = Number(part.value);
    if (part.type === 'minute') minute = Number(part.value);
  }
  return { hour, minute };
}

/** Minutes écoulées depuis minuit, heure locale. */
function minuteOfDay(at: number, timeZone: string): number {
  const { hour, minute } = localTime(at, timeZone);
  return hour * 60 + minute;
}

/** Dans la plage de jeu (8 h inclus à 22 h exclu) : les tours avancent. Sinon, nuit gelée. */
export function isPlayTime(at: number, schedule: DaySchedule = asyncSchedule): boolean {
  const minutes = minuteOfDay(at, schedule.timeZone);
  return minutes >= schedule.dayStartHour * 60 && minutes < schedule.dayEndHour * 60;
}

/** Un tour se résout à cet instant (à la minute près). */
function isResolutionMinute(at: number, schedule: DaySchedule): boolean {
  const minutes = minuteOfDay(at, schedule.timeZone);
  return (
    minutes % schedule.turnMinutes === 0 &&
    minutes > schedule.dayStartHour * 60 &&
    minutes <= schedule.dayEndHour * 60
  );
}

/**
 * Premier instant de résolution strictement après `after` : une heure pile entre 9 h et 22 h
 * inclus. Passé 22 h, le prochain tour tombe le lendemain à 9 h.
 */
export function nextResolution(after: number, schedule: DaySchedule = asyncSchedule): number {
  // Minute entière suivante, puis on avance de minute en minute jusqu'à un multiple du tour,
  // et de tour en tour ensuite (au plus deux jours : la boucle est bornée).
  let at = Math.floor(after / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
  const limit = at + 2 * 24 * 60 * MINUTE_MS;
  while (minuteOfDay(at, schedule.timeZone) % schedule.turnMinutes !== 0 && at < limit) {
    at += MINUTE_MS;
  }
  while (!isResolutionMinute(at, schedule) && at < limit) {
    at += schedule.turnMinutes * MINUTE_MS;
    // Un changement d'heure peut décaler la minute locale : on se réaligne.
    while (minuteOfDay(at, schedule.timeZone) % schedule.turnMinutes !== 0 && at < limit) {
      at += MINUTE_MS;
    }
  }
  return at;
}

/** Instants de résolution dans l'intervalle ]`from`, `to`] (rattrapage après une panne). */
export function resolutionsBetween(
  from: number,
  to: number,
  schedule: DaySchedule = asyncSchedule,
): number[] {
  const instants: number[] = [];
  for (let at = nextResolution(from, schedule); at <= to; at = nextResolution(at, schedule)) {
    instants.push(at);
  }
  return instants;
}
