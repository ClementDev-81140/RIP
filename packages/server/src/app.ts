import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { SimMap } from '@rip/shared';
import { systemClock, type Clock } from './clock.ts';
import { DEFAULT_ALLOWED_ORIGINS, parseAllowedOrigins } from './security.ts';
import { attachSockets } from './sockets.ts';
import type { RoomManager } from './rooms.ts';
import type { GameStore } from './store.ts';

export interface AppOptions {
  readonly fastify?: FastifyServerOptions;
  /** Carte de simulation : sans carte, pas de salons (seulement GET /health). */
  readonly map?: SimMap;
  readonly clock?: Clock;
  readonly allowedOrigins?: readonly string[];
  readonly timeScale?: number;
  readonly placementTimeScale?: number;
  readonly seed?: () => number;
  /** Persistance (jalon M9) : les salons gardés sont repris au démarrage. */
  readonly store?: GameStore;
}

export interface App {
  readonly app: FastifyInstance;
  readonly rooms: RoomManager | null;
}

export async function buildApp(options: AppOptions = {}): Promise<App> {
  const app = Fastify(options.fastify ?? {});

  app.get('/health', () => ({ status: 'ok' }));

  if (!options.map) return { app, rooms: null };
  const { io, rooms } = attachSockets(app.server, {
    map: options.map,
    clock: options.clock ?? systemClock(),
    allowedOrigins: options.allowedOrigins ?? parseAllowedOrigins(DEFAULT_ALLOWED_ORIGINS),
    timeScale: options.timeScale,
    placementTimeScale: options.placementTimeScale,
    seed: options.seed,
    store: options.store,
    log: (event, details) => {
      if (event === 'storeError') app.log.error({ event, ...details }, event);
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
