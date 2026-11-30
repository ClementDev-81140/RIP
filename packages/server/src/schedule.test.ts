import { gameConfig } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { isPlayTime, localTime, nextResolution, resolutionsBetween } from './schedule.ts';

const HOUR = 3_600_000;

/** Instant d'une heure de Paris (UTC+1 l'hiver, UTC+2 l'été). */
function paris(y: number, m: number, d: number, h: number, min = 0): number {
  for (const offset of [1, 2]) {
    const at = Date.UTC(y, m - 1, d, h - offset, min);
    const local = localTime(at, 'Europe/Paris');
    if (local.hour === h && local.minute === min) return at;
  }
  throw new Error('Heure inexistante à Paris.');
}

const iso = (at: number) => new Date(at).toISOString();

describe('plage de jeu 8 h-22 h (Europe/Paris)', () => {
  it('8 h ouvre la journée, 22 h la ferme', () => {
    expect(isPlayTime(paris(2026, 11, 30, 7, 59))).toBe(false);
    expect(isPlayTime(paris(2026, 11, 30, 8, 0))).toBe(true);
    expect(isPlayTime(paris(2026, 11, 30, 21, 59))).toBe(true);
    expect(isPlayTime(paris(2026, 11, 30, 22, 0))).toBe(false);
    expect(isPlayTime(paris(2026, 11, 30, 3, 0))).toBe(false);
  });

  it('ne dépend pas du fuseau du serveur : 8 h à Paris = 7 h UTC l’hiver, 6 h UTC l’été', () => {
    expect(isPlayTime(Date.UTC(2026, 11, 1, 7, 0))).toBe(true);
    expect(isPlayTime(Date.UTC(2026, 11, 1, 6, 59))).toBe(false);
    expect(isPlayTime(Date.UTC(2026, 6, 1, 6, 0))).toBe(true);
  });
});

describe('prochain tour à l’heure pile', () => {
  it('de 9 h à 22 h, le premier de la journée à 9 h', () => {
    expect(nextResolution(paris(2026, 11, 30, 8, 0))).toBe(paris(2026, 11, 30, 9));
    expect(nextResolution(paris(2026, 11, 30, 8, 30))).toBe(paris(2026, 11, 30, 9));
    expect(nextResolution(paris(2026, 11, 30, 9, 0))).toBe(paris(2026, 11, 30, 10));
    expect(nextResolution(paris(2026, 11, 30, 21, 30))).toBe(paris(2026, 11, 30, 22));
  });

  it('la nuit est gelée : après 22 h, le tour suivant tombe le lendemain à 9 h', () => {
    expect(nextResolution(paris(2026, 11, 30, 22, 0))).toBe(paris(2026, 12, 1, 9));
    expect(nextResolution(paris(2026, 11, 30, 23, 15))).toBe(paris(2026, 12, 1, 9));
    expect(nextResolution(paris(2026, 12, 1, 3, 0))).toBe(paris(2026, 12, 1, 9));
  });

  it('14 tours par jour ; 36 tours lancés un matin à 8 h finissent le surlendemain à 16 h', () => {
    let at = paris(2026, 11, 30, 8);
    const start = at;
    const turns: number[] = [];
    for (let i = 0; i < gameConfig.clock.turnsPerGame; i++) {
      at = nextResolution(at);
      turns.push(at);
    }
    expect(turns.filter((t) => t < paris(2026, 12, 1, 0))).toHaveLength(14);
    expect(turns.at(-1)).toBe(paris(2026, 12, 2, 16));
    expect((at - start) / (24 * HOUR)).toBeCloseTo(2.33, 2);
  });

  it('changement d’heure d’octobre : la nuit dure une heure de plus, le tour reste à 9 h', () => {
    const from = paris(2026, 10, 24, 22);
    const next = nextResolution(from);
    expect(iso(next)).toBe('2026-10-25T08:00:00.000Z');
    expect((next - from) / HOUR).toBe(12);
    expect(nextResolution(next)).toBe(next + HOUR);
  });

  it('changement d’heure de mars : la nuit dure une heure de moins', () => {
    const from = paris(2027, 3, 27, 22);
    const next = nextResolution(from);
    expect(iso(next)).toBe('2027-03-28T07:00:00.000Z');
    expect((next - from) / HOUR).toBe(10);
  });

  it('liste les tours tombés pendant une panne', () => {
    expect(resolutionsBetween(paris(2026, 11, 30, 21, 30), paris(2026, 12, 1, 10, 30))).toEqual([
      paris(2026, 11, 30, 22),
      paris(2026, 12, 1, 9),
      paris(2026, 12, 1, 10),
    ]);
    expect(resolutionsBetween(paris(2026, 11, 30, 22, 30), paris(2026, 12, 1, 8, 59))).toEqual([]);
  });
});
