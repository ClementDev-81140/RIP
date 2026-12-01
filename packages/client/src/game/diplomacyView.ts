/**
 * Diplomatie et fin de partie à l'écran (jalon M8) : ce que la vue du serveur donne à afficher.
 * Lignes du panneau de diplomatie (relation, propositions, actions possibles), matrice des
 * relations, journal public, alertes du tour, barre de progression vers le seuil, textes des
 * messages et de l'écran de fin. Aucune règle ici : le serveur reste seul juge, le client ne fait
 * que griser ce que la vue dit impossible et mettre en mots.
 */
import {
  gameConfig,
  type BreakMode,
  type ChatView,
  type EmojiId,
  type GameOutcome,
  type GameView,
  type PactKind,
  type PendingOrderView,
  type PhraseCategory,
  type PhraseId,
  type PlaceType,
  type PlayerId,
  type PublicEvent,
  type Relation,
  type VictoryReason,
} from '@rip/shared';
import { de } from './french';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const sharePercent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

/** Textes des phrases enregistrées (GDD § Communication). */
export const PHRASE_TEXTS: Record<PhraseId, string> = {
  alliance: 'Alliance ?',
  nonAggression: 'Pacte de non-agression ?',
  thanks: 'Merci',
  sorry: 'Désolé',
  truce: 'Trêve',
  attackHere: 'Attaque ici',
  defendHere: 'Défends ici',
  joinMe: 'Rejoins-moi',
  fallBack: 'Replie-toi',
  uniteAgainst: 'Il est trop fort, unissons-nous',
  underAttack: 'Je me fais attaquer',
  aboutToWin: 'Il va gagner',
  sendMoney: 'Envoie de l’Argent',
  sendTroops: 'Envoie des troupes',
  sendingResources: 'Je t’envoie des ressources',
};

export const CATEGORY_TEXTS: Record<PhraseCategory, string> = {
  diplomacy: 'Diplomatie',
  orders: 'Ordres',
  alerts: 'Alertes',
  economy: 'Économie',
};

/** Nom de chaque réaction (lecteurs d'écran, infobulles). Les dessins sont dans le HUD. */
export const EMOJI_NAMES: Record<EmojiId, string> = {
  thumbsUp: 'Pouce levé',
  thumbsDown: 'Pouce baissé',
  laugh: 'Rire',
  angry: 'Colère',
  handshake: 'Poignée de main',
  dagger: 'Poignard',
  hourglass: 'Sablier',
};

export const RELATION_TEXTS: Record<Relation, string> = {
  none: 'Aucun pacte',
  nonAggression: 'Non-agression',
  alliance: 'Alliance',
};

const PACT_NAMES: Record<PactKind, string> = {
  nonAggression: 'un pacte de non-agression',
  alliance: 'une alliance',
};

export const REASON_TEXTS: Record<VictoryReason, string> = {
  threshold: 'Seuil de territoire atteint',
  allHqs: 'Tous les QG pris',
  lastStanding: 'Dernier joueur en jeu',
  ranking: 'Classement à la fin du dernier tour',
  draw: 'Égalité parfaite au classement',
};

const PLACE_TEXTS: Record<PlaceType, string> = {
  hamlet: 'le hameau',
  village: 'le village',
  town: 'le bourg',
  // Le lieu clé de la carte (type `vaour` dans le fichier, DÉFAUT Q89) : Vaour sur Vaour.
  vaour: 'le lieu clé',
  hq: 'le QG',
};

export interface DiplomacyNames {
  /** Nom d'un joueur (indice). */
  readonly player: (index: number) => string;
  /** Nom d'un lieu (cellule). */
  readonly place: (cell: number) => string;
}

/** Tour en cours de jeu (numéro de 1 à 36) : celui où les ordres envoyés seront résolus. */
export const playingTurn = (view: GameView): number => view.turn + 1;

/** Une action du panneau : l'ordre à envoyer, ou la raison pour laquelle elle est grisée. */
export interface PactAction {
  readonly id: 'propose-nonAggression' | 'propose-alliance' | `break-${BreakMode}`;
  readonly label: string;
  readonly hint: string;
  /** Raison du refus prévisible, `null` si l'ordre peut partir. */
  readonly blocked: string | null;
  readonly danger: boolean;
}

export interface DiplomacyRow {
  readonly index: number;
  readonly id: PlayerId;
  readonly relation: Relation;
  readonly betrayals: number;
  readonly eliminated: boolean;
  readonly lastStand: number;
  /** Proposition reçue de ce joueur, à accepter ou refuser. */
  readonly incoming: { readonly kind: PactKind; readonly lastTurn: number } | null;
  /** Proposition faite à ce joueur, en attente de sa réponse. */
  readonly outgoing: { readonly kind: PactKind; readonly lastTurn: number } | null;
  /** PNA dénoncé : dernier tour de paix. */
  readonly noticeLastTurn: number | null;
  /** Ordre de diplomatie déjà envoyé ce tour pour ce joueur (appliqué à la fin du tour). */
  readonly queued: string | null;
  readonly actions: readonly PactAction[];
  /** Échanges possibles (alliés seulement). */
  readonly canTrade: boolean;
}

const queuedText = (
  order: PendingOrderView,
  names: DiplomacyNames,
  index: number,
): string | null => {
  switch (order.type) {
    case 'proposePact':
      return `Proposition d’${order.pact === 'alliance' ? 'alliance' : 'un PNA'} envoyée`;
    case 'answerPact':
      return order.accept ? 'Proposition acceptée' : 'Proposition refusée';
    case 'breakPact':
      return order.mode === 'betray'
        ? `Trahison ${de(names.player(index))} en cours`
        : order.mode === 'notice'
          ? 'Préavis envoyé'
          : 'Fin de l’alliance envoyée';
    case 'trade':
      return 'Envoi en cours';
    default:
      return null;
  }
};

const targetOf = (order: PendingOrderView): PlayerId | null => {
  switch (order.type) {
    case 'proposePact':
    case 'trade':
      return order.to;
    case 'answerPact':
      return order.from;
    case 'breakPact':
      return order.with;
    default:
      return null;
  }
};

/**
 * Lignes du panneau de diplomatie : un joueur par ligne (soi exclu), avec sa relation, les
 * propositions en cours et les actions possibles. Les délais (proposition, pacte après une
 * trahison) viennent de la vue.
 */
export function diplomacyRows(
  view: GameView,
  pending: readonly PendingOrderView[],
  names: DiplomacyNames,
): DiplomacyRow[] {
  const self = view.own?.index ?? -1;
  const turn = playingTurn(view);
  const { diplomacy } = view;
  const spectator = view.spectator || self < 0;
  return view.players.flatMap((player, index): DiplomacyRow[] => {
    if (index === self) return [];
    const eliminated = player.eliminatedTurn >= 0;
    const incoming = diplomacy.proposals.find((p) => p.from === index && p.to === self);
    const outgoing = diplomacy.proposals.find((p) => p.from === self && p.to === index);
    const pact = diplomacy.pacts.find(
      (p) => (p.a === self && p.b === index) || (p.a === index && p.b === self),
    );
    const queuedOrders = pending.filter((order) => targetOf(order) === player.id);
    const queued =
      queuedOrders.map((order) => queuedText(order, names, index)).find(Boolean) ?? null;
    const cooldown = diplomacy.cooldowns.find((c) => c.player === index);
    const wait = diplomacy.nextProposalTurns.find((c) => c.player === index);
    const relation = player.relation;
    const noticeLastTurn = pact && pact.lastTurn >= 0 ? pact.lastTurn : null;

    const proposeBlock = (kind: PactKind): string | null => {
      if (spectator || eliminated) return 'Indisponible';
      if (cooldown && turn < cooldown.turn) {
        return `Pas de pacte avant le tour ${String(cooldown.turn)} (trahison)`;
      }
      if (wait && turn < wait.turn) return `Nouvelle proposition au tour ${String(wait.turn)}`;
      if (outgoing) return 'Proposition déjà en attente';
      if (queuedOrders.some((o) => o.type === 'proposePact')) return 'Proposition déjà envoyée';
      if (relation === 'alliance' || relation === kind) return 'Pacte déjà en place';
      return null;
    };
    const breakBlock = (mode: BreakMode): string | null => {
      if (spectator) return 'Indisponible';
      if (queuedOrders.some((o) => o.type === 'breakPact')) return 'Rupture déjà envoyée';
      if (mode === 'notice' && noticeLastTurn !== null) return 'Préavis déjà donné';
      return null;
    };

    const { betrayal, nonAggressionNoticeTurns, allianceExitGraceTurns } = gameConfig.diplomacy;
    const actions: PactAction[] = [];
    if (relation === 'none') {
      actions.push(
        {
          id: 'propose-nonAggression',
          label: 'Proposer un PNA',
          hint: 'Pas d’attaque ni de passage entre vous.',
          blocked: proposeBlock('nonAggression'),
          danger: false,
        },
        {
          id: 'propose-alliance',
          label: 'Proposer une alliance',
          hint: 'Vision, passage et ravitaillement partagés, échanges possibles.',
          blocked: proposeBlock('alliance'),
          danger: false,
        },
      );
    } else if (relation === 'nonAggression') {
      actions.push(
        {
          id: 'propose-alliance',
          label: 'Proposer une alliance',
          hint: 'Vision, passage et ravitaillement partagés, échanges possibles.',
          blocked: proposeBlock('alliance'),
          danger: false,
        },
        {
          id: 'break-notice',
          label: 'Dénoncer le PNA',
          hint: `Préavis de ${String(nonAggressionNoticeTurns)} tours sans attaque, sans malus.`,
          blocked: breakBlock('notice'),
          danger: false,
        },
        {
          id: 'break-betray',
          label: 'Trahir',
          hint: `Immédiat. −${percent.format(betrayal.nonAggression.penalty)} en attaque et en défense pendant ${String(betrayal.nonAggression.turns)} tours, trahison publique.`,
          blocked: breakBlock('betray'),
          danger: true,
        },
      );
    } else {
      actions.push(
        {
          id: 'break-downgrade',
          label: 'Revenir au PNA',
          hint: `Vision coupée tout de suite, ${String(allianceExitGraceTurns)} tours pour quitter vos territoires.`,
          blocked: breakBlock('downgrade'),
          danger: false,
        },
        {
          id: 'break-betray',
          label: 'Trahir',
          hint: `Immédiat. −${percent.format(betrayal.alliance.penalty)} en attaque et en défense pendant ${String(betrayal.alliance.turns)} tours, trahison publique.`,
          blocked: breakBlock('betray'),
          danger: true,
        },
      );
    }
    // GDD § Inactifs et bots : on quitte un partenaire absent sans préavis ni malus.
    if (relation !== 'none' && player.inactive) {
      actions.unshift({
        id: 'break-abandon',
        label: 'Quitter (joueur absent)',
        hint: 'Absent, joué par le bot gardien : le pacte prend fin tout de suite, sans malus.',
        blocked: breakBlock('abandon'),
        danger: false,
      });
    }
    return [
      {
        index,
        id: player.id,
        relation,
        betrayals: player.betrayals,
        eliminated,
        lastStand: player.lastStand,
        incoming: incoming ? { kind: incoming.kind, lastTurn: incoming.lastTurn } : null,
        outgoing: outgoing ? { kind: outgoing.kind, lastTurn: outgoing.lastTurn } : null,
        noticeLastTurn,
        queued,
        actions: eliminated ? [] : actions,
        canTrade: !spectator && !eliminated && relation === 'alliance',
      },
    ];
  });
}

/** Ordre à envoyer pour une action du panneau. */
export function actionMessage(
  action: PactAction['id'],
  to: PlayerId,
):
  | { type: 'proposePact'; to: PlayerId; pact: PactKind }
  | { type: 'breakPact'; with: PlayerId; mode: BreakMode } {
  switch (action) {
    case 'propose-nonAggression':
      return { type: 'proposePact', to, pact: 'nonAggression' };
    case 'propose-alliance':
      return { type: 'proposePact', to, pact: 'alliance' };
    case 'break-downgrade':
      return { type: 'breakPact', with: to, mode: 'downgrade' };
    case 'break-notice':
      return { type: 'breakPact', with: to, mode: 'notice' };
    case 'break-betray':
      return { type: 'breakPact', with: to, mode: 'betray' };
    case 'break-abandon':
      return { type: 'breakPact', with: to, mode: 'abandon' };
  }
}

/** Cellule de la matrice des relations (publique) : pacte entre deux joueurs, préavis compris. */
export interface MatrixCell {
  readonly kind: Relation;
  readonly notice: boolean;
}

export function relationMatrix(view: GameView): MatrixCell[][] {
  const n = view.players.length;
  const grid: MatrixCell[][] = Array.from({ length: n }, () =>
    Array.from({ length: n }, (): MatrixCell => ({ kind: 'none', notice: false })),
  );
  for (const pact of view.diplomacy.pacts) {
    const cell: MatrixCell = { kind: pact.kind, notice: pact.lastTurn >= 0 };
    const rowA = grid[pact.a];
    const rowB = grid[pact.b];
    if (rowA) rowA[pact.b] = cell;
    if (rowB) rowB[pact.a] = cell;
  }
  return grid;
}

/** Ce qu'un envoi coûte et rapporte (frais et plafonds du GDD, valeurs de la configuration). */
export function tradeQuote(money: number, troops: number) {
  const { transfers } = gameConfig.diplomacy;
  return {
    receivedMoney: money * (1 - transfers.money.fee),
    receivedTroops: troops * (1 - transfers.troops.fee),
    moneyFee: transfers.money.fee,
    troopsFee: transfers.troops.fee,
  };
}

/** Ligne du journal public. */
export interface LogLine {
  readonly key: string;
  readonly turn: number;
  readonly text: string;
  /** Cellule où centrer la vue, -1 sans lieu. */
  readonly cell: number;
  readonly tone: 'pact' | 'betrayal' | 'capture' | 'alert' | 'fate' | 'victory';
  /** Concerne le joueur qui regarde. */
  readonly mine: boolean;
}

/** Texte d'un évènement public. */
export function eventText(event: PublicEvent, names: DiplomacyNames): string {
  const p = names.player;
  switch (event.kind) {
    case 'pactSigned':
      return `${p(event.a)} et ${p(event.b)} signent ${PACT_NAMES[event.pact]}.`;
    case 'allianceEnded':
      return `${p(event.by)} met fin à son alliance avec ${p(event.other)} (retour au PNA).`;
    case 'noticeGiven':
      return `${p(event.by)} dénonce son PNA avec ${p(event.other)} : paix jusqu’au tour ${String(event.lastTurn)}.`;
    case 'pactEnded':
      return `Fin du PNA entre ${p(event.a)} et ${p(event.b)}.`;
    case 'pactAbandoned':
      return `${p(event.by)} quitte son pacte avec ${p(event.other)}, absent.`;
    case 'betrayal':
      return `${p(event.traitor)} trahit ${p(event.victim)} (${event.pact === 'alliance' ? 'alliance' : 'PNA'}) !`;
    case 'placeCaptured': {
      const from = event.from >= 0 ? ` à ${p(event.from)}` : '';
      if (event.placeType === 'hq') {
        const owner = event.hqOf >= 0 ? p(event.hqOf) : '?';
        return `${p(event.by)} prend le QG ${de(owner)}${event.from >= 0 && event.from !== event.hqOf ? ` à ${p(event.from)}` : ''}.`;
      }
      const name =
        event.placeType === 'vaour'
          ? names.place(event.cell)
          : `${PLACE_TEXTS[event.placeType]} ${names.place(event.cell)}`;
      return `${p(event.by)} prend ${name}${from}.`;
    }
    case 'thresholdAlert':
      return `${p(event.player)} atteint ${percent.format(event.level)} du seuil de victoire (${percent.format(event.threshold)}).`;
    case 'lastStand':
      return `${p(event.player)} n’a plus de territoire : dernier souffle.`;
    case 'eliminated':
      return `${p(event.player)} est éliminé.`;
    case 'victory':
      return `${p(event.player)} remporte la partie : ${REASON_TEXTS[event.reason].toLowerCase()}.`;
  }
}

const TONES: Record<PublicEvent['kind'], LogLine['tone']> = {
  pactSigned: 'pact',
  allianceEnded: 'pact',
  noticeGiven: 'pact',
  pactEnded: 'pact',
  pactAbandoned: 'pact',
  betrayal: 'betrayal',
  placeCaptured: 'capture',
  thresholdAlert: 'alert',
  lastStand: 'fate',
  eliminated: 'fate',
  victory: 'victory',
};

const involved = (event: PublicEvent): number[] => {
  switch (event.kind) {
    case 'pactSigned':
    case 'pactEnded':
      return [event.a, event.b];
    case 'allianceEnded':
    case 'noticeGiven':
    case 'pactAbandoned':
      return [event.by, event.other];
    case 'betrayal':
      return [event.traitor, event.victim];
    case 'placeCaptured':
      return [event.by, event.from, event.hqOf];
    default:
      return [event.player];
  }
};

/** Journal public, du plus récent au plus ancien. */
export function logLines(view: GameView, names: DiplomacyNames): LogLine[] {
  const self = view.own?.index ?? -1;
  return view.log
    .map((event, i) => ({
      key: `${String(i)}-${event.kind}`,
      turn: event.turn,
      text: eventText(event, names),
      cell: event.kind === 'placeCaptured' ? event.cell : -1,
      tone: TONES[event.kind],
      mine: self >= 0 && involved(event).includes(self),
    }))
    .reverse();
}

/**
 * Alertes du tour qui vient d'être résolu, en bandeau : seuils approchés, trahisons, pactes et
 * ruptures qui concernent le joueur, prises de QG, dernier souffle et éliminations.
 */
export function turnAlerts(view: GameView, names: DiplomacyNames): LogLine[] {
  return logLines(view, names).filter(
    (line) =>
      line.turn === view.turn &&
      (line.tone === 'alert' ||
        line.tone === 'betrayal' ||
        line.tone === 'fate' ||
        line.tone === 'victory' ||
        (line.tone === 'pact' && line.mine) ||
        (line.tone === 'capture' && line.text.includes('QG'))),
  );
}

/** Barre de progression vers le seuil : part de chaque joueur en jeu, seuil et alertes. */
export function victoryProgress(view: GameView) {
  const { victory } = view;
  return {
    threshold: victory.threshold,
    marks: victory.alertShares.map((share) => share * victory.threshold),
    players: view.players.flatMap((player, index) =>
      player.eliminatedTurn >= 0 ? [] : [{ index, share: player.territoryShare }],
    ),
    nextText: victory.next
      ? `${percent.format(victory.next.share)} dès le tour ${String(victory.next.fromTurn)}`
      : 'Dernier palier',
    turnsLeftText:
      victory.turnsLeft <= 1 ? 'Dernier tour' : `${String(victory.turnsLeft)} tours restants`,
  };
}

/** Texte d'un message reçu ; `name` donne le nom d'un joueur par identifiant. */
export function chatText(chat: ChatView, name: (id: string) => string): string {
  switch (chat.kind) {
    case 'say':
      return PHRASE_TEXTS[chat.phrase];
    case 'emoji':
      return EMOJI_NAMES[chat.emoji];
    case 'ping':
      return chat.phrase === null ? `Ping ${de(name(chat.from))}` : PHRASE_TEXTS[chat.phrase];
  }
}

/** Titre de l'écran de fin, du point de vue du joueur (indice, -1 pour un spectateur). */
export function outcomeTitle(outcome: GameOutcome, self: number, names: DiplomacyNames): string {
  if (outcome.winner < 0) return 'Match nul';
  if (outcome.winner === self) return 'Victoire !';
  return `Victoire ${de(names.player(outcome.winner))}`;
}

/**
 * Résumé d'une ligne du classement : critères dans l'ordre du GDD. Le dernier, « Vaour » dans le
 * GDD, est le lieu clé de la carte (Q50 et Q89) : `keyPlace` est son nom.
 */
export function rankingDetail(
  entry: GameOutcome['ranking'][number],
  keyPlace = 'lieu clé',
): string {
  const parts = [
    sharePercent.format(entry.territoryShare),
    `${String(entry.hqs)} QG`,
    `${String(entry.villages)} village${entry.villages > 1 ? 's' : ''}`,
  ];
  if (entry.vaour > 0) parts.push(keyPlace);
  if (entry.eliminatedTurn >= 0) parts.push(`éliminé au tour ${String(entry.eliminatedTurn)}`);
  return parts.join(' · ');
}

/** Bandeau personnel : spectateur, dernier souffle. `null` si rien à dire. */
export function personalBanner(view: GameView): string | null {
  const self = view.own ? view.players[view.own.index] : undefined;
  if (view.spectator) {
    return self && self.eliminatedTurn >= 0
      ? `Éliminé au tour ${String(self.eliminatedTurn)} : tu regardes la partie en spectateur, tout est visible.`
      : 'Spectateur : tout est visible.';
  }
  if (self && self.lastStand >= 0) {
    return `Dernier souffle : reprends du territoire avant ${String(self.lastStand)} tour${self.lastStand > 1 ? 's' : ''}, sinon tu es éliminé.`;
  }
  return null;
}
