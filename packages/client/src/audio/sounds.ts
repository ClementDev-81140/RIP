/** Sons courts Web Audio ; aucun fichier sonore ni accès réseau. */
import { getSettings } from '../settings.ts';
export type SoundName = 'click' | 'validate' | 'turn' | 'contact' | 'victory';
const FREQUENCIES: Record<SoundName, number> = {
  click: 480,
  validate: 660,
  turn: 520,
  contact: 220,
  victory: 880,
};
let context: AudioContext | null = null;
export function playSound(name: SoundName): void {
  const settings = getSettings();
  if (
    settings.muted ||
    settings.volume <= 0 ||
    typeof window === 'undefined' ||
    !('AudioContext' in window)
  )
    return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const now = context.currentTime;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.frequency.value = FREQUENCIES[name];
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(0.12 * settings.volume, now + 0.01);
    gain.gain.linearRampToValueAtTime(0, now + 0.16);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start(now);
    oscillator.stop(now + 0.17);
  } catch {
    /* audio indisponible ou non autorisé */
  }
}
