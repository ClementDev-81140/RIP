import { describe, expect, it } from 'vitest';
import type { ZoneType } from '@rip/shared';
import {
  fitDamier,
  isDiscovered,
  isSameTerrain,
  neighborsOf,
  visibleZones,
  zoneColor,
  zoneAtPoint,
  zoneOrigin,
  ZONE_COLORS,
  type DamierMetrics,
} from './zoneLayers.ts';

const metrics: DamierMetrics = { cellSize: 48, gap: 2 };

/** Mini-carte factice : 3x3, types alternés. */
const types = [
  'plain',
  'forest',
  'plain',
  'forest',
  'plain',
  'forest',
  'plain',
  'forest',
  'plain',
] as const;
const map = {
  size: 3,
  zoneType: types,
} as unknown as Parameters<typeof isSameTerrain>[0];

describe('rendu du damier de zones', () => {
  it('cadre le damier dans la surface sans agrandir ni rogner', () => {
    expect(fitDamier(600, 400, 1000)).toEqual({ scale: 0.4, x: 100, y: 0 });
    expect(fitDamier(1200, 800, 500)).toEqual({ scale: 1, x: 350, y: 150 });
    expect(fitDamier(0, 0, 500)).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('attribue une couleur à chaque type de zone', () => {
    for (const type of Object.keys(ZONE_COLORS) as ZoneType[]) {
      expect(zoneColor(type)).toMatch(/^#[0-9a-f]{6}$/i);
    }
    expect(zoneColor('forest')).not.toBe(zoneColor('river'));
  });

  it(`calcule les voisins d'une zone (pas de diagonale)`, () => {
    // Centre d'une 3x3 : 4 voisins.
    expect([...neighborsOf(4, 3)].sort((a, b) => a - b)).toEqual([1, 3, 5, 7]);
    // Bord gauche : pas de voisin à l'ouest.
    expect([...neighborsOf(3, 3)].sort((a, b) => a - b)).toEqual([0, 4, 6]);
  });

  it('détecte les frontières entre zones de type différent', () => {
    expect(isSameTerrain(map, 0, 1)).toBe(false); // plain / forest
    expect(isSameTerrain(map, 0, 3)).toBe(false); // plain / forest
    expect(isSameTerrain(map, 0, 2)).toBe(true); // plain / plain
  });

  it('repère les cases et ignore les marges et les interstices', () => {
    expect(zoneAtPoint(2, 2, 3, metrics, 48)).toBe(0);
    expect(zoneAtPoint(54, 54, 3, metrics, 48)).toBe(4);
    expect(zoneAtPoint(1, 2, 3, metrics, 48)).toBeNull();
    expect(zoneAtPoint(50, 54, 3, metrics, 48)).toBeNull();
    expect(zoneAtPoint(152, 54, 3, metrics, 48)).toBeNull();
  });

  it(`calcule l'origine pixel d'une zone`, () => {
    const origin = zoneOrigin(4, 3, metrics, 48);
    expect(origin).toEqual({ x: 2 + 1 * (48 + 2), y: 2 + 1 * (48 + 2) });
  });

  it('dérive les zones visibles (vue + ses voisines)', () => {
    expect([...visibleZones([4], 3)].sort((a, b) => a - b)).toEqual([1, 3, 4, 5, 7]);
  });

  it('distingue découvert et non découvert par le brouillard', () => {
    expect(isDiscovered(4, [4], 3)).toBe(true); // vue
    expect(isDiscovered(1, [4], 3)).toBe(true); // voisin de la vue
    expect(isDiscovered(0, [4], 3)).toBe(false); // loin
  });
});
