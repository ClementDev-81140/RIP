/**
 * Connexion au serveur (Socket.io, même origine : le serveur de développement relaie
 * `/socket.io`) et état reçu : session, salon, partie. Le client n'envoie que des intentions.
 */
import {
  CLIENT_EVENT,
  SERVER_EVENT,
  type CellCoord,
  type ChatView,
  type ClientMessage,
  type GameView,
  type OrderErrorCode,
  type PendingOrderView,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import {
  forgetGame,
  loadGames,
  loadSession,
  rememberGame,
  saveSession,
  setRoomInUrl,
  type SavedGame,
} from './session.ts';
import { orderErrorText, serverErrorText } from './texts.ts';

export interface GameState {
  readonly view: GameView;
  /** Échéance du tour en cours (`performance.now()`), `null` en fin de partie. */
  readonly nextTurnAt: number | null;
  /** Heure du prochain tour et heure du jeu à la réception (horloge du serveur, jalon M9). */
  readonly clock: { readonly nextTurnAt: number | null; readonly now: number };
  readonly pending: readonly PendingOrderView[];
  readonly rejected: readonly OrderErrorCode[];
}

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'error';
}

/** Message reçu (phrase, emoji, ping), avec son heure d'arrivée (`performance.now()`). */
export interface ChatEntry {
  readonly id: number;
  readonly chat: ChatView;
  readonly at: number;
}

/** Messages gardés en mémoire (les plus récents). */
const KEPT_CHATS = 30;

export interface RoomClient {
  readonly status: 'connecting' | 'online' | 'offline';
  readonly playerId: string | null;
  readonly room: RoomView | null;
  /** Échéance de la phase du salon (`performance.now()`). */
  readonly phaseEndsAt: number | null;
  readonly game: GameState | null;
  readonly placement: { readonly result: 'accepted' | 'refused'; readonly at: number } | null;
  readonly yourHq: CellCoord | null;
  readonly notice: Notice | null;
  /** Messages reçus pendant la partie, du plus ancien au plus récent (jalon M8). */
  readonly chats: readonly ChatEntry[];
  /** Ce salon est ouvert dans un autre onglet. */
  readonly replaced: boolean;
  readonly send: (message: ClientMessage) => void;
  /** Reprend sa place (après `replaced`). */
  readonly resume: () => void;
  /** Parties gardées dans ce navigateur (« Mes parties », jalon M9). */
  readonly games: readonly SavedGame[];
  /** Reprend une partie gardée. */
  readonly resumeGame: (game: SavedGame) => void;
}

let noticeId = 0;
let chatId = 0;

export function useRoomClient(): RoomClient {
  const socketRef = useRef<Socket | null>(null);
  const [status, setStatus] = useState<RoomClient['status']>('connecting');
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [room, setRoom] = useState<RoomView | null>(null);
  const [phaseEndsAt, setPhaseEndsAt] = useState<number | null>(null);
  const [game, setGame] = useState<GameState | null>(null);
  const [placement, setPlacement] = useState<RoomClient['placement']>(null);
  const [yourHq, setYourHq] = useState<CellCoord | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [replaced, setReplaced] = useState(false);
  const [chats, setChats] = useState<readonly ChatEntry[]>([]);
  const [games, setGames] = useState<readonly SavedGame[]>(loadGames);

  const say = useCallback((text: string, tone: Notice['tone'] = 'error') => {
    setNotice({ id: ++noticeId, text, tone });
  }, []);

  const resume = useCallback(() => {
    const session = loadSession();
    if (session) {
      setReplaced(false);
      socketRef.current?.emit(CLIENT_EVENT, { type: 'resume', ...session });
    }
  }, []);

  const resumeGame = useCallback((game: SavedGame) => {
    saveSession({ roomId: game.roomId, token: game.token });
    socketRef.current?.emit(CLIENT_EVENT, {
      type: 'resume',
      roomId: game.roomId,
      token: game.token,
    });
  }, []);

  useEffect(() => {
    const socket = io({ transports: ['websocket', 'polling'] });
    socketRef.current = socket;
    /** Oublie la partie de l'onglet ; `drop` : aussi dans « Mes parties ». */
    const forget = (drop: boolean) => {
      const session = loadSession();
      if (drop && session) forgetGame(session.roomId);
      setGames(loadGames());
      saveSession(null);
      setRoomInUrl(null);
      setPlayerId(null);
      setRoom(null);
      setGame(null);
      setYourHq(null);
      setPlacement(null);
      setChats([]);
    };
    socket.on('connect', () => {
      setStatus('online');
      // Rechargement de la page ou coupure réseau : on reprend sa place.
      const session = loadSession();
      if (session) socket.emit(CLIENT_EVENT, { type: 'resume', ...session });
    });
    socket.on('disconnect', () => {
      setStatus('offline');
    });
    socket.on('connect_error', () => {
      setStatus('offline');
    });
    socket.on(SERVER_EVENT, (message: ServerMessage) => {
      const now = performance.now();
      switch (message.type) {
        case 'session':
          saveSession({ roomId: message.roomId, token: message.token });
          setRoomInUrl(message.roomId);
          setPlayerId(message.playerId);
          setReplaced(false);
          break;
        case 'room': {
          setRoom(message.room);
          const session = loadSession();
          const me = message.room.players.find((p) => p.id === message.room.you);
          if (session?.roomId === message.room.id && me) {
            rememberGame({
              ...session,
              name: me.name,
              mode: message.room.mode,
              solo: message.room.players.some((p) => p.bot !== null),
              savedAt: Date.now(),
            });
            setGames(loadGames());
          }
          setYourHq(message.room.yourHq);
          setPhaseEndsAt(
            message.room.phaseEndsInMs === null ? null : now + message.room.phaseEndsInMs,
          );
          if (message.room.phase === 'lobby' || message.room.phase === 'placement') {
            setGame(null);
          }
          break;
        }
        case 'placement':
          setYourHq(message.hq);
          setPlacement({ result: message.result, at: now });
          break;
        case 'game':
          setGame({
            view: message.view,
            nextTurnAt: message.nextTurnInMs === null ? null : now + message.nextTurnInMs,
            clock: { nextTurnAt: message.nextTurnAt, now: message.now },
            pending: message.pending,
            rejected: message.rejected,
          });
          for (const code of message.rejected) say(orderErrorText[code]);
          break;
        case 'order':
          if (message.result === 'rejected') say(orderErrorText[message.code]);
          break;
        case 'chat': {
          const entry: ChatEntry = { id: ++chatId, chat: message.chat, at: now };
          setChats((list) => [...list.slice(-(KEPT_CHATS - 1)), entry]);
          break;
        }
        case 'left':
          forget(true);
          break;
        case 'error':
          if (message.code === 'replaced') {
            setReplaced(true);
          } else if (message.code === 'badSession' || message.code === 'roomNotFound') {
            forget(true);
            say(serverErrorText[message.code]);
          } else {
            say(serverErrorText[message.code]);
          }
          break;
      }
    });
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [say]);

  const send = useCallback((message: ClientMessage) => {
    socketRef.current?.emit(CLIENT_EVENT, message);
  }, []);

  return {
    status,
    playerId,
    room,
    phaseEndsAt,
    game,
    placement,
    yourHq,
    notice,
    chats,
    replaced,
    send,
    resume,
    games,
    resumeGame,
  };
}

/** Secondes restantes avant `deadline`, rafraîchies quatre fois par seconde. */
export function useSecondsLeft(deadline: number | null): number | null {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (deadline === null) return;
    // Nouvelle échéance : repartir de l'heure présente, pas de celle du dernier rafraîchissement.
    setNow(performance.now());
    const timer = setInterval(() => {
      setNow(performance.now());
    }, 250);
    return () => {
      clearInterval(timer);
    };
  }, [deadline]);
  return deadline === null ? null : Math.max(0, Math.ceil((deadline - now) / 1000));
}
