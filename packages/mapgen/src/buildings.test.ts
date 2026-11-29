import { describe, expect, it } from 'vitest';
import {
  buildBuildingLayer,
  convexHull,
  convexIntersectionArea,
  mergeOverlapping,
  minimumAreaRect,
  polygonArea,
  serializeBuildingLayer,
  type BuildingGroup,
} from './buildings.ts';

/** Bâtiment rectangulaire aligné sur les axes, pour les tests de fusion. */
function box(osmId: number, x0: number, y0: number, x1: number, y1: number): BuildingGroup {
  const points = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const rect = minimumAreaRect(points);
  if (rect === null) throw new Error('rectangle dégénéré');
  return { osmId, points, footprintArea: polygonArea(points), rect };
}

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
      footprints: [square(9, 44.0005), square(3, 44), square(5, 44.045)],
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

  it('calcule l’aire de l’intersection de deux rectangles', () => {
    const a = box(1, 0, 0, 2, 2).points;
    const b = box(2, 1, 1, 3, 3).points;
    expect(convexIntersectionArea(a, b)).toBeCloseTo(1, 9);
    expect(convexIntersectionArea(a, box(3, 5, 5, 6, 6).points)).toBe(0);
  });
});

describe('fusion des bâtiments qui se chevauchent', () => {
  it('fusionne deux blocs qui se chevauchent en un seul, sous le plus petit identifiant', () => {
    // Deux ailes d'un même bâtiment : 1 × 0,4 et 0,9 × 0,4 décalées de 0,8 (chevauchement 0,2 × 0,4).
    const merged = mergeOverlapping([box(20, 0.8, 0, 1.8, 0.4), box(10, 0, 0, 1, 0.4)]);
    expect(merged).toHaveLength(1);
    const [only] = merged;
    expect(only?.osmId).toBe(10);
    expect(only?.rect.length).toBeCloseTo(1.8, 9);
    expect(only?.rect.width).toBeCloseTo(0.4, 9);
  });

  it('laisse séparés des blocs qui se touchent ou qui sont loin', () => {
    const merged = mergeOverlapping([box(1, 0, 0, 1, 1), box(2, 1, 0, 2, 1), box(3, 5, 5, 6, 6)]);
    expect(merged.map((g) => g.osmId)).toEqual([1, 2, 3]);
  });

  it('ne fusionne pas si le bloc obtenu serait trop vide (pas de bloc géant)', () => {
    // Deux barres en croix : leur rectangle commun serait rempli à moins de 60 %.
    const merged = mergeOverlapping([box(1, 0, 0.9, 2, 1.1), box(2, 0.9, 0, 1.1, 2)]);
    expect(merged).toHaveLength(2);
  });

  it('donne le même résultat quel que soit l’ordre d’entrée', () => {
    const groups = [
      box(3, 0.8, 0, 1.8, 0.4),
      box(1, 0, 0, 1, 0.4),
      box(2, 1.6, 0, 2.6, 0.4),
      box(9, 7, 7, 8, 8),
    ];
    const ids = (list: BuildingGroup[]) => list.map((g) => [g.osmId, g.rect.length.toFixed(9)]);
    expect(ids(mergeOverlapping([...groups].reverse()))).toEqual(ids(mergeOverlapping(groups)));
    expect(mergeOverlapping(groups)).toHaveLength(2);
  });
});
