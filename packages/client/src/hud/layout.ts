/**
 * Emplacements des panneaux du jeu (retour de bêta : panneaux trop grands, qui se chevauchent).
 * Deux colonnes : à droite les panneaux ouverts par le joueur (BÂTIR, fiches, diplomatie,
 * messages, recrutement), empilés sans se chevaucher ; à gauche le tableau (joueurs, ordres,
 * bataillons, journaux), repliable. Chaque colonne s'arrête au-dessus de la barre du bas et
 * défile à l'intérieur. Les nombres sont en pixels de la couche d'interface (avant le zoom du
 * texte).
 */
export const LAYOUT = {
  /** Largeur d'un panneau : `min(340px, 90 %)` de la fenêtre. */
  panelWidth: 340,
  panelMaxShare: 0.9,
  /** Colonne de droite : sous les boutons DIPLOMATIE / MESSAGES / MENU. */
  rightTop: 80,
  rightInset: 28,
  /** Réserve en bas à droite : panneau Troupes et Argent, au-dessus de la barre du bas. */
  rightBottom: 270,
  /** Colonne de gauche : sous le bandeau du tour. */
  leftTop: 150,
  leftInset: 20,
  leftWidth: 200,
  /** Réserve en bas à gauche : barre des unités et VALIDER (30 + 104 + marge). */
  leftBottom: 150,
  /** Hauteur minimale d'une colonne, pour une fenêtre très basse. */
  minColumn: 120,
} as const;

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** Largeur d'un panneau de la colonne de droite pour une fenêtre de `width` pixels. */
export const panelWidth = (width: number): number =>
  Math.min(LAYOUT.panelWidth, LAYOUT.panelMaxShare * width);

/** Zone de la colonne de droite (hauteur maximale ; elle est plus courte si peu remplie). */
export function rightColumn(viewport: { width: number; height: number }): Rect {
  const width = panelWidth(viewport.width);
  return {
    x: viewport.width - LAYOUT.rightInset - width,
    y: LAYOUT.rightTop,
    width,
    height: Math.max(LAYOUT.minColumn, viewport.height - LAYOUT.rightTop - LAYOUT.rightBottom),
  };
}

/** Zone du tableau de gauche (hauteur maximale). */
export function leftColumn(viewport: { width: number; height: number }): Rect {
  return {
    x: LAYOUT.leftInset,
    y: LAYOUT.leftTop,
    width: LAYOUT.leftWidth,
    height: Math.max(LAYOUT.minColumn, viewport.height - LAYOUT.leftTop - LAYOUT.leftBottom),
  };
}

/** Styles CSS des colonnes, relatifs à la couche d'interface (qui suit le zoom du texte). */
export const rightColumnStyle = {
  top: LAYOUT.rightTop,
  right: LAYOUT.rightInset,
  width: `min(${String(LAYOUT.panelWidth)}px, ${String(LAYOUT.panelMaxShare * 100)}%)`,
  maxHeight: `max(${String(LAYOUT.minColumn)}px, calc(100% - ${String(LAYOUT.rightTop + LAYOUT.rightBottom)}px))`,
} as const;

export const leftColumnStyle = {
  top: LAYOUT.leftTop,
  left: LAYOUT.leftInset,
  width: LAYOUT.leftWidth,
  maxHeight: `max(${String(LAYOUT.minColumn)}px, calc(100% - ${String(LAYOUT.leftTop + LAYOUT.leftBottom)}px))`,
} as const;

export const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
