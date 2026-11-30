import { describe, expect, it } from 'vitest';
import { theme } from '../theme.ts';
import { noteEnvelope, soundLength, type SoundName } from './sounds.ts';

const NAMES: readonly SoundName[] = ['click', 'validate', 'turn', 'contact', 'victory'];

describe('sons synthétisés (jalon M10)', () => {
  it('sont courts et discrets : niveau de crête bas, moins d’une seconde', () => {
    for (const name of NAMES) {
      expect(theme.sounds[name].gain).toBeLessThanOrEqual(0.2);
      expect(soundLength(name)).toBeLessThan(1);
    }
    expect(soundLength('click')).toBeLessThan(0.05);
  });

  it('montent puis retombent à zéro, sans clic à l’attaque ni à la fin', () => {
    for (const name of NAMES) {
      for (const note of theme.sounds[name].notes) {
        const envelope = noteEnvelope(note, 0.5);
        expect(envelope[0]?.level).toBe(0);
        expect(envelope[envelope.length - 1]?.level).toBe(0);
        expect(Math.max(...envelope.map((p) => p.level))).toBe(0.5);
        for (let i = 1; i < envelope.length; i++) {
          expect(envelope[i]?.at).toBeGreaterThanOrEqual(envelope[i - 1]?.at ?? 0);
        }
        expect(envelope[envelope.length - 1]?.at).toBeCloseTo(note.start + note.duration, 9);
      }
    }
  });
});
