/**
 * Cartes jouables (jalon M10-bis) : identifiants, ordre d'affichage et capacité. Les fichiers
 * viennent de `packages/mapgen/maps/<carte>.json` ; le serveur les charge tous au démarrage et
 * chaque salon joue la sienne (`RoomView.map`).
 */
import { gameConfig } from './gameConfig.ts';

export type MapId = keyof typeof gameConfig.maps;

/** Ordre des cartes : Vaour d'abord (carte du GDD), puis les options de partie. */
export const MAP_IDS = ['vaour', 'saint-antonin', 'gresigne'] as const satisfies readonly MapId[];

/** Carte d'un salon créé sans choix (clients antérieurs au jalon M10-bis) : celle du GDD. */
export const DEFAULT_MAP_ID: MapId = 'vaour';

export const isMapId = (value: unknown): value is MapId =>
  typeof value === 'string' && (MAP_IDS as readonly string[]).includes(value);

/** Joueurs au plus sur une carte, bots compris (DÉFAUT Q90 et Q92), dans la limite du GDD. */
export const mapCapacity = (id: MapId): number =>
  Math.min(gameConfig.maps[id].maxPlayers, gameConfig.players.max);

/** Côté de la carte en kilomètres (affichage). */
export const mapSideKm = (id: MapId): number => gameConfig.maps[id].sideMeters / 1000;

/** Durée de tour proposée en temps réel (DÉFAUT Q91). */
export const isTurnSeconds = (value: unknown): value is number =>
  typeof value === 'number' &&
  (gameConfig.clock.realtime.turnSecondsOptions as readonly number[]).includes(value);

/** Couleur de joueur : un indice des 8 couleurs du GDD (§ Couleurs des joueurs). */
export const isPlayerColor = (value: unknown): value is number =>
  Number.isInteger(value) &&
  (value as number) >= 0 &&
  (value as number) < gameConfig.players.colors;
