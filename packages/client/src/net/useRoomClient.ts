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
  type MapId,
  type ServerMessage,
} from '@rip/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { socketTransport, type Transport } from './transport.ts';
import { orderErrorText } from './orderTexts.ts';
import { playSound } from '../audio/sounds.ts';
import { loadGames, rememberGame, forgetGame, type SavedGame } from './sessions.ts';
import {
  clearLocalSave,
  hasLocalSave,
  loadLocalSession,
  localSaveMap,
  saveLocalSession,
} from '../local/localStore.ts';
import { loadMap } from '../maps.ts';
import type { LocalServer } from '../local/localServer.ts';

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
  readonly local: boolean;
  readonly paused: boolean;
  readonly localSave: boolean;
  readonly savedGames: readonly SavedGame[];
  resumeGame(game: SavedGame): void;
  forgetGame(roomId: string): void;
  startOffline(message: Extract<ClientMessage, { type: 'createSolo' }>): void;
  resumeOffline(): void;
  togglePause(): void;
  finishTurn(): void;
  returnHome(): void;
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
  const previousTurn = useRef<number | null>(null);
  const previousOver = useRef(false);
  const transportRef = useRef<Transport | null>(null);
  const localRef = useRef<LocalServer | null>(null);
  const sessionRef = useRef<{ roomId: string; token: string; playerId: PlayerId } | null>(null);
  const [savedGames, setSavedGames] = useState<SavedGame[]>(() => {
    try {
      return loadGames(localStorage);
    } catch {
      return [];
    }
  });
  const [local, setLocal] = useState(false);
  const [paused, setPaused] = useState(false);
  const [localSave, setLocalSave] = useState(() => {
    try {
      return hasLocalSave(localStorage);
    } catch {
      return false;
    }
  });

  const handleMessage = useCallback((message: ServerMessage) => {
    switch (message.type) {
      case 'session':
        sessionRef.current = {
          roomId: message.roomId,
          token: message.token,
          playerId: message.playerId,
        };
        if (localRef.current) {
          try {
            saveLocalSession(localStorage, { roomId: message.roomId, token: message.token });
            setLocalSave(true);
          } catch {
            setNotice({
              id: noticeId.current++,
              text: 'Sauvegarde locale impossible.',
              tone: 'error',
            });
          }
        }
        setPlayerId(message.playerId);
        setRoomId(message.roomId);
        setToken(message.token);
        break;
      case 'room': {
        setRoom(message.room);
        const session = sessionRef.current;
        const player = message.room.players.find((p) => p.id === session?.playerId);
        if (!localRef.current && session && player) {
          try {
            setSavedGames(
              rememberGame(localStorage, {
                roomId: session.roomId,
                token: session.token,
                name: player.name,
                map: message.room.map,
                mode: message.room.mode,
                savedAt: Date.now(),
              }),
            );
          } catch {
            setNotice({
              id: noticeId.current++,
              text: 'Impossible de mémoriser cette partie.',
              tone: 'error',
            });
          }
        }

        break;
      }
      case 'game':
        if (previousTurn.current !== null && message.view.turn > previousTurn.current) {
          playSound(message.view.battles.length > 0 ? 'contact' : 'turn');
        }
        if (message.view.over && !previousOver.current) playSound('victory');
        previousTurn.current = message.view.turn;
        previousOver.current = message.view.over;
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
        if (message.result === 'accepted') playSound('validate');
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
      localRef.current?.dispose();
      localRef.current = null;
      transportRef.current?.close();
      transportRef.current = null;
    };
  }, [handleMessage]);

  const startLocal = useCallback(
    async (mapId: MapId, message: ClientMessage) => {
      try {
        transportRef.current?.close();
        transportRef.current = null;
        setStatus('connecting');
        const { LocalServer } = await import('../local/localServer.ts');
        const server = new LocalServer({
          mapId,
          map: loadMap(mapId),
          storage: localStorage,
          onMessage: handleMessage,
          onStoreError: () => {
            setNotice({
              id: noticeId.current++,
              text: 'Sauvegarde locale impossible.',
              tone: 'error',
            });
          },
        });
        await server.start();
        localRef.current = server;
        setLocal(true);
        setPaused(false);
        setStatus('online');
        server.send(message);
      } catch {
        setStatus('offline');
        setNotice({
          id: noticeId.current++,
          text: 'Impossible de démarrer le solo hors ligne.',
          tone: 'error',
        });
      }
    },
    [handleMessage],
  );
  const startOffline = useCallback(
    (message: Extract<ClientMessage, { type: 'createSolo' }>) => {
      try {
        if (
          hasLocalSave(localStorage) &&
          !window.confirm('Remplacer la partie solo hors ligne sauvegardée ?')
        )
          return;
        clearLocalSave(localStorage);
        setLocalSave(false);
        void startLocal(message.map, message);
      } catch {
        setNotice({ id: noticeId.current++, text: 'Stockage local indisponible.', tone: 'error' });
      }
    },
    [startLocal],
  );
  const resumeOffline = useCallback(() => {
    try {
      const session = loadLocalSession(localStorage);
      const mapId = localSaveMap(localStorage);
      if (session && mapId) void startLocal(mapId, { type: 'resume', ...session });
      else
        setNotice({
          id: noticeId.current++,
          text: 'Sauvegarde locale introuvable.',
          tone: 'error',
        });
    } catch {
      setNotice({ id: noticeId.current++, text: 'Stockage local indisponible.', tone: 'error' });
    }
  }, [startLocal]);
  const togglePause = useCallback(() => {
    const server = localRef.current;
    if (!server) return;
    if (server.paused) server.resume();
    else server.pause();
    setPaused(server.paused);
  }, []);
  const finishTurn = useCallback(() => {
    localRef.current?.skip();
  }, []);
  const returnHome = useCallback(() => {
    localRef.current?.dispose();
    localRef.current = null;
    transportRef.current?.close();
    transportRef.current = null;
    sessionRef.current = null;
    setLocal(false);
    setPaused(false);
    setGame(null);
    setRoom(null);
    setPlayerId(null);
    setRoomId(null);
    setToken(null);
    setPlacement(null);
    setChats([]);
    previousTurn.current = null;
    previousOver.current = false;
    setStatus('connecting');
    transportRef.current = socketTransport({
      connect: () => {
        setStatus('online');
      },
      disconnect: () => {
        setStatus('offline');
      },
      message: handleMessage,
    });
  }, [handleMessage]);

  const resumeGame = useCallback((game: SavedGame) => {
    transportRef.current?.send({ type: 'resume', roomId: game.roomId, token: game.token });
  }, []);
  const removeGame = useCallback((roomId: string) => {
    try {
      setSavedGames(forgetGame(localStorage, roomId));
    } catch {
      setNotice({
        id: noticeId.current++,
        text: 'Impossible de modifier la liste des parties.',
        tone: 'error',
      });
    }
  }, []);

  const send = useCallback((message: ClientMessage) => {
    if (localRef.current) localRef.current.send(message);
    else transportRef.current?.send(message);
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
    local,
    paused,
    localSave,
    savedGames,
    resumeGame,
    forgetGame: removeGame,
    startOffline,
    resumeOffline,
    togglePause,
    finishTurn,
    returnHome,
    send,
    setReady,
    chooseStart,
    launch,
    chat,
  };
}
