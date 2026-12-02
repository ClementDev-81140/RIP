/**
 * Salle d'attente : options de la partie (vues de tous, changées par le créateur jusqu'au
 * lancement), joueurs et couleurs (chacun choisit la sienne parmi les libres), lien à partager,
 * lancement par le créateur.
 */
import { gameConfig, mapCapacity, type ClientMessage, type RoomView } from '@rip/shared';
import { useState } from 'react';
import { mapBlocked, playerCounts, takenColors, turnLabel } from '../game/optionsView.ts';
import { advisedPlayersText, mapName, mapSizeText } from '../maps.ts';
import { roomLink } from '../net/session.ts';
import {
  ColorPicker,
  MapPicker,
  MapThumbnail,
  OptionLabel,
  PlayerCountPicker,
  TurnPicker,
} from './GameOptions.tsx';
import { Button, Logo, Panel, Swatch, Title, caps } from './ui.tsx';

export function Lobby({ room, send }: { room: RoomView; send: (message: ClientMessage) => void }) {
  const [copied, setCopied] = useState(false);
  const link = roomLink(room.id);
  const isCreator = room.creator === room.you;
  const enough = room.players.length >= gameConfig.players.min;
  const self = room.players.find((p) => p.id === room.you);
  const options = { map: room.map, maxPlayers: room.maxPlayers, turnSeconds: room.turnSeconds };
  const change = (next: Partial<typeof options>) => {
    send({ type: 'setRoomOptions', ...options, ...next });
  };

  const copy = () => {
    void navigator.clipboard.writeText(link).then(() => {
      setCopied(true);
    });
  };

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4">
      <Panel label="Salle d’attente" className="max-h-full w-[520px] max-w-full overflow-y-auto">
        <div className="mb-4 flex items-center gap-4">
          <Logo className="h-[64px] w-[64px]" />
          <div>
            <Title>Salle d’attente</Title>
            <p className="-mt-2 text-[13px] text-[var(--hud-muted-text)]">
              {room.players.length} / {room.maxPlayers} joueurs · salon privé ·{' '}
              {room.mode === 'async' ? 'asynchrone' : 'temps réel'}
            </p>
          </div>
        </div>

        <div
          className="mb-5 flex items-center gap-3 rounded-[9px] bg-[var(--hud-button)] p-2"
          data-testid="room-options"
          data-map={room.map}
          data-max-players={room.maxPlayers}
          data-turn-seconds={room.turnSeconds}
        >
          <MapThumbnail map={room.map} size={64} />
          <div className="text-[13px] leading-5">
            <p className="text-[15px]">{mapName(room.map)}</p>
            <p className="text-[var(--hud-muted-text)]">
              {mapSizeText(room.map)} · {advisedPlayersText(room.map)} conseillés
            </p>
            <p className="text-[var(--hud-muted-text)]">
              {room.mode === 'async'
                ? 'Un tour à chaque heure pile, de 9 h à 22 h'
                : `Un tour toutes les ${turnLabel(room.turnSeconds)}`}
            </p>
          </div>
        </div>

        {isCreator && (
          <details className="mb-5" data-testid="room-options-edit">
            <summary className={`${caps} cursor-pointer text-[12px] text-[var(--hud-muted-text)]`}>
              Changer les options
            </summary>
            <OptionLabel>Carte</OptionLabel>
            <MapPicker
              value={room.map}
              blocked={(map) => mapBlocked(map, room.players.length)}
              onChange={(map) => {
                change({ map, maxPlayers: mapCapacity(map) });
              }}
              testId="lobby-map"
            />
            <OptionLabel>Joueurs au plus</OptionLabel>
            <PlayerCountPicker
              value={room.maxPlayers}
              counts={playerCounts(room.map).filter((n) => n >= room.players.length)}
              onChange={(maxPlayers) => {
                change({ maxPlayers });
              }}
              testId="lobby-max-players"
            />
            <OptionLabel>Durée du tour</OptionLabel>
            <TurnPicker
              mode={room.mode}
              value={room.turnSeconds}
              onChange={(turnSeconds) => {
                change({ turnSeconds });
              }}
              testId="lobby-turn"
            />
          </details>
        )}

        {self && (
          <div className="mb-5">
            <OptionLabel>Ta couleur</OptionLabel>
            <ColorPicker
              value={self.color}
              taken={takenColors(room)}
              onChange={(color) => {
                send({ type: 'setColor', color });
              }}
              testId="lobby-color"
            />
          </div>
        )}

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
              <span data-testid="player-color" data-color={player.color} className="contents">
                <Swatch color={player.color} dim={!player.connected} />
              </span>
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
            jusqu’à {room.maxPlayers} joueurs.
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
