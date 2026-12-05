/** Réglages d'accessibilité de ce navigateur (Q83 et Q85). */
import { useSyncExternalStore } from 'react';

export interface Settings {
  readonly patterns: boolean;
  readonly textSize: number;
  readonly reducedMotion: boolean;
  readonly volume: number;
  readonly muted: boolean;
}
export const SETTINGS_KEY = 'rip.settings';
export function defaults(reducedMotion: boolean): Settings {
  return { patterns: false, textSize: 0, reducedMotion, volume: 0.3, muted: false };
}
export function parseSettings(raw: unknown, reducedMotion: boolean): Settings {
  const base = defaults(reducedMotion);
  if (!raw || typeof raw !== 'object') return base;
  const v = raw as Record<string, unknown>;
  return {
    patterns: typeof v.patterns === 'boolean' ? v.patterns : base.patterns,
    textSize:
      typeof v.textSize === 'number' && Number.isInteger(v.textSize)
        ? Math.max(0, Math.min(2, v.textSize))
        : 0,
    reducedMotion: typeof v.reducedMotion === 'boolean' ? v.reducedMotion : base.reducedMotion,
    volume:
      typeof v.volume === 'number' && Number.isFinite(v.volume)
        ? Math.max(0, Math.min(1, v.volume))
        : base.volume,
    muted: typeof v.muted === 'boolean' ? v.muted : base.muted,
  };
}
const motion = () =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;
function load(): Settings {
  try {
    return parseSettings(
      JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null') as unknown,
      motion(),
    );
  } catch {
    return defaults(motion());
  }
}
let current: Settings | null = null;
const listeners = new Set<() => void>();
export function getSettings(): Settings {
  return (current ??= load());
}
export function updateSettings(patch: Partial<Settings>): void {
  current = parseSettings({ ...getSettings(), ...patch }, motion());
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(current));
  } catch {
    /* réglages en mémoire uniquement */
  }
  for (const listener of listeners) listener();
}
export function useSettings(): Settings {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getSettings,
    getSettings,
  );
}
