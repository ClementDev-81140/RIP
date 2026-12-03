/**
 * Connexion au jeu V2 et état reçu : session, salon, partie. Le client n'envoie que des intentions.
 * En ligne, le serveur par Socket.io (même origine) via `socketTransport`.
 */
import {
  type ChatView,
  type ClientMessage,
  type GameView,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { socketTransport, type Transport } from './transport.ts';

export interface GameState {
  readonly view: GameView;
  /** Heure du prochain tour en cours (`performance.now()`). */
  readonly nextTurnAt: number | null;
}

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'error';
}

/** Message reçu, avec son heure d'arrivée. */
export interface ChatEntry {
  readonly id: number;
  readonly chat: ChatView;
  readonly at: number;
}

const KEPT_CHATS = 30;

export interface RoomClient {
  readonly status: 'connecting' | 'online' | 'offline';
  readonly playerId: string | null;
  readonly roomId: string | null;
  readonly token: string | null;
  readonly room: RoomView | null;
  readonly game: GameState | null;
  readonly placement: {
    readonly result: 'accepted' | 'refused';
    readonly startIndex: number;
  } | null;
  readonly yourStart: number | null;
  readonly notice: Notice | null;
  readonly chats: readonly ChatEntry[];
  send(message: ClientMessage): void;
  sendOrder(order: ClientMessage): void;
  chat(chat: ChatView): void;
  setReady(ready: boolean): void;
  chooseStart(startIndex: number): void;
  launch(): void;
}

/** Construit un ordre de déplacement V2 (message client, sans `player`). */
export function moveOrder(battalion: number, destination: number): ClientMessage {
  return {
    type: 'move',
    battalion,
    destination,
    waypoints: [],
    arrivalPosture: 'hold',
    fleeThreshold: 0.4,
  };
}

/** Hook de connexion V2 : state React + transport Socket.io. */
export function useRoomClient(options: { name: string; roomId?: string }): RoomClient {
  const [status, setStatus] = useState<RoomClient['status']>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [gameView, setGameView] = useState<GameView | null>(null);
  const [nextTurnAt, setNextTurnAt] = useState<number | null>(null);
  const [placement, setPlacement] = useState<{
    readonly result: 'accepted' | 'refused';
    readonly startIndex: number;
  } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [chats, setChats] = useState<ChatEntry[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const noticeId = useRef(1);
  const chatId = useRef(1);
  const transportRef = useRef<Transport | null>(null);

  // Connexion initiale : crée un salon ou rejoint un salon existant.
  useEffect(() => {
    const transport = socketTransport({
      connect: () => {
        setStatus('online');
      },
      disconnect: () => {
        setStatus('offline');
      },
      message: (message) => {
        handleMessage(message);
      },
    });
    transportRef.current = transport;

    if (options.roomId !== undefined && options.roomId !== '') {
      transport.send({ type: 'joinRoom', roomId: options.roomId, name: options.name });
    } else {
      transport.send({
        type: 'createRoom',
        name: options.name,
        mode: 'realtime',
        map: 'vaour',
        maxPlayers: 8,
        turnSeconds: 30,
        color: 0,
      });
    }
    return () => {
      transport.close();
      transportRef.current = null;
    };
  }, []);

  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'session': {
        setPlayerId(message.playerId);
        setRoomId(message.roomId);
        setToken(message.token);
        break;
      }
      case 'room': {
        setRoom(message.room);
        setNextTurnAt(message.room.phaseEndsAt);
        break;
      }
      case 'game': {
        setGameView(message.view);
        break;
      }
      case 'placement': {
        setPlacement(message);
        break;
      }
      case 'chat': {
        setChats((prev) => {
          return [
            ...prev,
            { id: chatId.current++, chat: message.chat, at: performance.now() },
          ].slice(-KEPT_CHATS);
        });
        break;
      }
      case 'error': {
        setNotice({ id: noticeId.current++, text: message.code, tone: 'error' });
        break;
      }
      default:
        break;
    }
  }, []);

  const send = useCallback((message: ClientMessage) => {
    transportRef.current?.send(message);
  }, []);

  const sendOrder = useCallback(
    (order: ClientMessage) => {
      send(order);
    },
    [send],
  );

  const chat = useCallback(
    (chat: ChatView) => {
      // ChatView (vue reçue) → message client de réponse (say ou emoji).
      if (chat.kind === 'say') send({ type: 'say', phrase: chat.phrase, to: chat.to });
      else if (chat.kind === 'emoji') send({ type: 'emoji', emoji: chat.emoji, to: chat.to });
    },
    [send],
  );

  const setReady = useCallback(
    (ready: boolean) => {
      send({ type: 'setReady', ready });
    },
    [send],
  );
  const chooseStart = useCallback(
    (startIndex: number) => {
      send({ type: 'chooseStart', startIndex });
    },
    [send],
  );
  const launch = useCallback(() => {
    send({ type: 'launch' });
  }, [send]);

  return {
    status,
    playerId,
    roomId,
    token,
    room,
    game: gameView ? { view: gameView, nextTurnAt } : null,
    placement,
    yourStart: room?.yourStart ?? null,
    notice,
    chats,
    send,
    sendOrder,
    chat,
    setReady,
    chooseStart,
    launch,
  };
}
