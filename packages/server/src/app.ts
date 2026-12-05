/**
 * Application serveur V2 (GDD v2 « Modes et options », « Persistance »). Point d'entrée : build une
 * application Fastify avec le transport Socket.io V2 et le `RoomManager`. Les mécanismes conservés
 * de v1 (Fastify, sécurité, horloge, persistance) sont réutilisés ; seule la simulation et la vue
 * sont V2.
 */
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { systemClock, type Clock } from './clock.ts';
import { DEFAULT_ALLOWED_ORIGINS, parseAllowedOrigins } from './security.ts';
import { attachSockets } from './sockets.ts';
import type { MapRegistry } from './map.ts';
import type { RoomManager } from './rooms.ts';
import type { GameStore } from './store.ts';

export interface AppV2Options {
  readonly fastify?: FastifyServerOptions;
  /** Cartes de simulation V2 (damier de zones) : sans elles, pas de salons (seulement GET /health). */
  readonly maps?: MapRegistry;
  readonly clock?: Clock;
  readonly allowedOrigins?: readonly string[];
  readonly timeScale?: number;
  readonly placementTimeScale?: number;
  readonly seed?: () => number;
  /** Persistance V2 : les salons gardés sont repris au démarrage. */
  readonly store?: GameStore;
}

export interface App {
  readonly app: FastifyInstance;
  readonly rooms: RoomManager | null;
}

export async function buildApp(options: AppV2Options = {}): Promise<App> {
  const app = Fastify(options.fastify ?? {});

  app.get('/health', () => ({ status: 'ok' }));

  if (!options.maps) return { app, rooms: null };
  const { io, rooms } = attachSockets(app.server, {
    maps: options.maps,
    clock: options.clock ?? systemClock(),
    allowedOrigins: options.allowedOrigins ?? parseAllowedOrigins(DEFAULT_ALLOWED_ORIGINS),
    timeScale: options.timeScale,
    placementTimeScale: options.placementTimeScale,
    seed: options.seed,
    store: options.store,
    log: (event, details) => {
      if (event === 'storeError' || event === 'internalError')
        app.log.error({ event, ...details }, event);
      else app.log.info({ event, ...details }, event);
    },
  });
  const { store } = options;
  if (store) rooms.restore(await store.loadRooms());
  app.addHook('onClose', async () => {
    rooms.dispose();
    await rooms.flush();
    await store?.close();
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => {
      io.engine.close();
      resolve();
    });
  });
  return { app, rooms };
}
