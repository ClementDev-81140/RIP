/**
 * Communication sans texte (GDD § Communication) : phrases préenregistrées par catégorie et
 * emojis. Seuls les identifiants circulent ; les textes français sont dans le client.
 */
export const PHRASES = {
  diplomacy: ['alliance', 'nonAggression', 'thanks', 'sorry', 'truce'],
  orders: ['attackHere', 'defendHere', 'joinMe', 'fallBack'],
  alerts: ['uniteAgainst', 'underAttack', 'aboutToWin'],
  economy: ['sendMoney', 'sendTroops', 'sendingResources'],
} as const;

export type PhraseCategory = keyof typeof PHRASES;
export type PhraseId = (typeof PHRASES)[PhraseCategory][number];

export const PHRASE_IDS: readonly PhraseId[] = Object.values(PHRASES).flat();

/** Phrases qui peuvent accompagner un ping sur la carte : la catégorie « Ordres ». */
export const PING_PHRASES: readonly PhraseId[] = PHRASES.orders;

/** Réactions du GDD : 👍 👎 😂 😡 🤝 🗡️ ⏳. */
export const EMOJIS = [
  'thumbsUp',
  'thumbsDown',
  'laugh',
  'angry',
  'handshake',
  'dagger',
  'hourglass',
] as const;

export type EmojiId = (typeof EMOJIS)[number];
