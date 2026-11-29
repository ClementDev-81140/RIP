import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import type { SimMap } from '@rip/shared';
import { systemClock, type Clock } from './clock.ts';
import { DEFAULT_ALLOWED_ORIGINS, parseAllowedOrigins } from './security.ts';
import { attachSockets } from './sockets.ts';
import type { RoomManager } from './rooms.ts';

export interface AppOptions {
  readonly fastify?: FastifyServerOptions;
  /** Carte de simulation : sans carte, pas de salons (seulement GET /health). */
  readonly map?: SimMap;
  readonly clock?: Clock;
  readonly allowedOrigins?: readonly string[];
  readonly timeScale?: number;
  readonly placementTimeScale?: number;
  readonly seed?: () => number;
}

export interface App {
  readonly app: FastifyInstance;
  readonly rooms: RoomManager | null;
}

export function buildApp(options: AppOptions = {}): App {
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
    log: (event, details) => {
      app.log.info({ event, ...details }, event);
    },
  });
  app.addHook('onClose', async () => {
    rooms.dispose();
    io.disconnectSockets(true);
    await new Promise<void>((resolve) => {
      io.engine.close();
      resolve();
    });
  });
  return { app, rooms };
}
