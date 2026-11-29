/**
 * Vision (GDD « Vision ») : seules les troupes voient, bataillons et garnisons des lieux (DÉFAUT
 * Q54). La portée de base dépend des types présents, elle grandit avec l'altitude du guetteur
 * (jusqu'à +100 %, DÉFAUT Q53) et elle est divisée par deux pour ce qui est caché en forêt.
 * Le territoire reste connu de tous : la vision ne décide que des bataillons ennemis montrés.
 */
import { gameConfig } from '../gameConfig.ts';
import { visionRange } from './battalions.ts';
import { cellDistance, type SimMap } from './simMap.ts';
import type { GameState } from './state.ts';

/** Un guetteur : sa cellule et sa portée de base en cellules (avant altitude et forêt). */
export interface Viewer {
  readonly cell: number;
  readonly range: number;
}

/** Portée effective d'un guetteur, altitude comprise. */
export const viewerReach = (map: SimMap, viewer: Viewer): number =>
  viewer.range * (map.visionFactor[viewer.cell] ?? 1);

/** Multiplicateur de portée contre ce qui se trouve sur la cellule (forêt : ×0,5). */
export const concealment = (map: SimMap, cell: number): number =>
  map.terrain[cell] === 'forest' ? gameConfig.vision.forestEnemyVisionMultiplier : 1;

/** Le guetteur voit-il la cellule ? */
export const sees = (map: SimMap, viewer: Viewer, cell: number): boolean =>
  cellDistance(map, viewer.cell, cell) <= viewerReach(map, viewer) * concealment(map, cell);

/** Un des guetteurs voit-il la cellule ? */
export const seenBy = (map: SimMap, viewers: readonly Viewer[], cell: number): boolean =>
  viewers.some((viewer) => sees(map, viewer, cell));

/** Garnisons des lieux tenus par le joueur, qui voient comme une petite troupe (DÉFAUT Q54). */
export function garrisonViewers(
  state: Pick<GameState, 'owner' | 'places'>,
  playerIndex: number,
): Viewer[] {
  const range = gameConfig.battalions.types[gameConfig.vision.garrisonVisionType].vision;
  return state.places
    .filter((place) => place.garrison > 0 && state.owner[place.cell] === playerIndex + 1)
    .map((place) => ({ cell: place.cell, range }));
}

/** Bataillons du joueur, à leur position dans l'état. */
export function battalionViewers(
  state: Pick<GameState, 'battalions'>,
  playerIndex: number,
): Viewer[] {
  return state.battalions
    .filter((battalion) => battalion.owner === playerIndex)
    .map((battalion) => ({ cell: battalion.cell, range: visionRange(battalion.men) }));
}

/**
 * Carte de visibilité : 1 pour chaque cellule vue par au moins un guetteur. La forêt divise la
 * portée par deux pour les cellules boisées, comme pour un bataillon qui s'y cache.
 */
export function visibleCells(map: SimMap, viewers: readonly Viewer[]): Uint8Array {
  const visible = new Uint8Array(map.size);
  for (const viewer of viewers) {
    const reach = viewerReach(map, viewer);
    const radius = Math.ceil(reach);
    const vx = viewer.cell % map.width;
    const vy = Math.floor(viewer.cell / map.width);
    for (let y = Math.max(0, vy - radius); y <= Math.min(map.height - 1, vy + radius); y++) {
      for (let x = Math.max(0, vx - radius); x <= Math.min(map.width - 1, vx + radius); x++) {
        const cell = y * map.width + x;
        if (visible[cell] === 0 && Math.hypot(x - vx, y - vy) <= reach * concealment(map, cell)) {
          visible[cell] = 1;
        }
      }
    }
  }
  return visible;
}
