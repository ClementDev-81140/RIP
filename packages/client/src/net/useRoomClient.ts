/**
 * Connexion au jeu V2 et état reçu : session, salon, partie. Le client n'envoie que des intentions
 * (`ClientMessage`) ; le serveur renvoie des `ServerMessage` redistribués ici en état React.
 * En ligne, transport Socket.io (même origine) via `socketTransport`.
 */
import {
  type ChatView,
  type ClientMessage,
  type GameView,
  type OrderErrorCode,
  type PendingOrderView,
  type PlayerId,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { socketTransport, type Transport } from './transport.ts';
import { orderErrorText } from './orderTexts.ts';

export interface GameState {
  readonly view: GameView;
  /** Ordres en attente du joueur, tels que le serveur les connaît (visibles de lui seul). */
  readonly pending: readonly PendingOrderView[];
  /** Horodatage (époque Unix, ms) de la prochaine résolution de tour. */
  readonly nextTurnAt: number | null;
  /** Millisecondes restantes avant la prochaine résolution au moment de la vue. */
  readonly nextTurnInMs: number | null;
  /** Codes des ordres refusés à la résolution du dernier tour. */
  readonly rejected: readonly OrderErrorCode[];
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
  readonly playerId: PlayerId | null;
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
  setReady(ready: boolean): void;
  chooseStart(startIndex: number): void;
  launch(): void;
  chat(chat: ChatView): void;
}

/** Construit un ordre de déplacement V2 (message client, sans `player`). */
export function moveOrder(
  battalion: number,
  destination: number,
  fleeThreshold: number,
): ClientMessage {
  return {
    type: 'move',
    battalion,
    destination,
    waypoints: [],
    arrivalPosture: 'hold',
    fleeThreshold,
  };
}

/** Hook de connexion V2 : state React + transport Socket.io. N'ouvre aucun salon tout seul ; les
 * écrans (accueil, salon) déclenchent `createRoom` / `joinRoom` / `createSolo`. */
export function useRoomClient(): RoomClient {
  const [status, setStatus] = useState<RoomClient['status']>('connecting');
  const [playerId, setPlayerId] = useState<PlayerId | null>(null);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [placement, setPlacement] = useState<{
    readonly result: 'accepted' | 'refused';
    readonly startIndex: number;
  } | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [chats, setChats] = useState<ChatEntry[]>([]);
  const noticeId = useRef(1);
  const chatId = useRef(1);
  const transportRef = useRef<Transport | null>(null);

  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'session':
        setPlayerId(message.playerId);
        setRoomId(message.roomId);
        setToken(message.token);
        break;
      case 'room':
        setRoom(message.room);
        break;
      case 'game':
        setGame({
          view: message.view,
          pending: message.pending,
          nextTurnAt: message.nextTurnAt,
          nextTurnInMs: message.nextTurnInMs,
          rejected: message.rejected,
        });
        break;
      case 'placement':
        setPlacement(message);
        break;
      case 'chat':
        setChats((prev) =>
          [...prev, { id: chatId.current++, chat: message.chat, at: performance.now() }].slice(
            -KEPT_CHATS,
          ),
        );
        break;
      case 'order':
        setNotice({
          id: noticeId.current++,
          text: message.result === 'accepted' ? 'Ordre accepté.' : orderErrorText(message.code),
          tone: message.result === 'accepted' ? 'info' : 'error',
        });
        break;
      case 'error':
        setNotice({
          id: noticeId.current++,
          text: 'Le serveur a refusé la demande.',
          tone: 'error',
        });
        break;
      default:
        break;
    }
  }, []);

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
    return () => {
      transport.close();
      transportRef.current = null;
    };
  }, [handleMessage]);

  const send = useCallback((message: ClientMessage) => {
    transportRef.current?.send(message);
  }, []);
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
  const chat = useCallback(
    (c: ChatView) => {
      if (c.kind === 'say') send({ type: 'say', phrase: c.phrase, to: c.to });
      else if (c.kind === 'emoji') send({ type: 'emoji', emoji: c.emoji, to: c.to });
    },
    [send],
  );

  return {
    status,
    playerId,
    roomId,
    token,
    room,
    game,
    placement,
    yourStart: room?.yourStart ?? null,
    notice,
    chats,
    send,
    setReady,
    chooseStart,
    launch,
    chat,
  };
}
