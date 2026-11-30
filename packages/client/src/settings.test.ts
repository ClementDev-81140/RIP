import { describe, expect, it } from 'vitest';
import { defaultSettings, effectiveVolume, parseSettings, textScale } from './settings.ts';
import { theme } from './theme.ts';

describe('réglages du joueur (jalon M10)', () => {
  it('part de la vue de dessus, sans motifs, au volume bas, et suit la préférence du système', () => {
    const settings = defaultSettings(false);
    expect(settings).toEqual({
      tilt: false,
      patterns: false,
      textSize: 0,
      reducedMotion: false,
      volume: theme.settings.volume,
      muted: false,
    });
    expect(settings.volume).toBeLessThanOrEqual(0.3);
    expect(defaultSettings(true).reducedMotion).toBe(true);
  });

  it('reprend le défaut de tout champ absent ou abîmé, et borne les nombres', () => {
    expect(parseSettings(null, false)).toEqual(defaultSettings(false));
    expect(parseSettings('n’importe quoi', true)).toEqual(defaultSettings(true));
    const parsed = parseSettings(
      { tilt: true, patterns: 'oui', textSize: 9, volume: 4, muted: true, reducedMotion: 1 },
      false,
    );
    expect(parsed).toEqual({
      tilt: true,
      patterns: false,
      textSize: theme.settings.textScales.length - 1,
      reducedMotion: false,
      volume: 1,
      muted: true,
    });
    expect(parseSettings({ textSize: 1.5, volume: Number.NaN }, false)).toMatchObject({
      textSize: 0,
      volume: theme.settings.volume,
    });
    expect(parseSettings({ textSize: -3, volume: -1 }, false)).toMatchObject({
      textSize: 0,
      volume: 0,
    });
  });

  it('donne la taille du texte et un volume nul quand le son est coupé', () => {
    expect(textScale({ ...defaultSettings(false), textSize: 2 })).toBe(1.3);
    expect(effectiveVolume({ ...defaultSettings(false), volume: 0.6 })).toBe(0.6);
    expect(effectiveVolume({ ...defaultSettings(false), volume: 0.6, muted: true })).toBe(0);
  });
});
