/**
 * Dessin des bataillons (jalon M5) : un point par homme, en bloc rectangulaire de la couleur du
 * joueur, un sous-bloc par type avec sa forme (GDD § Bataillons : rond, triangle, losange,
 * hexagone, carré) ; itinéraires en pointillé blanc avec cercles de passage et flèche (comme
 * `docs/refs/rendu/`) ; voile du brouillard. Pur dessin, à partir de `game/battalionScene.ts`.
 */
import type { BattalionType } from '@rip/shared';
import { Graphics, Sprite, Texture } from 'pixi.js';
import type { BattalionBlock, BlockGroup, RouteLine } from '../game/battalionScene.ts';
import type { CombatMarker } from '../game/combatView.ts';
import { theme } from '../theme.ts';
import { strokePlayerTag } from './patternFill.ts';
import type { Point } from './polylines.ts';

const U = theme.worldPxPerCell;

const playerColor = (player: number) => theme.players[player - 1] ?? 0xffffff;

/** Forme de chaque type (GDD § Bataillons). */
export const SHAPES = {
  infantry: 'circle',
  cavalry: 'triangle',
  scouts: 'diamond',
  engineers: 'hexagon',
  artillery: 'square',
} as const satisfies Record<BattalionType, string>;

export interface Dot {
  /** Décalage depuis le centre du bloc, en cellules. */
  readonly dx: number;
  readonly dy: number;
  readonly type: BattalionType;
}

/** Colonnes d'un bloc : à peu près quatre fois plus large que haut, au plus `maxColumns`. */
export function blockColumns(total: number): number {
  if (total <= 0) return 0;
  return Math.min(theme.battalions.maxColumns, Math.max(1, Math.ceil(Math.sqrt(4 * total))));
}

/**
 * Points d'un bloc : chaque type commence un nouveau rang (sous-blocs empilés), le tout centré.
 * Renvoie aussi la demi-largeur et la demi-hauteur du bloc, en cellules.
 */
export function blockLayout(groups: readonly BlockGroup[]): {
  dots: Dot[];
  halfWidth: number;
  halfHeight: number;
} {
  const { dotSpacingCells: spacing, groupGapCells: gap } = theme.battalions;
  const total = groups.reduce((sum, group) => sum + group.count, 0);
  const columns = blockColumns(total);
  const raw: { x: number; y: number; type: BattalionType }[] = [];
  let y = 0;
  for (const group of groups) {
    if (group.count <= 0) continue;
    if (raw.length > 0) y += gap;
    const rows = Math.ceil(group.count / columns);
    for (let k = 0; k < group.count; k++) {
      raw.push({
        x: (k % columns) * spacing,
        y: y + Math.floor(k / columns) * spacing,
        type: group.type,
      });
    }
    y += rows * spacing;
  }
  if (raw.length === 0) return { dots: [], halfWidth: 0, halfHeight: 0 };
  const width = (columns - 1) * spacing;
  const height = y - spacing;
  return {
    dots: raw.map((dot) => ({ dx: dot.x - width / 2, dy: dot.y - height / 2, type: dot.type })),
    halfWidth: width / 2,
    halfHeight: height / 2,
  };
}

/** Dessine une forme de type centrée en (x, y), en unités du monde. */
function shape(g: Graphics, type: BattalionType, x: number, y: number, r: number): void {
  switch (SHAPES[type]) {
    case 'circle':
      g.circle(x, y, r);
      break;
    case 'triangle':
      g.poly([x, y - r * 1.25, x - r * 1.15, y + r * 0.85, x + r * 1.15, y + r * 0.85]);
      break;
    case 'diamond':
      g.poly([x, y - r * 1.3, x - r, y, x, y + r * 1.3, x + r, y]);
      break;
    case 'hexagon': {
      const points: number[] = [];
      for (let k = 0; k < 6; k++) {
        const angle = (Math.PI / 3) * k;
        points.push(x + r * 1.1 * Math.cos(angle), y + r * 1.1 * Math.sin(angle));
      }
      g.poly(points);
      break;
    }
    case 'square':
      g.rect(x - r * 0.95, y - r * 0.95, r * 1.9, r * 1.9);
      break;
  }
}

/** Blocs de points : les siens, les ennemis vus, les fantômes en grisé. */
export function buildBattalionBlocks(
  blocks: readonly BattalionBlock[],
  patterns = false,
): Graphics {
  const g = new Graphics();
  const style = theme.battalions;
  const r = style.dotRadiusCells * U;
  for (const block of blocks) {
    const layout = blockLayout(block.groups);
    const cx = block.center.x;
    const cy = block.center.y;
    for (const dot of layout.dots) shape(g, dot.type, (cx + dot.dx) * U, (cy + dot.dy) * U, r);
    const combat = theme.combat;
    const alpha = block.ghost
      ? style.ghostAlpha
      : block.fading
        ? combat.fadingAlpha
        : block.routed
          ? combat.routedAlpha
          : 1;
    g.fill({ color: playerColor(block.player), alpha });
    if (layout.dots.length === 0) continue;
    if (patterns) {
      // Motifs daltoniens (Q83) : la forme de contour du joueur, en trait au-dessus du bloc.
      const y = (cy - layout.halfHeight - theme.patterns.battalionTagGapCells) * U;
      const half = layout.halfWidth + style.dotRadiusCells;
      strokePlayerTag(
        g,
        { x: (cx - half) * U, y },
        { x: (cx + half) * U, y },
        block.player,
        playerColor(block.player),
        alpha,
      );
    }
    if (block.routed && !block.ghost) {
      const padX = layout.halfWidth + style.selectedPaddingCells / 2;
      const padY = layout.halfHeight + style.selectedPaddingCells / 2;
      g.rect((cx - padX) * U, (cy - padY) * U, 2 * padX * U, 2 * padY * U).stroke({
        width: combat.routedWidthCells * U,
        color: combat.routed,
      });
    }
    if (block.entrenched && !block.ghost) {
      const y = cy + layout.halfHeight + combat.entrenchedGapCells;
      const half = layout.halfWidth + style.dotRadiusCells;
      g.moveTo((cx - half) * U, y * U)
        .lineTo((cx + half) * U, y * U)
        .stroke({ width: combat.entrenchedWidthCells * U, color: combat.entrenched, cap: 'round' });
    }
    if (block.selected) {
      const padX = layout.halfWidth + style.selectedPaddingCells;
      const padY = layout.halfHeight + style.selectedPaddingCells;
      g.rect((cx - padX) * U, (cy - padY) * U, 2 * padX * U, 2 * padY * U).stroke({
        width: style.selectedWidthCells * U,
        color: style.selected,
      });
    }
  }
  return g;
}

/** Repères de combat : traits croisés pour une mêlée, cercle en pointillé autour d'un siège. */
export function buildCombatMarkers(markers: readonly CombatMarker[]): Graphics {
  const g = new Graphics();
  const style = theme.combat;
  for (const marker of markers) {
    const x = marker.center.x * U;
    const y = marker.center.y * U;
    if (marker.kind === 'siege') {
      const radius = style.siegeRadiusCells * U;
      const step = (2 * Math.PI) / style.siegeDashes;
      for (let k = 0; k < style.siegeDashes; k++) {
        const a0 = k * step;
        g.moveTo(x + radius * Math.cos(a0), y + radius * Math.sin(a0)).arc(
          x,
          y,
          radius,
          a0,
          a0 + step * 0.55,
        );
      }
      g.stroke({ width: style.siegeWidthCells * U, color: style.siege, cap: 'butt' });
    }
    const h = style.clashHalfCells * U;
    const cross = () =>
      g
        .moveTo(x - h, y - h)
        .lineTo(x + h, y + h)
        .moveTo(x + h, y - h)
        .lineTo(x - h, y + h);
    cross().stroke({ width: style.clashOutlineCells * U, color: style.clashOutline, cap: 'round' });
    cross().stroke({ width: style.clashWidthCells * U, color: style.clash, cap: 'round' });
  }
  return g;
}

/** Pointillé à pas constant le long d'une polyligne (en cellules), arrêté à `stopBefore` de la fin. */
function dashedPolyline(g: Graphics, points: readonly Point[], stopBefore: number): void {
  const style = theme.battalions;
  for (const dash of dashSegments(points, style.dashCells, style.gapCells, stopBefore)) {
    const [first, ...rest] = dash;
    if (!first) continue;
    g.moveTo(first.x * U, first.y * U);
    for (const point of rest) g.lineTo(point.x * U, point.y * U);
  }
}

/**
 * Traits d'un pointillé le long d'une polyligne (en cellules) : un trait de `dash` tous les
 * `dash + gap`, depuis le début, arrêtés à `stopBefore` de la fin. Le nombre de traits est
 * borné par la longueur ÷ période : pas de boucle qui dépende d'arrondis.
 */
export function dashSegments(
  points: readonly Point[],
  dash: number,
  gap: number,
  stopBefore = 0,
): Point[][] {
  const period = dash + gap;
  if (points.length < 2 || !(dash > 0) || !(period > 0)) return [];
  // Distances cumulées aux sommets.
  const cumulative = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1] as Point;
    const b = points[i] as Point;
    cumulative.push((cumulative[i - 1] ?? 0) + Math.hypot(b.x - a.x, b.y - a.y));
  }
  const end = (cumulative[cumulative.length - 1] ?? 0) - stopBefore;
  if (!(end > 0)) return [];
  let segment = 1;
  /** Point à la distance `d`, en avançant `segment` (jamais en arrière). */
  const at = (d: number): Point => {
    while (segment < points.length - 1 && (cumulative[segment] ?? 0) < d) segment++;
    const a = points[segment - 1] as Point;
    const b = points[segment] as Point;
    const d0 = cumulative[segment - 1] ?? 0;
    const length = (cumulative[segment] ?? 0) - d0;
    const f = length > 0 ? Math.min(1, Math.max(0, (d - d0) / length)) : 0;
    return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  };
  const dashes: Point[][] = [];
  const count = Math.ceil(end / period);
  for (let k = 0; k < count; k++) {
    const start = k * period;
    const stop = Math.min(end, start + dash);
    if (stop <= start) break;
    const line = [at(start)];
    // Sommets intérieurs au trait, pour suivre les virages de l'itinéraire.
    for (let i = segment; i < points.length - 1 && (cumulative[i] ?? 0) < stop; i++) {
      if ((cumulative[i] ?? 0) > start) line.push(points[i] as Point);
    }
    line.push(at(stop));
    dashes.push(line);
  }
  return dashes;
}

/** Itinéraires : pointillé blanc, cercles aux points de passage, flèche à l'arrivée. */
export function buildRoutes(routes: readonly RouteLine[]): Graphics {
  const g = new Graphics();
  const style = theme.battalions;
  for (const route of routes) {
    const alpha = route.pending ? theme.markers.pendingAlpha : 1;
    const points = route.points;
    if (points.length >= 2) {
      dashedPolyline(g, points, style.arrowCells);
      g.stroke({ width: style.orderWidthCells * U, color: style.order, alpha, cap: 'butt' });
      const end = points[points.length - 1] as Point;
      // Direction de la flèche : depuis un point au moins à une longueur de flèche en arrière.
      let k = points.length - 2;
      while (
        k > 0 &&
        Math.hypot(end.x - (points[k] as Point).x, end.y - (points[k] as Point).y) <
          style.arrowCells
      )
        k--;
      const before = points[k] as Point;
      const heading = Math.atan2(end.y - before.y, end.x - before.x);
      const arrow = style.arrowCells;
      g.poly([
        end.x * U,
        end.y * U,
        (end.x - arrow * Math.cos(heading - 0.45)) * U,
        (end.y - arrow * Math.sin(heading - 0.45)) * U,
        (end.x - arrow * Math.cos(heading + 0.45)) * U,
        (end.y - arrow * Math.sin(heading + 0.45)) * U,
      ]).fill({ color: style.order, alpha });
    }
    for (const point of route.waypoints) {
      g.circle(point.x * U, point.y * U, style.waypointRadiusCells * U).stroke({
        width: style.orderWidthCells * U,
        color: style.order,
      });
      g.circle(point.x * U, point.y * U, style.markerDotCells * U).fill(style.order);
    }
  }
  return g;
}

/**
 * Voile du brouillard : une image d'un pixel par cellule, étirée sur la carte avec lissage, ce
 * qui adoucit le bord de la zone vue. `update` la redessine depuis la carte de visibilité.
 */
export class FogVeil {
  readonly sprite: Sprite;
  private readonly canvas: HTMLCanvasElement;
  private readonly context: CanvasRenderingContext2D;
  private readonly image: ImageData;
  private readonly texture: Texture;

  constructor(width: number, height: number) {
    this.canvas = document.createElement('canvas');
    this.canvas.width = width;
    this.canvas.height = height;
    const context = this.canvas.getContext('2d');
    if (!context) throw new Error('Canevas 2D indisponible pour le brouillard');
    this.context = context;
    this.image = context.createImageData(width, height);
    this.texture = Texture.from(this.canvas);
    this.texture.source.scaleMode = 'linear';
    this.sprite = new Sprite(this.texture);
    this.sprite.scale.set(U);
    this.sprite.label = 'fog';
  }

  /** `visible[i]` = 1 si la cellule i est vue ; `null` : pas de brouillard (spectateur, fin). */
  update(visible: ArrayLike<number> | null): void {
    this.sprite.visible = visible !== null;
    if (!visible) return;
    const { color, alpha } = theme.fog;
    const red = (color >> 16) & 0xff;
    const green = (color >> 8) & 0xff;
    const blue = color & 0xff;
    const shade = Math.round(alpha * 255);
    const data = this.image.data;
    for (let i = 0; i < visible.length; i++) {
      const o = i * 4;
      data[o] = red;
      data[o + 1] = green;
      data[o + 2] = blue;
      data[o + 3] = visible[i] ? 0 : shade;
    }
    this.context.putImageData(this.image, 0, 0);
    this.texture.source.update();
  }

  destroy(): void {
    this.sprite.destroy();
    this.texture.destroy(true);
  }
}
