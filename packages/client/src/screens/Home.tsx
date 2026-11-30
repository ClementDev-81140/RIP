/**
 * Accueil : reprendre une de ses parties, créer un salon (temps réel ou asynchrone, avec ses
 * options : carte, joueurs, durée du tour, couleur), lancer une partie solo contre des bots (sur
 * le serveur, ou hors ligne dans la page), ou rejoindre le salon d'un lien.
 */
import {
  DEFAULT_MAP_ID,
  gameConfig,
  mapCapacity,
  type ClientMessage,
  type GameMode,
  type MapId,
} from '@rip/shared';
import { useState } from 'react';
import { playerCounts } from '../game/optionsView.ts';
import { loadName, roomIdFromInput, saveName, type SavedGame } from '../net/session.ts';
import {
  ColorPicker,
  MapPicker,
  OptionLabel,
  PlayerCountPicker,
  TurnPicker,
} from './GameOptions.tsx';
import { SoloSetup } from './SoloSetup.tsx';
import { Button, Logo, MODE_OPTIONS, Panel, Segmented, TextField, Title, caps } from './ui.tsx';

const MODE_NAMES: Record<GameMode, string> = { realtime: 'Temps réel', async: 'Asynchrone' };
const savedDate = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'short',
  hour: 'numeric',
  minute: '2-digit',
});

export function Home({
  invitedRoom,
  online,
  send,
  games,
  onResume,
  onSettings,
  offlineSave,
  onOffline,
}: {
  /** Salon du lien ouvert (`?salle=…`). */
  invitedRoom: string | null;
  online: boolean;
  send: (message: ClientMessage) => void;
  /** Parties gardées dans ce navigateur (jalon M9). */
  games: readonly SavedGame[];
  onResume: (game: SavedGame) => void;
  /** Ouvre les réglages (accessibilité, caméra, son ; jalon M10). */
  onSettings: () => void;
  /** Une partie hors ligne est sauvegardée dans ce navigateur. */
  offlineSave: boolean;
  /** Solo hors ligne : nouvelle partie (`createSolo`) ou reprise de la sauvegarde (`null`). */
  onOffline: (first: ClientMessage | null) => void;
}) {
  const [name, setName] = useState(loadName);
  const [link, setLink] = useState('');
  const [mode, setMode] = useState<GameMode>('realtime');
  const [map, setMap] = useState<MapId>(DEFAULT_MAP_ID);
  const [maxPlayers, setMaxPlayers] = useState(mapCapacity(DEFAULT_MAP_ID));
  const [turnSeconds, setTurnSeconds] = useState<number>(gameConfig.clock.realtime.turnSeconds);
  const [color, setColor] = useState(0);
  const [solo, setSolo] = useState<'online' | 'offline' | null>(null);
  const cleanName = name.trim();
  const linkRoom = invitedRoom ?? roomIdFromInput(link);
  const ready = online && cleanName.length > 0;

  const create = () => {
    saveName(cleanName);
    send({ type: 'createRoom', name: cleanName, mode, map, maxPlayers, turnSeconds, color });
  };
  const join = () => {
    if (linkRoom === null) return;
    saveName(cleanName);
    send({ type: 'joinRoom', roomId: linkRoom, name: cleanName });
  };

  if (solo !== null) {
    const offline = solo === 'offline';
    return (
      <SoloSetup
        name={cleanName}
        ready={offline ? cleanName.length > 0 : ready}
        offline={offline}
        send={(message) => {
          saveName(cleanName);
          if (offline) {
            // Remplace la partie hors ligne sauvegardée, s'il y en a une (confirmée plus haut).
            onOffline(message);
          } else {
            send(message);
          }
        }}
        onBack={() => {
          setSolo(null);
        }}
      />
    );
  }

  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)] p-4">
      <Panel label="Accueil" className="max-h-full w-[480px] max-w-full overflow-y-auto">
        <div className="relative">
          <Logo className="mx-auto mb-4 h-[130px] w-[130px]" />
          {/* En haut, toujours visible : le panneau défile quand l'écran est bas. */}
          <Button
            className="absolute top-0 right-0 !px-3 !py-2 !text-[12px]"
            data-testid="settings-open"
            onClick={onSettings}
          >
            Réglages
          </Button>
        </div>
        <p className={`${caps} mb-5 text-center text-[12px] text-[var(--hud-muted-text)]`}>
          Stratégie à plusieurs sur de vraies cartes
        </p>
        <TextField
          label="Ton nom"
          value={name}
          onChange={setName}
          maxLength={gameConfig.server.playerNameMaxLength}
          placeholder="Ex. : Clément"
          testId="name"
        />
        {invitedRoom !== null ? (
          <>
            <Title>Invitation</Title>
            <p className="mb-4 text-[14px] text-[var(--hud-button-text)]">
              Tu as été invité dans un salon privé.
            </p>
            <Button primary className="w-full" disabled={!ready} onClick={join} data-testid="join">
              Rejoindre le salon
            </Button>
          </>
        ) : (
          <>
            {games.length > 0 && (
              <div className="mt-6">
                <Title>Mes parties</Title>
                <ul className="space-y-2" data-testid="my-games">
                  {games.map((game) => (
                    <li
                      key={game.roomId}
                      className="flex items-center gap-3 rounded-[9px] bg-[var(--hud-button)] px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[14px]">
                          {game.name}
                          {game.solo ? ' · solo' : ''}
                        </p>
                        <p className={`${caps} text-[10px] text-[var(--hud-muted-text)]`}>
                          {MODE_NAMES[game.mode]} · {savedDate.format(game.savedAt)}
                        </p>
                      </div>
                      <Button
                        className="!px-3 !py-2"
                        disabled={!online}
                        data-testid="resume-game"
                        onClick={() => {
                          onResume(game);
                        }}
                      >
                        Reprendre
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="mt-6">
              <Title>Nouveau salon</Title>
              <Segmented
                label="Mode"
                options={MODE_OPTIONS}
                value={mode}
                onChange={setMode}
                testId="mode"
              />
              <OptionLabel>Carte</OptionLabel>
              <MapPicker
                value={map}
                onChange={(next) => {
                  setMap(next);
                  // Le nombre de joueurs suit la carte : sa capacité, le nombre conseillé.
                  setMaxPlayers(mapCapacity(next));
                }}
                testId="map"
              />
              <OptionLabel>Joueurs au plus</OptionLabel>
              <PlayerCountPicker
                value={maxPlayers}
                counts={playerCounts(map)}
                onChange={setMaxPlayers}
                testId="max-players"
              />
              <OptionLabel>Durée du tour</OptionLabel>
              <TurnPicker mode={mode} value={turnSeconds} onChange={setTurnSeconds} testId="turn" />
              <OptionLabel>Ta couleur</OptionLabel>
              <ColorPicker value={color} onChange={setColor} testId="color" />
              <Button
                primary
                className="mt-5 w-full"
                disabled={!ready}
                onClick={create}
                data-testid="create"
              >
                Créer un salon
              </Button>
            </div>
            <div className="mt-6">
              <Title>Partie solo</Title>
              {offlineSave && (
                <Button
                  primary
                  className="mb-2 w-full"
                  data-testid="offline-resume"
                  onClick={() => {
                    onOffline(null);
                  }}
                >
                  Reprendre la partie hors ligne
                </Button>
              )}
              <div className="flex gap-2">
                <Button
                  className="flex-1"
                  disabled={!ready}
                  data-testid="solo-open"
                  onClick={() => {
                    setSolo('online');
                  }}
                >
                  En ligne
                </Button>
                <Button
                  className="flex-1"
                  disabled={cleanName.length === 0}
                  data-testid="offline-open"
                  onClick={() => {
                    if (
                      offlineSave &&
                      !window.confirm('Une partie hors ligne est sauvegardée : la remplacer ?')
                    ) {
                      return;
                    }
                    setSolo('offline');
                  }}
                >
                  Hors ligne
                </Button>
              </div>
              <p className="mt-2 text-[12px] leading-4 text-[var(--hud-muted-text)]">
                Hors ligne : sans serveur, la partie tourne et se sauvegarde dans ce navigateur.
              </p>
            </div>
            <div className="mt-6">
              <Title>Rejoindre</Title>
              <TextField
                label="Lien du salon"
                value={link}
                onChange={setLink}
                placeholder="Colle le lien reçu"
                testId="link"
              />
              <Button className="mt-3 w-full" disabled={!ready || linkRoom === null} onClick={join}>
                Rejoindre
              </Button>
            </div>
          </>
        )}
        {!online && (
          <p className="mt-4 text-center text-[13px] text-[var(--menu-danger)]">
            Connexion au serveur… Le solo hors ligne reste jouable.
          </p>
        )}
      </Panel>
    </div>
  );
}
