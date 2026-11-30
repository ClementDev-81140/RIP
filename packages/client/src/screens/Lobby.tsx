/** Salle d'attente : joueurs et couleurs, lien à partager, lancement par le créateur. */
import { gameConfig, type ClientMessage, type RoomView } from '@rip/shared';
import { useState } from 'react';
import { roomLink } from '../net/session.ts';
import { Button, Logo, Panel, Swatch, Title, caps } from './ui.tsx';

export function Lobby({ room, send }: { room: RoomView; send: (message: ClientMessage) => void }) {
  const [copied, setCopied] = useState(false);
  const link = roomLink(room.id);
  const isCreator = room.creator === room.you;
  const enough = room.players.length >= gameConfig.players.min;

  const copy = () => {
    void navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
    });
  };

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4">
      <Panel label="Salle d’attente" className="w-[480px] max-w-full">
        <div className="mb-4 flex items-center gap-4">
          <Logo className="h-[64px] w-[64px]" />
          <div>
            <Title>Salle d’attente</Title>
            <p className="-mt-2 text-[13px] text-[var(--hud-muted-text)]">
              {room.players.length} / {gameConfig.players.max} joueurs · salon privé ·{' '}
              {room.mode === 'async' ? 'asynchrone' : 'temps réel'}
            </p>
          </div>
        </div>

        <p className={`${caps} text-[12px] text-[var(--hud-muted-text)]`}>Lien à partager</p>
        <div className="mt-1 mb-5 flex gap-2">
          <input
            readOnly
            value={link}
            data-testid="room-link"
            onFocus={(event) => {
              event.target.select();
            }}
            className="min-w-0 flex-1 rounded-[8px] border border-[var(--menu-field-border)] bg-[var(--menu-field)] px-3 py-2 text-[13px] text-[var(--hud-button-text)]"
          />
          <Button onClick={copy}>{copied ? 'Copié' : 'Copier'}</Button>
        </div>

        <ul className="mb-6 space-y-2" data-testid="players">
          {room.players.map((player) => (
            <li
              key={player.id}
              className="flex items-center gap-3 rounded-[9px] bg-[var(--hud-button)] px-3 py-2"
            >
              <Swatch color={player.color} dim={!player.connected} />
              <span className="flex-1 text-[15px]">
                {player.name}
                {player.id === room.you && (
                  <span className="text-[var(--hud-muted-text)]"> (toi)</span>
                )}
              </span>
              {player.bot && (
                <span className={`${caps} text-[11px] text-[var(--hud-muted-text)]`}>Bot</span>
              )}
              {player.id === room.creator && (
                <span className={`${caps} text-[11px] text-[var(--hud-muted-text)]`}>Créateur</span>
              )}
              {!player.connected && (
                <span className={`${caps} text-[11px] text-[var(--menu-danger)]`}>Déconnecté</span>
              )}
            </li>
          ))}
        </ul>
        {!enough && (
          <p
            className="-mt-3 mb-5 text-[13px] leading-5 text-[var(--hud-muted-text)]"
            data-testid="lobby-alone"
          >
            Envoie le lien à tes amis : la partie peut commencer dès qu’un 2ᵉ joueur arrive, et
            jusqu’à {gameConfig.players.max} joueurs.
          </p>
        )}

        <div className="flex gap-3">
          <Button
            onClick={() => {
              send({ type: 'leaveRoom' });
            }}
          >
            Quitter
          </Button>
          {isCreator ? (
            <Button
              primary
              className="flex-1"
              disabled={!enough}
              data-testid="launch"
              onClick={() => {
                send({ type: 'launch' });
              }}
            >
              {enough ? 'Lancer la partie' : 'En attente d’un 2ᵉ joueur'}
            </Button>
          ) : (
            <p className="flex-1 self-center text-right text-[14px] text-[var(--hud-muted-text)]">
              Le créateur lancera la partie.
            </p>
          )}
        </div>
      </Panel>
    </div>
  );
}
