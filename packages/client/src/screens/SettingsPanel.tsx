import { updateSettings, useSettings } from '../settings.ts';
import { playSound } from '../audio/sounds.ts';

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
    >
      <section className="w-96 max-w-full space-y-4 rounded-xl bg-neutral-900 p-5 shadow-xl">
        <h2 id="settings-title" className="text-xl font-bold">
          Réglages
        </h2>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={settings.patterns}
            onChange={(e) => {
              updateSettings({ patterns: e.target.checked });
            }}
          />{' '}
          Motifs daltoniens
        </label>
        <label className="flex items-center gap-2">
          Taille du texte{' '}
          <select
            className="rounded bg-neutral-700 p-1"
            value={settings.textSize}
            onChange={(e) => {
              updateSettings({ textSize: Number(e.target.value) });
            }}
          >
            <option value={0}>Normal</option>
            <option value={1}>Grand</option>
            <option value={2}>Très grand</option>
          </select>
        </label>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={settings.reducedMotion}
            onChange={(e) => {
              updateSettings({ reducedMotion: e.target.checked });
            }}
          />{' '}
          Réduire les animations
        </label>
        <label className="flex gap-2">
          <input
            type="checkbox"
            checked={settings.muted}
            onChange={(e) => {
              updateSettings({ muted: e.target.checked });
            }}
          />{' '}
          Couper le son
        </label>
        <label className="flex items-center gap-2">
          Volume{' '}
          <input
            type="range"
            min="0"
            max="100"
            value={Math.round(settings.volume * 100)}
            disabled={settings.muted}
            onChange={(e) => {
              updateSettings({ volume: Number(e.target.value) / 100 });
            }}
            onPointerUp={() => {
              playSound('turn');
            }}
          />{' '}
          {Math.round(settings.volume * 100)} %
        </label>
        <button type="button" className="rounded bg-emerald-700 px-4 py-2" onClick={onClose}>
          Fermer
        </button>
      </section>
    </div>
  );
}
