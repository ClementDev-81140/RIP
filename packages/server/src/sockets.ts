/**
 * Transport Socket.io : origine vérifiée à la connexion, puis pour chaque message reçu, débit,
 * taille et forme contrôlés avant de passer au `RoomManager`.
 */
import type { Server as HttpServer } from 'node:http';
import {
  CLIENT_EVENT,
  SERVER_EVENT,
  gameConfig,
  parseClientMessage,
  type ServerErrorCode,
  type ServerMessage,
} from '@rip/shared';
import { Server } from 'socket.io';
import type { Clock } from './clock.ts';
import type { MapRegistry } from './map.ts';
import { RoomManager, type RoomManagerOptions } from './rooms.ts';
import { TokenBucket, nodeSecurity, originAllowed } from './security.ts';

export interface SocketOptions {
  readonly maps: MapRegistry;
  readonly clock: Clock;
  readonly allowedOrigins: readonly string[];
  readonly timeScale?: number | undefined;
  readonly placementTimeScale?: number | undefined;
  readonly seed?: (() => number) | undefined;
  readonly log?: RoomManagerOptions['log'] | undefined;
  readonly store?: RoomManagerOptions['store'];
}

/** Taille d'un message en octets de JSON ; `Infinity` s'il ne se sérialise pas. */
function messageBytes(raw: unknown): number {
  try {
    // Socket.io ne transmet que du JSON (et des binaires) : `raw` n'est jamais `undefined`.
    return Buffer.byteLength(JSON.stringify(raw));
  } catch {
    return Infinity;
  }
}

export function attachSockets(
  httpServer: HttpServer,
  options: SocketOptions,
): { io: Server; rooms: RoomManager } {
  const io = new Server(httpServer, {
    serveClient: false,
    // Coupe au niveau du transport tout ce qui dépasse largement la limite d'un message.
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

  const rooms = new RoomManager({
    maps: options.maps,
    security: nodeSecurity,
    clock: options.clock,
    timeScale: options.timeScale,
    placementTimeScale: options.placementTimeScale,
    seed: options.seed,
    log: options.log,
    store: options.store,
    send: (connection: string, message: ServerMessage) => {
      io.sockets.sockets.get(connection)?.emit(SERVER_EVENT, message);
    },
  });

  io.on('connection', (socket) => {
    const connection = socket.id;
    const bucket = new TokenBucket(options.clock);
    let warned = false;
    rooms.connect(connection);

    const reject = (code: ServerErrorCode) => {
      socket.emit(SERVER_EVENT, { type: 'error', code } satisfies ServerMessage);
    };

    socket.onAny((event: string, ...args: unknown[]) => {
      if (!bucket.take()) {
        // Un seul avertissement par rafale, pour ne pas renvoyer autant de messages qu'on en reçoit.
        if (!warned) reject('rateLimited');
        warned = true;
        return;
      }
      warned = false;
      if (event !== CLIENT_EVENT || args.length !== 1) {
        reject('malformed');
        return;
      }
      if (messageBytes(args[0]) > gameConfig.server.maxMessageBytes) {
        reject('tooLarge');
        return;
      }
      const message = parseClientMessage(args[0]);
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
