/**
 * `GameStore` sur PostgreSQL avec Prisma (jalon M9, persistance conservée). La chaîne de
 * connexion vient de `DATABASE_URL` ; les tables sont créées par `pnpm --filter @rip/server
 * db:migrate`. Test d'intégration à part : `pnpm --filter @rip/server test:pg` (voir le README).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import type {
  BotProfile,
  BattleReport,
  GameState,
  Order,
  OrderErrorCode,
  PublicEvent,
} from '@rip/shared';
import { Prisma, PrismaClient } from './generated/prisma/client.ts';
import type {
  GameStore,
  StoredLastTurn,
  StoredPlayer,
  StoredRoom,
  StoredTurn,
} from './store.ts';

/** Valeur JSON pour Prisma : nos objets sont déjà sérialisables (états, ordres, évènements). */
const json = (value: unknown): Prisma.InputJsonValue => value as Prisma.InputJsonValue;
const date = (ms: number | null): Date | null => (ms === null ? null : new Date(ms));
const ms = (value: Date | null): number | null => (value === null ? null : value.getTime());

export class PrismaGameStore implements GameStore {
  private readonly prisma: PrismaClient;

  constructor(connectionString: string) {
    this.prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
  }

  async saveRoom(room: Omit<StoredRoom, 'state'>): Promise<void> {
    const data = {
      seed: room.seed,
      mode: room.mode,
      map: room.map,
      maxPlayers: room.maxPlayers,
      turnSeconds: room.turnSeconds,
      phase: room.phase,
      creator: room.creator,
      nextPlayerNumber: room.nextPlayerNumber,
      phaseEndsAt: date(room.phaseEndsAt),
      lastTurn: room.lastTurn === null ? Prisma.DbNull : json(room.lastTurn),
      extra: json({ pings: room.pings }),
      endedAt: date(room.endedAt),
    };
    await this.prisma.$transaction([
      this.prisma.room.upsert({
        where: { id: room.id },
        create: { id: room.id, ...data },
        update: data,
      }),
      this.prisma.player.deleteMany({ where: { roomId: room.id } }),
      this.prisma.player.createMany({
        data: room.players.map((player, position) => ({
          roomId: room.id,
          id: player.id,
          position,
          name: player.name,
          color: player.color,
          tokenDigest: player.tokenDigest,
          startIndex: player.startIndex,
          ready: player.ready,
          left: player.left,
          lastSeenAt: date(player.lastSeenAt),
          bot: player.bot === null ? Prisma.DbNull : { ...player.bot },
        })),
      }),
      this.prisma.pendingOrder.deleteMany({ where: { roomId: room.id } }),
      this.prisma.pendingOrder.createMany({
        data: room.pending.map((order, seq) => ({
          roomId: room.id,
          playerId: order.player,
          seq,
          order: json(order),
        })),
      }),
    ]);
  }

  async saveTurn(roomId: string, turn: StoredTurn, events: readonly PublicEvent[]): Promise<void> {
    const last = await this.prisma.event.findFirst({
      where: { roomId },
      orderBy: { seq: 'desc' },
      select: { seq: true },
    });
    const first = (last?.seq ?? -1) + 1;
    await this.prisma.$transaction([
      this.prisma.turn.upsert({
        where: { roomId_turn: { roomId, turn: turn.turn } },
        create: { roomId, turn: turn.turn, state: json(turn.state), orders: json(turn.orders) },
        update: { state: json(turn.state), orders: json(turn.orders) },
      }),
      this.prisma.event.createMany({
        data: events.map((event, i) => ({
          roomId,
          seq: first + i,
          turn: event.turn,
          event: json(event),
        })),
      }),
      this.prisma.room.update({ where: { id: roomId }, data: { turn: turn.turn } }),
    ]);
  }

  async loadRooms(): Promise<StoredRoom[]> {
    const rooms = await this.prisma.room.findMany({
      include: {
        players: { orderBy: { position: 'asc' } },
        orders: { orderBy: { seq: 'asc' } },
        turns: { orderBy: { turn: 'desc' }, take: 1 },
      },
    });
    return rooms.map((room) => {
      const extra = (room.extra ?? {}) as { pings?: Record<string, number> };
      const lastTurn = room.lastTurn as StoredLastTurn | null | undefined;
      return {
        id: room.id,
        seed: room.seed,
        mode: room.mode as StoredRoom['mode'],
        map: room.map as StoredRoom['map'],
        maxPlayers: room.maxPlayers,
        turnSeconds: room.turnSeconds,
        phase: room.phase as StoredRoom['phase'],
        creator: room.creator as StoredRoom['creator'],
        nextPlayerNumber: room.nextPlayerNumber,
        phaseEndsAt: ms(room.phaseEndsAt),
        players: room.players.map((player): StoredPlayer => ({
          id: player.id as StoredPlayer['id'],
          name: player.name,
          color: player.color,
          tokenDigest: player.tokenDigest,
          startIndex: player.startIndex,
          ready: player.ready,
          left: player.left,
          lastSeenAt: ms(player.lastSeenAt),
          bot: (player.bot ?? null) as BotProfile | null,
        })),
        pending: room.orders.map((row) => row.order as unknown as Order),
        lastTurn: lastTurn ?? null,
        pings: extra.pings ?? {},
        endedAt: ms(room.endedAt),
        state: (room.turns[0]?.state ?? null) as GameState | null,
      };
    });
  }

  async loadTurns(roomId: string): Promise<StoredTurn[]> {
    const turns = await this.prisma.turn.findMany({ where: { roomId }, orderBy: { turn: 'asc' } });
    return turns.map((row) => ({
      turn: row.turn,
      state: row.state as unknown as GameState,
      orders: row.orders as unknown as Order[],
    }));
  }

  async loadEvents(roomId: string): Promise<PublicEvent[]> {
    const events = await this.prisma.event.findMany({ where: { roomId }, orderBy: { seq: 'asc' } });
    return events.map((row) => row.event as unknown as PublicEvent);
  }

  async deleteRoom(roomId: string): Promise<void> {
    await this.prisma.room.deleteMany({ where: { id: roomId } });
  }

  async close(): Promise<void> {
    await this.prisma.$disconnect();
  }
}

/** Rexporté pour les tests de contrat de persistance. */
export type { StoredLastTurn, StoredPlayer, StoredRoom, StoredTurn };
export type { BattleReport, OrderErrorCode };
