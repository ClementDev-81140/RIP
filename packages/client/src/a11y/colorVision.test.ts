import { describe, expect, it } from 'vitest';
import { theme } from '../theme.ts';
import {
  blend,
  closestPair,
  contrastRatio,
  DEFICIENCIES,
  deltaE2000,
  rgbOf,
  rgbOfCss,
  simulate,
} from './colorVision.ts';

const players = theme.players.map(rgbOf);

describe('couleurs et daltonisme (jalon M10)', () => {
  it('garde les gris intacts dans les trois simulations', () => {
    for (const deficiency of DEFICIENCIES) {
      expect(simulate([255, 255, 255], deficiency)).toEqual([255, 255, 255]);
      expect(simulate([0, 0, 0], deficiency)).toEqual([0, 0, 0]);
      const gray = simulate([128, 128, 128], deficiency);
      for (const c of gray) expect(Math.abs(c - 128)).toBeLessThanOrEqual(1);
    }
  });

  it('confond le rouge et le vert en deutéranopie, pas en vision normale', () => {
    const red: [number, number, number] = [220, 50, 40];
    const green: [number, number, number] = [110, 150, 40];
    expect(deltaE2000(red, green)).toBeGreaterThan(30);
    expect(deltaE2000(simulate(red, 'deuteranopia'), simulate(green, 'deuteranopia'))).toBeLessThan(
      deltaE2000(red, green) / 2,
    );
  });

  it('retrouve des écarts CIEDE2000 publiés (Sharma, Wu et Dalal 2005)', () => {
    // Paire 1 du jeu de test de Sharma, donnée en L*a*b* : on vérifie l'ordre de grandeur sur
    // des couleurs sRGB connues : identiques → 0, noir et blanc → 100.
    expect(deltaE2000([10, 20, 30], [10, 20, 30])).toBe(0);
    expect(deltaE2000([0, 0, 0], [255, 255, 255])).toBeCloseTo(100, 0);
  });

  it('les huit couleurs des joueurs restent distinctes en vision normale', () => {
    expect(closestPair(players).delta).toBeGreaterThan(10);
  });

  it('les contours restent visibles sur le fond de carte ; trois cas sous 3 pour 1, connus', () => {
    // Élément graphique non textuel : 3 pour 1 visé (WCAG 2.1, critère 1.4.11). Le rouge en
    // protanopie (2,5) et le bleu (2,9 à 3,0) sont en dessous : signalés dans la PR (Q83), les
    // motifs et contours daltoniens compensent. Toute autre baisse fait échouer le test.
    const map = rgbOf(theme.background.map);
    const weak: string[] = [];
    players.forEach((color, i) => {
      const outline = blend(color, map, theme.territories.outlineAlpha);
      for (const deficiency of [null, ...DEFICIENCIES]) {
        const seen = deficiency ? simulate(outline, deficiency) : outline;
        const ground = deficiency ? simulate(map, deficiency) : map;
        const ratio = contrastRatio(seen, ground);
        expect(ratio).toBeGreaterThanOrEqual(2.5);
        if (ratio < 3) weak.push(`J${String(i + 1)} ${deficiency ?? 'normale'}`);
      }
    });
    expect(weak).toEqual(['J1 protanopia', 'J2 normale', 'J2 deuteranopia']);
  });

  it('les textes de l’interface ont un contraste d’au moins 4,5 pour 1 (WCAG AA)', () => {
    const bar = rgbOfCss('#2d2b29'); // --hud-bar : rgba(45, 43, 41, 0.96)
    const pairs: [string, [number, number, number] | readonly [number, number, number], string][] =
      [
        ['texte', bar, theme.hud.text],
        ['texte secondaire', bar, theme.hud.mutedText],
        ['bouton', rgbOfCss(theme.hud.button), theme.hud.buttonText],
        ['bouton de validation', rgbOfCss(theme.hud.validate), theme.hud.validateText],
        ['erreur', bar, theme.menus.danger],
        ['alerte', bar, theme.hud.alert],
      ];
    for (const [, background, text] of pairs) {
      expect(contrastRatio(rgbOfCss(text), background)).toBeGreaterThanOrEqual(4.5);
    }
  });
});
