/**
 * Réglages du joueur (jalon M10) : accessibilité, caméra et son, gardés dans le `localStorage` de
 * ce navigateur. Aucune règle de jeu ici. Défauts : DÉFAUT Q84 (caméra) et Q85 (accessibilité et
 * son) ; motifs daltoniens : Q83.
 */
import { useSyncExternalStore } from 'react';
import { theme } from './theme.ts';

export interface Settings {
  /** Caméra légèrement inclinée (vue de dessus par défaut). */
  readonly tilt: boolean;
  /** Motifs et contours daltoniens sur les territoires et les bataillons. */
  readonly patterns: boolean;
  /** Indice dans `theme.settings.textScales` : 0 normal, 1 grand, 2 très grand. */
  readonly textSize: number;
  /** Réduction des animations : pas de lecture automatique du tour, pas de transitions. */
  readonly reducedMotion: boolean;
  /** Volume de 0 à 1. */
  readonly volume: number;
  readonly muted: boolean;
}

export const SETTINGS_KEY = 'rip.settings';

export function defaultSettings(prefersReducedMotion: boolean): Settings {
  return {
    tilt: false,
    patterns: false,
    textSize: 0,
    reducedMotion: prefersReducedMotion,
    volume: theme.settings.volume,
    muted: false,
  };
}

const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** Réglages lus d'une valeur quelconque : tout champ absent ou abîmé reprend son défaut. */
export function parseSettings(raw: unknown, prefersReducedMotion: boolean): Settings {
  const base = defaultSettings(prefersReducedMotion);
  if (typeof raw !== 'object' || raw === null) return base;
  const value = raw as Record<string, unknown>;
  const textSize = value.textSize;
  const volume = value.volume;
  return {
    tilt: bool(value.tilt, base.tilt),
    patterns: bool(value.patterns, base.patterns),
    textSize:
      typeof textSize === 'number' && Number.isInteger(textSize)
        ? clamp(textSize, 0, theme.settings.textScales.length - 1)
        : base.textSize,
    reducedMotion: bool(value.reducedMotion, base.reducedMotion),
    volume:
      typeof volume === 'number' && Number.isFinite(volume) ? clamp(volume, 0, 1) : base.volume,
    muted: bool(value.muted, base.muted),
  };
}

/** Facteur de taille du texte. */
export const textScale = (settings: Settings): number =>
  theme.settings.textScales[settings.textSize] ?? 1;

/** Volume effectif (0 si muet). */
export const effectiveVolume = (settings: Settings): number =>
  settings.muted ? 0 : settings.volume;

// ---------------------------------------------------------------------------------------------
// Stockage et abonnement (navigateur)
// ---------------------------------------------------------------------------------------------

const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' &&
  typeof window.matchMedia === 'function' &&
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function load(): Settings {
  try {
    const stored = localStorage.getItem(SETTINGS_KEY);
    return parseSettings(stored === null ? null : JSON.parse(stored), prefersReducedMotion());
  } catch {
    return defaultSettings(prefersReducedMotion());
  }
}

let current: Settings | null = null;
const listeners = new Set<() => void>();

export function getSettings(): Settings {
  current ??= load();
  return current;
}

export function updateSettings(patch: Partial<Settings>): void {
  current = parseSettings({ ...getSettings(), ...patch }, prefersReducedMotion());
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(current));
  } catch {
    // Stockage plein ou interdit : les réglages valent pour cette page seulement.
  }
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Réglages courants, rafraîchis à chaque changement. */
export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings, getSettings);
}
