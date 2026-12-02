/**
 * Salons et parties en mémoire (jalon M4). Indépendant de Socket.io : chaque connexion a un
 * identifiant, les messages arrivent déjà validés (`parseClientMessage`) et repartent par `send`.
 *
 * Cycle d'un salon : `lobby` (attente) → `placement` (QG secrets) → `playing` (un tour toutes
 * les 30 s, ou en asynchrone un tour par heure de 8 h à 22 h) → `ended` (classement). Toutes les
 * règles de jeu viennent de `@rip/shared`.
 *
 * Options de partie (jalon M10-bis) : chaque salon a sa carte, son nombre de joueurs au plus et
 * sa durée de tour, choisis par le créateur et figés au lancement ; chaque joueur a sa couleur,
 * unique dans le salon (premier arrivé, premier servi).
 *
 * Persistance (jalon M9) : chaque changement est écrit dans le `GameStore` en tâche de fond, dans
 * l'ordre, sans bloquer le jeu ; `restore` reprend les salons au démarrage, tours manqués compris.
 *
 * Sans dépendance à Node (relecture de M10) : le hasard et les empreintes de jeton arrivent par
 * `security`. Le solo hors ligne exécute ce même module dans le navigateur.
 */
import {
  advanceTurn,
  applyOrder,
  autoPlaceHqs,
  canPlaceHq,
  cellCoord,
  cellIndex,
  createGame,
  gameConfig,
  isGameOver,
  mapCapacity,
  setInactive,
  viewFor,
  type BotProfile,
  type ChatView,
  type BattalionTrack,
  type CombatReport,
  type StructureEvent,
  type CellCoord,
  type ClientMessage,
  type GameMode,
  type GameState,
  type MapId,
  type Order,
  type OrderErrorCode,
  type PendingOrderView,
  type PlayerId,
  type RoomOptions,
  type RoomPhase,
  type RoomView,
  type ServerErrorCode,
  type ServerMessage,
  type SimMap,
} from '@rip/shared';
import { decide, type BotOrder, type BotRole } from './bots/brain.ts';
import type { Clock, TimerHandle } from './clock.ts';
import type { MapRegistry } from './map.ts';
import { nextResolution, resolutionsBetween } from './schedule.ts';
import type { GameStore, StoredRoom } from './store.ts';

interface Player {
  readonly id: PlayerId;
  readonly name: string;
  /** Couleur (0 à 7, ordre du GDD), unique dans le salon (DÉFAUT Q93). */
  color: number;
  /** Empreinte du jeton de session ; `null` après un départ volontaire. */
  tokenDigest: string | null;
  connection: string | null;
  ready: boolean;
  /** QG proposé pendant le placement (index de cellule). */
  hq: number | null;
  left: boolean;
  /** Heure (ms) du dernier ping et de la dernière phrase ou emoji (limites de fréquence). */
  lastPingAt: number;
  lastMessageAt: number;
  /** Dernière déconnexion (ms depuis l'époque) ; `null` tant qu'il est resté connecté. */
  lastSeenAt: number | null;
  /** Bot de jeu (sans connexion ni jeton), `null` pour un humain. */
  readonly bot: BotProfile | null;
}

interface Room {
  readonly id: string;
  readonly seed: number;
  readonly mode: GameMode;
  /** Carte, joueurs au plus, durée du tour (jalon M10-bis) : changeables jusqu'au lancement. */
  map: MapId;
  maxPlayers: number;
  turnSeconds: number;
  creator: PlayerId;
  phase: RoomPhase;
  players: Player[];
  nextPlayerNumber: number;
  /** Minuterie de la phase en cours (fin du placement ou prochain tour). */
  timer: TimerHandle | null;
  phaseEndsAt: number | null;
  /** Suppression programmée d'un salon où plus personne n'est connecté. */
  expiry: TimerHandle | null;
  state: GameState | null;
  /** Trajet des bataillons pendant le dernier tour résolu (vision au fil du tour). */
  tracks: readonly BattalionTrack[] | null;
  /** Combats du dernier tour résolu (filtrés pour chacun par `viewFor`). */
  combats: readonly CombatReport[] | null;
  /** Évènements des structures du dernier tour résolu (filtrés par `viewFor`). */
  structureEvents: readonly StructureEvent[] | null;
  /** Ordres acceptés pour le prochain tour, par joueur, dans l'ordre d'arrivée. */
  pending: Map<PlayerId, Order[]>;
  /** Codes des ordres refusés à la dernière résolution, par joueur. */
  rejected: Map<PlayerId, OrderErrorCode[]>;
  /** Pings posés depuis la dernière résolution (asynchrone : 3 par tour). */
  pings: Map<PlayerId, number>;
  /** Fin de la partie (ms depuis l'époque), pour la purge. */
  endedAt: number | null;
}

/** Fin de la phase en cours (lu après une résolution, qui l'a reprogrammée). */
const dueOf = (room: Room): number => room.phaseEndsAt ?? Infinity;

interface Binding {
  readonly room: Room;
  readonly player: Player;
}

export type RoomEvent =
  | 'roomCreated'
  | 'soloCreated'
  | 'placementStarted'
  | 'gameStarted'
  | 'gameEnded'
  | 'roomClosed'
  | 'hqUnplaced'
  | 'roomRestored'
  | 'turnsCaughtUp'
  | 'roomSkipped'
  | 'storeError'
  | 'internalError';

/**
 * Hasard et empreintes des jetons, fournis par l'hôte : `node:crypto` sur le serveur
 * (`nodeSecurity`), le navigateur pour le solo hors ligne.
 */
export interface RoomSecurity {
  /** Identifiant aléatoire en base64url sans remplissage (lien de salon, jeton). */
  readonly randomId: (bytes: number) => string;
  /** Graine de partie. */
  readonly randomSeed: () => number;
  /** Empreinte d'un jeton, seule forme gardée (en mémoire comme en base). */
  readonly tokenDigest: (token: string) => string;
  /** Le jeton reçu correspond-il à l'empreinte ? (`false` pour `null`). */
  readonly tokenMatches: (token: string, digest: string | null) => boolean;
  /** Étiquette courte d'un salon pour les journaux, qui ne révèle pas son lien. */
  readonly roomLabel: (roomId: string) => string;
}

export interface RoomManagerOptions {
  /** Cartes de simulation par identifiant (jalon M10-bis). */
  readonly maps: MapRegistry;
  readonly security: RoomSecurity;
  readonly clock: Clock;
  readonly send: (connection: string, message: ServerMessage) => void;
  /** Divise la durée des tours (développement et tests de bout en bout). */
  readonly timeScale?: number | undefined;
  /** Divise la durée du placement (par défaut comme `timeScale`). */
  readonly placementTimeScale?: number | undefined;
  /** Graine des parties (par défaut `security.randomSeed`). */
  readonly seed?: (() => number) | undefined;
  /** Journal d'évènements : jamais de jeton, et le salon par une étiquette courte. */
  readonly log?: ((event: RoomEvent, details: Record<string, string | number>) => void) | undefined;
  /** Persistance (jalon M9) ; sans elle, tout reste en mémoire. */
  readonly store?: GameStore | undefined;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Map<string, Binding | null>();
  private readonly options: RoomManagerOptions;
  private readonly timeScale: number;
  private readonly placementTimeScale: number;
  /** File d'écriture par salon : les écritures d'un salon partent dans l'ordre. */
  private writes: Promise<void> = Promise.resolve();

  constructor(options: RoomManagerOptions) {
    this.options = options;
    this.timeScale = options.timeScale ?? 1;
    this.placementTimeScale = options.placementTimeScale ?? this.timeScale;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  /** Durée d'un tour en temps réel : celle choisie pour le salon (DÉFAUT Q91). */
  private turnMs(room: Room): number {
    return (room.turnSeconds * 1000) / this.timeScale;
  }

  /** Carte du salon. */
  private mapOf(room: Room): SimMap {
    return this.options.maps[room.map];
  }

  private placementMs(room: Room): number {
    if (room.mode === 'async') return gameConfig.clock.async.placementMinutes * 60_000;
    return (gameConfig.server.placementSeconds * 1000) / this.placementTimeScale;
  }

  connect(connection: string): void {
    this.connections.set(connection, null);
  }

  disconnect(connection: string): void {
    const binding = this.connections.get(connection);
    this.connections.delete(connection);
    if (binding) {
      binding.player.connection = null;
      binding.player.lastSeenAt = this.options.clock.now();
      this.broadcastRoom(binding.room);
      this.refreshExpiry(binding.room);
      this.persist(binding.room);
    }
  }

  /**
   * Renvoie à une connexion l'état de son salon et de sa partie, échéances recalculées (solo hors
   * ligne : après une pause, l'horloge a été arrêtée).
   */
  resend(connection: string): void {
    const binding = this.connections.get(connection);
    if (!binding) return;
    const { room, player } = binding;
    this.send(connection, { type: 'room', room: this.roomView(room, player) });
    this.sendGame(room, player);
  }

  /** Attend la fin des écritures en cours (tests, arrêt du serveur). */
  flush(): Promise<void> {
    return this.writes;
  }

  /**
   * Arrête toutes les minuteries (fermeture du serveur). Les salons restent dans la base : le
   * prochain démarrage les reprend.
   */
  dispose(): void {
    for (const room of this.rooms.values()) {
      this.cancelTimer(room);
      if (room.expiry) this.options.clock.clearTimeout(room.expiry);
      room.expiry = null;
    }
    this.rooms.clear();
    this.connections.clear();
  }

  /**
   * Message d'un client. Une exception (un bug) ne doit pas arrêter le serveur ni les autres
   * parties : elle est journalisée, sans le contenu du message, et le client reçoit `internal`.
   */
  handle(connection: string, message: ClientMessage): void {
    try {
      this.dispatch(connection, message);
    } catch (error) {
      const room = this.connections.get(connection)?.room;
      this.options.log?.('internalError', {
        room: room ? this.options.security.roomLabel(room.id) : '-',
        message: message.type,
        error: error instanceof Error ? error.message : String(error),
      });
      this.error(connection, 'internal');
    }
  }

  private dispatch(connection: string, message: ClientMessage): void {
    if (!this.connections.has(connection)) return;
    const binding = this.connections.get(connection) ?? null;
    switch (message.type) {
      case 'createRoom':
        if (binding) {
          this.error(connection, 'alreadyInRoom');
          return;
        }
        this.createRoom(connection, message.name, message.mode, message, message.color);
        return;
      case 'createSolo':
        if (binding) {
          this.error(connection, 'alreadyInRoom');
          return;
        }
        this.createSolo(connection, message);
        return;
      case 'joinRoom':
        if (binding) {
          this.error(connection, 'alreadyInRoom');
          return;
        }
        this.joinRoom(connection, message.roomId, message.name);
        return;
      case 'resume':
        if (binding) {
          this.error(connection, 'alreadyInRoom');
          return;
        }
        this.resume(connection, message.roomId, message.token);
        return;
      default:
        break;
    }
    if (!binding) {
      this.error(connection, 'notInRoom');
      return;
    }
    switch (message.type) {
      case 'leaveRoom':
        this.leave(connection, binding);
        return;
      case 'launch':
        this.launch(connection, binding);
        return;
      case 'setRoomOptions':
        this.setRoomOptions(connection, binding, message);
        return;
      case 'setColor':
        this.setColor(connection, binding, message.color);
        return;
      case 'placeHq':
        this.placeHq(connection, binding, message.cell);
        return;
      case 'setReady':
        this.setReady(connection, binding, message.ready);
        return;
      case 'expand':
      case 'recruit':
      case 'move':
      case 'split':
      case 'merge':
      case 'setPosture':
      case 'setWithdraw':
      case 'build':
      case 'buildLight':
      case 'demolish':
      case 'cancel':
      case 'proposePact':
      case 'answerPact':
      case 'breakPact':
      case 'trade':
        this.order(connection, binding, message);
        return;
      case 'say':
      case 'emoji':
      case 'ping':
        this.chat(connection, binding, message);
        return;
    }
  }

  // -------------------------------------------------------------------------------------------
  // Salon
  // -------------------------------------------------------------------------------------------

  private createRoom(
    connection: string,
    name: string,
    mode: GameMode,
    options: RoomOptions,
    color: number,
  ): Room | null {
    if (this.rooms.size >= gameConfig.server.maxRooms) {
      this.error(connection, 'serverFull');
      return null;
    }
    let id = this.options.security.randomId(gameConfig.server.roomIdBytes);
    while (this.rooms.has(id)) id = this.options.security.randomId(gameConfig.server.roomIdBytes);
    const room: Room = {
      id,
      seed: this.options.seed ? this.options.seed() : this.options.security.randomSeed(),
      mode,
      map: options.map,
      maxPlayers: options.maxPlayers,
      turnSeconds: options.turnSeconds,
      creator: 'p1' as PlayerId,
      phase: 'lobby',
      players: [],
      nextPlayerNumber: 1,
      timer: null,
      phaseEndsAt: null,
      expiry: null,
      state: null,
      tracks: null,
      combats: null,
      structureEvents: null,
      pending: new Map(),
      rejected: new Map(),
      pings: new Map(),
      endedAt: null,
    };
    this.rooms.set(id, room);
    this.addPlayer(connection, room, name, color);
    this.options.log?.('roomCreated', {
      room: this.options.security.roomLabel(id),
      map: room.map,
    });
    return room;
  }

  /**
   * Partie solo (jalon M9) : le joueur et ses bots, placement lancé tout de suite. Les bots sont
   * prêts d'office ; leur QG est tiré au hasard à la fin du placement (`autoPlaceHqs`).
   */
  private createSolo(
    connection: string,
    { name, mode, bots, map, turnSeconds, color }: Extract<ClientMessage, { type: 'createSolo' }>,
  ): void {
    const maxPlayers = bots.length + 1;
    if (maxPlayers > mapCapacity(map)) {
      this.error(connection, 'invalidOptions');
      return;
    }
    const room = this.createRoom(connection, name, mode, { map, maxPlayers, turnSeconds }, color);
    if (!room) return;
    const { names } = gameConfig.bots;
    for (const [i, profile] of bots.entries()) {
      room.players.push({
        id: `p${String(room.nextPlayerNumber++)}` as PlayerId,
        name: names[i] ?? `Bot ${String(i + 1)}`,
        // Les bots prennent les couleurs libres, dans l'ordre du GDD (DÉFAUT Q93).
        color: this.freeColor(room),
        tokenDigest: null,
        connection: null,
        ready: true,
        hq: null,
        left: false,
        lastPingAt: -Infinity,
        lastMessageAt: -Infinity,
        lastSeenAt: null,
        bot: profile,
      });
    }
    this.options.log?.('soloCreated', {
      room: this.options.security.roomLabel(room.id),
      bots: bots.length,
    });
    this.startPlacement(room);
  }

  private joinRoom(connection: string, roomId: string, name: string): void {
    const room = this.rooms.get(roomId);
    if (!room) {
      this.error(connection, 'roomNotFound');
      return;
    }
    if (room.phase !== 'lobby') {
      this.error(connection, 'roomStarted');
      return;
    }
    if (room.players.length >= room.maxPlayers) {
      this.error(connection, 'roomFull');
      return;
    }
    // Celui qui rejoint reçoit la première couleur libre ; il en change dans la salle d'attente.
    this.addPlayer(connection, room, name, this.freeColor(room));
  }

  /** Première couleur libre du salon, dans l'ordre du GDD (il y en a toujours une : 8 au plus). */
  private freeColor(room: Room): number {
    const taken = new Set(room.players.map((p) => p.color));
    for (let color = 0; color < gameConfig.players.colors; color++) {
      if (!taken.has(color)) return color;
    }
    return 0;
  }

  private addPlayer(connection: string, room: Room, name: string, color: number): void {
    const token = this.options.security.randomId(gameConfig.server.sessionTokenBytes);
    const player: Player = {
      id: `p${String(room.nextPlayerNumber++)}` as PlayerId,
      name,
      color,
      tokenDigest: this.options.security.tokenDigest(token),
      connection,
      ready: false,
      hq: null,
      left: false,
      lastPingAt: -Infinity,
      lastMessageAt: -Infinity,
      lastSeenAt: null,
      bot: null,
    };
    if (room.players.length === 0) room.creator = player.id;
    room.players.push(player);
    this.connections.set(connection, { room, player });
    this.send(connection, { type: 'session', roomId: room.id, playerId: player.id, token });
    this.broadcastRoom(room);
    this.refreshExpiry(room);
    this.persist(room);
  }

  private resume(connection: string, roomId: string, token: string): void {
    const room = this.rooms.get(roomId);
    const player = room?.players.find((p) =>
      this.options.security.tokenMatches(token, p.tokenDigest),
    );
    if (!room || !player) {
      this.error(connection, 'badSession');
      return;
    }
    if (player.connection !== null) {
      // Un autre onglet tenait la place : il la perd.
      this.connections.set(player.connection, null);
      this.error(player.connection, 'replaced');
    }
    player.connection = connection;
    player.lastSeenAt = null;
    this.connections.set(connection, { room, player });
    this.send(connection, { type: 'session', roomId: room.id, playerId: player.id, token });
    this.broadcastRoom(room);
    // Le joueur reprend la main : le gardien s'efface, ses partenaires le voient tout de suite.
    const index = room.state?.players.findIndex((p) => p.id === player.id) ?? -1;
    if (room.state && index >= 0 && (room.state.diplomacy.inactive[index] ?? false)) {
      room.state = setInactive(room.state, index, false);
      this.broadcastGame(room);
    } else if (room.state) {
      this.sendGame(room, player);
    }
    this.refreshExpiry(room);
  }

  private leave(connection: string, { room, player }: Binding): void {
    this.connections.set(connection, null);
    player.connection = null;
    player.tokenDigest = null;
    this.send(connection, { type: 'left' });
    if (room.phase === 'lobby') {
      room.players = room.players.filter((p) => p !== player);
      const [first] = room.players;
      if (!first) {
        this.closeRoom(room);
        return;
      }
      if (room.creator === player.id) room.creator = first.id;
    } else {
      player.left = true;
      player.ready = false;
      if (room.phase === 'placement' && this.everyoneReady(room)) {
        this.endPlacement(room);
        return;
      }
    }
    this.broadcastRoom(room);
    this.refreshExpiry(room);
    this.persist(room);
  }

  private launch(connection: string, { room, player }: Binding): void {
    if (room.creator !== player.id) {
      this.error(connection, 'notCreator');
      return;
    }
    if (room.phase !== 'lobby') {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (room.players.length < gameConfig.players.min) {
      this.error(connection, 'notEnoughPlayers');
      return;
    }
    this.startPlacement(room);
  }

  /**
   * Le créateur change carte, joueurs au plus et durée du tour, jusqu'au lancement. Refusé si le
   * salon compte déjà plus de joueurs que le nouveau maximum (`parseClientMessage` a vérifié le
   * reste : carte connue, maximum dans la capacité de la carte, durée de la liste).
   */
  private setRoomOptions(connection: string, { room, player }: Binding, options: RoomOptions) {
    if (room.creator !== player.id) {
      this.error(connection, 'notCreator');
      return;
    }
    if (room.phase !== 'lobby') {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (room.players.length > options.maxPlayers || options.maxPlayers > mapCapacity(options.map)) {
      this.error(connection, 'invalidOptions');
      return;
    }
    room.map = options.map;
    room.maxPlayers = options.maxPlayers;
    room.turnSeconds = options.turnSeconds;
    this.broadcastRoom(room);
    this.persist(room);
  }

  /**
   * Change de couleur dans la salle d'attente. Une couleur prise reste à son titulaire : premier
   * arrivé, premier servi ; le second reçoit `colorTaken` et garde la sienne (DÉFAUT Q93).
   */
  private setColor(connection: string, { room, player }: Binding, color: number): void {
    if (room.phase !== 'lobby') {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (player.color === color) return;
    if (room.players.some((p) => p !== player && p.color === color)) {
      this.error(connection, 'colorTaken');
      // Il voit tout de suite qui la tient.
      this.send(connection, { type: 'room', room: this.roomView(room, player) });
      return;
    }
    player.color = color;
    this.broadcastRoom(room);
    this.persist(room);
  }

  private startPlacement(room: Room): void {
    room.phase = 'placement';
    this.schedule(room, this.placementMs(room), () => {
      this.endPlacement(room);
    });
    this.refreshExpiry(room);
    this.persist(room);
    this.options.log?.('placementStarted', {
      room: this.options.security.roomLabel(room.id),
      players: room.players.length,
    });
    this.broadcastRoom(room);
  }

  // -------------------------------------------------------------------------------------------
  // Placement secret des QG
  // -------------------------------------------------------------------------------------------

  private placeHq(connection: string, { room, player }: Binding, cell: CellCoord): void {
    if (room.phase !== 'placement' || player.left) {
      this.error(connection, 'wrongPhase');
      return;
    }
    const others = room.players
      .filter((p) => p !== player && !p.left && p.hq !== null)
      .map((p) => p.hq ?? 0);
    const map = this.mapOf(room);
    if (!canPlaceHq(map, cell, others)) {
      // Refus générique : ni la cause ni la position d'un autre QG.
      this.send(connection, {
        type: 'placement',
        result: 'refused',
        hq: this.hqCoord(room, player),
      });
      return;
    }
    player.hq = cellIndex(map, cell);
    const wasReady = player.ready;
    player.ready = false;
    this.send(connection, {
      type: 'placement',
      result: 'accepted',
      hq: this.hqCoord(room, player),
    });
    if (wasReady) this.broadcastRoom(room);
    this.persist(room);
  }

  private setReady(connection: string, { room, player }: Binding, ready: boolean): void {
    if (room.phase !== 'placement' || player.left) {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (ready && player.hq === null) {
      this.error(connection, 'noHq');
      return;
    }
    player.ready = ready;
    if (this.everyoneReady(room)) {
      this.endPlacement(room);
      return;
    }
    this.broadcastRoom(room);
    this.persist(room);
  }

  private everyoneReady(room: Room): boolean {
    const active = room.players.filter((p) => !p.left);
    return active.length > 0 && active.every((p) => p.ready);
  }

  private hqCoord(room: Room, player: Player): CellCoord | null {
    return player.hq === null ? null : cellCoord(this.mapOf(room), player.hq);
  }

  /** Fin du placement : QG manquants posés au hasard (graine du salon), puis création. */
  private endPlacement(room: Room): void {
    if (room.phase !== 'placement') return;
    this.cancelTimer(room);
    const map = this.mapOf(room);
    const active = room.players.filter((p) => !p.left);
    const hqs = autoPlaceHqs(
      map,
      active.map((p) => p.hq),
      room.seed,
    );
    const setups = active.flatMap((player, i) => {
      const hq = hqs[i] ?? null;
      if (hq === null) {
        this.options.log?.('hqUnplaced', {
          room: this.options.security.roomLabel(room.id),
          player: player.id,
        });
        return [];
      }
      player.hq = hq;
      return [{ id: player.id, hq: cellCoord(map, hq) }];
    });
    const created = setups.length > 0 ? createGame(map, setups, room.seed) : null;
    if (!created?.ok) {
      // Impossible si le placement a vérifié chaque QG ; le salon est fermé plutôt que bloqué.
      this.closeRoom(room);
      return;
    }
    room.state = created.state;
    room.phase = 'playing';
    this.options.log?.('gameStarted', {
      room: this.options.security.roomLabel(room.id),
      players: setups.length,
    });
    this.scheduleTurn(room, this.options.clock.now());
    this.refreshExpiry(room);
    this.persist(room, { turn: 0, state: created.state, orders: [] }, created.state.log);
    this.broadcastRoom(room);
    this.broadcastGame(room);
    this.runBots(room);
  }

  // -------------------------------------------------------------------------------------------
  // Partie
  // -------------------------------------------------------------------------------------------

  private order(
    connection: string,
    { room, player }: Binding,
    message: Extract<
      ClientMessage,
      {
        type:
          | 'expand'
          | 'recruit'
          | 'move'
          | 'split'
          | 'merge'
          | 'setPosture'
          | 'setWithdraw'
          | 'build'
          | 'buildLight'
          | 'demolish'
          | 'cancel'
          | 'proposePact'
          | 'answerPact'
          | 'breakPact'
          | 'trade';
      }
    >,
  ): void {
    const result = this.submit(room, player, message);
    if (result === 'wrongPhase') {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (result !== 'accepted') {
      this.send(connection, { type: 'order', result: 'rejected', code: result });
      return;
    }
    this.send(connection, { type: 'order', result: 'accepted' });
    this.sendGame(room, player);
    this.persist(room);
  }

  /**
   * Valide un ordre et le met en attente du prochain tour : même chemin pour un humain et pour
   * un bot. Renvoie `accepted`, `wrongPhase` ou le code du refus.
   */
  private submit(
    room: Room,
    player: Player,
    message:
      | BotOrder
      | Extract<
          ClientMessage,
          {
            type:
              'split' | 'setWithdraw' | 'build' | 'buildLight' | 'demolish' | 'cancel' | 'trade';
          }
        >,
  ): 'accepted' | 'wrongPhase' | OrderErrorCode {
    const { state } = room;
    if (room.phase !== 'playing' || !state || player.left) return 'wrongPhase';
    if (!state.players.some((p) => p.id === player.id)) return 'wrongPhase';
    const order: Order = { ...message, player: player.id };
    const pending = room.pending.get(player.id) ?? [];
    if (pending.length >= gameConfig.server.maxPendingOrdersPerTurn) return 'tooManyOrders';
    // L'ordre est validé contre l'état qu'il trouvera au prochain tour : celui-ci plus les ordres
    // déjà acceptés du même joueur (les ordres d'un joueur ne dépendent pas de ceux des autres).
    let preview = state;
    for (const accepted of pending) {
      const result = applyOrder(this.mapOf(room), preview, accepted);
      if (result.ok) preview = result.state;
    }
    const result = applyOrder(this.mapOf(room), preview, order);
    if (!result.ok) return result.error.code;
    room.pending.set(player.id, [...pending, order]);
    return 'accepted';
  }

  /**
   * Bots du tour qui commence (GDD § Inactifs et bots). D'abord l'inactivité : un humain absent
   * depuis 60 s (temps réel) ou 3 tours (asynchrone) est joué par le gardien, ce que la partie
   * rend public. Puis chaque bot (de jeu ou gardien) lit la vue de son joueur et envoie ses
   * ordres comme un humain.
   */
  private runBots(room: Room): void {
    let { state } = room;
    if (room.phase !== 'playing' || !state) return;
    for (const player of room.players) {
      const index = state.players.findIndex((p) => p.id === player.id);
      if (index >= 0) state = setInactive(state, index, this.absent(room, player));
    }
    // Un joueur passe au gardien (ou en revient) : tous le voient tout de suite.
    const changed = state !== room.state;
    room.state = state;
    if (changed) this.broadcastGame(room);
    let played = 0;
    for (const player of room.players) {
      const index = state.players.findIndex((p) => p.id === player.id);
      if (index < 0) continue;
      const role: BotRole | null =
        player.bot ?? ((state.diplomacy.inactive[index] ?? false) ? 'guardian' : null);
      if (role === null) continue;
      const map = this.mapOf(room);
      const view = viewFor(map, state, player.id, room.tracks, room.combats, room.structureEvents);
      for (const message of decide(map, view, role)) {
        if (this.submit(room, player, message) === 'accepted') played++;
      }
    }
    if (played > 0) this.persist(room);
  }

  /** Humain absent assez longtemps pour que le gardien le remplace. */
  private absent(room: Room, player: Player): boolean {
    if (player.bot || player.left || player.connection !== null || player.lastSeenAt === null) {
      return false;
    }
    const now = this.options.clock.now();
    const { inactivity } = gameConfig;
    if (room.mode === 'async') {
      return (
        resolutionsBetween(player.lastSeenAt, now).length >= inactivity.asyncGuardianAfterTurns
      );
    }
    return (
      now - player.lastSeenAt >= (inactivity.realtimeGuardianAfterSeconds * 1000) / this.timeScale
    );
  }

  /**
   * Communication sans texte (GDD § Communication) : phrase ou emoji à un joueur ou à tous, ping
   * vu de ses alliés seulement. Relayé tout de suite ; limites de fréquence en temps réel
   * (1 ping toutes les 5 s, une phrase ou un emoji toutes les 2 s, DÉFAUT Q72). Un spectateur
   * (joueur éliminé) ne parle plus.
   */
  private chat(
    connection: string,
    { room, player }: Binding,
    message: Extract<ClientMessage, { type: 'say' | 'emoji' | 'ping' }>,
  ): void {
    const { state } = room;
    if (room.phase !== 'playing' || !state || player.left) {
      this.error(connection, 'wrongPhase');
      return;
    }
    const index = state.players.findIndex((p) => p.id === player.id);
    const self = state.players[index];
    if (!self || self.eliminatedTurn >= 0) {
      this.error(connection, 'spectator');
      return;
    }
    const now = this.options.clock.now();
    const { realtimePingCooldownSeconds, realtimeMessageCooldownSeconds } =
      gameConfig.communication;
    if (message.type === 'ping') {
      const { width, height } = this.mapOf(room);
      const { x, y } = message.cell;
      if (x < 0 || y < 0 || x >= width || y >= height) {
        this.error(connection, 'malformed');
        return;
      }
      // Temps réel : un ping toutes les 5 s ; asynchrone : 3 pings par tour (GDD § Communication).
      const used = room.pings.get(player.id) ?? 0;
      if (
        room.mode === 'async'
          ? used >= gameConfig.communication.asyncPingsPerTurn
          : now - player.lastPingAt < realtimePingCooldownSeconds * 1000
      ) {
        this.error(connection, 'pingCooldown');
        return;
      }
      player.lastPingAt = now;
      room.pings.set(player.id, used + 1);
      if (room.mode === 'async') this.persist(room);
      const chat: ChatView = {
        kind: 'ping',
        from: player.id,
        cell: message.cell,
        phrase: message.phrase,
      };
      const allies = new Set(
        state.diplomacy.pacts
          .filter((pact) => pact.kind === 'alliance' && (pact.a === index || pact.b === index))
          .map((pact) => state.players[pact.a === index ? pact.b : pact.a]?.id),
      );
      for (const other of room.players) {
        if (other.id === player.id || allies.has(other.id)) this.deliver(other, chat);
      }
      return;
    }
    if (message.to !== null) {
      const target = state.players.find((p) => p.id === message.to);
      if (!target || target.id === player.id) {
        this.error(connection, 'invalidRecipient');
        return;
      }
    }
    if (now - player.lastMessageAt < realtimeMessageCooldownSeconds * 1000) {
      this.error(connection, 'messageCooldown');
      return;
    }
    player.lastMessageAt = now;
    const chat: ChatView =
      message.type === 'say'
        ? { kind: 'say', from: player.id, phrase: message.phrase, to: message.to }
        : { kind: 'emoji', from: player.id, emoji: message.emoji, to: message.to };
    for (const other of room.players) {
      if (message.to === null || other.id === player.id || other.id === message.to) {
        this.deliver(other, chat);
      }
    }
  }

  private deliver(player: Player, chat: ChatView): void {
    if (player.connection !== null) this.send(player.connection, { type: 'chat', chat });
  }

  /** Ordres en attente du joueur, avec l'itinéraire calculé de chaque déplacement. */
  private pendingViews(room: Room, state: GameState, player: Player): PendingOrderView[] {
    const views: PendingOrderView[] = [];
    let preview = state;
    for (const order of room.pending.get(player.id) ?? []) {
      const result = applyOrder(this.mapOf(room), preview, order);
      if (!result.ok) continue;
      preview = result.state;
      switch (order.type) {
        case 'expand':
          views.push({ type: 'expand', target: order.target, share: order.share });
          break;
        case 'recruit':
          views.push({ type: 'recruit', men: order.men, at: order.at ?? null });
          break;
        case 'build':
          views.push({ type: 'build', building: order.building, at: order.at });
          break;
        case 'buildLight':
          views.push({
            type: 'buildLight',
            battalion: order.battalion,
            structure: order.structure,
            at: order.at,
          });
          break;
        case 'demolish':
        case 'cancel':
          views.push({ type: order.type, at: order.at, battalion: order.battalion ?? null });
          break;
        case 'move': {
          const moved = preview.battalions.find((b) => b.id === order.battalion);
          views.push({
            type: 'move',
            battalion: order.battalion,
            path: moved?.path ?? [],
            arrivalPosture: moved?.arrivalPosture ?? null,
          });
          break;
        }
        case 'split':
          views.push({
            type: 'split',
            battalion: order.battalion,
            share: order.share,
            types: order.types,
          });
          break;
        case 'merge':
          views.push({ type: 'merge', battalion: order.battalion, into: order.into });
          break;
        case 'proposePact':
          views.push({ type: 'proposePact', to: order.to, pact: order.pact });
          break;
        case 'answerPact':
          views.push({ type: 'answerPact', from: order.from, accept: order.accept });
          break;
        case 'breakPact':
          views.push({ type: 'breakPact', with: order.with, mode: order.mode });
          break;
        case 'trade':
          views.push({ type: 'trade', to: order.to, money: order.money, troops: order.troops });
          break;
        case 'setPosture':
          views.push({ type: 'setPosture', battalion: order.battalion, posture: order.posture });
          break;
        case 'setWithdraw': {
          const changed = preview.battalions.find((b) => b.id === order.battalion);
          views.push({
            type: 'setWithdraw',
            battalion: order.battalion,
            withdraw: order.withdraw,
            retreatTo: changed?.retreatTo ?? -1,
          });
          break;
        }
      }
    }
    return views;
  }

  /**
   * Programme le prochain tour. Temps réel : 30 s après `from`. Asynchrone : la prochaine heure
   * pile de la plage 8 h-22 h après `from` (la nuit est gelée).
   */
  private scheduleTurn(room: Room, from: number): void {
    const at = room.mode === 'async' ? nextResolution(from) : from + this.turnMs(room);
    this.schedule(room, at - this.options.clock.now(), () => {
      this.resolveTurn(room);
    });
  }

  private resolveTurn(room: Room): void {
    const { state } = room;
    if (room.phase !== 'playing' || !state) return;
    // Instant prévu de ce tour : le suivant se cale dessus, même si la minuterie a pris du retard.
    const due = room.phaseEndsAt ?? this.options.clock.now();
    // Vraie annulation : en rattrapage, le tour précédent a programmé une minuterie déjà échue.
    this.cancelTimer(room);
    // Ordre déterministe : joueurs dans l'ordre de la partie, puis ordres dans l'ordre d'arrivée.
    const orders = state.players.flatMap((p) => room.pending.get(p.id) ?? []);
    room.pending.clear();
    const result = advanceTurn(this.mapOf(room), state, orders);
    room.state = result.state;
    room.tracks = result.tracks;
    room.combats = result.combats;
    room.structureEvents = result.structures;
    room.rejected = new Map();
    for (const rejected of result.rejected) {
      const codes = room.rejected.get(rejected.order.player) ?? [];
      room.rejected.set(rejected.order.player, [...codes, rejected.error.code]);
    }
    room.pings.clear();
    if (isGameOver(result.state)) {
      room.phase = 'ended';
      // Rattrapage après redémarrage : la partie a fini à l'heure prévue, pas à la reprise.
      room.endedAt = Math.min(due, this.options.clock.now());
      this.options.log?.('gameEnded', {
        room: this.options.security.roomLabel(room.id),
        turn: result.state.turn,
      });
      this.refreshExpiry(room);
      this.broadcastRoom(room);
    } else {
      this.scheduleTurn(room, room.mode === 'async' ? due : this.options.clock.now());
    }
    this.persist(
      room,
      { turn: result.state.turn, state: result.state, orders },
      result.state.log.slice(state.log.length),
    );
    this.broadcastGame(room);
    this.runBots(room);
  }

  // -------------------------------------------------------------------------------------------
  // Minuteries, durée de vie, envois
  // -------------------------------------------------------------------------------------------

  private schedule(room: Room, ms: number, callback: () => void): void {
    this.cancelTimer(room);
    room.phaseEndsAt = this.options.clock.now() + ms;
    room.timer = this.options.clock.setTimeout(() => {
      this.guarded(room, 'timer', callback);
    }, ms);
  }

  /**
   * Exécute une étape d'un salon (minuterie, reprise) sans laisser une exception arrêter le
   * serveur : elle est journalisée et seul ce salon en pâtit.
   */
  private guarded(room: Room, step: string, task: () => void): void {
    try {
      task();
    } catch (error) {
      this.options.log?.('internalError', {
        room: this.options.security.roomLabel(room.id),
        message: step,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private cancelTimer(room: Room): void {
    if (room.timer) this.options.clock.clearTimeout(room.timer);
    room.timer = null;
    room.phaseEndsAt = null;
  }

  /**
   * Durée de vie d'un salon (DÉFAUT Q46, Q75) :
   * - partie finie : gardée `endedRoomRetentionHours` après la fin, puis purgée (base comprise) ;
   * - temps réel : supprimé après `emptyRoomRetentionSeconds` sans joueur connecté ;
   * - asynchrone : la partie continue sans personne ; seule une salle d'attente vide expire, après
   *   `asyncLobbyRetentionHours`.
   */
  private refreshExpiry(room: Room): void {
    if (room.expiry) this.options.clock.clearTimeout(room.expiry);
    room.expiry = null;
    const { server } = gameConfig;
    let ms: number | null = null;
    if (room.phase === 'ended') {
      const endedAt = room.endedAt ?? this.options.clock.now();
      ms = endedAt + server.endedRoomRetentionHours * 3_600_000 - this.options.clock.now();
    } else if (room.players.every((p) => p.bot !== null || p.left)) {
      // Plus aucun humain dans la partie (solo abandonné) : rien ne sert de la jouer entre bots.
      ms = server.emptyRoomRetentionSeconds * 1000;
    } else if (!room.players.some((p) => p.connection !== null)) {
      if (room.mode === 'realtime') ms = server.emptyRoomRetentionSeconds * 1000;
      else if (room.phase === 'lobby') ms = server.asyncLobbyRetentionHours * 3_600_000;
    }
    if (ms === null) return;
    room.expiry = this.options.clock.setTimeout(
      () => {
        room.expiry = null;
        this.guarded(room, 'expiry', () => {
          this.closeRoom(room);
        });
      },
      Math.max(0, ms),
    );
  }

  private closeRoom(room: Room): void {
    this.cancelTimer(room);
    if (room.expiry) this.options.clock.clearTimeout(room.expiry);
    room.expiry = null;
    for (const player of room.players) {
      if (player.connection !== null) {
        this.connections.set(player.connection, null);
        this.send(player.connection, { type: 'error', code: 'roomNotFound' });
      }
      player.connection = null;
    }
    if (this.rooms.delete(room.id)) {
      this.options.log?.('roomClosed', { room: this.options.security.roomLabel(room.id) });
      const { store } = this.options;
      if (store) this.write(room, () => store.deleteRoom(room.id));
    }
  }

  // -------------------------------------------------------------------------------------------
  // Persistance (jalon M9)
  // -------------------------------------------------------------------------------------------

  /** Écrit le salon (et un tour résolu, avec ses nouvelles lignes du journal) en tâche de fond. */
  private persist(
    room: Room,
    turn?: { turn: number; state: GameState; orders: readonly Order[] },
    events: readonly GameState['log'][number][] = [],
  ): void {
    const { store } = this.options;
    if (!store || !this.rooms.has(room.id)) return;
    // L'instantané est pris tout de suite : les écritures différées voient l'état de ce moment.
    const snapshot = this.snapshot(room);
    const turnCopy = turn && { ...turn, orders: [...turn.orders] };
    const eventsCopy = [...events];
    this.write(room, async () => {
      await store.saveRoom(snapshot);
      if (turnCopy) await store.saveTurn(room.id, turnCopy, eventsCopy);
    });
  }

  private write(room: Room, task: () => Promise<void>): void {
    this.writes = this.writes.then(task).catch((error: unknown) => {
      this.options.log?.('storeError', {
        room: this.options.security.roomLabel(room.id),
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }

  private snapshot(room: Room): Omit<StoredRoom, 'state'> {
    const pending = (room.state?.players ?? room.players).flatMap(
      (p) => room.pending.get(p.id) ?? [],
    );
    return {
      id: room.id,
      seed: room.seed,
      mode: room.mode,
      map: room.map,
      maxPlayers: room.maxPlayers,
      turnSeconds: room.turnSeconds,
      phase: room.phase,
      creator: room.creator,
      nextPlayerNumber: room.nextPlayerNumber,
      phaseEndsAt: room.phaseEndsAt,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        tokenDigest: p.tokenDigest,
        hq: p.hq,
        ready: p.ready,
        left: p.left,
        lastSeenAt: p.lastSeenAt,
        bot: p.bot,
      })),
      pending,
      lastTurn:
        room.tracks && room.combats && room.structureEvents
          ? {
              tracks: room.tracks,
              combats: room.combats,
              structureEvents: room.structureEvents,
              rejected: Object.fromEntries(room.rejected),
            }
          : null,
      pings: Object.fromEntries(room.pings),
      endedAt: room.endedAt,
    };
  }

  /**
   * Reprise au démarrage du serveur : chaque salon gardé est recréé, sans joueur connecté. Une
   * phase échue pendant l'arrêt se termine tout de suite ; en asynchrone, chaque tour manqué est
   * résolu, dans l'ordre, avec les ordres durables (aucun tour perdu).
   */
  restore(stored: readonly StoredRoom[]): void {
    for (const saved of stored) {
      if (this.rooms.has(saved.id)) continue;
      const pending = new Map<PlayerId, Order[]>();
      for (const order of saved.pending) {
        pending.set(order.player, [...(pending.get(order.player) ?? []), order]);
      }
      const map = this.options.maps[saved.map] as SimMap | undefined;
      // Carte retirée, ou régénérée depuis le début de la partie : l'état ne s'y applique plus.
      if (!map || (saved.state && saved.state.mapId !== map.id)) {
        this.options.log?.('roomSkipped', {
          room: this.options.security.roomLabel(saved.id),
          map: saved.map,
        });
        continue;
      }
      const room: Room = {
        id: saved.id,
        seed: saved.seed,
        mode: saved.mode,
        map: saved.map,
        maxPlayers: saved.maxPlayers,
        turnSeconds: saved.turnSeconds,
        creator: saved.creator,
        phase: saved.phase,
        players: saved.players.map((p) => ({
          id: p.id,
          name: p.name,
          color: p.color,
          tokenDigest: p.tokenDigest,
          connection: null,
          ready: p.ready,
          hq: p.hq,
          left: p.left,
          lastPingAt: -Infinity,
          lastMessageAt: -Infinity,
          // Connecté à l'arrêt du serveur : absent depuis la reprise.
          lastSeenAt: p.lastSeenAt ?? (p.bot ? null : this.options.clock.now()),
          bot: p.bot,
        })),
        nextPlayerNumber: saved.nextPlayerNumber,
        timer: null,
        phaseEndsAt: null,
        expiry: null,
        state: saved.state && withInactiveFlags(saved.state),
        tracks: saved.lastTurn?.tracks ?? null,
        combats: saved.lastTurn?.combats ?? null,
        structureEvents: saved.lastTurn?.structureEvents ?? null,
        pending,
        rejected: new Map(
          Object.entries(saved.lastTurn?.rejected ?? {}).map(([id, codes]) => [
            id as PlayerId,
            [...codes],
          ]),
        ),
        pings: new Map(Object.entries(saved.pings).map(([id, n]) => [id as PlayerId, n])),
        endedAt: saved.endedAt,
      };
      if (room.phase === 'playing' && !room.state) continue;
      this.rooms.set(room.id, room);
      this.options.log?.('roomRestored', {
        room: this.options.security.roomLabel(room.id),
        phase: room.phase,
      });
      const now = this.options.clock.now();
      const due = saved.phaseEndsAt ?? now;
      if (room.phase === 'placement') {
        this.schedule(room, due - now, () => {
          this.endPlacement(room);
        });
      } else if (room.phase === 'playing') {
        this.guarded(room, 'catchUp', () => {
          this.catchUp(room, due);
        });
      }
      this.refreshExpiry(room);
    }
  }

  /** Résout les tours échus pendant l'arrêt, puis programme le suivant. */
  private catchUp(room: Room, due: number): void {
    let caughtUp = 0;
    let next = due;
    const now = this.options.clock.now();
    while (room.phase === 'playing' && next <= now) {
      room.phaseEndsAt = next;
      this.resolveTurn(room);
      caughtUp++;
      // Temps réel : un seul tour rattrapé, la partie repart de maintenant.
      if (room.mode === 'realtime') return;
      next = dueOf(room);
    }
    if (caughtUp > 0) {
      this.options.log?.('turnsCaughtUp', {
        room: this.options.security.roomLabel(room.id),
        turns: caughtUp,
      });
    } else {
      this.schedule(room, next - now, () => {
        this.resolveTurn(room);
      });
    }
  }

  private roomView(room: Room, player: Player): RoomView {
    const { phaseEndsAt } = room;
    return {
      id: room.id,
      mode: room.mode,
      map: room.map,
      maxPlayers: room.maxPlayers,
      turnSeconds: room.turnSeconds,
      phase: room.phase,
      creator: room.creator,
      you: player.id,
      players: room.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        connected: p.connection !== null,
        ready: p.ready,
        left: p.left,
        bot: p.bot,
      })),
      phaseEndsInMs: this.realMsUntil(phaseEndsAt),
      phaseEndsAt,
      yourHq: this.hqCoord(room, player),
    };
  }

  private broadcastRoom(room: Room): void {
    for (const player of room.players) {
      if (player.connection !== null) {
        this.send(player.connection, { type: 'room', room: this.roomView(room, player) });
      }
    }
  }

  private sendGame(room: Room, player: Player): void {
    const { state, phaseEndsAt } = room;
    if (!state || player.connection === null) return;
    this.send(player.connection, {
      type: 'game',
      view: viewFor(
        this.mapOf(room),
        state,
        player.id,
        room.tracks,
        room.combats,
        room.structureEvents,
      ),
      nextTurnInMs: this.realMsUntil(phaseEndsAt),
      nextTurnAt: phaseEndsAt,
      now: this.options.clock.now(),
      pending: this.pendingViews(room, state, player),
      rejected: room.rejected.get(player.id) ?? [],
    });
  }

  /** Temps réel avant `at` (heure du jeu) : l'horloge accélérée le raccourcit d'autant. */
  private realMsUntil(at: number | null): number | null {
    if (at === null) return null;
    const { clock } = this.options;
    return Math.max(0, at - clock.now()) / (clock.scale ?? 1);
  }

  private broadcastGame(room: Room): void {
    for (const player of room.players) this.sendGame(room, player);
  }

  private send(connection: string, message: ServerMessage): void {
    this.options.send(connection, message);
  }

  private error(connection: string, code: ServerErrorCode): void {
    this.send(connection, { type: 'error', code });
  }
}

/**
 * Un état enregistré avant M9 (bots) n'a pas `diplomacy.inactive` : tous présents.
 * Le champ est déclaré obligatoire, mais le JSON relu peut venir d'une version antérieure.
 */
function withInactiveFlags(state: GameState): GameState {
  const flags = (state.diplomacy as { inactive?: readonly boolean[] }).inactive;
  if (flags?.length === state.players.length) return state;
  return {
    ...state,
    diplomacy: { ...state.diplomacy, inactive: state.players.map((_, i) => flags?.[i] ?? false) },
  };
}
