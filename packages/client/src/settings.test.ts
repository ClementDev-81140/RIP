import { describe, expect, it } from 'vitest';
import { defaults, parseSettings } from './settings.ts';
import { playerPattern } from './scene/playerPatterns.ts';

describe('Accessibilité', () => {
  it('A1 : réglages invalides bornés et préférence système conservée', () => {
    expect(defaults(true).reducedMotion).toBe(true);
    expect(
      parseSettings({ patterns: true, textSize: 99, volume: 2, muted: true }, false),
    ).toMatchObject({ patterns: true, textSize: 2, volume: 1, muted: true });
    expect(parseSettings(null, true)).toEqual(defaults(true));
  });
  it('A2 : huit motifs distincts utilisables sans couleur', () => {
    expect(
      new Set(Array.from({ length: 8 }, (_, index) => JSON.stringify(playerPattern(index)))).size,
    ).toBe(8);
  });
});
