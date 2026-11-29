/**
 * Client de jeu (jalon M4) : la carte reste montée d'un bout à l'autre, les écrans de salon
 * passent par-dessus. Accueil → salle d'attente → placement secret des QG → partie → classement.
 */
import {
  gameConfig,
  victoryThreshold,
  type BuildingLayer,
  type ClientMessage,
  type GameMap,
} from '@rip/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import vaourBuildings from '../../mapgen/maps/vaour-buildings.json';
import vaourMap from '../../mapgen/maps/vaour.json';
import { playerColors, sceneMarkers, sceneOwners } from './game/sceneData.ts';
import { Hud } from './hud/Hud.tsx';
import { roomFromUrl } from './net/session.ts';
import { useRoomClient, useSecondsLeft, type RoomClient } from './net/useRoomClient.ts';
import { NO_MARKERS } from './scene/markers.ts';
import { MapScene } from './scene/MapScene.ts';
import { EndScreen } from './screens/EndScreen.tsx';
import { Home } from './screens/Home.tsx';
import { Lobby } from './screens/Lobby.tsx';
import { Placement } from './screens/Placement.tsx';
import { Button, Panel, Swatch, caps } from './screens/ui.tsx';
import { hudCssVariables } from './theme.ts';

const map = vaourMap as GameMap;
const buildings = vaourBuildings as unknown as BuildingLayer;
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });
const sharePercent = new Intl.NumberFormat('fr-FR', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const SHARES = gameConfig.expansion.commitmentShares;

export function GameApp() {
  const client = useRoomClient();
  const { room, game, send } = client;
  const host = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<MapScene | null>(null);
  const [sceneReady, setSceneReady] = useState(false);
  const [share, setShare] = useState<number>(SHARES[1]);
  const [menuOpen, setMenuOpen] = useState(false);
  const invitedRoom = useMemo(roomFromUrl, []);
  const phase = room?.phase ?? null;

  // Clic sur la carte : dernière version des données, sans remonter la scène.
  const clickRef = useRef<(cell: { x: number; y: number }) => void>(() => undefined);
  clickRef.current = (cell) => {
    if (phase === 'placement') send({ type: 'placeHq', cell });
    if (phase === 'playing' && game?.view.own) send({ type: 'expand', target: cell, share });
  };

  useEffect(() => {
    const element = host.current;
    if (element === null) return;
    const scene = new MapScene();
    let cancelled = false;
    void scene.mount(element, { map, buildings, initialView: 'strategic' }).then(() => {
      if (cancelled) return;
      scene.onCellClick = (cell) => {
        clickRef.current(cell);
      };
      sceneRef.current = scene;
      element.dataset.ready = 'true';
      setSceneReady(true);
    });
    return () => {
      cancelled = true;
      delete element.dataset.ready;
      sceneRef.current = null;
      scene.destroy();
    };
  }, []);

  // Vue d'ensemble pour choisir son QG.
  useEffect(() => {
    if (sceneReady && phase === 'placement') sceneRef.current?.resetView('strategic', map);
  }, [sceneReady, phase]);

  const colors = useMemo(() => (game && room ? playerColors(game.view, room) : []), [game, room]);
  const owners = useMemo(
    () => (game ? sceneOwners(game.view, colors, map.width * map.height) : null),
    [game, colors],
  );

  useEffect(() => {
    if (sceneReady) sceneRef.current?.setOwners(owners);
  }, [sceneReady, owners]);

  useEffect(() => {
    const scene = sceneRef.current;
    if (!sceneReady || !scene) return;
    if (phase === 'placement') {
      scene.setMarkers({ ...NO_MARKERS, candidate: client.yourHq });
    } else if (game && owners) {
      scene.setMarkers(sceneMarkers(game.view, colors, owners, map.width, game.pending));
    } else {
      scene.setMarkers(NO_MARKERS);
    }
  }, [sceneReady, phase, client.yourHq, game, owners, colors]);

  // Au début de la partie (ou au retour dans une partie), la vue se centre sur son QG.
  const centeredFor = useRef<string | null>(null);
  useEffect(() => {
    const own = game?.view.own;
    if (!sceneReady || !room || !own || centeredFor.current === room.id) return;
    const hq = game.view.players[own.index]?.hqCell ?? 0;
    sceneRef.current?.centerOn({ x: hq % map.width, y: Math.floor(hq / map.width) });
    centeredFor.current = room.id;
  }, [sceneReady, room, game]);

  const phaseSeconds = useSecondsLeft(client.phaseEndsAt);
  const turnSeconds = useSecondsLeft(game?.nextTurnAt ?? null);

  return (
    <main
      className="relative h-screen w-screen overflow-hidden bg-anthracite font-[family-name:var(--hud-font)]"
      style={hudCssVariables()}
      data-phase={phase ?? 'home'}
    >
      <div ref={host} className="absolute inset-0" data-testid="map" />

      {client.replaced ? (
        <Replaced client={client} />
      ) : !room ? (
        <Home invitedRoom={invitedRoom} online={client.status === 'online'} send={send} />
      ) : phase === 'lobby' ? (
        <Lobby room={room} send={send} />
      ) : phase === 'placement' ? (
        <Placement
          room={room}
          yourHq={client.yourHq}
          refused={client.placement?.result === 'refused'}
          secondsLeft={phaseSeconds}
          send={send}
        />
      ) : game ? (
        <>
          <Hud
            data={{
              turn: phase === 'ended' ? game.view.turn : game.view.turn + 1,
              victoryThreshold: victoryThreshold(Math.max(1, game.view.turn + 1)),
              territoryShare: game.view.own
                ? (game.view.players[game.view.own.index]?.territoryShare ?? 0)
                : 0,
              troops: game.view.own?.reserve ?? 0,
              troopCapacity: game.view.own?.reserveCap ?? 1,
              money: game.view.own?.money ?? 0,
              secondsLeft: phase === 'playing' ? turnSeconds : null,
            }}
            onMenu={() => {
              setMenuOpen((open) => !open);
            }}
            gaugeExtra={
              game.view.own && phase === 'playing' ? (
                <ShareSelector share={share} onShare={setShare} />
              ) : null
            }
          />
          <Scoreboard client={client} colors={colors} />
          {menuOpen && (
            <GameMenu
              send={send}
              onClose={() => {
                setMenuOpen(false);
              }}
            />
          )}
          {phase === 'ended' && <EndScreen view={game.view} room={room} send={send} />}
        </>
      ) : null}

      {client.status === 'offline' && room && (
        <p
          role="alert"
          className={`${caps} absolute top-[90px] left-1/2 -translate-x-1/2 rounded-lg bg-[var(--hud-panel)] px-4 py-2 text-[13px] text-[var(--menu-danger)]`}
        >
          Connexion perdue, reconnexion…
        </p>
      )}
      <Toast client={client} />
    </main>
  );
}

/** Part de la réserve engagée par un clic (GDD § Expansion par clic). */
function ShareSelector({ share, onShare }: { share: number; onShare: (s: number) => void }) {
  return (
    <div className="mt-3 flex gap-[6px]" role="radiogroup" aria-label="Part engagée">
      {SHARES.map((value) => (
        <button
          key={value}
          type="button"
          role="radio"
          aria-checked={share === value}
          data-testid={`share-${String(value * 100)}`}
          onClick={() => {
            onShare(value);
          }}
          className={`${caps} flex-1 rounded-[7px] py-[5px] text-[12px] ${
            share === value
              ? 'bg-[var(--hud-validate)] text-[var(--hud-validate-text)]'
              : 'bg-[var(--hud-button)] text-[var(--hud-button-text)]'
          }`}
        >
          {percent.format(value)}
        </button>
      ))}
    </div>
  );
}

/** Joueurs de la partie, avec leur part du territoire. */
function Scoreboard({ client, colors }: { client: RoomClient; colors: readonly number[] }) {
  const { room, game } = client;
  if (!room || !game) return null;
  return (
    <section
      aria-label="Joueurs"
      className="pointer-events-none absolute top-[110px] left-[20px] w-[200px] rounded-[10px] bg-[var(--hud-panel)] px-4 py-3 text-[var(--hud-text)]"
    >
      <ul className="space-y-1" data-testid="scoreboard">
        {game.view.players.map((player, i) => {
          const info = room.players.find((p) => p.id === player.id);
          return (
            <li
              key={player.id}
              className="flex items-center gap-2 text-[13px]"
              data-share={player.territoryShare}
            >
              <Swatch color={(colors[i] ?? 1) - 1} dim={info ? !info.connected : false} />
              <span className="flex-1 truncate">
                {info?.name ?? player.id}
                {player.id === room.you ? ' (toi)' : ''}
              </span>
              <span className="tabular-nums text-[var(--hud-muted-text)]">
                {sharePercent.format(player.territoryShare)}
              </span>
            </li>
          );
        })}
      </ul>
      {game.view.own && (
        <p className="mt-2 text-[11px] leading-4 text-[var(--hud-muted-text)]">
          Clique hors de ton territoire pour lancer une poussée.
        </p>
      )}
    </section>
  );
}

function GameMenu({
  send,
  onClose,
}: {
  send: (message: ClientMessage) => void;
  onClose: () => void;
}) {
  return (
    <div className="absolute top-[80px] right-[28px]">
      <Panel label="Menu" className="w-[240px] !p-4">
        <Button
          className="w-full"
          onClick={() => {
            send({ type: 'leaveRoom' });
          }}
        >
          Quitter la partie
        </Button>
        <Button className="mt-2 w-full" onClick={onClose}>
          Fermer
        </Button>
      </Panel>
    </div>
  );
}

function Replaced({ client }: { client: RoomClient }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-[var(--menu-backdrop)]">
      <Panel label="Autre onglet" className="w-[380px] text-center">
        <p className="mb-4 text-[15px]">Ta partie est ouverte dans un autre onglet.</p>
        <Button primary onClick={client.resume}>
          Jouer ici
        </Button>
      </Panel>
    </div>
  );
}

/** Message bref (refus d'un ordre, erreur du serveur), effacé au bout de quelques secondes. */
function Toast({ client }: { client: RoomClient }) {
  const { notice } = client;
  const [visibleId, setVisibleId] = useState<number | null>(null);
  useEffect(() => {
    if (!notice) return;
    setVisibleId(notice.id);
    const timer = setTimeout(() => {
      setVisibleId(null);
    }, 3500);
    return () => {
      clearTimeout(timer);
    };
  }, [notice]);
  if (!notice || visibleId !== notice.id) return null;
  return (
    <p
      role="alert"
      data-testid="notice"
      className="pointer-events-none absolute bottom-[150px] left-1/2 -translate-x-1/2 rounded-lg bg-[var(--hud-panel)] px-4 py-2 text-[14px] text-[var(--hud-text)]"
    >
      {notice.text}
    </p>
  );
}
