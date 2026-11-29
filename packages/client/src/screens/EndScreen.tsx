/** Fin de partie : classement par part du territoire. */
import type { ClientMessage, GameView, RoomView } from '@rip/shared';
import { Button, Panel, Swatch, Title, caps } from './ui.tsx';

const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 1 });

export function EndScreen({
  view,
  room,
  send,
}: {
  view: GameView;
  room: RoomView;
  send: (message: ClientMessage) => void;
}) {
  const ranking = view.ranking ?? [];
  const winner = ranking[0];
  return (
    <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
      <Panel label="Fin de partie" className="w-[440px] max-w-full">
        <Title>Fin de partie</Title>
        <p className="mb-4 text-[14px] text-[var(--hud-button-text)]">
          {view.turnsPerGame} tours joués.{' '}
          {winner?.playerId === room.you ? 'Tu remportes la partie !' : 'Classement final :'}
        </p>
        <ol className="mb-6 space-y-2" data-testid="ranking">
          {ranking.map((entry) => {
            const player = room.players.find((p) => p.id === entry.playerId);
            return (
              <li
                key={entry.playerId}
                className="flex items-center gap-3 rounded-[9px] bg-[var(--hud-button)] px-3 py-2"
              >
                <span className={`${caps} w-6 text-[15px]`}>{entry.rank}</span>
                <Swatch color={player?.color ?? 0} />
                <span className="flex-1 text-[15px]">
                  {player?.name ?? entry.playerId}
                  {entry.playerId === room.you && (
                    <span className="text-[var(--hud-muted-text)]"> (toi)</span>
                  )}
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
      </Panel>
    </div>
  );
}
