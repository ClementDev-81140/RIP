/**
 * Test d'intégration PostgreSQL, hors CI : `pnpm --filter @rip/server test:pg` avec
 * `DATABASE_URL` (base migrée par `db:migrate`). Sans la variable, il est sauté.
 */
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { PrismaGameStore } from './prismaStore.ts';
import { DEFAULT_ROOM, Harness } from './testing/harness.ts';
import { storeContract } from './testing/storeContract.ts';

const url = process.env.DATABASE_URL;
const HOUR = 3_600_000;
// Mardi 1er décembre 2026, 10 h 20 à Paris (UTC+1).
const START = Date.UTC(2026, 11, 1, 9, 20);

describe.skipIf(url === undefined)('PostgreSQL', () => {
  storeContract('PostgreSQL (Prisma)', () => new PrismaGameStore(url ?? ''));

  it('une partie asynchrone survit au redémarrage du serveur', async () => {
    const before = new PrismaGameStore(url ?? '');
    const first = new Harness(77, { mode: 'async', start: START, store: before });
    const a = first.connect();
    first.send(a, { type: 'createRoom', name: 'Ana', mode: 'async', ...DEFAULT_ROOM });
    const roomId = first.last(a, 'session')?.roomId ?? '';
    first.send(a, { type: 'launch' });
    first.send(a, { type: 'chooseStart', startIndex: 0 });
    first.send(a, { type: 'setReady', ready: true });
    const b = first.connect();
    first.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
    first.send(b, { type: 'chooseStart', startIndex: 1 });
    first.send(b, { type: 'setReady', ready: true });
    first.clock.advance(DEFAULT_ROOM.turnSeconds * 1000);
    expect(first.game(a).turn).toBe(1);
    await first.rooms.flush();
    const savedBefore = await before.loadTurns(roomId);
    const token = first.last(a, 'session')?.token ?? '';
    first.rooms.dispose();
    await before.close();

    // Nouveau processus, nouvelle connexion : reprise trois heures plus tard.
    const after = new PrismaGameStore(url ?? '');
    try {
      const clock = new ManualClock(START + DEFAULT_ROOM.turnSeconds * 1000 + 3 * HOUR);
      const second = new Harness(77, { mode: 'async', clock, store: after });
      second.rooms.restore(await after.loadRooms());
      const again = second.connect();
      second.send(again, { type: 'resume', roomId, token });
      expect(second.game(again).turn).toBe(1);
      await second.rooms.flush();
      const turns = await after.loadTurns(roomId);
      expect(turns.map((t) => t.turn)).toEqual([0, 1]);
      // Les tours d'avant l'arrêt sont relus à l'identique.
      expect(turns.slice(0, 1)).toEqual(savedBefore);
      const [room] = (await after.loadRooms()).filter((r) => r.id === roomId);
      expect(room?.state?.turn).toBe(1);
      second.rooms.dispose();
    } finally {
      await after.deleteRoom(roomId);
      await after.close();
    }
  });
});
