/**
 * Test d'intégration PostgreSQL, hors CI : `pnpm --filter @rip/server test:pg` avec
 * `DATABASE_URL` (base migrée par `db:migrate`). Sans la variable, il est sauté.
 */
import { gameConfig } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { PrismaGameStore } from './prismaStore.ts';
import { Harness } from './testing/harness.ts';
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
    const { a, roomId } = first.started();
    const token = first.last(a, 'session')?.token ?? '';
    first.send(a, { type: 'expand', target: { x: 40, y: 30 }, share: 0.25 });
    first.clock.advance(40 * 60_000);
    expect(first.game(a).turn).toBe(1);
    await first.rooms.flush();
    const savedBefore = await before.loadTurns(roomId);
    first.rooms.dispose();
    await before.close();

    // Nouveau processus, nouvelle connexion : reprise trois heures plus tard.
    const after = new PrismaGameStore(url ?? '');
    try {
      const clock = new ManualClock(START + 40 * 60_000 + 3 * HOUR);
      const second = new Harness(77, { mode: 'async', clock, store: after });
      second.rooms.restore(await after.loadRooms());
      const again = second.connect();
      second.send(again, { type: 'resume', roomId, token });
      expect(second.game(again).turn).toBe(4);
      await second.rooms.flush();
      const turns = await after.loadTurns(roomId);
      expect(turns.map((t) => t.turn)).toEqual([0, 1, 2, 3, 4]);
      // Les tours d'avant l'arrêt sont relus à l'identique, ordre du joueur compris.
      expect(turns.slice(0, 2)).toEqual(savedBefore);
      expect(turns[1]?.orders.map((o) => o.type)).toEqual(['expand']);
      const [room] = (await after.loadRooms()).filter((r) => r.id === roomId);
      expect(room?.state?.turn).toBe(4);
      expect(room?.state?.turn).toBeLessThan(gameConfig.clock.turnsPerGame);
      second.rooms.dispose();
    } finally {
      await after.deleteRoom(roomId);
      await after.close();
    }
  });
});
