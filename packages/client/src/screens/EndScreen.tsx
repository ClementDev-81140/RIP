/**
 * Fin de partie (jalon M8, GDD § Victoire et fin de partie) : vainqueur, raison de la victoire et
 * classement (territoire, QG tenus, villages, lieu clé de la carte ; éliminés derrière). La carte reste visible
 * derrière, sans brouillard.
 */
import { useState } from 'react';
import type { ClientMessage, GameView, RoomView } from '@rip/shared';
import {
  outcomeTitle,
  rankingDetail,
  REASON_TEXTS,
  type DiplomacyNames,
} from '../game/diplomacyView.ts';
import { Button, Panel, Swatch, Title, caps } from './ui.tsx';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

export function EndScreen({
  view,
  room,
  names,
  keyPlace,
  send,
}: {
  view: GameView;
  room: RoomView;
  names: DiplomacyNames;
  /** Nom du lieu clé de la carte, dernier critère du classement (Q50, Q89). */
  keyPlace: string;
  send: (message: ClientMessage) => void;
}) {
  const outcome = view.outcome;
  const ranking = outcome?.ranking ?? view.ranking ?? [];
  const self = view.players.findIndex((p) => p.id === room.you);
  const title = outcome ? outcomeTitle(outcome, self, names) : 'Fin de partie';
  // « Voir la carte » : le classement se replie pour regarder les territoires de la fin.
  const [folded, setFolded] = useState(false);
  if (folded) {
    return (
      <div className="pointer-events-none absolute right-0 bottom-[150px] left-0 flex justify-center">
        <Button
          primary
          className="pointer-events-auto"
          data-testid="end-show"
          onClick={() => {
            setFolded(false);
          }}
        >
          {title} · Voir le classement
        </Button>
      </div>
    );
  }
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
      <Panel label="Fin de partie" className="w-[500px] max-w-full">
        <div data-testid="end-screen" data-reason={outcome?.reason ?? ''}>
          <Title>{title}</Title>
          <p className="mb-4 text-[14px] text-[var(--hud-button-text)]" data-testid="end-reason">
            {outcome ? `${REASON_TEXTS[outcome.reason]}, au tour ${String(outcome.turn)}.` : ''}
          </p>
          <ol className="mb-6 space-y-2" data-testid="ranking">
            {ranking.map((entry) => {
              const player = room.players.find((p) => p.id === entry.playerId);
              const winner =
                outcome !== null && view.players[outcome.winner]?.id === entry.playerId;
              return (
                <li
                  key={entry.playerId}
                  className={`flex items-center gap-3 rounded-[9px] px-3 py-2 ${
                    winner
                      ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
                      : 'bg-[var(--hud-button)]'
                  }`}
                >
                  <span className={`${caps} w-6 text-[15px]`}>{entry.rank}</span>
                  <Swatch color={player?.color ?? 0} />
                  <span className="flex-1">
                    <span className="block text-[15px]">
                      {player?.name ?? entry.playerId}
                      {entry.playerId === room.you && <span className="opacity-70"> (toi)</span>}
                    </span>
                    <span className="block text-[11px] opacity-75">
                      {rankingDetail(entry, keyPlace)}
                    </span>
                  </span>
                  <span className="text-[15px] tabular-nums">
                    {percent.format(entry.territoryShare)}
                  </span>
                </li>
              );
            })}
          </ol>
          <div className="flex gap-2">
            <Button
              className="flex-1"
              data-testid="end-hide"
              onClick={() => {
                setFolded(true);
              }}
            >
              Voir la carte
            </Button>
            <Button
              primary
              className="flex-1"
              onClick={() => {
                send({ type: 'leaveRoom' });
              }}
            >
              Retour à l’accueil
            </Button>
          </div>
        </div>
      </Panel>
    </div>
  );
}
