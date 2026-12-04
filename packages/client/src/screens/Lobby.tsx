/**
 * Salon V2 : liste des joueurs, options de la partie et, en phase de placement, choix de la
 * position de départ prédéfinie (visible, GDD v2 « Positions ») puis validation. Le créateur
 * lance la partie depuis la salle d'attente.
 */
import { type RoomClient } from '../net/useRoomClient.ts';
import { type RoomView } from '@rip/shared';
import { loadMap } from '../maps.ts';
import { playerColor } from '../theme.ts';

const MODE_LABELS: Record<RoomView['mode'], string> = {
  realtime: 'Temps réel',
  async: 'Asynchrone',
};

export function Lobby({ client, room }: { client: RoomClient; room: RoomView }) {
  const isCreator = room.creator === client.playerId;
  const starts = loadMap(room.map).startPositions;

  return (
    <main className="mx-auto flex h-full max-w-2xl flex-col gap-4 overflow-y-auto p-6">
      <header className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Salon</h1>
          <p className="text-sm text-neutral-400">
            Code : <span className="font-mono text-neutral-200">{room.id}</span>
          </p>
        </div>
        {isCreator && <span className="rounded bg-amber-700/40 px-2 py-1 text-xs">Créateur</span>}
      </header>

      <section className="rounded-xl bg-neutral-900/60 p-4 text-sm">
        <h2 className="mb-2 font-semibold">Options de la partie</h2>
        <ul className="grid grid-cols-2 gap-1 text-neutral-300">
          <li>Carte : {room.map}</li>
          <li>Mode : {MODE_LABELS[room.mode]}</li>
          <li>Joueurs (max) : {room.maxPlayers}</li>
          <li>Tour : {room.turnSeconds} s</li>
        </ul>
      </section>

      <section className="rounded-xl bg-neutral-900/60 p-4">
        <h2 className="mb-2 font-semibold">Joueurs</h2>
        <ul className="flex flex-col gap-1 text-sm">
          {room.players.map((p) => (
            <li key={p.id} className="flex items-center gap-2">
              <span
                className="inline-block h-3 w-3 rounded-full"
                style={{ backgroundColor: playerColor(p.color) }}
              />
              <span className="font-medium">{p.name}</span>
              {p.bot && <span className="text-xs text-neutral-500">bot</span>}
              {p.id === client.playerId && <span className="text-xs text-neutral-500">(vous)</span>}
              {room.phase === 'placement' && (
                <span className="ml-auto text-xs text-neutral-400">
                  {p.id === client.playerId && room.yourStart >= 0
                    ? `position ${String(room.yourStart)}`
                    : p.ready
                      ? 'prêt'
                      : 'à placer'}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>

      {room.phase === 'lobby' && isCreator && (
        <button
          type="button"
          onClick={() => {
            client.launch();
          }}
          className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold hover:bg-emerald-500"
        >
          Lancer la partie
        </button>
      )}

      {room.phase === 'placement' && (
        <section className="rounded-xl bg-neutral-900/60 p-4">
          <h2 className="mb-2 font-semibold">Position de départ</h2>
          <p className="mb-3 text-xs text-neutral-400">
            Choisissez une position libre, puis validez. Les positions sont prédefinies et
            équilibrées.
          </p>
          <div className="grid grid-cols-4 gap-2">
            {starts.map((position, index) => {
              const mine = room.yourStart === index;
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    client.chooseStart(index);
                  }}
                  className={`rounded border px-2 py-2 text-sm ${
                    mine
                      ? 'border-emerald-400 bg-emerald-800/40'
                      : 'border-neutral-600 hover:border-neutral-400'
                  }`}
                >
                  <span className="block font-semibold">#{index + 1}</span>
                  <span className="block text-xs text-neutral-400">zone {position.zone}</span>
                </button>
              );
            })}
          </div>
          {room.yourStart >= 0 && (
            <button
              type="button"
              onClick={() => {
                client.setReady(true);
              }}
              className="mt-3 rounded-lg bg-emerald-600 px-4 py-2 font-semibold hover:bg-emerald-500"
            >
              Valider ma position
            </button>
          )}
        </section>
      )}

      {client.notice && (
        <p className="text-sm text-red-400">Avertissement : {client.notice.text}</p>
      )}
    </main>
  );
}
