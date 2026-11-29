import { describe, expect, it } from 'vitest';
import { theme } from '../theme.ts';
import { gaussianBlur, reliefImage } from './relief.ts';

const pixel = (image: ReturnType<typeof reliefImage>, x: number, y: number) =>
  Array.from(image.data.slice((y * image.width + x) * 4, (y * image.width + x) * 4 + 4));

describe('fond et relief', () => {
  it('donne un fond uni anthracite sur un terrain plat sous la première terrasse', () => {
    const image = reliefImage(new Array<number>(16).fill(theme.relief.baseMeters + 1), 4, 4, 3);
    expect(image.width).toBe(12);
    const bg = theme.background.map;
    const expected = [(bg >> 16) & 255, (bg >> 8) & 255, bg & 255, 255];
    for (let i = 0; i < 12 * 12; i++)
      expect(pixel(image, i % 12, Math.floor(i / 12))).toEqual(expected);
  });

  it('éclaircit à peine chaque terrasse et trace un trait sombre entre deux', () => {
    // Pente d'ouest en est : 270, 300, 330… m, une terrasse de plus tous les 28 m.
    const width = 8;
    const altitude = Array.from(
      { length: width * 4 },
      (_, i) => theme.relief.baseMeters + (i % width) * 30,
    );
    const image = reliefImage(altitude, width, 4, 4);
    const row = Array.from({ length: image.width }, (_, x) => pixel(image, x, 8)[0] ?? 0);
    const edge = (theme.relief.edge >> 16) & 255;
    expect(row.filter((v) => v === edge).length).toBeGreaterThanOrEqual(5);
    const plateaus = row.filter((v) => v !== edge);
    expect(Math.max(...plateaus) - Math.min(...plateaus)).toBeLessThanOrEqual(
      theme.relief.maxTerraces * theme.relief.liftPerTerrace + theme.relief.edgeHighlight,
    );
  });

  it('lisse sans changer la moyenne d’un champ constant', () => {
    const blurred = gaussianBlur(new Array<number>(25).fill(300), 5, 5, 1.2);
    for (const v of blurred) expect(v).toBeCloseTo(300, 9);
  });
});
