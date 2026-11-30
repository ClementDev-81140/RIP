/**
 * Transport des messages entre le client et le jeu : Socket.io vers le serveur, ou le moteur du
 * solo hors ligne dans la page (`local/localTransport.ts`). Le reste du client ne voit que des
 * `ClientMessage` qui partent et des `ServerMessage` qui arrivent.
 */
import { CLIENT_EVENT, SERVER_EVENT, type ClientMessage, type ServerMessage } from '@rip/shared';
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

/** Serveur de jeu, même origine (le serveur de développement relaie `/socket.io`). */
export function socketTransport(events: TransportEvents): Transport {
  const socket = io({ transports: ['websocket', 'polling'] });
  socket.on('connect', events.connect);
  socket.on('disconnect', events.disconnect);
  socket.on('connect_error', events.disconnect);
  socket.on(SERVER_EVENT, events.message);
  return {
    send: (message) => {
      socket.emit(CLIENT_EVENT, message);
    },
    close: () => {
      socket.disconnect();
    },
  };
}
