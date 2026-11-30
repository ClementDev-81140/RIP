/**
 * Communication sans texte (jalon M8, GDD § Communication) : roue de messages (quatre catégories
 * de phrases enregistrées et les réactions), choix du destinataire, pings sur la carte, et fil des
 * messages reçus. Seuls des identifiants partent au serveur ; les textes sont dans
 * `game/diplomacyView.ts`.
 */
import {
  EMOJIS,
  PHRASES,
  PING_PHRASES,
  type CellCoord,
  type ChatView,
  type EmojiId,
  type PhraseCategory,
  type PhraseId,
  type PlayerId,
} from '@rip/shared';
import { useState, type ReactNode } from 'react';
import { CATEGORY_TEXTS, chatText, PHRASE_TEXTS } from '../game/diplomacyView.ts';
import type { ChatEntry } from '../net/useRoomClient.ts';
import { caps, playerCss } from '../screens/ui.tsx';
import { EmojiIcon } from './Emoji.tsx';

/** Diamètre de la roue, en pixels. */
const WHEEL = 300;
/** Rayon où se placent les boutons de la roue. */
const RING = 108;

type Sector = PhraseCategory | 'reactions';
const SECTORS: readonly Sector[] = ['diplomacy', 'orders', 'alerts', 'economy', 'reactions'];
const SECTOR_TEXTS: Record<Sector, string> = { ...CATEGORY_TEXTS, reactions: 'Réactions' };

export interface Recipient {
  readonly id: PlayerId;
  readonly name: string;
  readonly color: number;
}

/** Position d'un bouton sur la roue (le premier en haut, sens horaire). */
const around = (i: number, n: number) => {
  const angle = -Math.PI / 2 + (2 * Math.PI * i) / n;
  return { left: WHEEL / 2 + RING * Math.cos(angle), top: WHEEL / 2 + RING * Math.sin(angle) };
};

export function MessageWheel({
  recipients,
  hasAllies,
  pingMode,
  onSay,
  onEmoji,
  onPingMode,
  onClose,
}: {
  recipients: readonly Recipient[];
  hasAllies: boolean;
  /** Ping en attente d'un clic sur la carte : sa phrase (`null` : ping simple), ou `undefined`. */
  pingMode: PhraseId | null | undefined;
  onSay: (phrase: PhraseId, to: PlayerId | null) => void;
  onEmoji: (emoji: EmojiId, to: PlayerId | null) => void;
  onPingMode: (phrase: PhraseId | null | undefined) => void;
  onClose: () => void;
}) {
  const [sector, setSector] = useState<Sector | null>(null);
  const [to, setTo] = useState<PlayerId | null>(null);
  const target = recipients.find((r) => r.id === to);
  const items: readonly (PhraseId | EmojiId)[] =
    sector === null ? [] : sector === 'reactions' ? EMOJIS : PHRASES[sector];
  const isPing = sector === 'orders';
  return (
    <section
      aria-label="Messages"
      data-testid="message-wheel"
      className="pointer-events-auto absolute right-[28px] bottom-[236px] w-[320px] rounded-[14px] bg-[var(--hud-bar)] p-[10px] text-[var(--hud-text)] shadow-[3px_5px_0_rgba(15,14,14,0.47)]"
    >
      <header className="mb-1 flex items-center gap-2 px-1">
        <h2 className={`${caps} flex-1 text-[13px]`}>Messages</h2>
        <button
          type="button"
          onClick={onClose}
          className={`${caps} rounded-[7px] bg-[var(--hud-button)] px-2 py-[4px] text-[11px] text-[var(--hud-button-text)]`}
        >
          Fermer
        </button>
      </header>
      <div
        className="flex flex-wrap items-center gap-1 px-1 pb-1 text-[11px]"
        role="radiogroup"
        aria-label="Destinataire"
      >
        <span className="text-[var(--hud-muted-text)]">À :</span>
        {[null, ...recipients.map((r) => r.id)].map((id) => {
          const recipient = recipients.find((r) => r.id === id);
          return (
            <button
              key={id ?? 'all'}
              type="button"
              role="radio"
              aria-checked={to === id}
              data-testid={`to-${id ?? 'all'}`}
              onClick={() => {
                setTo(id);
              }}
              className={`flex items-center gap-1 rounded-[6px] px-2 py-[3px] ${
                to === id
                  ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                  : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
              }`}
            >
              {recipient && (
                <span
                  className="inline-block h-[8px] w-[8px] rounded-[2px]"
                  style={{ background: playerCss(recipient.color) }}
                />
              )}
              {recipient ? recipient.name : 'Tous'}
            </button>
          );
        })}
      </div>
      <div className="relative mx-auto" style={{ width: WHEEL, height: WHEEL }}>
        <div className="absolute inset-[18px] rounded-full border-[14px] border-[var(--hud-panel)]" />
        {sector === null
          ? SECTORS.map((s, i) => (
              <WheelButton
                key={s}
                at={around(i, SECTORS.length)}
                testId={`sector-${s}`}
                onClick={() => {
                  setSector(s);
                }}
              >
                {SECTOR_TEXTS[s]}
              </WheelButton>
            ))
          : items.map((item, i) => (
              <WheelButton
                key={item}
                at={around(i, items.length)}
                testId={`${sector === 'reactions' ? 'emoji' : 'phrase'}-${item}`}
                wide={sector !== 'reactions'}
                onClick={() => {
                  if (sector === 'reactions') {
                    onEmoji(item as EmojiId, to);
                  } else if (isPing && PING_PHRASES.includes(item as PhraseId)) {
                    onPingMode(item as PhraseId);
                  } else {
                    onSay(item as PhraseId, to);
                  }
                  setSector(null);
                }}
              >
                {sector === 'reactions' ? (
                  <EmojiIcon emoji={item as EmojiId} size={24} />
                ) : (
                  PHRASE_TEXTS[item as PhraseId]
                )}
              </WheelButton>
            ))}
        <div className="absolute top-1/2 left-1/2 flex w-[104px] -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 text-center">
          {sector === null ? (
            <button
              type="button"
              data-testid="ping-mode"
              aria-pressed={pingMode !== undefined}
              onClick={() => {
                onPingMode(pingMode === undefined ? null : undefined);
              }}
              className={`${caps} rounded-full px-3 py-2 text-[12px] ${
                pingMode !== undefined
                  ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                  : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
              }`}
            >
              Ping
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setSector(null);
              }}
              className={`${caps} rounded-full bg-[var(--hud-button)] px-3 py-2 text-[11px] text-[var(--hud-button-text)]`}
            >
              Retour
            </button>
          )}
          <span className="text-[10px] leading-3 text-[var(--hud-muted-text)]">
            {sector === null
              ? target
                ? `Pour ${target.name}`
                : 'Pour tous'
              : isPing
                ? 'Puis clique sur la carte'
                : SECTOR_TEXTS[sector]}
          </span>
        </div>
      </div>
      {pingMode !== undefined && (
        <p className="px-1 text-[11px] text-[var(--hud-alert)]" data-testid="ping-hint">
          Clique sur la carte pour placer{' '}
          {pingMode === null ? 'ton ping' : `« ${PHRASE_TEXTS[pingMode]} »`}
          {hasAllies ? ' (vu par tes alliés).' : ' : sans allié, toi seul le verras.'} Alt + clic
          marche aussi.
        </p>
      )}
    </section>
  );
}

function WheelButton({
  at,
  wide = false,
  testId,
  onClick,
  children,
}: {
  at: { left: number; top: number };
  wide?: boolean;
  testId: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      style={{ left: at.left, top: at.top }}
      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-[9px] bg-[var(--hud-button)] px-2 py-[6px] text-center text-[11px] leading-[13px] text-[var(--hud-button-text)] shadow-[0_2px_0_rgba(15,14,14,0.5)] hover:bg-[var(--hud-validate)] hover:text-[var(--hud-validate-text)] ${
        wide ? 'w-[96px]' : ''
      }`}
    >
      {children}
    </button>
  );
}

/** Messages affichés dans le fil : les plus récents, moins d'une minute. */
const FEED_ITEMS = 6;
const FEED_MS = 60_000;

/** Fil des messages reçus, en bas à droite ; un clic sur un ping centre la carte. */
export function ChatFeed({
  chats,
  now,
  you,
  name,
  color,
  onLocate,
  bottom = 236,
}: {
  bottom?: number;
  chats: readonly ChatEntry[];
  now: number;
  you: string | null;
  name: (id: string) => string;
  color: (id: string) => number;
  onLocate: (cell: CellCoord) => void;
}) {
  const recent = chats.filter((entry) => now - entry.at < FEED_MS).slice(-FEED_ITEMS);
  if (recent.length === 0) return null;
  return (
    <ul
      aria-label="Messages reçus"
      data-testid="chat-feed"
      className="pointer-events-auto absolute right-[28px] w-[300px] space-y-1"
      style={{ bottom }}
    >
      {recent.map(({ id, chat }) => (
        <li key={id}>
          <ChatLine chat={chat} you={you} name={name} color={color} onLocate={onLocate} />
        </li>
      ))}
    </ul>
  );
}

function ChatLine({
  chat,
  you,
  name,
  color,
  onLocate,
}: {
  chat: ChatView;
  you: string | null;
  name: (id: string) => string;
  color: (id: string) => number;
  onLocate: (cell: CellCoord) => void;
}) {
  const privateTo = chat.kind !== 'ping' && chat.to !== null;
  const body = (
    <>
      <span
        className="mt-[3px] inline-block h-[10px] w-[10px] shrink-0 rounded-[2px]"
        style={{ background: playerCss(color(chat.from)) }}
      />
      <span className="flex-1">
        <span className="text-[var(--hud-muted-text)]">
          {chat.from === you ? 'Toi' : name(chat.from)}
          {privateTo && chat.to === you ? ' (à toi)' : ''}
          {privateTo && chat.from === you ? ` → ${name(chat.to)}` : ''}
          {chat.kind === 'ping' ? ' · ping' : ''} :
        </span>{' '}
        {chat.kind === 'emoji' ? (
          <span className="inline-block align-middle">
            <EmojiIcon emoji={chat.emoji} size={18} />
          </span>
        ) : (
          chatText(chat, name)
        )}
      </span>
    </>
  );
  const className =
    'flex w-full items-start gap-2 rounded-[8px] bg-[var(--hud-panel)] px-3 py-[5px] text-left text-[12px] leading-4 text-[var(--hud-text)]';
  return chat.kind === 'ping' ? (
    <button
      type="button"
      className={`${className} hover:bg-[var(--hud-button)]`}
      data-kind="ping"
      onClick={() => {
        onLocate(chat.cell);
      }}
    >
      {body}
    </button>
  ) : (
    <p className={className} data-kind={chat.kind}>
      {body}
    </p>
  );
}
