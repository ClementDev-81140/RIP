import { describe, expect, it } from 'vitest';
import { LAYOUT, leftColumn, overlaps, panelWidth, rightColumn, type Rect } from './layout.ts';

/** Barre du bas (unités, VALIDER, Troupes) : 30 px du bas, environ 225 px de haut à droite. */
const VIEWPORTS = [
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
];

describe('bornes des panneaux', () => {
  it('largeur min(340 px, 90 % de la fenêtre)', () => {
    expect(panelWidth(1280)).toBe(340);
    expect(panelWidth(360)).toBeCloseTo(324);
  });

  for (const viewport of VIEWPORTS) {
    const label = `${String(viewport.width)} × ${String(viewport.height)}`;
    it(`${label} : colonnes dans l’écran, sans chevauchement, QG et barre du bas libres`, () => {
      const right = rightColumn(viewport);
      const left = leftColumn(viewport);
      const screen: Rect = { x: 0, y: 0, ...viewport };
      for (const column of [right, left]) {
        expect(column.x).toBeGreaterThanOrEqual(0);
        expect(column.x + column.width).toBeLessThanOrEqual(screen.width);
        expect(column.y + column.height).toBeLessThanOrEqual(screen.height);
      }
      expect(overlaps(right, left)).toBe(false);
      // Le QG est au centre de l'écran au début de la partie (vue centrée sur lui).
      const hq: Rect = {
        x: viewport.width / 2 - 20,
        y: viewport.height / 2 - 20,
        width: 40,
        height: 40,
      };
      expect(overlaps(right, hq)).toBe(false);
      expect(overlaps(left, hq)).toBe(false);
      // Réserves du bas : la barre des unités et le panneau Troupes.
      expect(viewport.height - (right.y + right.height)).toBe(LAYOUT.rightBottom);
      expect(viewport.height - (left.y + left.height)).toBe(LAYOUT.leftBottom);
    });
  }

  it('fenêtre très basse : une hauteur minimale, le contenu défile', () => {
    expect(rightColumn({ width: 1280, height: 400 }).height).toBe(LAYOUT.minColumn);
  });
});
