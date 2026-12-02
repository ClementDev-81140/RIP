/**
 * Choix des options de partie (jalon M10-bis) : carte (vignette, taille, joueurs conseillés),
 * nombre de joueurs, durée du tour en temps réel, couleur (les 8 du GDD, chacune avec son motif
 * daltonien). Partagés par l'accueil, la partie solo et la salle d'attente.
 */
import type { GameMode, MapId } from '@rip/shared';
import {
  COLOR_NAMES,
  PLAYER_COLORS,
  TURN_SECONDS,
  colorName,
  realtimeHint,
  turnLabel,
} from '../game/optionsView.ts';
import { MAP_BUNDLES, MAP_IDS, advisedPlayersText, mapName, mapSizeText } from '../maps.ts';
import { MODE_HINTS, PatternSwatch, Segmented, caps } from './ui.tsx';

/** Petit intitulé au-dessus d'un choix. */
export function OptionLabel({ children }: { children: string }) {
  return <p className={`${caps} mt-4 mb-1 text-[12px] text-[var(--hud-muted-text)]`}>{children}</p>;
}

/** Vignette d'une carte, nette (un pixel par cellule agrandi). */
export function MapThumbnail({ map, size = 76 }: { map: MapId; size?: number }) {
  return (
    <img
      src={MAP_BUNDLES[map].thumbnail}
      alt=""
      width={size}
      height={size}
      draggable={false}
      className="block rounded-[6px]"
      style={{ imageRendering: 'pixelated', width: size, height: size }}
    />
  );
}

/** Trois cartes côte à côte : vignette, nom, taille en km, joueurs conseillés. */
export function MapPicker({
  value,
  onChange,
  blocked = () => null,
  testId,
}: {
  value: MapId;
  onChange: (map: MapId) => void;
  /** Raison pour laquelle une carte n'est pas possible, `null` sinon. */
  blocked?: (map: MapId) => string | null;
  testId: string;
}) {
  return (
    <div role="group" aria-label="Carte" className="grid grid-cols-3 gap-2">
      {MAP_IDS.map((id) => {
        const on = id === value;
        const reason = blocked(id);
        return (
          <button
            key={id}
            type="button"
            aria-pressed={on}
            disabled={reason !== null}
            title={reason ?? undefined}
            data-testid={`${testId}-${id}`}
            onClick={() => {
              onChange(id);
            }}
            className={`flex flex-col items-center rounded-[9px] border-2 p-2 text-center transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
              on
                ? 'border-[var(--hud-validate)] bg-[var(--hud-button)]'
                : 'border-transparent bg-[var(--menu-field)]'
            }`}
          >
            <MapThumbnail map={id} />
            <span className="mt-1 text-[12px] leading-4 text-[var(--hud-text)]">{mapName(id)}</span>
            <span className="text-[11px] leading-4 text-[var(--hud-muted-text)]">
              {mapSizeText(id)}
            </span>
            <span className="text-[11px] leading-4 text-[var(--hud-muted-text)]">
              {reason ?? advisedPlayersText(id)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Nombre de joueurs au plus : 2 à la capacité de la carte. */
export function PlayerCountPicker({
  value,
  counts,
  onChange,
  testId,
}: {
  value: number;
  counts: readonly number[];
  onChange: (count: number) => void;
  testId: string;
}) {
  return (
    <Segmented
      label="Joueurs au plus"
      options={counts.map((n) => ({ value: String(n), label: String(n) }))}
      value={String(value)}
      onChange={(next) => {
        onChange(Number(next));
      }}
      testId={testId}
    />
  );
}

/**
 * Durée d'un tour : quatre choix en temps réel, avec la durée de la partie ; en asynchrone, le
 * calendrier du GDD, sans choix.
 */
export function TurnPicker({
  mode,
  value,
  onChange,
  testId,
}: {
  mode: GameMode;
  value: number;
  onChange: (seconds: number) => void;
  testId: string;
}) {
  if (mode === 'async') {
    return (
      <p
        className="text-[13px] leading-5 text-[var(--hud-button-text)]"
        data-testid={`${testId}-async`}
      >
        {MODE_HINTS.async}
      </p>
    );
  }
  return (
    <>
      <Segmented
        label="Durée du tour"
        options={TURN_SECONDS.map((s) => ({ value: String(s), label: turnLabel(s) }))}
        value={String(value)}
        onChange={(next) => {
          onChange(Number(next));
        }}
        testId={testId}
      />
      <p className="mt-2 text-[13px] leading-5 text-[var(--hud-button-text)]">
        {realtimeHint(value)}
      </p>
    </>
  );
}

/**
 * Les 8 couleurs du GDD, toujours avec leur motif (reconnaissables sans les couleurs). Une
 * couleur prise par un autre joueur est grisée, avec son nom.
 */
export function ColorPicker({
  value,
  taken = new Map(),
  onChange,
  testId,
}: {
  value: number;
  taken?: ReadonlyMap<number, string>;
  onChange: (color: number) => void;
  testId: string;
}) {
  return (
    <div role="group" aria-label="Ta couleur" className="grid grid-cols-8 gap-1">
      {PLAYER_COLORS.map((color) => {
        const on = color === value;
        const owner = taken.get(color);
        const label =
          owner === undefined ? colorName(color) : `${colorName(color)}, prise par ${owner}`;
        return (
          <button
            key={color}
            type="button"
            aria-pressed={on}
            aria-label={label}
            title={label}
            disabled={owner !== undefined}
            data-testid={`${testId}-${String(color)}`}
            data-taken={owner !== undefined}
            onClick={() => {
              onChange(color);
            }}
            className={`flex flex-col items-center rounded-[8px] border-2 px-0 py-1 disabled:cursor-not-allowed disabled:opacity-30 ${
              on ? 'border-[var(--hud-validate)] bg-[var(--hud-button)]' : 'border-transparent'
            }`}
          >
            <PatternSwatch color={color} size={22} />
            <span className="mt-1 text-[9px] leading-3 text-[var(--hud-muted-text)]">
              {COLOR_NAMES[color]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
