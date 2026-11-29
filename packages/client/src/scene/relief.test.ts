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
    const bg = (theme.background.map >> 16) & 255;
    // Un trait par terrasse franchie (298, 326, 354 m…) : minimums locaux nettement sombres.
    const lines = row.filter(
      (v, x) => v < bg - 4 && v <= (row[x - 1] ?? 255) && v < (row[x + 1] ?? 255),
    );
    expect(lines.length).toBeGreaterThanOrEqual(5);
    // Au moins 40 % d'encre au plus sombre, même quand le trait tombe entre deux pixels.
    for (const v of lines) expect(v).toBeLessThanOrEqual(bg - 0.4 * (bg - edge));
    const plateaus = row.filter((v) => v >= bg);
    expect(Math.max(...plateaus) - Math.min(...plateaus)).toBeLessThanOrEqual(
      theme.relief.maxTerraces * theme.relief.liftPerTerrace + theme.relief.edgeHighlight,
    );
  });

  it('antialiase les traits obliques : pixels intermédiaires, environ un pixel de trait par rangée', () => {
    // Pente diagonale : les courbes de niveau sont des droites à 45°, sans marches.
    const size = 8;
    const altitude = Array.from(
      { length: size * size },
      (_, i) => theme.relief.baseMeters + 5 + ((i % size) + Math.floor(i / size)) * 9,
    );
    const pxPerCell = 6;
    const image = reliefImage(altitude, size, size, pxPerCell);
    const bg = (theme.background.map >> 16) & 255;
    const edge = (theme.relief.edge >> 16) & 255;
    const rowInk = (y: number) =>
      Array.from({ length: image.width }, (_, x) => pixel(image, x, y)[0] ?? 0)
        .map((v) => Math.max(0, (bg - v) / (bg - edge)))
        .reduce((a, b) => a + b, 0);
    const values = new Set<number>();
    for (let x = 0; x < image.width; x++) values.add(pixel(image, x, 20)[0] ?? 0);
    expect([...values].some((v) => v > edge + 2 && v < bg - 2)).toBe(true);
    // Encre d'une rangée : stable d'une rangée à l'autre (pas de marche ni de trou).
    const inks = [18, 19, 20, 21, 22, 23].map(rowInk);
    expect(Math.max(...inks) - Math.min(...inks)).toBeLessThan(0.35);
  });

  it('lisse sans changer la moyenne d’un champ constant', () => {
    const blurred = gaussianBlur(new Array<number>(25).fill(300), 5, 5, 1.2);
    for (const v of blurred) expect(v).toBeCloseTo(300, 9);
  });
});
