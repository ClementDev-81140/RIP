/**
 * Éléments communs des écrans de salon, dans le style du HUD (GDD § Interface) : panneaux gris
 * foncé arrondis, capitales espacées, bouton principal blanc cassé, accent magenta discret.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { gameConfig } from '@rip/shared';
import { realtimeHint } from '../game/optionsView.ts';
import logoUrl from '../../../../docs/refs/branding/logo.svg';
import { patternTile, playerPattern } from '../scene/patterns.ts';
import { useSettings } from '../settings.ts';
import { theme } from '../theme.ts';

export const caps = 'uppercase tracking-[0.12em]';

/** Couleur CSS d'un joueur (indice 0 à 7, ordre du GDD). */
export const playerCss = (color: number): string =>
  `#${(theme.players[color] ?? 0xffffff).toString(16).padStart(6, '0')}`;

export function Panel({
  children,
  className = '',
  label,
}: {
  children: ReactNode;
  className?: string;
  label?: string;
}) {
  return (
    <section
      aria-label={label}
      className={`pointer-events-auto rounded-[14px] bg-[var(--hud-bar)] p-6 text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)] ${className}`}
    >
      {children}
    </section>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return (
    <>
      <h2 className={`${caps} text-[17px]`}>{children}</h2>
      {/* Accent de marque : un petit soulignement magenta, comme le bandeau de tour. */}
      <div className="mt-1 mb-4 h-[2px] w-[90px] bg-[var(--hud-brand)]" />
    </>
  );
}

export function Button({
  primary = false,
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { primary?: boolean }) {
  const look = primary
    ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)] shadow-[0_4px_0_var(--hud-validate-shade)] text-[16px]'
    : 'bg-[var(--hud-button)] text-[var(--hud-button-text)] text-[14px]';
  return (
    <button
      type="button"
      {...props}
      className={`${caps} rounded-[10px] px-5 py-3 transition-opacity disabled:cursor-not-allowed disabled:opacity-40 ${look} ${className}`}
    />
  );
}

export function TextField({
  label,
  value,
  onChange,
  placeholder,
  maxLength,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  maxLength?: number;
  testId?: string;
}) {
  return (
    <label className="block">
      <span className={`${caps} text-[12px] text-[var(--hud-muted-text)]`}>{label}</span>
      <input
        value={value}
        placeholder={placeholder}
        maxLength={maxLength}
        data-testid={testId}
        onChange={(event) => {
          onChange(event.target.value);
        }}
        className="mt-1 block w-full rounded-[8px] border border-[var(--menu-field-border)] bg-[var(--menu-field)] px-3 py-2 text-[15px] text-[var(--hud-text)] outline-none focus:border-[var(--hud-brand)]"
      />
    </label>
  );
}

export function Logo({ className = '' }: { className?: string }) {
  return <img src={logoUrl} alt="RIP" className={className} draggable={false} />;
}

/** Pastille de couleur d'un joueur. */
export function Swatch({ color, dim = false }: { color: number; dim?: boolean }) {
  const { patterns } = useSettings();
  if (patterns) return <PatternSwatch color={color} dim={dim} />;
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3 w-3 shrink-0 rounded-[3px]"
      style={{ background: playerCss(color), opacity: dim ? 0.35 : 1 }}
    />
  );
}

/**
 * Pastille avec le motif du joueur (motifs daltoniens activés, jalon M10) : couleur, motif en
 * sombre par-dessus, pour reconnaître sur la carte le territoire de chaque nom.
 */
export function PatternSwatch({
  color,
  dim = false,
  size = 14,
}: {
  color: number;
  dim?: boolean;
  size?: number;
}) {
  const kind = playerPattern(color + 1);
  const tile = patternTile(kind, size / 2);
  const id = `motif-${String(color)}-${String(size)}`;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox={`0 0 ${String(size)} ${String(size)}`}
      className="inline-block shrink-0"
      style={{ opacity: dim ? 0.35 : 1 }}
      data-pattern={kind}
    >
      <defs>
        <pattern id={id} width={size / 2} height={size / 2} patternUnits="userSpaceOnUse">
          {tile.lines.map(([x1, y1, x2, y2], i) => (
            <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} stroke={PATTERN_INK} strokeWidth={1.3} />
          ))}
          {tile.circles.map((c, i) => (
            <circle
              key={`c${String(i)}`}
              cx={c.x}
              cy={c.y}
              r={c.r}
              fill={c.filled ? PATTERN_INK : 'none'}
              stroke={PATTERN_INK}
              strokeWidth={c.filled ? 0 : 1.1}
            />
          ))}
        </pattern>
      </defs>
      <rect width={size} height={size} rx={3} fill={playerCss(color)} />
      <rect width={size} height={size} rx={3} fill={`url(#${id})`} />
    </svg>
  );
}

/** Encre du motif sur la pastille : l'anthracite du fond de carte. */
const PATTERN_INK = `#${theme.patterns.doubleColor.toString(16).padStart(6, '0')}`;

/** Choix à deux ou trois boutons (mode de jeu, difficulté) : un seul enfoncé. */
export function Segmented<T extends string>({
  label,
  options,
  value,
  onChange,
  testId,
}: {
  label: string;
  options: readonly { readonly value: T; readonly label: string }[];
  value: T;
  onChange: (value: T) => void;
  testId: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className="flex gap-1 rounded-[10px] bg-[var(--menu-field)] p-1"
    >
      {options.map((option) => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            data-testid={`${testId}-${option.value}`}
            onClick={() => {
              onChange(option.value);
            }}
            className={`${caps} flex-1 rounded-[8px] px-2 py-2 text-[12px] ${
              on ? 'bg-[var(--hud-button)] text-[var(--hud-text)]' : 'text-[var(--hud-muted-text)]'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export const MODE_OPTIONS = [
  { value: 'realtime', label: 'Temps réel' },
  { value: 'async', label: 'Asynchrone' },
] as const;

/**
 * Une ligne d'explication du mode choisi (GDD § Horloge et modes de jeu). Le temps réel est dit à
 * la durée par défaut ; l'écran de création le redit à la durée choisie (`realtimeHint`).
 */
export const MODE_HINTS = {
  realtime: realtimeHint(gameConfig.clock.realtime.turnSeconds),
  async:
    'Un tour à chaque heure pile, de 9 h à 22 h (heure de Paris) : une partie en deux jours et demi. Tes ordres attendent le tour, même déconnecté.',
} as const;
