/**
 * Transport V2 : envoie les `ClientMessage` vers le serveur (Socket.io) et redistribue les
 * `ServerMessage` reçus. Le client V2 ne voit que ces messages ; la scène de damier consume les
 * vues de partie.
 */
import { CLIENT_EVENT_, SERVER_EVENT_, type ClientMessage, type ServerMessage } from '@rip/shared';
import { io } from 'socket.io-client';

export interface TransportEvents {
  readonly connect: () => void;
  readonly disconnect: () => void;
  readonly message: (message: ServerMessage) => void;
}

export interface Transport {
  send(message: ClientMessage): void;
  close(): void;
}

/** Serveur de jeu V2, même origine (le serveur de développement relaie `/socket.io`). */
export function socketTransport(events: TransportEvents): Transport {
  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', events.connect);
  socket.on('disconnect', events.disconnect);
  socket.on('connect_error', events.disconnect);
  socket.on(SERVER_EVENT_, events.message);
  return {
    send: (message) => {
      socket.emit(CLIENT_EVENT_, message);
    },
    close: () => {
      socket.disconnect();
    },
  };
}
