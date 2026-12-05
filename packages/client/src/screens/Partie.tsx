/**
 * Écran de partie V2 : monte la scène du damier de zones (PixiJS) et l'alimente à chaque vue
 * reçue, avec un HUD minimal (tour, minuteur, ordres en attente). Les panneaux détaillés
 * (bataille, diplomatie, fiches) viennent dans les pièces suivantes.
 */
import { useEffect, useRef, useState } from 'react';
import { ZoneScene } from '../scene/ZoneScene.ts';
import { loadMap, mapIdForGame } from '../maps.ts';
import { type RoomClient } from '../net/useRoomClient.ts';
import { orderErrorText } from '../net/orderTexts.ts';
import { ZonePanel } from './ZonePanel.tsx';
import { Communications } from './Communications.tsx';
import { useSettings } from '../settings.ts';

function formatRemaining(ms: number | null): string {
  if (ms === null) return '—';
  const seconds = Math.ceil(ms / 1000);
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return m > 0 ? `${String(m)}m${String(s).padStart(2, '0')}` : `${String(s)}s`;
}

export function Partie({ client }: { client: RoomClient }) {
  const game = client.game;
  const settings = useSettings();
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<ZoneScene | null>(null);
  const mapIdRef = useRef<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [sceneError, setSceneError] = useState(false);
  const [selectedZone, setSelectedZone] = useState<number | null>(null);
  const [selectedBattalion, setSelectedBattalion] = useState<number | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 500);
    return () => {
      clearInterval(id);
    };
  }, []);

  useEffect(() => {
    mapIdRef.current = game?.view.mapId ?? null;
  }, [game]);

  useEffect(() => {
    const element = hostRef.current;
    const mapId = mapIdRef.current;
    if (element === null || mapId === null) return;
    const catalogId = mapIdForGame(mapId);
    if (catalogId === null) {
      setSceneError(true);
      return;
    }
    const scene = new ZoneScene({ map: loadMap(catalogId), onSelectZone: setSelectedZone });
    sceneRef.current = scene;
    let active = true;
    void scene.mount(element).catch(() => {
      if (active) setSceneError(true);
    });
    return () => {
      active = false;
      scene.destroy();
      sceneRef.current = null;
    };
    // Monté une seule fois : la carte ne change pas en cours de partie.
  }, []);

  useEffect(() => {
    if (game !== null) {
      const colors = game.view.players.map(
        (player, index) => client.room?.players.find((p) => p.id === player.id)?.color ?? index,
      );
      sceneRef.current?.setGameView(game.view, settings.patterns, colors);
    }
  }, [game, client.room, settings.patterns]);

  useEffect(() => {
    sceneRef.current?.setSelectedZone(selectedZone);
  }, [selectedZone]);

  useEffect(() => {
    const battalion = game?.view.battalions.find((item) => item.id === selectedBattalion);
    const pending = game?.pending.find(
      (item) => item.type === 'move' && item.battalion === selectedBattalion,
    );
    sceneRef.current?.setPath(
      battalion?.zone ?? null,
      pending?.type === 'move' ? pending.path : (battalion?.path ?? []),
    );
  }, [game, selectedBattalion]);

  if (game === null) return null;

  const catalogId = mapIdForGame(game.view.mapId);
  if (catalogId === null) return <p role="alert">Carte de partie inconnue.</p>;
  const remaining = game.nextTurnAt === null ? null : Math.max(0, game.nextTurnAt - now);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-anthracite">
      <div ref={hostRef} className="absolute inset-0" data-testid="map" />
      {sceneError && (
        <p role="alert" className="absolute left-2 top-24 rounded bg-red-900 p-2">
          Impossible d’afficher la carte sur cet appareil.
        </p>
      )}

      <div className="hud-layer pointer-events-none absolute left-2 top-2 flex flex-col gap-1 rounded-lg bg-black/50 p-2 text-xs">
        <span className="text-base font-semibold">Tour {game.view.turn}</span>
        <span>Prochain tour : {formatRemaining(remaining ?? game.nextTurnInMs)}</span>
        <span>Ordres en attente : {game.pending.length}</span>
        {game.rejected.length > 0 && (
          <span className="text-red-400">{game.rejected.map(orderErrorText).join(' ')}</span>
        )}
      </div>

      {client.local && (
        <div className="absolute left-2 top-20 z-10 flex gap-1 rounded bg-neutral-950 p-1 text-xs">
          <button
            type="button"
            className="rounded bg-neutral-700 p-2"
            onClick={() => {
              client.togglePause();
            }}
          >
            {client.paused ? 'Reprendre' : 'Pause'}
          </button>
          <button
            type="button"
            className="rounded bg-neutral-700 p-2"
            onClick={() => {
              client.finishTurn();
            }}
          >
            Finir le tour
          </button>
          <button
            type="button"
            className="rounded bg-neutral-700 p-2"
            onClick={() => {
              client.returnHome();
            }}
          >
            Accueil
          </button>
        </div>
      )}
      {!client.local && (
        <button
          type="button"
          className="absolute left-2 top-20 rounded bg-neutral-700 p-2 text-xs"
          onClick={() => {
            client.returnHome();
          }}
        >
          Accueil
        </button>
      )}
      {game.view.over && (
        <section
          role="dialog"
          aria-modal="true"
          aria-labelledby="game-result-title"
          className="absolute inset-x-4 top-1/3 z-30 mx-auto max-w-lg rounded-xl bg-neutral-950 p-6 text-center shadow-xl"
        >
          <h1 id="game-result-title" className="text-2xl font-bold">
            Partie terminée
          </h1>
          {game.view.outcome &&
            (() => {
              const outcome = game.view.outcome;
              const winnerId = game.view.players[outcome.winner]?.id;
              const name =
                client.room?.players.find((player) => player.id === winnerId)?.name ??
                `Joueur ${String(outcome.winner + 1)}`;
              const reason = {
                allHqs: 'Tous les QG adverses',
                lastStanding: 'Dernier en jeu',
                domination: 'Domination',
                victoryPoints: 'Points de victoire',
              }[outcome.reason];
              return (
                <p className="mt-3">
                  Gagnant : {name} · {reason} · tour {outcome.turn}
                </p>
              );
            })()}
          <button
            type="button"
            className="mt-4 rounded bg-emerald-700 px-4 py-2 font-semibold"
            onClick={() => {
              client.returnHome();
            }}
          >
            Retour à l’accueil
          </button>
        </section>
      )}
      <Communications client={client} zone={selectedZone} />
      <ZonePanel
        map={loadMap(catalogId)}
        view={game.view}
        client={client}
        zone={selectedZone}
        selectedId={selectedBattalion}
        onSelectBattalion={(id) => {
          setSelectedBattalion(id);
          const unit = game.view.battalions.find((battalion) => battalion.id === id);
          if (unit !== undefined) setSelectedZone(unit.zone);
        }}
      />

      {client.notice && (
        <div
          role="status"
          className="absolute bottom-2 left-2 rounded bg-neutral-900 px-2 py-1 text-xs text-white"
        >
          {client.notice.text}
        </div>
      )}
    </main>
  );
}
