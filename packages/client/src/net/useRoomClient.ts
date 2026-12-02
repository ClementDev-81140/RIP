/**
 * Connexion au jeu et état reçu : session, salon, partie. Le client n'envoie que des intentions.
 * En ligne, le serveur par Socket.io (même origine : le serveur de développement relaie
 * `/socket.io`) ; en solo hors ligne, le moteur exécuté dans la page (`local/`).
 */
import {
  type CellCoord,
  type ChatView,
  type ClientMessage,
  type GameMap,
  type GameView,
  type MapId,
  type OrderErrorCode,
  type PendingOrderView,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localTransport, type LocalTransport } from '../local/localTransport.ts';
import { loadLocalSession, saveLocalSession } from '../local/localStore.ts';
import { socketTransport, type Transport } from './transport.ts';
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
  /** Commandes du solo hors ligne, `null` en ligne. */
  readonly local: LocalControls | null;
}

export interface LocalControls {
  readonly paused: boolean;
  readonly pause: () => void;
  readonly resume: () => void;
  /** « Finir le tour » : le tour se résout tout de suite. */
  readonly skip: () => void;
  /** Retour à l'accueil, partie gardée pour plus tard. */
  readonly suspend: () => void;
}

/** Jeu en ligne, ou solo hors ligne dans la page. */
export type ClientMode =
  | { readonly kind: 'online' }
  | {
      readonly kind: 'local';
      readonly map: GameMap;
      /** Identifiant de la carte (`MapId`), index du registre du serveur local. */
      readonly mapId: MapId;
      /** Premier message d'une nouvelle partie (`createSolo`) ; `null` pour reprendre. */
      readonly first: ClientMessage | null;
      /** Fin du solo hors ligne (quitté, fini, sauvegarde illisible) : retour en ligne. */
      readonly onExit: () => void;
    };

/** Où garder la session : l'onglet en ligne, l'appareil en solo hors ligne. */
interface SessionKeeper {
  load(): { roomId: string; token: string } | null;
  save(session: { roomId: string; token: string } | null): void;
  /** Lien du salon dans l'adresse et « Mes parties » (en ligne seulement). */
  readonly shared: boolean;
}

const onlineSessions: SessionKeeper = { load: loadSession, save: saveSession, shared: true };
const localSessions: SessionKeeper = {
  load: () => loadLocalSession(localStorage),
  save: (session) => {
    saveLocalSession(localStorage, session);
  },
  shared: false,
};

let noticeId = 0;
let chatId = 0;

export function useRoomClient(mode: ClientMode = { kind: 'online' }): RoomClient {
  const transportRef = useRef<Transport | null>(null);
  const localRef = useRef<LocalTransport | null>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const sessions = mode.kind === 'local' ? localSessions : onlineSessions;
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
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
    const session = sessions.load();
    if (session) {
      setReplaced(false);
      transportRef.current?.send({ type: 'resume', ...session });
    }
  }, [sessions]);

  const resumeGame = useCallback((game: SavedGame) => {
    saveSession({ roomId: game.roomId, token: game.token });
    transportRef.current?.send({ type: 'resume', roomId: game.roomId, token: game.token });
  }, []);

  useEffect(() => {
    const current = modeRef.current;
    const local = current.kind === 'local';
    /** Fin du solo hors ligne : sauvegarde effacée, retour au jeu en ligne. */
    const exitLocal = () => {
      const transport = localRef.current;
      localRef.current = null;
      void (transport?.discard() ?? Promise.resolve()).then(() => {
        if (modeRef.current.kind === 'local') modeRef.current.onExit();
      });
    };
    /** Oublie la partie de l'onglet ; `drop` : aussi dans « Mes parties ». */
    const forget = (drop: boolean) => {
      const session = sessions.load();
      if (sessions.shared && drop && session) forgetGame(session.roomId);
      setGames(loadGames());
      sessions.save(null);
      if (sessions.shared) setRoomInUrl(null);
      setPlayerId(null);
      setRoom(null);
      setGame(null);
      setYourHq(null);
      setPlacement(null);
      setChats([]);
      if (local) exitLocal();
    };
    const onMessage = (message: ServerMessage) => {
      const now = performance.now();
      switch (message.type) {
        case 'session':
          sessions.save({ roomId: message.roomId, token: message.token });
          if (sessions.shared) setRoomInUrl(message.roomId);
          setPlayerId(message.playerId);
          setReplaced(false);
          break;
        case 'room': {
          setRoom(message.room);
          const session = sessions.load();
          const me = message.room.players.find((p) => p.id === message.room.you);
          if (sessions.shared && session?.roomId === message.room.id && me) {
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
    };
    const events = {
      connect: () => {
        setStatus('online');
        // Rechargement de la page ou coupure réseau : on reprend sa place.
        const session = sessions.load();
        if (session) transport.send({ type: 'resume', ...session });
        else if (current.kind === 'local' && current.first) transport.send(current.first);
        else if (local) exitLocal();
      },
      disconnect: () => {
        setStatus('offline');
      },
      message: onMessage,
    };
    let transport: Transport;
    if (current.kind === 'local') {
      const created = localTransport(events, {
        map: current.map,
        mapId: current.mapId,
        storage: localStorage,
        onPaused: setPaused,
        onStoreError: () => {
          say('Sauvegarde impossible : le stockage du navigateur est plein ou refusé.');
        },
      });
      localRef.current = created;
      transport = created;
    } else {
      transport = socketTransport(events);
    }
    transportRef.current = transport;
    // Solo hors ligne : la partie s'arrête quand l'onglet est caché, et l'heure est gardée.
    let autoPaused = false;
    const onVisibility = () => {
      const controls = localRef.current;
      if (!controls) return;
      if (document.hidden && !pausedRef.current) {
        autoPaused = true;
        controls.pause();
      } else if (!document.hidden && autoPaused) {
        autoPaused = false;
        controls.resume();
      }
    };
    const onPageHide = () => {
      localRef.current?.save();
    };
    if (local) {
      document.addEventListener('visibilitychange', onVisibility);
      window.addEventListener('pagehide', onPageHide);
    }
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      transport.close();
      transportRef.current = null;
      localRef.current = null;
    };
  }, [say, sessions]);

  const send = useCallback((message: ClientMessage) => {
    transportRef.current?.send(message);
  }, []);

  const local = useMemo<LocalControls | null>(
    () =>
      mode.kind === 'local'
        ? {
            paused,
            pause: () => localRef.current?.pause(),
            resume: () => localRef.current?.resume(),
            skip: () => localRef.current?.skip(),
            suspend: () => {
              localRef.current?.suspend();
              localRef.current = null;
              mode.onExit();
            },
          }
        : null,
    [mode, paused],
  );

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
    local,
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
