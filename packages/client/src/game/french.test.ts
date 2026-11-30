import { describe, expect, it } from 'vitest';
import { de } from './french';

describe('de', () => {
  it('élide devant une voyelle, y compris accentuée', () => {
    expect(de('Arnaud')).toBe('d’Arnaud');
    expect(de('Esclarmonde')).toBe('d’Esclarmonde');
    expect(de('Élise')).toBe('d’Élise');
    expect(de('Al Brétou')).toBe('d’Al Brétou');
  });
  it('garde « de » devant une consonne', () => {
    expect(de('Bertrand')).toBe('de Bertrand');
    expect(de('Vaour')).toBe('de Vaour');
    expect(de('Hugues')).toBe('de Hugues');
  });
});
