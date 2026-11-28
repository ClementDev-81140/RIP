import { describe, expect, it } from 'vitest';
import { buildingCenters, buildingGroup } from './places.ts';

describe('buildingGroup', () => {
  it('suit les bâtiments de proche en proche depuis le lieu', () => {
    const buildings = [
      { x: 30, y: 0 },
      { x: 70, y: 0 },
      { x: 110, y: 0 },
      { x: 200, y: 0 },
      { x: 0, y: -60 },
    ];
    expect([...buildingGroup({ x: 0, y: 0 }, buildings, 50)].sort()).toEqual([0, 1, 2]);
    expect(buildingGroup({ x: 0, y: 0 }, buildings, 20).size).toBe(0);
    expect(buildingGroup({ x: 0, y: 0 }, buildings, 60).size).toBe(4);
  });
});

describe('buildingCenters', () => {
  it('prend le centre des chemins et la position des nœuds', () => {
    expect(
      buildingCenters([
        { type: 'way', id: 1, center: { lat: 44, lon: 1.8 } },
        { type: 'node', id: 2, lat: 44.1, lon: 1.9 },
        { type: 'relation', id: 3 },
      ]),
    ).toEqual([
      { lat: 44, lon: 1.8 },
      { lat: 44.1, lon: 1.9 },
    ]);
  });
});
