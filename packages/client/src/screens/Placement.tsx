/** Placement secret du QG : clic sur la carte pour poser ou déplacer, puis validation. */
import { gameConfig, type CellCoord, type ClientMessage, type RoomView } from '@rip/shared';
import { botLabel, clockText, durationText } from '../game/asyncView.ts';
import { Button, Panel, Swatch, caps } from './ui.tsx';

export function Placement({
  room,
  yourHq,
  refused,
  secondsLeft,
  send,
}: {
  room: RoomView;
  yourHq: CellCoord | null;
  /** Dernière proposition refusée. */
  refused: boolean;
  secondsLeft: number | null;
  send: (message: ClientMessage) => void;
}) {
  const me = room.players.find((p) => p.id === room.you);
  const ready = me?.ready ?? false;
  const distance = gameConfig.start.minHqDistanceMeters;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[18px] flex justify-center px-4">
      <Panel label="Placement du QG" className="w-[460px] max-w-full !p-5">
        <div className="flex items-baseline justify-between">
          <h2 className={`${caps} text-[16px]`}>Place ton QG en secret</h2>
          <span className={`${caps} text-[15px]`} data-testid="countdown">
            {secondsLeft === null
              ? '–'
              : room.mode === 'async'
                ? durationText(secondsLeft)
                : `${String(secondsLeft)} s`}
          </span>
        </div>
        <div className="mt-1 mb-3 h-[2px] w-[90px] bg-[var(--hud-brand)]" />
        <p className="text-[14px] text-[var(--hud-button-text)]">
          Clique sur une cellule libre, hors des lieux et à au moins {distance} m des autres QG, que
          tu ne vois pas. Tu peux le déplacer jusqu’à la fin du compte à rebours ; sans QG, le
          serveur en placera un au hasard.
          {room.mode === 'async' && room.phaseEndsAt !== null && (
            <> Placement ouvert jusqu’à {clockText(room.phaseEndsAt)} (heure de Paris).</>
          )}
        </p>
        <p
          className={`mt-3 text-[14px] ${refused ? 'text-[var(--menu-danger)]' : 'text-[var(--hud-text)]'}`}
          data-testid="placement-status"
          role="status"
        >
          {refused
            ? 'Emplacement refusé : choisis une autre cellule.'
            : yourHq
              ? `QG posé en ${String(yourHq.x)}, ${String(yourHq.y)}.`
              : 'Aucun QG posé.'}
        </p>
        <div className="mt-4 flex items-center gap-3">
          <ul className="flex flex-1 flex-wrap gap-x-3 gap-y-1" aria-label="Joueurs prêts">
            {room.players
              .filter((p) => !p.left)
              .map((p) => (
                <li
                  key={p.id}
                  className="flex items-center gap-1 text-[13px]"
                  title={p.bot ? botLabel(p.bot) : undefined}
                >
                  <Swatch color={p.color} dim={!p.ready} />
                  <span className={p.ready ? '' : 'text-[var(--hud-muted-text)]'}>
                    {p.name}
                    {p.bot ? ' (bot)' : ''}
                    {p.ready ? ' ✓' : ''}
                  </span>
                </li>
              ))}
          </ul>
          <Button
            primary={!ready}
            disabled={yourHq === null}
            data-testid="ready"
            onClick={() => {
              send({ type: 'setReady', ready: !ready });
            }}
          >
            {ready ? 'Modifier' : 'Valider'}
          </Button>
        </div>
      </Panel>
    </div>
  );
}
