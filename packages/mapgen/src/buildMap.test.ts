import { describe, expect, it } from 'vitest';
import { getTerrain, validateGameMap } from '@rip/shared';
import { buildMap, type MapInputs } from './buildMap.ts';
import { createLocalProjection, type Grid } from './projection.ts';
import type { OsmElement } from './raw.ts';
import { serializeMap } from './serialize.ts';

/** Jeu de données de test sur une grille de 20 × 20 (aucune donnée réelle). */
const grid: Grid = { width: 20, height: 20, cellSizeMeters: 25 };
const center = { lat: 44, lon: 1.8, osmId: 1 };
const projection = createLocalProjection(center);
const p = (gx: number, gy: number) => {
  const { lat, lon } = projection.toLatLon({ x: (gx - 10) * 25, y: (10 - gy) * 25 });
  return { lat, lon };
};
const node = (id: number, gx: number, gy: number, tags: Record<string, string>): OsmElement => ({
  type: 'node',
  id,
  ...p(gx, gy),
  tags,
});
const way = (id: number, points: [number, number][], tags: Record<string, string>): OsmElement => ({
  type: 'way',
  id,
  tags,
  geometry: points.map(([gx, gy]) => p(gx, gy)),
});
const square = (min: number, max: number): [number, number][] => [
  [min, min],
  [max, min],
  [max, max],
  [min, max],
  [min, min],
];

const elements: OsmElement[] = [
  node(1, 10.5, 10.5, { place: 'village', name: 'Vaour' }),
  node(2, 3.5, 3.5, { place: 'hamlet', name: 'Le Bourg' }),
  node(3, 17.5, 2.5, { place: 'farm', name: 'Mas' }),
  node(4, 12.5, 4.5, { place: 'locality', name: 'Champ' }),
  node(5, 12.5, 6.5, { place: 'isolated_dwelling' }),
  node(6, 11.5, 12.5, { place: 'neighbourhood', name: 'Quartier' }),
  node(7, 0.5, 8.5, { place: 'isolated_dwelling', name: 'Hors bâti' }),
  way(
    10,
    [
      [14.5, -1],
      [14.5, 21],
    ],
    { waterway: 'river' },
  ),
  way(
    11,
    [
      [-1, 15.5],
      [21, 15.5],
    ],
    { waterway: 'stream' },
  ),
  way(
    12,
    [
      [-1, 17.5],
      [21, 17.5],
    ],
    { waterway: 'stream', tunnel: 'culvert' },
  ),
  way(
    13,
    [
      [-1, 12.5],
      [1.9, 12.5],
    ],
    { waterway: 'ditch' },
  ),
  way(
    20,
    [
      [-1, 10.5],
      [13.6, 10.5],
    ],
    { highway: 'tertiary' },
  ),
  way(
    21,
    [
      [13.6, 10.5],
      [15.4, 10.5],
    ],
    { highway: 'tertiary', bridge: 'yes' },
  ),
  way(
    22,
    [
      [15.4, 10.5],
      [21, 10.5],
    ],
    { highway: 'tertiary' },
  ),
  way(
    23,
    [
      [5.5, 10.5],
      [5.5, 19.5],
    ],
    { highway: 'track' },
  ),
  way(
    24,
    [
      [8.5, 14.6],
      [8.5, 16.4],
    ],
    { highway: 'path', bridge: 'yes' },
  ),
  way(
    25,
    [
      [2.2, 18.2],
      [2.6, 18.6],
    ],
    { highway: 'service' },
  ),
  way(
    26,
    [
      [0.5, 1.5],
      [9.5, 1.5],
    ],
    { highway: 'proposed' },
  ),
  {
    type: 'relation',
    id: 30,
    tags: { landuse: 'forest', type: 'multipolygon' },
    members: [
      {
        type: 'way',
        role: 'outer',
        geometry: square(0, 12)
          .slice(0, 3)
          .map(([x, y]) => p(x, y)),
      },
      {
        type: 'way',
        role: 'outer',
        geometry: square(0, 12)
          .slice(2)
          .map(([x, y]) => p(x, y)),
      },
      { type: 'way', role: 'inner', geometry: square(2, 4).map(([x, y]) => p(x, y)) },
    ],
  },
  way(31, square(16, 20), { natural: 'wood' }),
];

/** Bâtiments (en cellules) : un groupe qui relie Vaour au Quartier, 3 au Mas, 2 au Champ. */
const buildings = (
  [
    [10, 10],
    [10.5, 11],
    [11, 11.5],
    [11.5, 12],
    [17, 2],
    [18, 3],
    [17.5, 3.5],
    [12, 4],
    [13, 5],
  ] as const
).map(([gx, gy]) => p(gx, gy));

const elevations = Array.from({ length: 400 }, (_, i) => {
  const x = i % 20;
  const y = Math.floor(i / 20);
  return 300.4 + (y >= 18 ? 10 * x : 0);
});

const inputs: MapInputs = {
  grid,
  name: 'Vaour',
  projection: 'Équirectangulaire locale centrée sur le nœud place de Vaour',
  center,
  keyPlaceOsmId: center.osmId,
  elements,
  buildings,
  elevations,
  osmDataDate: '2026-01-01T00:00:00Z',
  elevationDataDate: '2026-01-01',
};

describe('buildMap', () => {
  const map = buildMap(inputs);
  const terrain = (x: number, y: number) => getTerrain(map, { x, y });
  const at = (rows: readonly string[], x: number, y: number) => rows[y]?.[x];

  it('produit une carte valide', () => {
    expect(validateGameMap(map)).toEqual([]);
    expect(map.width).toBe(20);
    expect(map.altitude.every(Number.isInteger)).toBe(true);
  });

  it('pose un pont là où une route franchit une rivière, et la rivière ailleurs', () => {
    expect(terrain(14, 10)).toBe('bridge');
    expect(terrain(14, 3)).toBe('river');
    expect(terrain(14, 16)).toBe('river');
    expect(map.bridges).toEqual([
      { x: 14, y: 10 },
      { x: 8, y: 15 },
    ]);
  });

  it('rend les ruisseaux infranchissables sauf sur un pont ou une route, hors buses et fossés', () => {
    expect(at(map.water, 3, 15)).toBe('s');
    expect(terrain(3, 15)).toBe('river');
    expect(terrain(5, 15)).toBe('road');
    expect(terrain(8, 15)).toBe('bridge');
    expect(at(map.water, 11, 17)).toBe('.');
    expect(at(map.water, 1, 12)).toBe('d');
    expect(terrain(1, 12)).toBe('plain');
  });

  it('classe les routes et ignore les tracés non routiers', () => {
    expect(at(map.roads, 0, 10)).toBe('M');
    expect(at(map.roads, 5, 12)).toBe('p');
    expect(at(map.roads, 4, 1)).toBe('.');
  });

  it('supprime les cellules de route isolées', () => {
    expect(at(map.roads, 2, 18)).toBe('.');
    expect(terrain(2, 18)).not.toBe('road');
  });

  it('remplit les forêts en excluant les trous, sous les routes', () => {
    expect(terrain(1, 1)).toBe('forest');
    expect(terrain(2, 2)).toBe('plain');
    expect(terrain(3, 10)).toBe('road');
    expect(terrain(17, 17)).toBe('forest');
    expect(terrain(12, 5)).toBe('plain');
  });

  it('marque les fortes pentes', () => {
    expect(terrain(11, 19)).toBe('slope');
    expect(terrain(13, 5)).toBe('plain');
  });

  it('reprend les lieux nommés et promeut en hameau les lieux-dits entourés de 3 bâtiments', () => {
    expect(map.places.map((place) => [place.name, place.type])).toEqual([
      ['Vaour', 'vaour'],
      ['Le Bourg', 'hamlet'],
      ['Mas', 'hamlet'],
      ['Champ', 'locality'],
      ['Hors bâti', 'locality'],
      ['Quartier', 'locality'],
    ]);
    expect(map.places[0]?.cell).toEqual({ x: 10, y: 10 });
  });

  it('est déterministe', () => {
    expect(serializeMap(buildMap(inputs))).toBe(serializeMap(map));
  });

  it('refuse un nombre d’altitudes différent du nombre de cellules', () => {
    expect(() => buildMap({ ...inputs, elevations: elevations.slice(1) })).toThrow();
  });
});
