import { describe, expect, it } from 'vitest';
import { theme } from '../theme.ts';
import {
  clampCamera,
  fitScale,
  gameScale,
  lodFor,
  panBy,
  screenToWorld,
  wheelFactor,
  zoomAt,
} from './camera.ts';

const viewport = { width: 1400, height: 1000 };
const world = { width: 140 * 32, height: 140 * 32 };
const vaour = { x: 70.5 * 32, y: 70.5 * 32 };

describe('caméra', () => {
  it('montre 56 cellules sur le petit côté en vue de jeu, et la carte entière en vue stratégique', () => {
    expect(gameScale(viewport) * 56 * theme.worldPxPerCell).toBeCloseTo(1000, 9);
    expect(fitScale(viewport, world) * world.height).toBeCloseTo(1000, 9);
    const game = { centerX: vaour.x, centerY: vaour.y, scale: gameScale(viewport) };
    expect(lodFor(game, viewport)).toBe('game');
    expect(lodFor({ ...game, scale: fitScale(viewport, world) }, viewport)).toBe('strategic');
  });

  it('garde le point sous le curseur pendant le zoom', () => {
    const camera = { centerX: vaour.x, centerY: vaour.y, scale: gameScale(viewport) };
    const before = screenToWorld(camera, viewport, 900, 300);
    const zoomed = zoomAt(camera, viewport, world, 1.5, 900, 300);
    expect(zoomed.scale).toBeCloseTo(camera.scale * 1.5, 9);
    const after = screenToWorld(zoomed, viewport, 900, 300);
    expect(after.x).toBeCloseTo(before.x, 6);
    expect(after.y).toBeCloseTo(before.y, 6);
  });

  it('borne le zoom et ne sort pas de la carte', () => {
    const camera = { centerX: vaour.x, centerY: vaour.y, scale: gameScale(viewport) };
    const far = zoomAt(camera, viewport, world, 0.001, 700, 500);
    expect(far.scale).toBeCloseTo(fitScale(viewport, world), 9);
    // Carte plus large que haute à l'écran : centrée horizontalement.
    expect(far.centerX).toBeCloseTo(world.width / 2, 9);
    const near = zoomAt(camera, viewport, world, 1000, 700, 500);
    expect(near.scale * 18 * 32).toBeCloseTo(1000, 6);
    const corner = panBy(camera, viewport, world, 1e6, 1e6);
    expect(screenToWorld(corner, viewport, 0, 0)).toEqual({ x: 0, y: 0 });
    const clamped = clampCamera(
      { centerX: -50, centerY: 1e9, scale: camera.scale },
      viewport,
      world,
    );
    expect(screenToWorld(clamped, viewport, 0, viewport.height).y).toBeCloseTo(world.height, 6);
  });

  it('zoome vers l’avant quand la molette monte', () => {
    expect(wheelFactor(-100)).toBeCloseTo(theme.camera.wheelZoomStep, 9);
    expect(wheelFactor(100)).toBeCloseTo(1 / theme.camera.wheelZoomStep, 9);
  });
});
