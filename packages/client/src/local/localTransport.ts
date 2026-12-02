/**
 * Transport du solo hors ligne : charge le moteur (`localServer.ts`, chargé à la demande pour ne
 * pas alourdir la page des parties en ligne), relit la sauvegarde puis se dit « connecté ».
 * Ajoute les commandes propres au solo : pause, « Finir le tour », retour à l'accueil.
 */
import { prepareMap, type ClientMessage, type GameMap, type MapId } from '@rip/shared';
import type { Transport, TransportEvents } from '../net/transport.ts';
import type { LocalServer } from './localServer.ts';
import { clearLocalSave, type KeyValueStorage } from './localStore.ts';

export interface LocalTransport extends Transport {
  pause(): void;
  resume(): void;
  skip(): void;
  /** Garde l'heure de jeu (page fermée). */
  save(): void;
  /** Garde la partie et ferme le moteur (retour à l'accueil). */
  suspend(): void;
  /** Ferme le moteur et efface la sauvegarde (partie quittée ou finie). */
  discard(): Promise<void>;
}

export interface LocalTransportOptions {
  readonly map: GameMap;
  readonly mapId: MapId;
  readonly storage: KeyValueStorage;
  readonly onPaused: (paused: boolean) => void;
  readonly onStoreError: () => void;
}

export function localTransport(
  events: TransportEvents,
  options: LocalTransportOptions,
): LocalTransport {
  let server: LocalServer | null = null;
  const life = { closed: false };
  /** Fermé pendant le chargement (lu après chaque attente). */
  const isClosed = () => life.closed;
  /** Messages envoyés avant la fin du chargement du moteur. */
  const queue: ClientMessage[] = [];
  const loading = import('./localServer.ts').then(async ({ LocalServer }) => {
    if (isClosed()) return;
    const created = new LocalServer({
      mapId: options.mapId,
      map: prepareMap(options.map),
      storage: options.storage,
      onMessage: events.message,
      onStoreError: options.onStoreError,
    });
    await created.start();
    if (isClosed()) {
      created.dispose();
      return;
    }
    server = created;
    events.connect();
    for (const message of queue.splice(0)) created.send(message);
  });

  const close = () => {
    life.closed = true;
    server?.dispose();
    server = null;
  };
  return {
    send: (message) => {
      if (server) server.send(message);
      else queue.push(message);
    },
    close,
    suspend: close,
    pause: () => {
      server?.pause();
      options.onPaused(true);
    },
    resume: () => {
      server?.resume();
      options.onPaused(false);
    },
    skip: () => {
      server?.skip();
    },
    save: () => {
      server?.saveClock();
    },
    discard: async () => {
      await loading;
      life.closed = true;
      const current = server;
      server = null;
      if (current) await current.discard();
      else clearLocalSave(options.storage);
    },
  };
}
