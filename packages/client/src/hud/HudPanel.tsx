/**
 * Panneau du jeu : barre de titre qui replie (il ne reste que le titre), bouton × visible, Échap
 * qui ferme le plus récent (`escapeStack`). Largeur et hauteur bornées par sa colonne
 * (`layout.ts`) : le contenu défile à l'intérieur.
 */
import { useState, type ReactNode } from 'react';
import { caps } from '../screens/ui.tsx';
import { useEscape } from './escapeStack.ts';

const SIZES = {
  column: 'w-full',
  narrow: 'w-[260px] max-w-full self-end',
  free: '',
} as const;

export function HudPanel({
  title,
  label,
  testId,
  onClose,
  closeLabel = 'Fermer',
  collapsed: controlled,
  onCollapsedChange,
  aside,
  size = 'column',
  className = '',
  children,
}: {
  title: ReactNode;
  /** Nom accessible (par défaut le titre, s'il est du texte). */
  label?: string;
  testId: string;
  /** Sans `onClose`, pas de × ni d'Échap (tableau de gauche). */
  onClose?: () => void;
  closeLabel?: string;
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Contenu à droite du titre (compteur, mode en cours). */
  aside?: ReactNode;
  /**
   * Largeur : celle de la colonne (`min(340px, 90 %)`), étroite pour les fiches (260 px calée à
   * droite, plus de carte visible), ou libre (réglages, centrés).
   */
  size?: 'column' | 'narrow' | 'free';
  className?: string;
  children: ReactNode;
}) {
  const [own, setOwn] = useState(false);
  const collapsed = controlled ?? own;
  const toggle = () => {
    if (onCollapsedChange) onCollapsedChange(!collapsed);
    else setOwn(!collapsed);
  };
  useEscape(onClose !== undefined, () => onClose?.());
  return (
    <section
      aria-label={label ?? (typeof title === 'string' ? title : undefined)}
      data-testid={testId}
      data-collapsed={collapsed ? 'true' : 'false'}
      className={`pointer-events-auto flex min-h-0 shrink flex-col rounded-[14px] ${SIZES[size]} bg-[var(--hud-bar)] text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)] ${className}`}
    >
      <header className="flex shrink-0 items-center gap-1 pr-2">
        <button
          type="button"
          aria-expanded={!collapsed}
          data-testid={`${testId}-title`}
          title={collapsed ? 'Déplier' : 'Replier'}
          onClick={toggle}
          className="flex min-w-0 flex-1 items-baseline gap-2 py-3 pl-4 text-left"
        >
          <span aria-hidden className="w-[10px] shrink-0 text-[10px] text-[var(--hud-muted-text)]">
            {collapsed ? '▸' : '▾'}
          </span>
          <h2 className={`${caps} truncate text-[14px]`}>{title}</h2>
          {aside !== undefined && (
            <span className="ml-auto truncate text-[11px] tracking-normal text-[var(--hud-muted-text)] normal-case">
              {aside}
            </span>
          )}
        </button>
        {onClose && (
          <button
            type="button"
            aria-label={closeLabel}
            title={`${closeLabel} (Échap)`}
            data-testid={`${testId}-close`}
            onClick={onClose}
            className="flex h-[28px] w-[28px] shrink-0 items-center justify-center rounded-[7px] bg-[var(--hud-button)] text-[16px] leading-none text-[var(--hud-button-text)]"
          >
            ×
          </button>
        )}
      </header>
      {!collapsed && (
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-4">{children}</div>
      )}
    </section>
  );
}

/**
 * Section du tableau de gauche (journaux) : même barre de titre repliable, × qui la masque. Pas
 * d'Échap : le tableau est toujours affiché, Échap ne ferme que ce que le joueur a ouvert.
 */
export function BoardSection({
  title,
  label,
  testId,
  onClose,
  children,
}: {
  title: string;
  label?: string;
  testId: string;
  onClose?: () => void;
  children: ReactNode;
}) {
  const [collapsed, setCollapsed] = useState(false);
  return (
    <section
      aria-label={label ?? title}
      data-testid={testId}
      data-collapsed={collapsed ? 'true' : 'false'}
      className="pointer-events-auto rounded-[10px] bg-[var(--hud-panel)] px-2 py-2 text-[var(--hud-text)]"
    >
      <header className="flex items-center gap-1">
        <button
          type="button"
          aria-expanded={!collapsed}
          data-testid={`${testId}-title`}
          onClick={() => {
            setCollapsed(!collapsed);
          }}
          className="flex min-w-0 flex-1 items-baseline gap-1 px-1 text-left"
        >
          <span aria-hidden className="w-[10px] shrink-0 text-[9px] text-[var(--hud-muted-text)]">
            {collapsed ? '▸' : '▾'}
          </span>
          <h2 className={`${caps} truncate text-[12px] text-[var(--hud-muted-text)]`}>{title}</h2>
        </button>
        {onClose && (
          <button
            type="button"
            aria-label={`Masquer : ${label ?? title}`}
            data-testid={`${testId}-close`}
            onClick={onClose}
            className="flex h-[20px] w-[20px] shrink-0 items-center justify-center rounded-[5px] bg-[var(--hud-button)] text-[13px] leading-none text-[var(--hud-button-text)]"
          >
            ×
          </button>
        )}
      </header>
      {!collapsed && <div className="pt-1">{children}</div>}
    </section>
  );
}
