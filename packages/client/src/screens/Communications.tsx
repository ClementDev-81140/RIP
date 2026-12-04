import {
  EMOJIS,
  PHRASES,
  type ChatView,
  type EmojiId,
  type PhraseId,
  type PlayerId,
  type PublicEvent,
} from '@rip/shared';
import { useState } from 'react';
import type { RoomClient } from '../net/useRoomClient.ts';

const PHRASE_TEXT: Record<PhraseId, string> = {
  alliance: 'Proposons une alliance',
  nonAggression: 'Proposons un pacte de non-agression',
  thanks: 'Merci !',
  sorry: 'Désolé !',
  truce: 'Faisons une trêve',
  attackHere: 'Attaquez ici !',
  defendHere: 'Défendez ici !',
  joinMe: 'Rejoignez-moi !',
  fallBack: 'Repliez-vous !',
  uniteAgainst: 'Unissons-nous contre cette menace !',
  underAttack: 'Je suis attaqué !',
  aboutToWin: 'Un adversaire approche de la victoire !',
  sendMoney: 'Envoyez de l’argent',
  sendTroops: 'Envoyez des troupes',
  sendingResources: 'J’envoie des ressources',
};
const EMOJI_TEXT: Record<EmojiId, string> = {
  thumbsUp: '👍',
  thumbsDown: '👎',
  laugh: '😂',
  angry: '😡',
  handshake: '🤝',
  dagger: '🗡️',
  hourglass: '⏳',
};
const CATEGORY_TEXT = {
  diplomacy: 'Diplomatie',
  orders: 'Ordres',
  alerts: 'Alertes',
  economy: 'Économie',
} as const;

type View = NonNullable<RoomClient['game']>['view'];
function playerName(client: RoomClient, index: number): string {
  const id = client.game?.view.players[index]?.id;
  return (
    client.room?.players.find((player) => player.id === id)?.name ?? `Joueur ${String(index + 1)}`
  );
}
function nameForId(client: RoomClient, id: PlayerId): string {
  return client.room?.players.find((player) => player.id === id)?.name ?? 'Joueur';
}
function eventText(event: PublicEvent, client: RoomClient): string {
  switch (event.kind) {
    case 'placeCaptured':
      return `${playerName(client, event.by)} prend la zone ${String(event.zone)}.`;
    case 'pactSigned':
      return `${playerName(client, event.a)} et ${playerName(client, event.b)} signent ${event.pact === 'alliance' ? 'une alliance' : 'un PNA'}.`;
    case 'pactExpired':
      return `Le pacte entre ${playerName(client, event.a)} et ${playerName(client, event.b)} arrive à échéance.`;
    case 'allianceDowngraded':
      return `${playerName(client, event.by)} quitte son alliance avec ${playerName(client, event.other)} pour un PNA.`;
    case 'noticeGiven':
      return `${playerName(client, event.by)} donne un préavis à ${playerName(client, event.other)}.`;
    case 'noticeEnded':
      return `Le préavis du pacte entre ${playerName(client, event.a)} et ${playerName(client, event.b)} est terminé.`;
    case 'betrayal':
      return `${playerName(client, event.traitor)} trahit ${playerName(client, event.victim)}.`;
    case 'thresholdAlert':
      return `${playerName(client, event.player)} approche de la victoire.`;
    case 'lastStand':
      return `${playerName(client, event.player)} entre en dernier souffle.`;
    case 'eliminated':
      return `${playerName(client, event.player)} est éliminé.`;
    case 'victory':
      return `${playerName(client, event.player)} remporte la partie.`;
  }
}
function chatText(chat: ChatView, client: RoomClient): string {
  const author = nameForId(client, chat.from);
  if (chat.kind === 'ping')
    return `${author} signale la zone ${String(chat.zone)}${chat.phrase ? ` : ${PHRASE_TEXT[chat.phrase]}` : ''}`;
  const content = chat.kind === 'say' ? PHRASE_TEXT[chat.phrase] : EMOJI_TEXT[chat.emoji];
  return `${author} : ${content}${chat.to !== null ? ' (privé)' : ''}`;
}

export function Communications({ client, zone }: { client: RoomClient; zone: number | null }) {
  const [recipient, setRecipient] = useState('');
  const game = client.game;
  if (!game) return null;
  const view: View = game.view;
  const own = view.own?.index;
  const candidates = view.players.filter((player) => player.id !== client.playerId);
  const target = candidates.find((player) => player.id === recipient)?.id ?? null;
  const disabled = client.status !== 'online' || view.over;

  return (
    <div className="absolute bottom-2 left-2 top-28 w-80 max-w-[48vw] overflow-y-auto text-sm">
      <details className="mb-2 rounded-lg bg-neutral-950/95 p-2">
        <summary className="cursor-pointer font-semibold">Diplomatie</summary>
        <ul className="mt-2 space-y-2">
          {view.players.map((player, index) => {
            if (index === own) return null;
            const pact = view.diplomacy.pacts.find(
              (entry) =>
                (entry.a === own && entry.b === index) || (entry.b === own && entry.a === index),
            );
            const incoming = view.diplomacy.proposals.find(
              (entry) => entry.from === index && entry.to === own,
            );
            const outgoing = view.diplomacy.proposals.find(
              (entry) => entry.from === own && entry.to === index,
            );
            return (
              <li key={player.id} className="rounded bg-neutral-800 p-2">
                <p className="font-semibold">{playerName(client, index)}</p>
                <p>
                  {pact
                    ? pact.kind === 'alliance'
                      ? 'Alliance'
                      : 'Pacte de non-agression'
                    : 'Sans pacte'}{' '}
                  {pact && ` · échéance après le tour ${String(pact.lastTurn)}`} · trahisons :{' '}
                  {player.betrayals}
                </p>
                {pact?.noticeEndsAt !== undefined && (
                  <p>Préavis : fin après le tour {pact.noticeEndsAt}.</p>
                )}
                {incoming && (
                  <div>
                    <p>
                      Proposition reçue : {incoming.kind === 'alliance' ? 'alliance' : 'PNA'}{' '}
                      (jusqu’au tour {incoming.lastTurn})
                    </p>
                    <div className="flex gap-2">
                      <button
                        disabled={disabled}
                        type="button"
                        className="rounded bg-emerald-700 px-2 py-1"
                        onClick={() => {
                          client.send({ type: 'answerPact', from: player.id, accept: true });
                        }}
                      >
                        Accepter
                      </button>
                      <button
                        disabled={disabled}
                        type="button"
                        className="rounded bg-red-800 px-2 py-1"
                        onClick={() => {
                          client.send({ type: 'answerPact', from: player.id, accept: false });
                        }}
                      >
                        Refuser
                      </button>
                    </div>
                  </div>
                )}
                {outgoing && (
                  <p>
                    Proposition envoyée : {outgoing.kind === 'alliance' ? 'alliance' : 'PNA'}{' '}
                    (jusqu’au tour {outgoing.lastTurn})
                  </p>
                )}
                {!incoming && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    <button
                      disabled={disabled}
                      type="button"
                      className="rounded bg-neutral-700 px-2 py-1"
                      onClick={() => {
                        client.send({ type: 'proposePact', to: player.id, pact: 'nonAggression' });
                      }}
                    >
                      Proposer un PNA
                    </button>
                    <button
                      disabled={disabled}
                      type="button"
                      className="rounded bg-neutral-700 px-2 py-1"
                      onClick={() => {
                        client.send({ type: 'proposePact', to: player.id, pact: 'alliance' });
                      }}
                    >
                      Proposer une alliance
                    </button>
                    {pact?.kind === 'alliance' && (
                      <button
                        disabled={disabled}
                        type="button"
                        className="rounded bg-neutral-700 px-2 py-1"
                        onClick={() => {
                          client.send({ type: 'breakPact', with: player.id, mode: 'downgrade' });
                        }}
                      >
                        Quitter l’alliance (PNA)
                      </button>
                    )}
                    {pact?.kind === 'nonAggression' && pact.noticeEndsAt === undefined && (
                      <button
                        disabled={disabled}
                        type="button"
                        className="rounded bg-neutral-700 px-2 py-1"
                        onClick={() => {
                          client.send({ type: 'breakPact', with: player.id, mode: 'notice' });
                        }}
                      >
                        Rompre avec préavis
                      </button>
                    )}
                    {pact && (
                      <button
                        disabled={disabled}
                        type="button"
                        className="rounded bg-red-800 px-2 py-1"
                        onClick={() => {
                          client.send({ type: 'breakPact', with: player.id });
                        }}
                      >
                        Trahir le pacte
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </details>
      <details className="mb-2 rounded-lg bg-neutral-950/95 p-2">
        <summary className="cursor-pointer font-semibold">Roue de messages</summary>
        <label className="mt-2 block">
          Destinataire{' '}
          <select
            className="w-full rounded bg-neutral-800 p-1"
            value={recipient}
            onChange={(event) => {
              setRecipient(event.target.value);
            }}
          >
            <option value="">Tous les joueurs</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {nameForId(client, p.id)}
              </option>
            ))}
          </select>
        </label>
        {(Object.keys(PHRASES) as (keyof typeof PHRASES)[]).map((category) => (
          <div key={category} className="mt-2">
            <p className="font-semibold">{CATEGORY_TEXT[category]}</p>
            <div className="flex flex-wrap gap-1">
              {PHRASES[category].map((phrase) => (
                <button
                  disabled={disabled}
                  key={phrase}
                  type="button"
                  className="rounded bg-neutral-800 px-2 py-1"
                  onClick={() => {
                    client.send({ type: 'say', phrase, to: target });
                  }}
                >
                  {PHRASE_TEXT[phrase]}
                </button>
              ))}
            </div>
          </div>
        ))}
        <div className="mt-2 flex flex-wrap gap-1">
          {EMOJIS.map((emoji) => (
            <button
              disabled={disabled}
              key={emoji}
              type="button"
              aria-label={`Réaction ${EMOJI_TEXT[emoji]}`}
              className="rounded bg-neutral-800 p-2"
              onClick={() => {
                client.send({ type: 'emoji', emoji, to: target });
              }}
            >
              {EMOJI_TEXT[emoji]}
            </button>
          ))}
        </div>
        <button
          disabled={disabled || zone === null}
          type="button"
          className="mt-2 rounded bg-neutral-700 p-2 disabled:opacity-50"
          onClick={() => {
            if (zone !== null) client.send({ type: 'ping', zone, phrase: null });
          }}
        >
          Signaler la zone aux alliés
        </button>
      </details>
      <details className="mb-2 rounded-lg bg-neutral-950/95 p-2">
        <summary className="cursor-pointer font-semibold">Journal public et messages</summary>
        <ul className="mt-2 space-y-1">
          {view.log.map((event, index) => (
            <li key={`${String(index)}-${String(event.turn)}`}>
              Tour {event.turn} · {eventText(event, client)}
            </li>
          ))}
          {client.chats.map(({ id, chat }) => (
            <li key={`message-${String(id)}`}>{chatText(chat, client)}</li>
          ))}
          {view.log.length === 0 && client.chats.length === 0 && <li>Aucun événement.</li>}
        </ul>
      </details>
    </div>
  );
}
