/**
 * Motifs daltoniens dans Pixi (jalon M10) : texture d'un carreau dessinée une fois en blanc
 * (teintée à la couleur du joueur au remplissage), répétée en coordonnées du monde ; contours en
 * tirets selon la forme du joueur.
 */
import { FillPattern, Graphics, Matrix, Texture } from 'pixi.js';
import { theme } from '../theme.ts';
import {
  dashLine,
  patternTile,
  playerOutline,
  playerPattern,
  type PatternKind,
} from './patterns.ts';
import type { Point } from './polylines.ts';

const U = theme.worldPxPerCell;
/** Côté du carreau en pixels de texture. */
const TILE_PX = 32;

const textures = new Map<PatternKind, Texture>();

function patternTexture(kind: PatternKind): Texture {
  const cached = textures.get(kind);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const context = canvas.getContext('2d');
  if (context) {
    const tile = patternTile(kind, TILE_PX);
    context.strokeStyle = '#ffffff';
    context.fillStyle = '#ffffff';
    context.lineWidth = (theme.patterns.strokeCells / theme.patterns.periodCells) * TILE_PX;
    context.lineCap = 'square';
    for (const [x1, y1, x2, y2] of tile.lines) {
      context.beginPath();
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
      context.stroke();
    }
    for (const circle of tile.circles) {
      context.beginPath();
      context.arc(circle.x, circle.y, circle.r, 0, Math.PI * 2);
      if (circle.filled) context.fill();
      else context.stroke();
    }
  }
  const texture = Texture.from(canvas);
  texture.source.addressMode = 'repeat';
  textures.set(kind, texture);
  return texture;
}

/** Remplissage en motif du joueur, répété tous les `periodCells` en coordonnées du monde. */
export function playerFillPattern(player: number): FillPattern {
  const pattern = new FillPattern(patternTexture(playerPattern(player)), 'repeat');
  const scale = (theme.patterns.periodCells * U) / TILE_PX;
  pattern.setTransform(new Matrix().scale(scale, scale));
  return pattern;
}

/** Contour d'un territoire dans la forme du joueur (boucles en unités du monde). */
export function strokePlayerOutline(
  g: Graphics,
  loops: readonly (readonly Point[])[],
  player: number,
  color: number,
  width: number,
  alpha: number,
): void {
  const outline = playerOutline(player);
  const dash = outline.dash.map((d) => d * U);
  // Tirets très courts : extrémités rondes, ce sont des points.
  const cap = dash.some((d, i) => i % 2 === 0 && d < width) ? 'round' : 'butt';
  for (const loop of loops) {
    for (const piece of dashLine(loop, dash, true)) g.poly(flat(piece), false);
  }
  g.stroke({ width, color, alpha, join: 'round', cap });
  if (outline.double) {
    for (const loop of loops) g.poly(flat(loop));
    g.stroke({
      width: width * theme.patterns.doubleInner,
      color: theme.patterns.doubleColor,
      alpha,
      join: 'round',
    });
  }
}

/** Repère du joueur au-dessus d'un bloc de bataillon : un trait dans sa forme de contour. */
export function strokePlayerTag(
  g: Graphics,
  from: Point,
  to: Point,
  player: number,
  color: number,
  alpha: number,
): void {
  const width = theme.patterns.battalionTagCells * U;
  const outline = playerOutline(player);
  // Tirets à moitié de leur longueur sur la carte : le repère est court.
  const dash = outline.dash.map((d) => (d * U) / 2);
  const cap = dash.some((d, i) => i % 2 === 0 && d < width) ? 'round' : 'butt';
  for (const piece of dashLine([from, to], dash, false)) g.poly(flat(piece), false);
  g.stroke({ width, color, alpha, cap });
  if (outline.double) {
    g.moveTo(from.x, from.y).lineTo(to.x, to.y);
    g.stroke({
      width: width * theme.patterns.doubleInner,
      color: theme.patterns.doubleColor,
      alpha,
    });
  }
}

const flat = (points: readonly Point[]): number[] => points.flatMap((p) => [p.x, p.y]);
