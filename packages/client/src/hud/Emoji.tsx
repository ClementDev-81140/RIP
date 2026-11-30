/**
 * Réactions du GDD (👍 👎 😂 😡 🤝 🗡️ ⏳) dessinées en SVG : les polices d'emojis manquent souvent
 * (et le rendu sans tête n'en a pas). Traits clairs du HUD, un seul style.
 */
import type { EmojiId } from '@rip/shared';
import type { ReactElement } from 'react';
import { EMOJI_NAMES } from '../game/diplomacyView.ts';

const stroke = {
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
} as const;

function Thumb({ down = false }: { down?: boolean }) {
  return (
    <g transform={down ? 'rotate(180 12 12)' : undefined}>
      <path {...stroke} d="M7 11 L7 20 L4 20 L4 11 Z" />
      <path
        {...stroke}
        d="M7 11 L11 4 C12.5 4 13.5 5 13 7 L12.4 10 L18 10 C19.4 10 20.3 11.2 20 12.5 L18.6 18.5 C18.3 19.4 17.6 20 16.6 20 L7 20"
      />
    </g>
  );
}

function Face({ mouth, brows = false }: { mouth: 'laugh' | 'angry'; brows?: boolean }) {
  return (
    <g>
      <circle {...stroke} cx="12" cy="12" r="8.5" />
      {brows ? (
        <>
          <path {...stroke} d="M7.5 8.2 L10.5 9.6" />
          <path {...stroke} d="M16.5 8.2 L13.5 9.6" />
          <circle cx="9.3" cy="11.2" r="1" fill="currentColor" />
          <circle cx="14.7" cy="11.2" r="1" fill="currentColor" />
        </>
      ) : (
        <>
          <path {...stroke} d="M7.6 10 Q9 8.4 10.4 10" />
          <path {...stroke} d="M13.6 10 Q15 8.4 16.4 10" />
        </>
      )}
      {mouth === 'laugh' ? (
        <path d="M7.5 13 L16.5 13 Q16 17.5 12 17.5 Q8 17.5 7.5 13 Z" fill="currentColor" />
      ) : (
        <path {...stroke} d="M8.5 16.5 Q12 13.8 15.5 16.5" />
      )}
    </g>
  );
}

const DRAWINGS: Record<EmojiId, () => ReactElement> = {
  thumbsUp: () => <Thumb />,
  thumbsDown: () => <Thumb down />,
  laugh: () => <Face mouth="laugh" />,
  angry: () => <Face mouth="angry" brows />,
  handshake: () => (
    <g>
      <path {...stroke} d="M2.5 9 L6 7 L11 9 L8 12 C7.2 12.8 8.2 14 9.2 13.4 L12 11.5 L17.5 15.5" />
      <path {...stroke} d="M21.5 9 L18 7 L14.5 8 L12 9" />
      <path {...stroke} d="M18 7 L21.5 14 L18.5 16.5 C17.8 17.2 16.8 17.2 16.2 16.5" />
      <path {...stroke} d="M6 7 L2.5 14 L5.5 16.5 L9 18.5 C9.8 19 10.8 18.6 11 17.8" />
      <path {...stroke} d="M13 17.2 L14.2 18 C15 18.5 16 17.8 15.6 17" />
    </g>
  ),
  dagger: () => (
    <g>
      <path {...stroke} d="M14.5 9.5 L19.5 3 L21 4.5 L14.5 9.5" />
      <path d="M19.5 3 L21 4.5 L13 11 L13 11 L11.5 9.5 Z" fill="currentColor" opacity="0.9" />
      <path {...stroke} d="M9.2 9.8 L14.2 14.8" />
      <path {...stroke} d="M11.7 12.3 L6.5 17.5" />
      <path {...stroke} d="M5.2 16.2 L7.8 18.8" />
    </g>
  ),
  hourglass: () => (
    <g>
      <path {...stroke} d="M6 3 L18 3 M6 21 L18 21" />
      <path {...stroke} d="M7.5 3 C7.5 8 12 9.5 12 12 C12 14.5 7.5 16 7.5 21" />
      <path {...stroke} d="M16.5 3 C16.5 8 12 9.5 12 12 C12 14.5 16.5 16 16.5 21" />
      <path d="M9 19.5 Q12 16 15 19.5 Z" fill="currentColor" />
    </g>
  ),
};

export function EmojiIcon({ emoji, size = 22 }: { emoji: EmojiId; size?: number }) {
  const Drawing = DRAWINGS[emoji];
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="img"
      aria-label={EMOJI_NAMES[emoji]}
      data-emoji={emoji}
    >
      <Drawing />
    </svg>
  );
}

/** Badge du traître : un poignard et le nombre de trahisons. */
export function TraitorBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      className="inline-flex items-center gap-[2px] rounded-[5px] bg-[var(--menu-danger)] px-[4px] text-[10px] font-semibold text-[var(--hud-validate-text)]"
      title={`Traître : ${String(count)} trahison${count > 1 ? 's' : ''}`}
      data-testid="traitor-badge"
      data-count={count}
    >
      <EmojiIcon emoji="dagger" size={12} />
      {count}
    </span>
  );
}
