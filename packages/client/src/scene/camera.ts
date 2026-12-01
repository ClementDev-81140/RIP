/**
 * Caméra 2D vue de dessus : centre (en unités du monde) et échelle (pixels d'écran par unité).
 * Fonctions pures, sans Pixi : zoom autour d'un point, déplacement, limites aux bords de la carte.
 * Caméra inclinée (jalon M10, Q84) : le sol est tassé verticalement de `squash` (cosinus de
 * l'inclinaison) ; 1 en vue de dessus.
 */
import { theme, type Lod } from '../theme.ts';

export interface Camera {
  readonly centerX: number;
  readonly centerY: number;
  readonly scale: number;
  /** Tassement vertical du sol (1 : vue de dessus). */
  readonly squash?: number | undefined;
}

/** Échelle verticale à l'écran (pixels par unité du monde). */
export const scaleY = (camera: Camera): number => camera.scale * (camera.squash ?? 1);

/** Tassement d'une inclinaison en degrés depuis la verticale. */
export const squashFor = (degrees: number): number => Math.cos((degrees * Math.PI) / 180);

export interface Viewport {
  readonly width: number;
  readonly height: number;
}

/** Taille du monde (la carte), en unités du monde. */
export interface WorldSize {
  readonly width: number;
  readonly height: number;
}

const cellsToScale = (viewport: Viewport, cells: number) =>
  Math.min(viewport.width, viewport.height) / (cells * theme.worldPxPerCell);

/** Échelle qui montre toute la carte (vue stratégique). */
export const fitScale = (viewport: Viewport, world: WorldSize) =>
  Math.min(viewport.width / world.width, viewport.height / world.height);

/** Échelle de la vue de jeu : environ 56 cellules sur le plus petit côté. */
export const gameScale = (viewport: Viewport) => cellsToScale(viewport, theme.camera.gameViewCells);

export const scaleLimits = (viewport: Viewport, world: WorldSize) => ({
  min: Math.min(fitScale(viewport, world), gameScale(viewport)),
  max: cellsToScale(viewport, theme.camera.minVisibleCells),
});

/** Niveau de détail selon le nombre de cellules visibles sur le plus petit côté. */
export function lodFor(camera: Camera, viewport: Viewport): Lod {
  const visibleCells =
    Math.min(viewport.width, viewport.height) / (camera.scale * theme.worldPxPerCell);
  return visibleCells > theme.camera.strategicFromCells ? 'strategic' : 'game';
}

/** Ramène l'échelle dans ses limites et le centre dans la carte (centré si la carte tient à l'écran). */
export function clampCamera(camera: Camera, viewport: Viewport, world: WorldSize): Camera {
  const { min, max } = scaleLimits(viewport, world);
  const scale = Math.min(max, Math.max(min, camera.scale));
  const squash = camera.squash ?? 1;
  const clampAxis = (center: number, screen: number, size: number, axisScale: number) => {
    const half = screen / axisScale / 2;
    return half * 2 >= size ? size / 2 : Math.min(size - half, Math.max(half, center));
  };
  return {
    scale,
    squash,
    centerX: clampAxis(camera.centerX, viewport.width, world.width, scale),
    centerY: clampAxis(camera.centerY, viewport.height, world.height, scale * squash),
  };
}

/** Point du monde sous un point de l'écran. */
export function screenToWorld(camera: Camera, viewport: Viewport, sx: number, sy: number) {
  return {
    x: camera.centerX + (sx - viewport.width / 2) / camera.scale,
    y: camera.centerY + (sy - viewport.height / 2) / scaleY(camera),
  };
}

/** Zoom d'un facteur en gardant fixe le point du monde situé sous (sx, sy). */
export function zoomAt(
  camera: Camera,
  viewport: Viewport,
  world: WorldSize,
  factor: number,
  sx: number,
  sy: number,
): Camera {
  const anchor = screenToWorld(camera, viewport, sx, sy);
  const { min, max } = scaleLimits(viewport, world);
  const scale = Math.min(max, Math.max(min, camera.scale * factor));
  const squash = camera.squash ?? 1;
  return clampCamera(
    {
      scale,
      squash,
      centerX: anchor.x - (sx - viewport.width / 2) / scale,
      centerY: anchor.y - (sy - viewport.height / 2) / (scale * squash),
    },
    viewport,
    world,
  );
}

/** Déplacement par glisser : le monde suit le pointeur. */
export function panBy(
  camera: Camera,
  viewport: Viewport,
  world: WorldSize,
  dxScreen: number,
  dyScreen: number,
): Camera {
  return clampCamera(
    {
      ...camera,
      centerX: camera.centerX - dxScreen / camera.scale,
      centerY: camera.centerY - dyScreen / scaleY(camera),
    },
    viewport,
    world,
  );
}

/** Facteur de zoom d'un événement de molette. */
export const wheelFactor = (deltaY: number) => theme.camera.wheelZoomStep ** (-deltaY / 100);
