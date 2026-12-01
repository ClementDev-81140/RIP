/**
 * Contrat commun des `GameStore` : joué sur l'implémentation en mémoire (`store.test.ts`, CI) et
 * sur PostgreSQL (`store.pg.test.ts`, à part, avec `DATABASE_URL`).
 */
import {
  advanceTurn,
  canPlaceHq,
  cellCoord,
  createGame,
  type GameState,
  type PlayerId,
  type PublicEvent,
} from '@rip/shared';
import { afterAll, describe, expect, it } from 'vitest';
import { loadMap } from '../map.ts';
import type { GameStore, StoredRoom } from '../store.ts';

/** Grésigne, 4 joueurs, tours de 60 s, couleurs 5 et 2 : rien des valeurs par défaut (M10-bis). */
const map = loadMap('gresigne');

function firstHqs(): { id: PlayerId; hq: { x: number; y: number } }[] {
  const chosen: number[] = [];
  for (let i = 10 * map.width + 10; i < map.size && chosen.length < 2; i += 7) {
    if (canPlaceHq(map, cellCoord(map, i), chosen)) chosen.push(i);
  }
  return chosen.map((cell, i) => ({
    id: `p${String(i + 1)}` as PlayerId,
    hq: cellCoord(map, cell),
  }));
}

function initialState(): GameState {
  const created = createGame(map, firstHqs(), 42);
  if (!created.ok) throw new Error('Mise en place impossible.');
  return created.state;
}

const ROOM: Omit<StoredRoom, 'state'> = {
  id: 'salle-de-test-contrat-0001',
  seed: 42,
  mode: 'async',
  map: 'gresigne',
  maxPlayers: 4,
  turnSeconds: 60,
  phase: 'playing',
  creator: 'p1' as PlayerId,
  nextPlayerNumber: 3,
  phaseEndsAt: Date.UTC(2026, 11, 1, 8, 0),
  players: [
    {
      id: 'p1' as PlayerId,
      name: 'Ana',
      color: 5,
      tokenDigest: 'ab'.repeat(32),
      hq: 100,
      ready: true,
      left: false,
      lastSeenAt: null,
      bot: null,
    },
    {
      id: 'p2' as PlayerId,
      name: 'Bruno',
      color: 2,
      tokenDigest: null,
      hq: 200,
      ready: true,
      left: true,
      lastSeenAt: Date.UTC(2026, 10, 30, 21, 0),
      bot: { personality: 'strategist', difficulty: 'hard' },
    },
  ],
  pending: [{ type: 'expand', player: 'p1' as PlayerId, target: { x: 1, y: 2 }, share: 0.25 }],
  lastTurn: null,
  pings: { p1: 2 },
  endedAt: null,
};

export function storeContract(name: string, make: () => GameStore): void {
  describe(`GameStore : ${name}`, () => {
    const store = make();
    afterAll(() => store.close());

    it('garde le salon, ses joueurs et ses ordres en attente ; l’état vient du dernier tour', async () => {
      await store.deleteRoom(ROOM.id);
      await store.saveRoom(ROOM);
      let [room] = (await store.loadRooms()).filter((r) => r.id === ROOM.id);
      expect(room).toEqual({ ...ROOM, state: null });

      const state0 = initialState();
      const event: PublicEvent = { kind: 'pactSigned', turn: 1, a: 0, b: 1, pact: 'alliance' };
      await store.saveTurn(ROOM.id, { turn: 0, state: state0, orders: [] }, []);
      const { state: state1 } = advanceTurn(map, state0, ROOM.pending);
      await store.saveTurn(ROOM.id, { turn: 1, state: state1, orders: ROOM.pending }, [event]);
      [room] = (await store.loadRooms()).filter((r) => r.id === ROOM.id);
      expect(room?.state).toEqual(state1);
      expect((await store.loadTurns(ROOM.id)).map((t) => [t.turn, t.orders.length])).toEqual([
        [0, 0],
        [1, 1],
      ]);
      expect(await store.loadEvents(ROOM.id)).toEqual([event]);
    });

    it('remplace joueurs et ordres à chaque écriture ; garde le dernier tour pour le rejeu', async () => {
      const lastTurn = {
        tracks: [{ id: 1, owner: 0, cells: [5, 6, 7] }],
        combats: [],
        structureEvents: [],
        rejected: { p1: ['notEnoughMoney' as const] },
      };
      await store.saveRoom({
        ...ROOM,
        players: ROOM.players.slice(0, 1),
        pending: [],
        lastTurn: lastTurn as unknown as StoredRoom['lastTurn'],
        phase: 'ended',
        endedAt: Date.UTC(2026, 11, 2, 15, 0),
      });
      const [room] = (await store.loadRooms()).filter((r) => r.id === ROOM.id);
      expect(room?.players.map((p) => p.name)).toEqual(['Ana']);
      expect(room?.pending).toEqual([]);
      expect(room?.lastTurn).toEqual(lastTurn);
      expect(room?.endedAt).toBe(Date.UTC(2026, 11, 2, 15, 0));
    });

    it('supprime un salon avec tout son historique', async () => {
      await store.deleteRoom(ROOM.id);
      expect((await store.loadRooms()).some((r) => r.id === ROOM.id)).toBe(false);
      expect(await store.loadTurns(ROOM.id)).toEqual([]);
      expect(await store.loadEvents(ROOM.id)).toEqual([]);
    });
  });
}
