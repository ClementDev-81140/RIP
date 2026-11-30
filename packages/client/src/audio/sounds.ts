/**
 * Sons de l'interface (jalon M10) : synthétisés avec l'API Web Audio d'après `theme.sounds`,
 * sans aucun fichier (sources et licence : `docs/refs/sons/SOURCES.md`). Discrets et bas par
 * défaut ; le volume et le bouton muet viennent des réglages.
 */
import { effectiveVolume, getSettings } from '../settings.ts';
import { theme } from '../theme.ts';

export type SoundName = 'click' | 'validate' | 'turn' | 'contact' | 'victory';

export interface SoundNote {
  readonly freq: number;
  readonly start: number;
  readonly duration: number;
  readonly wave: OscillatorType;
}

/** Enveloppe d'une note : instants (s) et niveaux, pour `linearRampToValueAtTime`. */
export function noteEnvelope(
  note: SoundNote,
  peak: number,
): { readonly at: number; readonly level: number }[] {
  const { attack, release } = theme.sounds;
  const end = note.start + note.duration;
  const hold = Math.max(note.start + attack, end - release);
  return [
    { at: note.start, level: 0 },
    { at: note.start + attack, level: peak },
    { at: hold, level: peak },
    { at: end, level: 0 },
  ];
}

/** Durée totale d'un son, en secondes. */
export const soundLength = (name: SoundName): number =>
  Math.max(...theme.sounds[name].notes.map((n) => n.start + n.duration));

let context: AudioContext | null = null;
/** Heure du dernier son joué (ms) : un clic de bouton se tait s'il a déjà fait jouer un son. */
let lastPlayedAt = -Infinity;

/** Son de clic d'un bouton, sauf si ce clic vient de jouer un autre son (validation). */
export function playClick(): void {
  if (performance.now() - lastPlayedAt > 40) playSound('click');
}

/** Joue un son au volume des réglages ; rien si muet, volume nul ou Web Audio absent. */
export function playSound(name: SoundName): void {
  lastPlayedAt = performance.now();
  const volume = effectiveVolume(getSettings());
  if (volume <= 0 || typeof window === 'undefined' || !('AudioContext' in window)) return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const sound = theme.sounds[name];
    const peak = sound.gain * volume;
    const t0 = context.currentTime + 0.01;
    for (const note of sound.notes) {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = note.wave;
      oscillator.frequency.value = note.freq;
      gain.gain.setValueAtTime(0, t0 + note.start);
      for (const point of noteEnvelope(note, peak)) {
        gain.gain.linearRampToValueAtTime(point.level, t0 + point.at);
      }
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(t0 + note.start);
      oscillator.stop(t0 + note.start + note.duration + 0.02);
    }
  } catch {
    // Audio refusé par le navigateur (pas encore de geste de l'utilisateur) : on se tait.
  }
}
