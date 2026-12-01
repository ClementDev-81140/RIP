/**
 * Réglages (jalon M10) : accessibilité (motifs daltoniens, taille du texte, animations), caméra
 * inclinée et son. Gardés dans ce navigateur ; tout s'applique aussitôt.
 */
import { useId, type ReactNode } from 'react';
import { playSound } from '../audio/sounds.ts';
import { updateSettings, useSettings } from '../settings.ts';
import { theme } from '../theme.ts';
import { HudPanel } from '../hud/HudPanel.tsx';
import { Button, PatternSwatch, Segmented, Title } from './ui.tsx';

const TEXT_SIZES = [
  { value: '0', label: 'Normal' },
  { value: '1', label: 'Grand' },
  { value: '2', label: 'Très grand' },
] as const;

const ON_OFF = [
  { value: 'off', label: 'Non' },
  { value: 'on', label: 'Oui' },
] as const;

const onOff = (on: boolean) => (on ? 'on' : 'off');

export function SettingsPanel({ onClose }: { onClose: () => void }) {
  const settings = useSettings();
  const volumeId = useId();
  return (
    <div
      className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4"
      data-testid="settings"
    >
      <HudPanel
        title="Réglages"
        testId="settings-panel"
        onClose={onClose}
        size="free"
        className="max-h-full w-[440px] max-w-full"
      >
        <Title>Lisibilité</Title>
        <Row
          label="Motifs daltoniens"
          hint="Un motif et un contour par joueur, en plus de sa couleur."
        >
          <Segmented
            label="Motifs daltoniens"
            options={ON_OFF}
            value={onOff(settings.patterns)}
            onChange={(value) => {
              updateSettings({ patterns: value === 'on' });
            }}
            testId="settings-patterns"
          />
        </Row>
        {settings.patterns && (
          <div className="mb-4 flex flex-wrap gap-2" aria-label="Motifs des joueurs">
            {theme.players.map((_, color) => (
              <PatternSwatch key={color} color={color} size={22} />
            ))}
          </div>
        )}
        <Row label="Taille du texte">
          <Segmented
            label="Taille du texte"
            options={TEXT_SIZES}
            value={String(settings.textSize) as (typeof TEXT_SIZES)[number]['value']}
            onChange={(value) => {
              updateSettings({ textSize: Number(value) });
            }}
            testId="settings-text"
          />
        </Row>
        <Row
          label="Réduire les animations"
          hint="Le tour ne se rejoue plus tout seul : « Revoir le tour » reste là."
        >
          <Segmented
            label="Réduire les animations"
            options={ON_OFF}
            value={onOff(settings.reducedMotion)}
            onChange={(value) => {
              updateSettings({ reducedMotion: value === 'on' });
            }}
            testId="settings-motion"
          />
        </Row>
        <Row
          label="Caméra inclinée"
          hint="Une légère vue en biais : le relief des bâtiments ressort."
        >
          <Segmented
            label="Caméra inclinée"
            options={ON_OFF}
            value={onOff(settings.tilt)}
            onChange={(value) => {
              updateSettings({ tilt: value === 'on' });
            }}
            testId="settings-tilt"
          />
        </Row>

        <Title>Son</Title>
        <div className="mb-4 flex items-center gap-3">
          <label htmlFor={volumeId} className="w-[70px] text-[13px] text-[var(--hud-button-text)]">
            Volume
          </label>
          <input
            id={volumeId}
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(settings.volume * 100)}
            disabled={settings.muted}
            onChange={(event) => {
              updateSettings({ volume: Number(event.target.value) / 100 });
            }}
            onPointerUp={() => {
              playSound('turn');
            }}
            className="flex-1 accent-[var(--hud-validate)] disabled:opacity-40"
            data-testid="settings-volume"
          />
          <span className="w-[42px] text-right text-[13px] text-[var(--hud-button-text)]">
            {Math.round(settings.volume * 100)} %
          </span>
        </div>
        <Button
          className="mb-6 w-full"
          aria-pressed={settings.muted}
          data-testid="settings-mute"
          onClick={() => {
            updateSettings({ muted: !settings.muted });
          }}
        >
          {settings.muted ? 'Son coupé : le remettre' : 'Couper le son'}
        </Button>
        <Button primary className="w-full" data-testid="settings-close" onClick={onClose}>
          Fermer
        </Button>
      </HudPanel>
    </div>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="mb-4">
      <p className="mb-1 text-[14px] text-[var(--hud-text)]">{label}</p>
      {hint !== undefined && (
        <p className="mb-2 text-[12px] text-[var(--hud-muted-text)]">{hint}</p>
      )}
      {children}
    </div>
  );
}
