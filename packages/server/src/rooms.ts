/**
 * Salons et parties en mémoire (jalon M4). Indépendant de Socket.io : chaque connexion a un
 * identifiant, les messages arrivent déjà validés (`parseClientMessage`) et repartent par `send`.
 *
 * Cycle d'un salon : `lobby` (attente) → `placement` (QG secrets) → `playing` (un tour toutes
 * les 30 s) → `ended` (classement). Toutes les règles de jeu viennent de `@rip/shared`.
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
  viewFor,
  type ChatView,
  type BattalionTrack,
  type CombatReport,
  type StructureEvent,
  type CellCoord,
  type ClientMessage,
  type GameState,
  type Order,
  type OrderErrorCode,
  type PendingOrderView,
  type PlayerId,
  type RoomPhase,
  type RoomView,
  type ServerErrorCode,
  type ServerMessage,
  type SimMap,
} from '@rip/shared';
import type { Clock, TimerHandle } from './clock.ts';
import { randomId, randomSeed, roomLabel, tokenDigest, tokenMatches } from './security.ts';

interface Player {
  readonly id: PlayerId;
  readonly name: string;
  /** Empreinte du jeton de session ; `null` après un départ volontaire. */
  tokenDigest: Buffer | null;
  connection: string | null;
  ready: boolean;
  /** QG proposé pendant le placement (index de cellule). */
  hq: number | null;
  left: boolean;
  /** Heure (ms) du dernier ping et de la dernière phrase ou emoji (limites de fréquence). */
  lastPingAt: number;
  lastMessageAt: number;
}

interface Room {
  readonly id: string;
  readonly seed: number;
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
}

interface Binding {
  readonly room: Room;
  readonly player: Player;
}

export type RoomEvent =
  'roomCreated' | 'placementStarted' | 'gameStarted' | 'gameEnded' | 'roomClosed' | 'hqUnplaced';

export interface RoomManagerOptions {
  readonly map: SimMap;
  readonly clock: Clock;
  readonly send: (connection: string, message: ServerMessage) => void;
  /** Divise la durée des tours (développement et tests de bout en bout). */
  readonly timeScale?: number | undefined;
  /** Divise la durée du placement (par défaut comme `timeScale`). */
  readonly placementTimeScale?: number | undefined;
  /** Graine des parties (par défaut tirée par `node:crypto`). */
  readonly seed?: (() => number) | undefined;
  /** Journal d'évènements : jamais de jeton, et le salon par une étiquette courte. */
  readonly log?: ((event: RoomEvent, details: Record<string, string | number>) => void) | undefined;
}

export class RoomManager {
  private readonly rooms = new Map<string, Room>();
  private readonly connections = new Map<string, Binding | null>();
  private readonly options: RoomManagerOptions;
  private readonly timeScale: number;
  private readonly placementTimeScale: number;

  constructor(options: RoomManagerOptions) {
    this.options = options;
    this.timeScale = options.timeScale ?? 1;
    this.placementTimeScale = options.placementTimeScale ?? this.timeScale;
  }

  get roomCount(): number {
    return this.rooms.size;
  }

  private get turnMs(): number {
    return (gameConfig.clock.realtime.turnSeconds * 1000) / this.timeScale;
  }

  private get placementMs(): number {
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
      this.broadcastRoom(binding.room);
      this.refreshExpiry(binding.room);
    }
  }

  /** Arrête toutes les minuteries (fermeture du serveur). */
  dispose(): void {
    for (const room of [...this.rooms.values()]) this.closeRoom(room);
    this.connections.clear();
  }

  handle(connection: string, message: ClientMessage): void {
    if (!this.connections.has(connection)) return;
    const binding = this.connections.get(connection) ?? null;
    switch (message.type) {
      case 'createRoom':
        if (binding) {
          this.error(connection, 'alreadyInRoom');
          return;
        }
        this.createRoom(connection, message.name);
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

  private createRoom(connection: string, name: string): void {
    if (this.rooms.size >= gameConfig.server.maxRooms) {
      this.error(connection, 'serverFull');
      return;
    }
    let id = randomId(gameConfig.server.roomIdBytes);
    while (this.rooms.has(id)) id = randomId(gameConfig.server.roomIdBytes);
    const room: Room = {
      id,
      seed: (this.options.seed ?? randomSeed)(),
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
    };
    this.rooms.set(id, room);
    this.addPlayer(connection, room, name);
    this.options.log?.('roomCreated', { room: roomLabel(id) });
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
    if (room.players.length >= gameConfig.players.max) {
      this.error(connection, 'roomFull');
      return;
    }
    this.addPlayer(connection, room, name);
  }

  private addPlayer(connection: string, room: Room, name: string): void {
    const token = randomId(gameConfig.server.sessionTokenBytes);
    const player: Player = {
      id: `p${String(room.nextPlayerNumber++)}` as PlayerId,
      name,
      tokenDigest: tokenDigest(token),
      connection,
      ready: false,
      hq: null,
      left: false,
      lastPingAt: -Infinity,
      lastMessageAt: -Infinity,
    };
    if (room.players.length === 0) room.creator = player.id;
    room.players.push(player);
    this.connections.set(connection, { room, player });
    this.send(connection, { type: 'session', roomId: room.id, playerId: player.id, token });
    this.broadcastRoom(room);
    this.refreshExpiry(room);
  }

  private resume(connection: string, roomId: string, token: string): void {
    const room = this.rooms.get(roomId);
    const player = room?.players.find((p) => tokenMatches(token, p.tokenDigest));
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
    this.connections.set(connection, { room, player });
    this.send(connection, { type: 'session', roomId: room.id, playerId: player.id, token });
    this.broadcastRoom(room);
    if (room.state) this.sendGame(room, player);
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
    room.phase = 'placement';
    this.schedule(room, this.placementMs, () => {
      this.endPlacement(room);
    });
    this.options.log?.('placementStarted', {
      room: roomLabel(room.id),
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
    if (!canPlaceHq(this.options.map, cell, others)) {
      // Refus générique : ni la cause ni la position d'un autre QG.
      this.send(connection, { type: 'placement', result: 'refused', hq: this.hqCoord(player) });
      return;
    }
    player.hq = cellIndex(this.options.map, cell);
    const wasReady = player.ready;
    player.ready = false;
    this.send(connection, { type: 'placement', result: 'accepted', hq: this.hqCoord(player) });
    if (wasReady) this.broadcastRoom(room);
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
  }

  private everyoneReady(room: Room): boolean {
    const active = room.players.filter((p) => !p.left);
    return active.length > 0 && active.every((p) => p.ready);
  }

  private hqCoord(player: Player): CellCoord | null {
    return player.hq === null ? null : cellCoord(this.options.map, player.hq);
  }

  /** Fin du placement : QG manquants posés au hasard (graine du salon), puis création. */
  private endPlacement(room: Room): void {
    if (room.phase !== 'placement') return;
    this.cancelTimer(room);
    const { map } = this.options;
    const active = room.players.filter((p) => !p.left);
    const hqs = autoPlaceHqs(
      map,
      active.map((p) => p.hq),
      room.seed,
    );
    const setups = active.flatMap((player, i) => {
      const hq = hqs[i] ?? null;
      if (hq === null) {
        this.options.log?.('hqUnplaced', { room: roomLabel(room.id), player: player.id });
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
    this.options.log?.('gameStarted', { room: roomLabel(room.id), players: setups.length });
    this.scheduleTurn(room);
    this.broadcastRoom(room);
    this.broadcastGame(room);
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
    const { state } = room;
    if (room.phase !== 'playing' || !state || player.left) {
      this.error(connection, 'wrongPhase');
      return;
    }
    if (!state.players.some((p) => p.id === player.id)) {
      this.error(connection, 'wrongPhase');
      return;
    }
    const order: Order = { ...message, player: player.id };
    const pending = room.pending.get(player.id) ?? [];
    // L'ordre est validé contre l'état qu'il trouvera au prochain tour : celui-ci plus les ordres
    // déjà acceptés du même joueur (les ordres d'un joueur ne dépendent pas de ceux des autres).
    let preview = state;
    for (const accepted of pending) {
      const result = applyOrder(this.options.map, preview, accepted);
      if (result.ok) preview = result.state;
    }
    const result = applyOrder(this.options.map, preview, order);
    if (!result.ok) {
      this.send(connection, { type: 'order', result: 'rejected', code: result.error.code });
      return;
    }
    room.pending.set(player.id, [...pending, order]);
    this.send(connection, { type: 'order', result: 'accepted' });
    this.sendGame(room, player);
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
      const { width, height } = this.options.map;
      const { x, y } = message.cell;
      if (x < 0 || y < 0 || x >= width || y >= height) {
        this.error(connection, 'malformed');
        return;
      }
      if (now - player.lastPingAt < realtimePingCooldownSeconds * 1000) {
        this.error(connection, 'pingCooldown');
        return;
      }
      player.lastPingAt = now;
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
      const result = applyOrder(this.options.map, preview, order);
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

  private scheduleTurn(room: Room): void {
    this.schedule(room, this.turnMs, () => {
      this.resolveTurn(room);
    });
  }

  private resolveTurn(room: Room): void {
    const { state } = room;
    if (room.phase !== 'playing' || !state) return;
    room.timer = null;
    room.phaseEndsAt = null;
    // Ordre déterministe : joueurs dans l'ordre de la partie, puis ordres dans l'ordre d'arrivée.
    const orders = state.players.flatMap((p) => room.pending.get(p.id) ?? []);
    room.pending.clear();
    const result = advanceTurn(this.options.map, state, orders);
    room.state = result.state;
    room.tracks = result.tracks;
    room.combats = result.combats;
    room.structureEvents = result.structures;
    room.rejected = new Map();
    for (const rejected of result.rejected) {
      const codes = room.rejected.get(rejected.order.player) ?? [];
      room.rejected.set(rejected.order.player, [...codes, rejected.error.code]);
    }
    if (isGameOver(result.state)) {
      room.phase = 'ended';
      this.options.log?.('gameEnded', { room: roomLabel(room.id), turn: result.state.turn });
      this.broadcastRoom(room);
    } else {
      this.scheduleTurn(room);
    }
    this.broadcastGame(room);
  }

  // -------------------------------------------------------------------------------------------
  // Minuteries, durée de vie, envois
  // -------------------------------------------------------------------------------------------

  private schedule(room: Room, ms: number, callback: () => void): void {
    this.cancelTimer(room);
    room.phaseEndsAt = this.options.clock.now() + ms;
    room.timer = this.options.clock.setTimeout(callback, ms);
  }

  private cancelTimer(room: Room): void {
    if (room.timer) this.options.clock.clearTimeout(room.timer);
    room.timer = null;
    room.phaseEndsAt = null;
  }

  /** Un salon sans joueur connecté est supprimé après `emptyRoomRetentionSeconds`. */
  private refreshExpiry(room: Room): void {
    const anyoneConnected = room.players.some((p) => p.connection !== null);
    if (anyoneConnected) {
      if (room.expiry) this.options.clock.clearTimeout(room.expiry);
      room.expiry = null;
    } else if (!room.expiry) {
      room.expiry = this.options.clock.setTimeout(() => {
        room.expiry = null;
        this.closeRoom(room);
      }, gameConfig.server.emptyRoomRetentionSeconds * 1000);
    }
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
      this.options.log?.('roomClosed', { room: roomLabel(room.id) });
    }
  }

  private roomView(room: Room, player: Player): RoomView {
    const { phaseEndsAt } = room;
    return {
      id: room.id,
      phase: room.phase,
      creator: room.creator,
      you: player.id,
      players: room.players.map((p, color) => ({
        id: p.id,
        name: p.name,
        color,
        connected: p.connection !== null,
        ready: p.ready,
        left: p.left,
      })),
      phaseEndsInMs:
        phaseEndsAt === null ? null : Math.max(0, phaseEndsAt - this.options.clock.now()),
      yourHq: this.hqCoord(player),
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
        this.options.map,
        state,
        player.id,
        room.tracks,
        room.combats,
        room.structureEvents,
      ),
      nextTurnInMs:
        phaseEndsAt === null ? null : Math.max(0, phaseEndsAt - this.options.clock.now()),
      pending: this.pendingViews(room, state, player),
      rejected: room.rejected.get(player.id) ?? [],
    });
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
