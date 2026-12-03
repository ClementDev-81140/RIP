/**
 * Salons et parties V2 en mémoire (GDD v2 « Modes et options », « Persistance »). Indépendant de
 * Socket.io : chaque connexion a un identifiant, les messages arrivent déjà validés
 * (`parseClientMessageV2`) et repartent par `send`.
 *
 * Cycle d'un salon : `lobby` (attente) → `placement` (choix des positions de départ prédéfinies,
 * visibles) → `playing` (un tour toutes les `turnSeconds`, ou en asynchrone un tour par heure) →
 * `ended` (classement). Toutes les règles de jeu viennent de `@rip/shared` (simulation V2).
 *
 * Conservés de v1 (GDD v2 « À conserver ») : salon, options de création, phases, horloge, persistance.
 * Refaits pour le damier : création (`createGameV2`), ordres (`applyOrderV2`), résolution du tour
 * (`advanceTurnV2`), vue (`viewForV2`), bots (`decideV2`).
 */
import {
  applyOrderV2,
  advanceTurnV2,
  createGameV2,
  gameConfig,
  viewForV2,
  type BotProfile,
  type ChatViewV2,
  type ClientMessageV2,
  type GameStateV2,
  type GameViewV2,
  type OrderErrorCodeV2,
  type OrderV2,
  type PlayerId,
  type RoomOptions,
  type RoomPhase,
  type RoomViewV2,
  type ServerMessageV2,
  type SimZoneMap,
  type MapId,
  type GameMode,
  type PublicEventV2,
  type BattleReportV2,
} from '@rip/shared';
import { decideV2, type BotRoleV2 } from './bots/brainV2.ts';
import type { Clock, TimerHandle } from './clock.ts';
import type { MapRegistryV2 } from './mapV2.ts';
import { nextResolution } from './schedule.ts';
import type { GameStoreV2, StoredRoomV2 } from './storeV2.ts';

interface PlayerV2 {
  readonly id: PlayerId;
  readonly name: string;
  color: number;
  tokenDigest: string | null;
  connection: string | null;
  ready: boolean;
  /** Index de la position de départ choisie (dans `SimZoneMap.startPositions`), -1 si non choisie. */
  startIndex: number;
  left: boolean;
  lastPingAt: number;
  lastMessageAt: number;
  lastSeenAt: number | null;
  readonly bot: BotProfile | null;
}

interface RoomV2 {
  readonly id: string;
  readonly seed: number;
  readonly mode: GameMode;
  map: MapId;
  maxPlayers: number;
  turnSeconds: number;
  creator: PlayerId;
  phase: RoomPhase;
  players: PlayerV2[];
  nextPlayerNumber: number;
  timer: TimerHandle | null;
  phaseEndsAt: number | null;
  expiry: TimerHandle | null;
  state: GameStateV2 | null;
  /** Batailles du dernier tour résolu (filtrées pour chacun par `viewForV2`). */
  battles: readonly BattleReportV2[] | null;
  /** Ordres acceptés pour le prochain tour, par joueur, dans l'ordre d'arrivée. */
  pending: Map<PlayerId, OrderV2[]>;
  /** Codes des ordres refusés à la dernière résolution, par joueur. */
  rejected: Map<PlayerId, readonly OrderErrorCodeV2[]>;
  endedAt: number | null;
}

interface BindingV2 {
  readonly room: RoomV2;
  readonly player: PlayerV2;
}

export type RoomEventV2 =
  | 'roomCreated'
  | 'soloCreated'
  | 'placementStarted'
  | 'gameStarted'
  | 'gameEnded'
  | 'roomClosed'
  | 'roomRestored'
  | 'turnsCaughtUp'
  | 'roomSkipped'
  | 'storeError'
  | 'internalError';

export interface RoomSecurity {
  readonly randomId: (bytes: number) => string;
  readonly randomSeed: () => number;
  readonly tokenDigest: (token: string) => string;
  readonly tokenMatches: (token: string, digest: string | null) => boolean;
  readonly roomLabel: (roomId: string) => string;
}

export interface RoomManagerV2Options {
  readonly maps: MapRegistryV2;
  readonly security: RoomSecurity;
  readonly clock: Clock;
  readonly send: (connection: string, message: ServerMessageV2) => void;
  readonly timeScale?: number | undefined;
  readonly placementTimeScale?: number | undefined;
  readonly seed?: (() => number) | undefined;
  readonly log?: ((event: RoomEventV2, details: Record<string, string | number>) => void) | undefined;
  readonly store?: GameStoreV2 | undefined;
}

export class RoomManagerV2 {
  private readonly rooms = new Map<string, RoomV2>();
  private readonly connections = new Map<string, BindingV2 | null>();
  private readonly options: RoomManagerV2Options;
  private readonly timeScale: number;
  private readonly placementTimeScale: number;
  private writes: Promise<void> = Promise.resolve();

  constructor(options: RoomManagerV2Options) {
    this.options = options;
    this.timeScale = options.timeScale ?? 1;
    this.placementTimeScale = options.placementTimeScale ?? this.timeScale;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  private turnMs(room: RoomV2): number {
    return (room.turnSeconds * 1000) / this.timeScale;
  }

  private mapOf(room: RoomV2): SimZoneMap {
    return this.options.maps[room.map];
  }

  private placementMs(room: RoomV2): number {
    if (room.mode === 'async') return gameConfig.clock.async.placementMinutes * 60_000;
    return (gameConfig.server.placementSeconds * 1000) / this.placementTimeScale;
  }

  private log(event: RoomEventV2, details: Record<string, string | number> = {}): void {
    this.options.log?.(event, details);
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

  resend(connection: string): void {
    const binding = this.connections.get(connection);
    if (!binding) return;
    const { room, player } = binding;
    this.send(connection, { type: 'room', room: this.roomView(room, player) });
    this.sendGame(room, player);
  }

  flush(): Promise<void> {
    return this.writes;
  }

  dispose(): void {
    for (const room of this.rooms.values()) {
      this.cancelTimer(room);
      if (room.expiry) this.options.clock.clearTimeout(room.expiry);
      room.expiry = null;
    }
    this.rooms.clear();
    this.connections.clear();
  }

  /** Message d'un client. Une exception (un bug) ne doit pas arrêter le serveur. */
  handle(connection: string, message: ClientMessageV2): void {
    try {
      this.dispatch(connection, message);
    } catch {
      const room = this.connections.get(connection)?.room;
      this.log('internalError', { room: room ? this.options.security.roomLabel(room.id) : 'none' });
      this.options.send(connection, { type: 'error', code: 'internal' });
    }
  }

  /** Reprend les salons sauvegardés au démarrage. */
  restore(stored: readonly StoredRoomV2[]): void {
    for (const storedRoom of stored) {
      const room = this.rebuildRoom(storedRoom);
      this.rooms.set(room.id, room);
      this.log('roomRestored', { room: this.options.security.roomLabel(room.id) });
    }
  }

  // -------------------------------------------------------------------------------------------
  // Dispatch
  // -------------------------------------------------------------------------------------------

  private dispatch(connection: string, message: ClientMessageV2): void {
    switch (message.type) {
      case 'createRoom':
        this.createRoom(connection, message);
        return;
      case 'createSolo':
        this.createSolo(connection, message);
        return;
      case 'setRoomOptions':
        this.setRoomOptions(connection, message);
        return;
      case 'setColor':
        this.setColor(connection, message);
        return;
      case 'joinRoom':
        this.joinRoom(connection, message);
        return;
      case 'resume':
        this.resume(connection, message);
        return;
      case 'leaveRoom':
        this.leaveRoom(connection);
        return;
      case 'launch':
        this.launch(connection);
        return;
      case 'chooseStart':
        this.chooseStart(connection, message);
        return;
      case 'setReady':
        this.setReady(connection, message);
        return;
      case 'move':
      case 'recruit':
      case 'battleChoice':
      case 'build':
      case 'buildLight':
      case 'demolish':
      case 'merge':
      case 'split':
        this.order(connection, message);
        return;
      case 'say':
      case 'emoji':
      case 'ping':
        this.chat(connection, message);
        return;
      default:
        this.options.send(connection, { type: 'error', code: 'malformed' });
    }
  }

  private binding(connection: string): BindingV2 | null {
    return this.connections.get(connection) ?? null;
  }

  private requireBinding(connection: string): BindingV2 {
    const binding = this.binding(connection);
    if (!binding) {
      this.options.send(connection, { type: 'error', code: 'notInRoom' });
      throw new Error('notInRoom');
    }
    return binding;
  }

  private playerOf(room: RoomV2, playerId: PlayerId): PlayerV2 | undefined {
    return room.players.find((player) => player.id === playerId);
  }

  // -------------------------------------------------------------------------------------------
  // Salon
  // -------------------------------------------------------------------------------------------

  private createRoom(connection: string, message: Extract<ClientMessageV2, { type: 'createRoom' }>): void {
    if (this.connections.get(connection)) {
      this.options.send(connection, { type: 'error', code: 'alreadyInRoom' });
      return;
    }
    const roomId = this.options.security.randomId(gameConfig.server.roomIdBytes);
    const player = this.newPlayer(
      `p${String(this.nextNumber())}` as PlayerId,
      message.name,
      message.color,
      null,
    );
    player.connection = connection;
    const room: RoomV2 = {
      id: roomId,
      seed: (this.options.seed ?? this.options.security.randomSeed)(),
      mode: message.mode,
      map: message.map,
      maxPlayers: message.maxPlayers,
      turnSeconds: message.turnSeconds,
      creator: player.id,
      phase: 'lobby',
      players: [player],
      nextPlayerNumber: this.nextNumber(),
      timer: null,
      phaseEndsAt: null,
      expiry: null,
      state: null,
      battles: null,
      pending: new Map(),
      rejected: new Map(),
      endedAt: null,
    };
    this.rooms.set(roomId, room);
    this.connections.set(connection, { room, player });
    this.log('roomCreated', { room: this.options.security.roomLabel(roomId) });
    this.send(connection, { type: 'session', roomId, playerId: player.id, token: this.newToken(player) });
    this.send(connection, { type: 'room', room: this.roomView(room, player) });
    this.persist(room);
  }

  private createSolo(connection: string, message: Extract<ClientMessageV2, { type: 'createSolo' }>): void {
    if (this.connections.get(connection)) {
      this.options.send(connection, { type: 'error', code: 'alreadyInRoom' });
      return;
    }
    const roomId = this.options.security.randomId(gameConfig.server.roomIdBytes);
    const creator = this.newPlayer(`p${String(this.nextNumber())}` as PlayerId, message.name, message.color, null);
    creator.connection = connection;
    const players: PlayerV2[] = [creator];
    let color = 0;
    for (const profile of message.bots) {
      const bot = this.newPlayer(`p${String(this.nextNumber())}` as PlayerId, 'Bot', color, profile);
      players.push(bot);
      color = (color + 1) % 8;
    }
    const room: RoomV2 = {
      id: roomId,
      seed: (this.options.seed ?? this.options.security.randomSeed)(),
      mode: message.mode,
      map: message.map,
      maxPlayers: message.bots.length + 1,
      turnSeconds: message.turnSeconds,
      creator: creator.id,
      phase: 'lobby',
      players,
      nextPlayerNumber: this.nextNumber(),
      timer: null,
      phaseEndsAt: null,
      expiry: null,
      state: null,
      battles: null,
      pending: new Map(),
      rejected: new Map(),
      endedAt: null,
    };
    this.rooms.set(roomId, room);
    this.connections.set(connection, { room, player: creator });
    this.log('soloCreated', { room: this.options.security.roomLabel(roomId) });
    this.send(connection, { type: 'session', roomId, playerId: creator.id, token: this.newToken(creator) });
    this.send(connection, { type: 'room', room: this.roomView(room, creator) });
    this.persist(room);
  }

  private newPlayer(id: PlayerId, name: string, color: number, bot: BotProfile | null): PlayerV2 {
    return {
      id,
      name,
      color,
      tokenDigest: null,
      connection: null,
      ready: false,
      startIndex: -1,
      left: false,
      lastPingAt: 0,
      lastMessageAt: 0,
      lastSeenAt: null,
      bot,
    };
  }

  private nextNumber(): number {
    let max = 0;
    for (const room of this.rooms.values()) {
      for (const player of room.players) {
        const n = Number(player.id.slice(1));
        if (Number.isFinite(n) && n > max) max = n;
      }
    }
    return max + 1;
  }

  private newToken(player: PlayerV2): string {
    const token = this.options.security.randomId(gameConfig.server.sessionTokenBytes);
    player.tokenDigest = this.options.security.tokenDigest(token);
    return token;
  }

  private setRoomOptions(connection: string, message: Extract<ClientMessageV2, { type: 'setRoomOptions' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.creator !== player.id) {
      this.options.send(connection, { type: 'error', code: 'notCreator' });
      return;
    }
    if (room.phase !== 'lobby') {
      this.options.send(connection, { type: 'error', code: 'roomStarted' });
      return;
    }
    room.map = message.map;
    room.maxPlayers = message.maxPlayers;
    room.turnSeconds = message.turnSeconds;
    this.broadcastRoom(room);
    this.persist(room);
  }

  private setColor(connection: string, message: Extract<ClientMessageV2, { type: 'setColor' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.phase !== 'lobby') {
      this.options.send(connection, { type: 'error', code: 'roomStarted' });
      return;
    }
    const taken = room.players.some((p) => p.color === message.color && p.id !== player.id);
    if (taken) {
      this.options.send(connection, { type: 'error', code: 'colorTaken' });
      return;
    }
    player.color = message.color;
    this.broadcastRoom(room);
    this.persist(room);
  }

  private joinRoom(connection: string, message: Extract<ClientMessageV2, { type: 'joinRoom' }>): void {
    const existing = this.connections.get(connection);
    if (existing) {
      this.options.send(connection, { type: 'error', code: 'alreadyInRoom' });
      return;
    }
    const room = this.rooms.get(message.roomId);
    if (!room) {
      this.options.send(connection, { type: 'error', code: 'roomNotFound' });
      return;
    }
    if (room.phase !== 'lobby') {
      this.options.send(connection, { type: 'error', code: 'roomStarted' });
      return;
    }
    if (room.players.length >= room.maxPlayers) {
      this.options.send(connection, { type: 'error', code: 'roomFull' });
      return;
    }
    const color = this.freeColor(room);
    const player = this.newPlayer(`p${String(this.nextNumber())}` as PlayerId, message.name, color, null);
    player.connection = connection;
    room.players.push(player);
    this.connections.set(connection, { room, player });
    this.send(connection, {
      type: 'session',
      roomId: room.id,
      playerId: player.id,
      token: this.newToken(player),
    });
    this.broadcastRoom(room);
    this.persist(room);
  }

  private freeColor(room: RoomV2): number {
    for (let color = 0; color < 8; color++) {
      if (!room.players.some((p) => p.color === color)) return color;
    }
    return 0;
  }

  private resume(connection: string, message: Extract<ClientMessageV2, { type: 'resume' }>): void {
    const existing = this.connections.get(connection);
    if (existing) {
      this.options.send(connection, { type: 'error', code: 'alreadyInRoom' });
      return;
    }
    const room = this.rooms.get(message.roomId);
    if (!room) {
      this.options.send(connection, { type: 'error', code: 'roomNotFound' });
      return;
    }
    const player = room.players.find((p) =>
      this.options.security.tokenMatches(message.token, p.tokenDigest),
    );
    if (!player || player.left) {
      this.options.send(connection, { type: 'error', code: 'badSession' });
      return;
    }
    player.connection = connection;
    player.lastSeenAt = this.options.clock.now();
    this.connections.set(connection, { room, player });
    this.send(connection, { type: 'session', roomId: room.id, playerId: player.id, token: message.token });
    this.broadcastRoom(room);
    this.persist(room);
  }

  private leaveRoom(connection: string): void {
    const binding = this.binding(connection);
    if (!binding) {
      this.options.send(connection, { type: 'error', code: 'notInRoom' });
      return;
    }
    this.removePlayer(binding.room, binding.player);
    this.connections.delete(connection);
  }

  private removePlayer(room: RoomV2, player: PlayerV2): void {
    player.connection = null;
    player.left = true;
    player.tokenDigest = null;
    if (room.phase === 'playing' || room.phase === 'placement') {
      // En partie : le joueur abandonne sa place.
      if (room.state && room.players.length > 1) {
        room.players = room.players.filter((p) => p.id !== player.id);
      }
    } else {
      room.players = room.players.filter((p) => p.id !== player.id);
    }
    this.broadcastRoom(room);
    this.refreshExpiry(room);
    this.persist(room);
  }

  // -------------------------------------------------------------------------------------------
  // Lancement et placement
  // -------------------------------------------------------------------------------------------

  private launch(connection: string): void {
    const { room, player } = this.requireBinding(connection);
    if (room.creator !== player.id) {
      this.options.send(connection, { type: 'error', code: 'notCreator' });
      return;
    }
    if (room.phase !== 'lobby') {
      this.options.send(connection, { type: 'error', code: 'roomStarted' });
      return;
    }
    if (room.players.length < 2) {
      this.options.send(connection, { type: 'error', code: 'notEnoughPlayers' });
      return;
    }
    room.phase = 'placement';
    room.phaseEndsAt = this.options.clock.now() + this.placementMs(room);
    this.scheduleTimer(room, () => { this.autoStart(room); });
    this.log('placementStarted', { room: this.options.security.roomLabel(room.id) });
    this.broadcastRoom(room);
    this.persist(room);
  }

  private chooseStart(connection: string, message: Extract<ClientMessageV2, { type: 'chooseStart' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.phase !== 'placement') {
      this.options.send(connection, { type: 'error', code: 'wrongPhase' });
      return;
    }
    const map = this.mapOf(room);
    if (message.startIndex < 0 || message.startIndex >= map.startPositions.length) {
      this.options.send(connection, { type: 'placement', result: 'refused', startIndex: player.startIndex });
      return;
    }
    const taken = room.players.some((p) => p.startIndex === message.startIndex && p.id !== player.id);
    if (taken) {
      this.options.send(connection, { type: 'placement', result: 'refused', startIndex: player.startIndex });
      return;
    }
    player.startIndex = message.startIndex;
    this.options.send(connection, { type: 'placement', result: 'accepted', startIndex: message.startIndex });
    this.broadcastRoom(room);
    this.persist(room);
  }

  private setReady(connection: string, message: Extract<ClientMessageV2, { type: 'setReady' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.phase !== 'placement') {
      this.options.send(connection, { type: 'error', code: 'wrongPhase' });
      return;
    }
    player.ready = message.ready && player.startIndex >= 0;
    if (this.allReady(room)) this.startGame(room);
    else this.broadcastRoom(room);
    this.persist(room);
  }

  private allReady(room: RoomV2): boolean {
    return room.players.every((p) => p.ready);
  }

  private autoStart(room: RoomV2): void {
    // Positions non choisies : attribution au hasard parmi les libres.
    const map = this.mapOf(room);
    const free = Array.from({ length: map.startPositions.length }, (_, i) => i);
    for (const player of room.players) {
      if (player.startIndex >= 0) {
        const at = free.indexOf(player.startIndex);
        if (at >= 0) free.splice(at, 1);
      }
    }
    for (const player of room.players) {
      if (player.startIndex < 0 && free.length > 0) {
        const pick = free.shift();
        if (pick !== undefined) player.startIndex = pick;
      }
      player.ready = true;
    }
    this.startGame(room);
  }

  private startGame(room: RoomV2): void {
    const map = this.mapOf(room);
    const players = room.players.map((p) => ({ id: p.id, startIndex: p.startIndex }));
    const result = createGameV2(map, players, room.seed, {
      turnLimit: null,
      combatRandomness: true,
    });
    if (!result.ok) {
      this.log('internalError', { room: this.options.security.roomLabel(room.id), code: result.error.code });
      room.phase = 'ended';
      this.broadcastRoom(room);
      return;
    }
    room.state = result.state;
    room.phase = 'playing';
    room.battles = null;
    room.pending = new Map(room.players.map((p) => [p.id, [] as OrderV2[]]));
    room.rejected = new Map(room.players.map((p) => [p.id, [] as OrderErrorCodeV2[]]));
    room.phaseEndsAt = this.nextResolution(room);
    this.scheduleTimer(room, () => { this.resolveTurn(room); });
    this.log('gameStarted', { room: this.options.security.roomLabel(room.id) });
    this.broadcastRoom(room);
    this.persist(room);
    this.saveTurn(room, room.state);
  }

  private nextResolution(room: RoomV2): number {
    if (room.mode === 'async') return nextResolution(this.options.clock.now());
    return this.options.clock.now() + this.turnMs(room);
  }

  // -------------------------------------------------------------------------------------------
  // Ordres
  // -------------------------------------------------------------------------------------------

  private order(connection: string, message: Extract<ClientMessageV2, { type: 'move' | 'recruit' | 'battleChoice' | 'build' | 'buildLight' | 'demolish' | 'merge' | 'split' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.phase !== 'playing' || room.state === null) {
      this.options.send(connection, { type: 'error', code: 'wrongPhase' });
      return;
    }
    const order: OrderV2 = this.toOrder(message, player.id);
    const result = applyOrderV2(this.mapOf(room), room.state, order);
    if (!result.ok) {
      this.options.send(connection, { type: 'order', result: 'rejected', code: result.error.code });
      return;
    }
    room.state = result.state;
    const list = room.pending.get(player.id) ?? [];
    room.pending.set(player.id, [...list, order]);
    this.options.send(connection, { type: 'order', result: 'accepted' });
    this.sendGame(room, player);
    this.persist(room);
  }

  private toOrder(message: Extract<ClientMessageV2, { type: 'move' | 'recruit' | 'battleChoice' | 'build' | 'buildLight' | 'demolish' | 'merge' | 'split' }>, playerId: PlayerId): OrderV2 {
    switch (message.type) {
      case 'move':
        return {
          type: 'move',
          player: playerId,
          battalion: message.battalion,
          destination: message.destination,
          waypoints: message.waypoints,
          arrivalPosture: message.arrivalPosture,
          fleeThreshold: message.fleeThreshold,
        };
      case 'recruit':
        return { type: 'recruit', player: playerId, men: message.men, at: message.at };
      case 'battleChoice':
        return { type: 'battleChoice', player: playerId, battalion: message.battalion, choice: message.choice };
      case 'build':
        return { type: 'build', player: playerId, building: message.building, zone: message.zone };
      case 'buildLight':
        return { type: 'buildLight', player: playerId, battalion: message.battalion, structure: message.structure, zone: message.zone };
      case 'demolish':
        return message.battalion === undefined
          ? { type: 'demolish', player: playerId, zone: message.zone }
          : { type: 'demolish', player: playerId, zone: message.zone, battalion: message.battalion };
      case 'merge':
        return { type: 'merge', player: playerId, battalion: message.battalion, into: message.into };
      case 'split':
        return { type: 'split', player: playerId, battalion: message.battalion, share: message.share };
      default:
        throw new Error('ordre inconnu');
    }
  }

  // -------------------------------------------------------------------------------------------
  // Chat
  // -------------------------------------------------------------------------------------------

  private chat(connection: string, message: Extract<ClientMessageV2, { type: 'say' | 'emoji' | 'ping' }>): void {
    const { room, player } = this.requireBinding(connection);
    if (room.phase !== 'playing') {
      this.options.send(connection, { type: 'error', code: 'wrongPhase' });
      return;
    }
    const now = this.options.clock.now();
    if (message.type === 'ping') {
      if (now - player.lastPingAt < gameConfig.communication.realtimePingCooldownSeconds * 1000) {
        this.options.send(connection, { type: 'error', code: 'pingCooldown' });
        return;
      }
      player.lastPingAt = now;
    } else {
      if (now - player.lastMessageAt < gameConfig.communication.realtimeMessageCooldownSeconds * 1000) {
        this.options.send(connection, { type: 'error', code: 'messageCooldown' });
        return;
      }
      player.lastMessageAt = now;
    }
    const chat: ChatViewV2 =
      message.type === 'say'
        ? { kind: 'say', from: player.id, phrase: message.phrase, to: message.to }
        : message.type === 'emoji'
          ? { kind: 'emoji', from: player.id, emoji: message.emoji, to: message.to }
          : { kind: 'ping', from: player.id, zone: message.zone, phrase: message.phrase };
    this.relayChat(room, player, chat);
  }

  private relayChat(room: RoomV2, from: PlayerV2, chat: ChatViewV2): void {
    // Un ping est vu de ses alliés seulement ; une phrase/emoji a un destinataire (ou tous).
    const allies = new Set(
      room.state?.diplomacy.pacts
        .filter((pact) => pact.kind === 'alliance' && (pact.a === this.playerIndex(room, from.id) || pact.b === this.playerIndex(room, from.id)))
        .map((pact) => (pact.a === this.playerIndex(room, from.id) ? pact.b : pact.a)) ?? [],
    );
    let recipients: PlayerV2[];
    if (chat.kind === 'ping') {
      recipients = room.players.filter(
        (p) => p.id === from.id || allies.has(this.playerIndex(room, p.id)),
      );
    } else {
      recipients = chat.to === null ? room.players : room.players.filter((p) => p.id === chat.to);
    }
    for (const player of recipients) {
      if (player.connection) {
        this.options.send(player.connection, { type: 'chat', chat });
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Résolution du tour
  // -------------------------------------------------------------------------------------------

  private resolveTurn(room: RoomV2): void {
    if (room.phase !== 'playing' || room.state === null) return;
    const map = this.mapOf(room);
    // Ordres des bots.
    for (const player of room.players) {
      if (player.bot !== null || (player.connection === null && !player.left)) {
        const role: BotRoleV2 = player.bot ?? 'guardian';
        const botOrders = decideV2(map, room.state, this.playerIndex(room, player.id), role);
        for (const order of botOrders) {
          const result = applyOrderV2(map, room.state, order);
          if (result.ok) {
            room.state = result.state;
            const list = room.pending.get(player.id) ?? [];
            room.pending.set(player.id, [...list, order]);
          }
        }
      }
    }
    // Résolution du tour : ordres en attente + avancée.
    const allOrders: OrderV2[] = [];
    for (const orders of room.pending.values()) allOrders.push(...orders);
    const result = advanceTurnV2(map, room.state, allOrders);
    room.state = result.state;
    room.battles = result.battles;
    room.rejected = new Map(
      room.players.map((p) => [
        p.id,
        (result.rejected.filter((r) => r.order.player === p.id).map((r) => r.error.code)),
      ]),
    );
    room.pending = new Map(room.players.map((p) => [p.id, [] as OrderV2[]]));
    if (room.state.outcome !== null) {
      room.phase = 'ended';
      room.endedAt = this.options.clock.now();
      this.log('gameEnded', { room: this.options.security.roomLabel(room.id) });
      this.broadcastRoom(room);
      this.persist(room);
      this.saveTurn(room, room.state);
      return;
    }
    room.phaseEndsAt = this.nextResolution(room);
    this.scheduleTimer(room, () => { this.resolveTurn(room); });
    this.broadcastRoom(room);
    this.persist(room);
    this.saveTurn(room, room.state);
  }

  private playerIndex(room: RoomV2, playerId: PlayerId): number {
    return room.players.findIndex((p) => p.id === playerId);
  }

  // -------------------------------------------------------------------------------------------
  // Vues et diffusion
  // -------------------------------------------------------------------------------------------

  private roomView(room: RoomV2, player: PlayerV2): RoomViewV2 {
    return {
      id: room.id,
      map: room.map,
      maxPlayers: room.maxPlayers,
      turnSeconds: room.turnSeconds,
      mode: room.mode,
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
      phaseEndsInMs: room.phaseEndsAt === null ? null : Math.max(0, room.phaseEndsAt - this.options.clock.now()),
      phaseEndsAt: room.phaseEndsAt,
      yourStart: player.startIndex,
    };
  }

  private sendGame(room: RoomV2, player: PlayerV2): void {
    if (room.state === null) return;
    const map = this.mapOf(room);
    const view: GameViewV2 = viewForV2(map, room.state, player.id, room.battles);
    const pending = (room.pending.get(player.id) ?? []).map((order) => this.pendingView(order));
    const rejected = room.rejected.get(player.id) ?? [];
    this.options.send(player.connection ?? '', {
      type: 'game',
      view,
      nextTurnInMs: room.phaseEndsAt === null ? null : Math.max(0, room.phaseEndsAt - this.options.clock.now()),
      nextTurnAt: room.phaseEndsAt,
      now: this.options.clock.now(),
      pending,
      rejected,
    });
  }

  private pendingView(order: OrderV2): import('@rip/shared').PendingOrderViewV2 {
    switch (order.type) {
      case 'move':
        return { type: 'move', battalion: order.battalion, path: order.waypoints, arrivalPosture: order.arrivalPosture };
      case 'recruit':
        return { type: 'recruit', men: order.men, at: order.at };
      case 'battleChoice':
        return { type: 'battleChoice', battalion: order.battalion, choice: order.choice };
      case 'build':
        return { type: 'build', building: order.building, zone: order.zone };
      case 'buildLight':
        return { type: 'buildLight', battalion: order.battalion, structure: order.structure, zone: order.zone };
      case 'demolish':
        return { type: 'demolish', zone: order.zone, battalion: order.battalion ?? null };
      case 'merge':
        return { type: 'merge', battalion: order.battalion, into: order.into };
      case 'split':
        return { type: 'split', battalion: order.battalion, share: order.share };
    }
  }

  private broadcastRoom(room: RoomV2): void {
    for (const player of room.players) {
      if (player.connection) {
        this.options.send(player.connection, { type: 'room', room: this.roomView(room, player) });
        this.sendGame(room, player);
      }
    }
  }

  // -------------------------------------------------------------------------------------------
  // Minuteries et persistance
  // -------------------------------------------------------------------------------------------

  private scheduleTimer(room: RoomV2, callback: () => void): void {
    const delay = room.phaseEndsAt === null ? 0 : Math.max(0, room.phaseEndsAt - this.options.clock.now());
    room.timer = this.options.clock.setTimeout(callback, delay);
  }

  private cancelTimer(room: RoomV2): void {
    if (room.timer) {
      this.options.clock.clearTimeout(room.timer);
      room.timer = null;
    }
  }

  private refreshExpiry(room: RoomV2): void {
    if (room.expiry) {
      this.options.clock.clearTimeout(room.expiry);
      room.expiry = null;
    }
    const connected = room.players.some((p) => p.connection !== null);
    if (!connected && room.phase !== 'ended') {
      room.expiry = this.options.clock.setTimeout(() => {
        this.rooms.delete(room.id);
        this.log('roomClosed', { room: this.options.security.roomLabel(room.id) });
      }, gameConfig.server.emptyRoomRetentionSeconds * 1000);
    }
  }

  private persist(room: RoomV2): void {
    if (!this.options.store) return;
    const stored = this.toStored(room);
    this.writes = this.writes
      .then(() => { void this.options.store?.saveRoom(stored); })
      .catch(() => {
        this.log('storeError', { room: this.options.security.roomLabel(room.id) });
      });
  }

  private saveTurn(room: RoomV2, state: GameStateV2): void {
    if (!this.options.store) return;
    const turn = state.turn;
    const stored: import('./storeV2.ts').StoredTurnV2 = { turn, state, orders: [] };
    const events = state.log.filter((event) => event.turn === turn);
    this.writes = this.writes
      .then(() => { void this.options.store?.saveTurn(room.id, stored, events); })
      .catch(() => {
        this.log('storeError', { room: this.options.security.roomLabel(room.id) });
      });
  }

  private toStored(room: RoomV2): Omit<StoredRoomV2, 'state'> {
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
        startIndex: p.startIndex,
        ready: p.ready,
        left: p.left,
        lastSeenAt: p.lastSeenAt,
        bot: p.bot,
      })),
      pending: [...room.pending.values()].flat(),
      lastTurn: room.battles
        ? { battles: room.battles, rejected: Object.fromEntries(room.rejected) }
        : null,
      pings: {},
      endedAt: room.endedAt,
    };
  }

  private rebuildRoom(stored: StoredRoomV2): RoomV2 {
    const room: RoomV2 = {
      id: stored.id,
      seed: stored.seed,
      mode: stored.mode,
      map: stored.map,
      maxPlayers: stored.maxPlayers,
      turnSeconds: stored.turnSeconds,
      creator: stored.creator,
      phase: stored.phase,
      players: stored.players.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        tokenDigest: p.tokenDigest,
        connection: null,
        ready: p.ready,
        startIndex: p.startIndex,
        left: p.left,
        lastPingAt: 0,
        lastMessageAt: 0,
        lastSeenAt: p.lastSeenAt,
        bot: p.bot,
      })),
      nextPlayerNumber: stored.nextPlayerNumber,
      timer: null,
      phaseEndsAt: stored.phaseEndsAt,
      expiry: null,
      state: stored.state,
      battles: stored.lastTurn?.battles ?? null,
      pending: new Map(stored.players.map((p) => [p.id, [] as OrderV2[]])),
      rejected: new Map(stored.players.map((p) => [p.id, stored.lastTurn?.rejected[p.id] ?? [] as readonly OrderErrorCodeV2[]])),
      endedAt: stored.endedAt,
    };
    // Reprogramme la résolution si la partie est en cours.
    if (room.phase === 'playing' && room.state !== null && room.state.outcome === null) {
      room.phaseEndsAt = this.nextResolution(room);
      this.scheduleTimer(room, () => { this.resolveTurn(room); });
    }
    return room;
  }

  private send(connection: string, message: ServerMessageV2): void {
    if (connection) this.options.send(connection, message);
  }
}

export type { RoomOptions, GameMode, MapId, PublicEventV2 };
