/**
 * Fin de partie (jalon M8, GDD § Victoire et fin de partie) : vainqueur, raison de la victoire et
 * classement (territoire, QG tenus, villages, Vaour ; éliminés derrière). La carte reste visible
 * derrière, sans brouillard.
 */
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
  send,
}: {
  view: GameView;
  room: RoomView;
  names: DiplomacyNames;
  send: (message: ClientMessage) => void;
}) {
  const outcome = view.outcome;
  const ranking = outcome?.ranking ?? view.ranking ?? [];
  const self = view.players.findIndex((p) => p.id === room.you);
  const title = outcome ? outcomeTitle(outcome, self, names) : 'Fin de partie';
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
                    <span className="block text-[11px] opacity-75">{rankingDetail(entry)}</span>
                  </span>
                  <span className="text-[15px] tabular-nums">
                    {percent.format(entry.territoryShare)}
                  </span>
                </li>
              );
            })}
          </ol>
          <Button
            primary
            className="w-full"
            onClick={() => {
              send({ type: 'leaveRoom' });
            }}
          >
            Retour à l’accueil
          </Button>
        </div>
      </Panel>
    </div>
  );
}
