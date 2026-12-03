/**
 * Transport V2 : envoie les `ClientMessageV2` vers le serveur (Socket.io) et redistribue les
 * `ServerMessageV2` reçus. Le client V2 ne voit que ces messages ; la scène de damier consume les
 * vues de partie.
 */
import { CLIENT_EVENT_V2, SERVER_EVENT_V2, type ClientMessageV2, type ServerMessageV2 } from '@rip/shared';
import { io } from 'socket.io-client';

export interface TransportEventsV2 {
  readonly connect: () => void;
  readonly disconnect: () => void;
  readonly message: (message: ServerMessageV2) => void;
}

export interface TransportV2 {
  send(message: ClientMessageV2): void;
  close(): void;
}

/** Serveur de jeu V2, même origine (le serveur de développement relaie `/socket.io`). */
export function socketTransportV2(events: TransportEventsV2): TransportV2 {
  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', events.connect);
  socket.on('disconnect', events.disconnect);
  socket.on('connect_error', events.disconnect);
  socket.on(SERVER_EVENT_V2, events.message);
  return {
    send: (message) => {
      socket.emit(CLIENT_EVENT_V2, message);
    },
    close: () => {
      socket.disconnect();
    },
  };
}
