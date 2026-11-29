/**
 * Éléments communs des écrans de salon, dans le style du HUD (GDD § Interface) : panneaux gris
 * foncé arrondis, capitales espacées, bouton principal blanc cassé, accent magenta discret.
 */
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import logoUrl from '../../../../docs/refs/branding/logo.svg';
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
  return (
    <span
      aria-hidden="true"
      className="inline-block h-3 w-3 shrink-0 rounded-[3px]"
      style={{ background: playerCss(color), opacity: dim ? 0.35 : 1 }}
    />
  );
}
