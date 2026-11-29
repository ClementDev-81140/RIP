import { describe, expect, it } from 'vitest';
import {
  buildBuildingLayer,
  convexHull,
  minimumAreaRect,
  serializeBuildingLayer,
} from './buildings.ts';

const rotate = (points: { x: number; y: number }[], angle: number, dx = 0, dy = 0) =>
  points.map(({ x, y }) => ({
    x: x * Math.cos(angle) - y * Math.sin(angle) + dx,
    y: x * Math.sin(angle) + y * Math.cos(angle) + dy,
  }));

describe('rectangle orienté des bâtiments', () => {
  it('retrouve un rectangle de 4 × 2 tourné de 30°', () => {
    const corners = rotate(
      [
        { x: -2, y: -1 },
        { x: 2, y: -1 },
        { x: 2, y: 1 },
        { x: -2, y: 1 },
      ],
      Math.PI / 6,
      10,
      5,
    );
    const rect = minimumAreaRect(corners);
    expect(rect?.centerX).toBeCloseTo(10, 9);
    expect(rect?.centerY).toBeCloseTo(5, 9);
    expect(rect?.length).toBeCloseTo(4, 9);
    expect(rect?.width).toBeCloseTo(2, 9);
    expect(rect?.angle).toBeCloseTo(Math.PI / 6, 9);
  });

  it('englobe une empreinte en L et ignore les points intérieurs', () => {
    const shape = [
      { x: 0, y: 0 },
      { x: 3, y: 0 },
      { x: 3, y: 1 },
      { x: 1, y: 1 },
      { x: 1, y: 2 },
      { x: 0, y: 2 },
      { x: 0, y: 0 },
    ];
    expect(convexHull(shape)).toHaveLength(5);
    const rect = minimumAreaRect(shape);
    expect((rect?.width ?? 0) * (rect?.length ?? 0)).toBeCloseTo(6, 9);
    expect(rect?.angle).toBeCloseTo(0, 9);
  });

  it('refuse une empreinte dégénérée', () => {
    expect(
      minimumAreaRect([
        { x: 0, y: 0 },
        { x: 1, y: 1 },
        { x: 2, y: 2 },
      ]),
    ).toBeNull();
  });

  it('projette dans la grille, écarte les bâtiments hors emprise et trie par identifiant', () => {
    const grid = { width: 140, height: 140, cellSizeMeters: 25 };
    const center = { lat: 44, lon: 1.8 };
    // Carré d'environ 10 m au centre de la carte, et un bâtiment à 5 km au nord.
    const square = (id: number, lat: number) => ({
      type: 'way' as const,
      id,
      geometry: [
        { lat, lon: 1.8 },
        { lat, lon: 1.800125 },
        { lat: lat + 0.00009, lon: 1.800125 },
        { lat: lat + 0.00009, lon: 1.8 },
        { lat, lon: 1.8 },
      ],
    });
    const layer = buildBuildingLayer({
      grid,
      center,
      footprints: [square(9, 44), square(3, 44), square(5, 44.045)],
      osmDataDate: '2026-11-29T00:00:00Z',
    });
    expect(layer.buildings.map((b) => b[0])).toEqual([3, 9]);
    const [, cx, cy, width, length] = layer.buildings[0] ?? [];
    expect(cx).toBeCloseTo(70.2, 1);
    expect(cy).toBeCloseTo(69.8, 1);
    expect(width).toBeCloseTo(0.4, 1);
    expect(length).toBeCloseTo(0.4, 1);
    expect(JSON.parse(serializeBuildingLayer(layer))).toEqual(layer);
  });
});
