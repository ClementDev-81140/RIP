import { describe, expect, it } from 'vitest';
import { ManualClock, scaledClock } from './clock.ts';

describe('horloge accélérée', () => {
  it('fait passer le temps et les minuteries `scale` fois plus vite', () => {
    const base = new ManualClock(1_000);
    const clock = scaledClock(base, 60);
    let fired = false;
    clock.setTimeout(() => (fired = true), 3_600_000);
    base.advance(59_999);
    expect(fired).toBe(false);
    base.advance(1);
    expect(fired).toBe(true);
    expect(clock.now()).toBe(1_000 + 3_600_000);
  });

  it('garde un temps virtuel continu d’un démarrage à l’autre avec la même origine', () => {
    const base = new ManualClock(10_000);
    const first = scaledClock(base, 3_600, 10_000);
    base.advance(2_000);
    const beforeStop = first.now();
    // Arrêt de 5 s réelles, puis redémarrage avec la même origine : 5 h virtuelles ont passé.
    base.advance(5_000);
    const second = scaledClock(base, 3_600, 10_000);
    expect(second.now() - beforeStop).toBe(5 * 3_600_000);
  });
});
