import { describe, expect, it } from 'vitest';
import type { GameMap } from '@rip/shared';
import { PREVIEW_COLORS, hillshadeFactor, renderMap } from './renderMap.ts';

const map: GameMap = {
  schemaVersion: 1,
  width: 3,
  height: 3,
  cellSizeMeters: 25,
  terrain: ['f..', '===', '...'],
  roads: ['...', 'MMM', '...'],
  water: ['...', '...', '...'],
  altitude: [300, 300, 300, 300, 300, 300, 300, 300, 300],
  places: [{ name: 'Vaour', type: 'vaour', cell: { x: 1, y: 1 }, osmId: 1 }],
  bridges: [],
  meta: {
    name: 'Test',
    center: { lat: 44, lon: 1.8, osmId: 1 },
    bbox: { south: 0, west: 0, north: 0, east: 0 },
    projection: 'test',
    sources: [],
  },
};

const pixel = (image: ReturnType<typeof renderMap>, x: number, y: number) =>
  `#${[...image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 3)]
    .map((v) => v.toString(16).padStart(2, '0'))
    .join('')}`;

describe('renderMap', () => {
  it('dessine un aplat par cellule à l’échelle demandée', () => {
    const image = renderMap({ ...map, places: [] }, 4, false);
    expect([image.width, image.height]).toEqual([12, 12]);
    expect(pixel(image, 0, 0)).toBe(PREVIEW_COLORS.forest);
    expect(pixel(image, 11, 11)).toBe(PREVIEW_COLORS.plain);
    expect(pixel(image, 5, 5)).toBe(PREVIEW_COLORS.roadMain);
  });

  it('dessine Vaour par-dessus le terrain', () => {
    const image = renderMap(map, 2, true);
    expect(pixel(image, 2, 2)).toBe(PREVIEW_COLORS.places.vaour);
  });

  it('n’assombrit pas un terrain plat', () => {
    expect(hillshadeFactor(map, 1, 1)).toBeCloseTo(1);
  });
});
