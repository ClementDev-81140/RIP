/**
 * Transport Socket.io V2 : origine vérifiée à la connexion, puis pour chaque message reçu, débit,
 * taille et forme contrôlés avant de passer au `RoomManagerV2`.
 */
import type { Server as HttpServer } from 'node:http';
import {
  CLIENT_EVENT_V2,
  SERVER_EVENT_V2,
  gameConfig,
  parseClientMessageV2,
  type ServerErrorCodeV2,
  type ServerMessageV2,
} from '@rip/shared';
import { Server } from 'socket.io';
import type { Clock } from './clock.ts';
import type { MapRegistryV2 } from './mapV2.ts';
import { RoomManagerV2, type RoomManagerV2Options } from './roomsV2.ts';
import { TokenBucket, nodeSecurity, originAllowed } from './security.ts';

export interface SocketOptionsV2 {
  readonly maps: MapRegistryV2;
  readonly clock: Clock;
  readonly allowedOrigins: readonly string[];
  readonly timeScale?: number | undefined;
  readonly placementTimeScale?: number | undefined;
  readonly seed?: (() => number) | undefined;
  readonly log?: RoomManagerV2Options['log'] | undefined;
  readonly store?: RoomManagerV2Options['store'];
}

/** Taille d'un message en octets de JSON ; `Infinity` s'il ne se sérialise pas. */
function messageBytes(raw: unknown): number {
  try {
    return Buffer.byteLength(JSON.stringify(raw));
  } catch {
    return Infinity;
  }
}

export function attachSocketsV2(
  httpServer: HttpServer,
  options: SocketOptionsV2,
): { io: Server; rooms: RoomManagerV2 } {
  const io = new Server(httpServer, {
    serveClient: false,
    maxHttpBufferSize: 4 * gameConfig.server.maxMessageBytes,
    allowRequest: (request, callback) => {
      callback(null, originAllowed(request.headers.origin, options.allowedOrigins));
    },
    cors: {
      origin: (origin, callback) => {
        callback(null, originAllowed(origin, options.allowedOrigins));
      },
    },
  });

  const rooms = new RoomManagerV2({
    maps: options.maps,
    security: nodeSecurity,
    clock: options.clock,
    timeScale: options.timeScale,
    placementTimeScale: options.placementTimeScale,
    seed: options.seed,
    log: options.log,
    store: options.store,
    send: (connection: string, message: ServerMessageV2) => {
      io.sockets.sockets.get(connection)?.emit(SERVER_EVENT_V2, message);
    },
  });

  io.on('connection', (socket) => {
    const connection = socket.id;
    const bucket = new TokenBucket(options.clock);
    let warned = false;
    rooms.connect(connection);

    const reject = (code: ServerErrorCodeV2) => {
      socket.emit(SERVER_EVENT_V2, { type: 'error', code } satisfies ServerMessageV2);
    };

    socket.onAny((event: string, ...args: unknown[]) => {
      if (!bucket.take()) {
        if (!warned) reject('rateLimited');
        warned = true;
        return;
      }
      warned = false;
      if (event !== CLIENT_EVENT_V2 || args.length !== 1) {
        reject('malformed');
        return;
      }
      if (messageBytes(args[0]) > gameConfig.server.maxMessageBytes) {
        reject('tooLarge');
        return;
      }
      const message = parseClientMessageV2(args[0]);
      if (message === null) {
        reject('malformed');
        return;
      }
      rooms.handle(connection, message);
    });

    socket.on('disconnect', () => {
      rooms.disconnect(connection);
    });
  });

  return { io, rooms };
}
