/**
 * Connexion au jeu V2 et état reçu : session, salon, partie. Le client n'envoie que des intentions.
 * En ligne, le serveur par Socket.io (même origine) via `socketTransportV2`.
 */
import {
  type ChatViewV2,
  type ClientMessageV2,
  type GameViewV2,
  type RoomViewV2,
  type ServerMessageV2,
} from '@rip/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { socketTransportV2, type TransportV2 } from './transportV2.ts';

export interface GameStateV2 {
  readonly view: GameViewV2;
  /** Heure du prochain tour en cours (`performance.now()`). */
  readonly nextTurnAt: number | null;
}

export interface NoticeV2 {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'error';
}

/** Message reçu, avec son heure d'arrivée. */
export interface ChatEntryV2 {
  readonly id: number;
  readonly chat: ChatViewV2;
  readonly at: number;
}

const KEPT_CHATS = 30;

export interface RoomClientV2 {
  readonly status: 'connecting' | 'online' | 'offline';
  readonly playerId: string | null;
  readonly roomId: string | null;
  readonly token: string | null;
  readonly room: RoomViewV2 | null;
  readonly game: GameStateV2 | null;
  readonly placement: { readonly result: 'accepted' | 'refused'; readonly startIndex: number } | null;
  readonly yourStart: number | null;
  readonly notice: NoticeV2 | null;
  readonly chats: readonly ChatEntryV2[];
  send(message: ClientMessageV2): void;
  sendOrder(order: ClientMessageV2): void;
  chat(chat: ChatViewV2): void;
  setReady(ready: boolean): void;
  chooseStart(startIndex: number): void;
  launch(): void;
}

/** Construit un ordre de déplacement V2 (message client, sans `player`). */
export function moveOrder(battalion: number, destination: number): ClientMessageV2 {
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
export function useRoomClientV2(options: { name: string; roomId?: string }): RoomClientV2 {
  const [status, setStatus] = useState<RoomClientV2['status']>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomViewV2 | null>(null);
  const [gameView, setGameView] = useState<GameViewV2 | null>(null);
  const [nextTurnAt, setNextTurnAt] = useState<number | null>(null);
  const [placement, setPlacement] = useState<{ readonly result: 'accepted' | 'refused'; readonly startIndex: number } | null>(null);
  const [notice, setNotice] = useState<NoticeV2 | null>(null);
  const [chats, setChats] = useState<ChatEntryV2[]>([]);
  const [roomId, setRoomId] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const noticeId = useRef(1);
  const chatId = useRef(1);
  const transportRef = useRef<TransportV2 | null>(null);

  // Connexion initiale : crée un salon ou rejoint un salon existant.
  useEffect(() => {
    const transport = socketTransportV2({
      connect: () => { setStatus('online'); },
      disconnect: () => { setStatus('offline'); },
      message: (message) => { handleMessage(message); },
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

  const handleMessage = useCallback((message: ServerMessageV2) => {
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
          return [...prev, { id: chatId.current++, chat: message.chat, at: performance.now() }].slice(-KEPT_CHATS);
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

  const send = useCallback((message: ClientMessageV2) => {
    transportRef.current?.send(message);
  }, []);

  const sendOrder = useCallback((order: ClientMessageV2) => {
    send(order);
  }, [send]);

  const chat = useCallback((chat: ChatViewV2) => {
    // ChatViewV2 (vue reçue) → message client de réponse (say ou emoji).
    if (chat.kind === 'say') send({ type: 'say', phrase: chat.phrase, to: chat.to });
    else if (chat.kind === 'emoji') send({ type: 'emoji', emoji: chat.emoji, to: chat.to });
  }, [send]);

  const setReady = useCallback((ready: boolean) => { send({ type: 'setReady', ready }); }, [send]);
  const chooseStart = useCallback((startIndex: number) => { send({ type: 'chooseStart', startIndex }); }, [send]);
  const launch = useCallback(() => { send({ type: 'launch' }); }, [send]);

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
