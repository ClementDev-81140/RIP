/**
 * Rendu V2 du damier de zones : chaque zone est une case carrée de 100 m, colorée par son type de
 * terrain (GDD v2 « Carte et damier »). Le rendu est découpé en fonctions pures testables : les
 * couleurs de zones, les frontières entre zones adjacentes et le brouillard de guerre.
 */
import type { SimZoneMap, ZoneType } from '@rip/shared';

/** Palette des zones (GDD v2 « Type d'une zone »), du fond au sommet. */
export const ZONE_COLORS: Record<ZoneType, string> = {
  builtUp: '#4a4438',
  river: '#2e5d8a',
  bridge: '#6a8c9a',
  steep: '#6b5b4a',
  forest: '#2f5d3a',
  hill: '#7a6b4a',
  road: '#6e6258',
  plain: '#5c6a4a',
  place: '#8a6a3a',
};

/** Couleur d'une zone selon son type ; la routes garde sa couleur même si traversante. */
export function zoneColor(type: ZoneType): string {
  return ZONE_COLORS[type];
}

/** Dimensions du damier pour le rendu (zone de 100 m par côté, avec marge entre les cases). */
export interface DamierMetrics {
  readonly cellSize: number;
  readonly gap: number;
}

/** Échelle et position pour voir l'ensemble du damier dans la surface disponible. */
export function fitDamier(
  width: number,
  height: number,
  total: number,
): {
  scale: number;
  x: number;
  y: number;
} {
  if (width <= 0 || height <= 0 || total <= 0) return { scale: 1, x: 0, y: 0 };
  const scale = Math.min(width / total, height / total, 1);
  return { scale, x: (width - total * scale) / 2, y: (height - total * scale) / 2 };
}

/** Taille d'une case pixel, centrée sur `size` (Taille en pixels d'un côté de la carte). */
export function cellPixelSize(size: number, zoneCount: number, metrics: DamierMetrics): number {
  return Math.floor((size - metrics.gap * (zoneCount + 1)) / zoneCount);
}

/** Origine pixel d'une zone (coin supérieur gauche), pour le rendu d'une case. */
export function zoneOrigin(
  index: number,
  zoneCount: number,
  metrics: DamierMetrics,
  cell: number,
): { x: number; y: number } {
  const zx = index % zoneCount;
  const zy = Math.floor(index / zoneCount);
  return {
    x: metrics.gap + zx * (cell + metrics.gap),
    y: metrics.gap + zy * (cell + metrics.gap),
  };
}

/** Retrouve une case depuis les coordonnées locales du damier ; les interstices ne sont pas des cases. */
export function zoneAtPoint(
  x: number,
  y: number,
  zoneCount: number,
  metrics: DamierMetrics,
  cell: number,
): number | null {
  const pitch = cell + metrics.gap;
  const dx = x - metrics.gap;
  const dy = y - metrics.gap;
  if (dx < 0 || dy < 0 || pitch <= 0) return null;
  const column = Math.floor(dx / pitch);
  const row = Math.floor(dy / pitch);
  if (column >= zoneCount || row >= zoneCount || dx % pitch >= cell || dy % pitch >= cell)
    return null;
  return row * zoneCount + column;
}

/** Les 4 voisins d'une zone (pas de diagonale, GDD v2 « Carte et damier »). */
export function neighborsOf(index: number, zoneCount: number): readonly number[] {
  const zx = index % zoneCount;
  const zy = Math.floor(index / zoneCount);
  const out: number[] = [];
  if (zx > 0) out.push(index - 1);
  if (zx < zoneCount - 1) out.push(index + 1);
  if (zy > 0) out.push(index - zoneCount);
  if (zy < zoneCount - 1) out.push(index + zoneCount);
  return out;
}

/** Indique si deux zones voisines sont d'un même type (pas de frontière à tracer). */
export function isSameTerrain(map: SimZoneMap, a: number, b: number): boolean {
  return map.zoneType[a] === map.zoneType[b];
}

/**
 * Zones visibles pour un ensemble de zones aperçues (brouillard de guerre, GDD v2 « Vision et
 * brouillard »). Une zone est visible si elle est dans `seen` ou adjacente à une zone vue.
 */
export function visibleZones(seen: readonly number[], zoneCount: number): number[] {
  const out = new Set<number>();
  for (const index of seen) {
    out.add(index);
    for (const neighbor of neighborsOf(index, zoneCount)) out.add(neighbor);
  }
  return [...out];
}

/**
 * Une zone est découverte (déja vue par le joueur, brouillard partiel) si elle est dans `seen`
 * ou adjacente à une zone déjà vue ; les zones éloignées sont dans le brouillard total.
 */
export function isDiscovered(index: number, seen: readonly number[], zoneCount: number): boolean {
  return seen.includes(index) || neighborsOf(index, zoneCount).some((n) => seen.includes(n));
}
