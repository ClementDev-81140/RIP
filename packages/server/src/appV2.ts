/**
 * Application serveur V2 (GDD v2 « Modes et options », « Persistance »). Point d'entrée : build une
 * application Fastify avec le transport Socket.io V2 et le `RoomManagerV2`. Les mécanismes conservés
 * de v1 (Fastify, sécurité, horloge, persistance) sont réutilisés ; seule la simulation et la vue
 * sont V2.
 */
import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import { systemClock, type Clock } from './clock.ts';
import { DEFAULT_ALLOWED_ORIGINS, parseAllowedOrigins } from './security.ts';
import { attachSocketsV2 } from './socketsV2.ts';
import type { MapRegistryV2 } from './mapV2.ts';
import type { RoomManagerV2 } from './roomsV2.ts';
import type { GameStoreV2 } from './storeV2.ts';

export interface AppV2Options {
  readonly fastify?: FastifyServerOptions;
  /** Cartes de simulation V2 (damier de zones) : sans elles, pas de salons (seulement GET /health). */
  readonly maps?: MapRegistryV2;
  readonly clock?: Clock;
  readonly allowedOrigins?: readonly string[];
  readonly timeScale?: number;
  readonly placementTimeScale?: number;
  readonly seed?: () => number;
  /** Persistance V2 : les salons gardés sont repris au démarrage. */
  readonly store?: GameStoreV2;
}

export interface AppV2 {
  readonly app: FastifyInstance;
  readonly rooms: RoomManagerV2 | null;
}

export async function buildAppV2(options: AppV2Options = {}): Promise<AppV2> {
  const app = Fastify(options.fastify ?? {});

  app.get('/health', () => ({ status: 'ok' }));

  if (!options.maps) return { app, rooms: null };
  const { io, rooms } = attachSocketsV2(app.server, {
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
