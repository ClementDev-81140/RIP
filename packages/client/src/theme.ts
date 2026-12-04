/**
 * Couleurs des joueurs (GDD v2 « Couleurs des joueurs ») et constantes d'affichage partagées par
 * l'interface. Le magenta (`#FF00FF`) reste réservé aux petits accents de menu, jamais sur la carte.
 */
export const PLAYER_COLORS: readonly string[] = [
  '#c8443a',
  '#3a78c8',
  '#3ac848',
  '#c8a23a',
  '#a23ac8',
  '#3ac8c8',
  '#c8703a',
  '#a8a8a8',
];

/** Couleur du joueur d'index `index` (0–7, repli sur gris au-delà). */
export const playerColor = (index: number): string =>
  PLAYER_COLORS[index % PLAYER_COLORS.length] ?? '#a8a8a8';
