/**
 * Accueil V2 : choix du nom, de la carte, du nombre de joueurs, de la durée d'un tour et du mode,
 * puis création d'une partie (humains) ou d'une partie solo contre des bots. Rejoindre un salon
 * existant par son code. Les options de partie sont conservées de la v1 (GDD v2 « À conserver »).
 */
import {
  mapCapacity,
  type BotDifficulty,
  type BotPersonality,
  type GameMode,
  type MapId,
} from '@rip/shared';
import { useState } from 'react';
import { DEFAULT_MAP_ID, MAP_IDS } from '../maps.ts';
import { type RoomClient } from '../net/useRoomClient.ts';
import { PLAYER_COLORS, playerColor } from '../theme.ts';

const BOT_PERSONALITIES: readonly BotPersonality[] = [
  'pacifist',
  'opportunist',
  'warmonger',
  'strategist',
];
const BOT_DIFFICULTIES: readonly BotDifficulty[] = ['easy', 'normal', 'hard'];
const DIFFICULTY_LABELS: Record<BotDifficulty, string> = {
  easy: 'Facile',
  normal: 'Normal',
  hard: 'Difficile',
};

const BOT_LABELS: Record<BotPersonality, string> = {
  pacifist: 'Pacifiste',
  opportunist: 'Opportuniste',
  warmonger: 'Belliqueux',
  strategist: 'Stratège',
};

const MODE_LABELS: Record<GameMode, string> = {
  realtime: 'Temps réel',
  async: 'Asynchrone',
};

export function Home({ client }: { client: RoomClient }) {
  const [name, setName] = useState('Joueur');
  const [map, setMap] = useState<MapId>(DEFAULT_MAP_ID);
  const [mode, setMode] = useState<GameMode>('realtime');
  const [maxPlayers, setMaxPlayers] = useState(4);
  const [turnSeconds, setTurnSeconds] = useState(30);
  const [color, setColor] = useState(0);
  const [solo, setSolo] = useState(false);
  const [botCount, setBotCount] = useState(3);
  const [botPersonality, setBotPersonality] = useState<BotPersonality>('opportunist');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('normal');
  const [joinCode, setJoinCode] = useState('');

  const start = () => {
    if (solo) {
      const bots = Array.from({ length: botCount }, () => ({
        personality: botPersonality,
        difficulty: botDifficulty,
      }));
      client.send({ type: 'createSolo', name, mode, bots, map, turnSeconds, color });
    } else {
      client.send({ type: 'createRoom', name, mode, color, map, maxPlayers, turnSeconds });
    }
  };

  const startOffline = () => {
    const bots = Array.from({ length: botCount }, () => ({
      personality: botPersonality,
      difficulty: botDifficulty,
    }));
    client.startOffline({
      type: 'createSolo',
      name,
      mode: 'realtime',
      bots,
      map,
      turnSeconds,
      color,
    });
  };

  const join = () => {
    const code = joinCode.trim();
    if (code.length > 0) client.send({ type: 'joinRoom', roomId: code, name });
  };

  return (
    <main className="mx-auto flex h-full max-w-2xl flex-col gap-6 overflow-y-auto p-6">
      {client.notice && <p role="status">{client.notice.text}</p>}
      <header>
        <h1 className="text-2xl font-bold tracking-wide">RIP</h1>
        <p className="text-sm text-neutral-400">Stratégie sur le damier de zones de Vaour.</p>
      </header>

      <section className="flex flex-col gap-3 rounded-xl bg-neutral-900/60 p-4">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-neutral-400">Nom</span>
          <input
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
            value={name}
            maxLength={24}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </label>

        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-neutral-400">Couleur</span>
          <div className="flex gap-1">
            {PLAYER_COLORS.map((c, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Couleur ${String(i + 1)}`}
                onClick={() => {
                  setColor(i);
                }}
                className={`h-6 w-6 rounded-full border-2 ${
                  color === i ? 'border-white' : 'border-transparent'
                }`}
                style={{ backgroundColor: playerColor(i) }}
              />
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-xl bg-neutral-900/60 p-4">
        <h2 className="font-semibold">Options de partie</h2>

        <label className="flex flex-col gap-1 text-sm">
          <span className="text-neutral-400">Carte</span>
          <select
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
            value={map}
            onChange={(e) => {
              const next = e.target.value as MapId;
              setMap(next);
              setBotCount((count) => Math.min(count, mapCapacity(next) - 1));
              setMaxPlayers((count) => Math.min(count, mapCapacity(next)));
            }}
          >
            {MAP_IDS.map((id) => (
              <option key={id} value={id}>
                {id}
              </option>
            ))}
          </select>
        </label>

        <div className="flex gap-3 text-sm">
          <label className="flex flex-1 flex-col gap-1">
            <span className="text-neutral-400">Mode</span>
            <select
              className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
              value={mode}
              onChange={(e) => {
                setMode(e.target.value as GameMode);
              }}
            >
              {(['realtime', 'async'] as GameMode[]).map((m) => (
                <option key={m} value={m}>
                  {MODE_LABELS[m]}
                </option>
              ))}
            </select>
          </label>

          {!solo && (
            <label className="flex w-24 flex-col gap-1">
              <span className="text-neutral-400">Joueurs</span>
              <input
                type="number"
                min={2}
                max={mapCapacity(map)}
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
                value={maxPlayers}
                onChange={(e) => {
                  setMaxPlayers(
                    Math.max(2, Math.min(mapCapacity(map), Number(e.target.value) || 2)),
                  );
                }}
              />
            </label>
          )}

          <label className="flex w-28 flex-col gap-1">
            <span className="text-neutral-400">Tour (s)</span>
            <input
              type="number"
              min={5}
              max={3600}
              className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
              value={turnSeconds}
              onChange={(e) => {
                setTurnSeconds(Math.max(5, Number(e.target.value) || 30));
              }}
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={solo}
            onChange={(e) => {
              setSolo(e.target.checked);
            }}
          />
          <span>Partie solo (contre des bots)</span>
        </label>

        {solo && (
          <div className="flex flex-wrap gap-3 text-sm">
            <label className="flex w-24 flex-col gap-1">
              <span className="text-neutral-400">Bots</span>
              <input
                type="number"
                min={1}
                max={mapCapacity(map) - 1}
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
                value={botCount}
                onChange={(e) => {
                  setBotCount(
                    Math.max(1, Math.min(mapCapacity(map) - 1, Number(e.target.value) || 1)),
                  );
                }}
              />
            </label>
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-neutral-400">Personnalité</span>
              <select
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
                value={botPersonality}
                onChange={(e) => {
                  setBotPersonality(e.target.value as BotPersonality);
                }}
              >
                {BOT_PERSONALITIES.map((p) => (
                  <option key={p} value={p}>
                    {BOT_LABELS[p]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-1 flex-col gap-1">
              <span className="text-neutral-400">Difficulté</span>
              <select
                className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
                value={botDifficulty}
                onChange={(e) => {
                  setBotDifficulty(e.target.value as BotDifficulty);
                }}
              >
                {BOT_DIFFICULTIES.map((d) => (
                  <option key={d} value={d}>
                    {DIFFICULTY_LABELS[d]}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <button
          type="button"
          onClick={start}
          className="mt-1 rounded-lg bg-emerald-600 px-4 py-2 font-semibold hover:bg-emerald-500"
        >
          {solo ? 'Lancer la partie solo' : 'Nouvelle partie'}
        </button>
        {solo && (
          <button
            type="button"
            onClick={startOffline}
            className="rounded-lg bg-sky-800 px-4 py-2 font-semibold"
          >
            Lancer en solo hors ligne
          </button>
        )}
      </section>

      {(client.savedGames.length > 0 || client.localSave) && (
        <section className="rounded-xl bg-neutral-900/60 p-4">
          <h2 className="font-semibold">Mes parties</h2>
          {client.localSave && (
            <button
              type="button"
              className="mt-2 rounded bg-neutral-700 px-3 py-2"
              onClick={() => {
                client.resumeOffline();
              }}
            >
              Reprendre le solo hors ligne
            </button>
          )}
          <ul>
            {client.savedGames.map((game) => (
              <li key={game.roomId} className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <span>
                  {game.name} · {game.map} · {MODE_LABELS[game.mode]}
                </span>
                <button
                  type="button"
                  disabled={client.status !== 'online'}
                  className="rounded bg-emerald-700 px-2 py-1 disabled:opacity-50"
                  onClick={() => {
                    client.resumeGame(game);
                  }}
                >
                  Reprendre
                </button>
                <button
                  type="button"
                  className="rounded bg-neutral-700 px-2 py-1"
                  onClick={() => {
                    client.forgetGame(game.roomId);
                  }}
                >
                  Oublier
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="flex items-end gap-2 rounded-xl bg-neutral-900/60 p-4">
        <label className="flex flex-1 flex-col gap-1 text-sm">
          <span className="text-neutral-400">Rejoindre un salon (code)</span>
          <input
            className="rounded border border-neutral-700 bg-neutral-800 px-2 py-1"
            value={joinCode}
            placeholder="code du salon"
            onChange={(e) => {
              setJoinCode(e.target.value);
            }}
          />
        </label>
        <button
          type="button"
          onClick={join}
          className="rounded-lg bg-sky-700 px-4 py-2 font-semibold hover:bg-sky-600"
        >
          Rejoindre
        </button>
      </section>
    </main>
  );
}
