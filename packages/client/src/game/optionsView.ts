/**
 * Options de partie (jalon M10-bis) : textes et règles d'affichage de l'écran de création et de
 * la salle d'attente. Les bornes viennent de `gameConfig` ; le serveur revérifie tout.
 */
import { gameConfig, mapCapacity, type MapId, type RoomView } from '@rip/shared';

/** Noms des 8 couleurs du GDD (§ Couleurs des joueurs), dans l'ordre des indices. */
export const COLOR_NAMES = [
  'Rouge',
  'Bleu',
  'Jaune',
  'Orange',
  'Violet',
  'Cyan',
  'Menthe',
  'Citron',
] as const;

export const colorName = (color: number): string =>
  COLOR_NAMES[color] ?? `Couleur ${String(color + 1)}`;

/** Indices des 8 couleurs. */
export const PLAYER_COLORS: readonly number[] = Array.from(
  { length: gameConfig.players.colors },
  (_, i) => i,
);

/** Durées de tour proposées (DÉFAUT Q91). */
export const TURN_SECONDS: readonly number[] = gameConfig.clock.realtime.turnSecondsOptions;

/** « 15 s », « 1 min », « 2 min ». */
export const turnLabel = (seconds: number): string =>
  seconds < 60 ? `${String(seconds)} s` : `${String(seconds / 60)} min`;

/** « 18 minutes », « 1 h 12 » : durée d'une partie de 36 tours. */
export function gameLengthText(turnSeconds: number): string {
  const minutes = Math.round((gameConfig.clock.turnsPerGame * turnSeconds) / 60);
  if (minutes < 60) return `${String(minutes)} minutes`;
  const rest = minutes % 60;
  return rest === 0
    ? `${String(minutes / 60)} h`
    : `${String(Math.floor(minutes / 60))} h ${String(rest).padStart(2, '0')}`;
}

/** « toutes les 15 secondes », « chaque minute », « toutes les 2 minutes ». */
function everyText(seconds: number): string {
  if (seconds < 60) return `toutes les ${String(seconds)} secondes`;
  if (seconds === 60) return 'chaque minute';
  return `toutes les ${String(seconds / 60)} minutes`;
}

/** Une ligne d'explication du temps réel à la durée choisie (GDD § Horloge et modes de jeu). */
export const realtimeHint = (turnSeconds: number): string =>
  `Un tour ${everyText(turnSeconds)} : une partie en ${gameLengthText(turnSeconds)}, tout le monde connecté.`;

/** Nombres de joueurs possibles sur une carte : 2 à sa capacité (DÉFAUT Q92). */
export const playerCounts = (map: MapId): number[] =>
  Array.from(
    { length: mapCapacity(map) - gameConfig.players.min + 1 },
    (_, i) => gameConfig.players.min + i,
  );

/** Bots au plus en solo : la capacité de la carte moins soi. */
export const maxBots = (map: MapId): number => mapCapacity(map) - 1;

/** Couleurs prises par les autres joueurs du salon, avec leur nom. */
export function takenColors(room: RoomView): Map<number, string> {
  return new Map(room.players.filter((p) => p.id !== room.you).map((p) => [p.color, p.name]));
}

/**
 * Carte encore possible dans la salle d'attente : `null`, ou la raison du refus (le salon compte
 * déjà plus de joueurs que la carte n'en accueille).
 */
export function mapBlocked(map: MapId, players: number): string | null {
  const capacity = mapCapacity(map);
  return players > capacity ? `${String(capacity)} joueurs au plus` : null;
}
