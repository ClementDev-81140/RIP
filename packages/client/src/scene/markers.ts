/**
 * Repères de partie (jalon M4) : QG des joueurs, QG proposé pendant le placement et poussées
 * d'expansion en cours. Pur dessin : les positions viennent de la vue envoyée par le serveur.
 */
import { Graphics } from 'pixi.js';
import { theme } from '../theme.ts';
import type { Point } from './polylines.ts';

const U = theme.worldPxPerCell;

/** Couleur d'un joueur de 1 à 8 (GDD § Couleurs des joueurs). */
const playerColor = (player: number) => theme.players[player - 1] ?? 0xffffff;

export interface HqMarker {
  /** Cellule du QG. */
  readonly cell: Point;
  /** Joueur de 1 à 8 (couleur). */
  readonly player: number;
}

export interface PushMarker {
  /** Départ (centre de cellule) et cible (cellule), en cellules. */
  readonly from: Point;
  readonly to: Point;
  readonly player: number;
  /** Ordre accepté, pas encore appliqué. */
  readonly pending: boolean;
}

export interface SceneMarkers {
  readonly hqs: readonly HqMarker[];
  readonly pushes: readonly PushMarker[];
  /** QG proposé pendant le placement (le sien seulement). */
  readonly candidate: Point | null;
}

export const NO_MARKERS: SceneMarkers = { hqs: [], pushes: [], candidate: null };

/**
 * Départ du tracé d'une poussée : la cellule du joueur la plus proche de la cible (en cas
 * d'égalité, la plus petite). `null` si le joueur n'a plus de cellule.
 */
export function pushOrigin(
  owners: ArrayLike<number>,
  width: number,
  owner: number,
  target: Point,
): Point | null {
  let best: Point | null = null;
  let bestDistance = Infinity;
  for (let i = 0; i < owners.length; i++) {
    if (owners[i] !== owner) continue;
    const x = i % width;
    const y = Math.floor(i / width);
    const distance = (x - target.x) ** 2 + (y - target.y) ** 2;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = { x, y };
    }
  }
  return best;
}

/** QG : carrés pleins de la couleur du joueur, et anneau du QG proposé. */
export function buildHqMarkers(markers: SceneMarkers): Graphics {
  const g = new Graphics();
  const style = theme.markers;
  const half = (style.hqSizeCells / 2) * U;
  for (const hq of markers.hqs) {
    const cx = (hq.cell.x + 0.5) * U;
    const cy = (hq.cell.y + 0.5) * U;
    g.rect(cx - half, cy - half, 2 * half, 2 * half)
      .fill(playerColor(hq.player))
      .stroke({ width: style.hqBorderCells * U, color: style.hqBorder, alignment: 1 });
    const outer = half + style.hqBorderCells * U;
    g.rect(cx - outer, cy - outer, 2 * outer, 2 * outer).stroke({
      width: style.hqRingCells * U,
      color: style.hqRing,
      alignment: 1,
    });
  }
  if (markers.candidate) {
    const cx = (markers.candidate.x + 0.5) * U;
    const cy = (markers.candidate.y + 0.5) * U;
    g.circle(cx, cy, style.candidateRadiusCells * U).stroke({
      width: style.hqRingCells * 1.5 * U,
      color: style.hqRing,
    });
    g.rect(cx - half, cy - half, 2 * half, 2 * half).fill(style.hqRing);
  }
  return g;
}

/** Poussées : pointillé blanc droit jusqu'à la cible, flèche, anneau de la couleur du joueur. */
export function buildPushes(markers: SceneMarkers): Graphics {
  const g = new Graphics();
  const style = theme.battalions;
  const markerStyle = theme.markers;
  for (const push of markers.pushes) {
    const alpha = push.pending ? markerStyle.pendingAlpha : 1;
    const from = { x: push.from.x + 0.5, y: push.from.y + 0.5 };
    const to = { x: push.to.x + 0.5, y: push.to.y + 0.5 };
    const length = Math.hypot(to.x - from.x, to.y - from.y);
    const ring = markerStyle.pushTargetRadiusCells;
    if (length > ring + style.arrowCells) {
      const ux = (to.x - from.x) / length;
      const uy = (to.y - from.y) / length;
      const end = length - ring - style.arrowCells;
      const period = style.dashCells + style.gapCells;
      for (let t = 0; t < end; t += period) {
        const t1 = Math.min(end, t + style.dashCells);
        g.moveTo((from.x + ux * t) * U, (from.y + uy * t) * U).lineTo(
          (from.x + ux * t1) * U,
          (from.y + uy * t1) * U,
        );
      }
      g.stroke({ width: style.orderWidthCells * U, color: style.order, alpha });
      const tip = { x: to.x - ux * ring, y: to.y - uy * ring };
      const heading = Math.atan2(uy, ux);
      g.poly([
        tip.x * U,
        tip.y * U,
        (tip.x - style.arrowCells * Math.cos(heading - 0.45)) * U,
        (tip.y - style.arrowCells * Math.sin(heading - 0.45)) * U,
        (tip.x - style.arrowCells * Math.cos(heading + 0.45)) * U,
        (tip.y - style.arrowCells * Math.sin(heading + 0.45)) * U,
      ]).fill({ color: style.order, alpha });
    }
    g.circle(to.x * U, to.y * U, ring * U).stroke({
      width: markerStyle.pushTargetWidthCells * U,
      color: playerColor(push.player),
      alpha,
    });
  }
  return g;
}
