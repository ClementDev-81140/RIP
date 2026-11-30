/**
 * Mode asynchrone et persistance (jalon M9) : tours à l'heure pile de 8 h à 22 h, nuit gelée,
 * partie complète sans personne de connecté, reprise après un redémarrage du serveur.
 */
import { gameConfig, type PlayerId } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { localTime } from './schedule.ts';
import { MemoryGameStore } from './store.ts';
import { Harness, TURN_MS } from './testing/harness.ts';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Instant d'une heure de Paris (UTC+1 l'hiver). */
function paris(y: number, m: number, d: number, h: number, min = 0): number {
  for (const offset of [1, 2]) {
    const at = Date.UTC(y, m - 1, d, h - offset, min);
    const local = localTime(at, 'Europe/Paris');
    if (local.hour === h && local.minute === min) return at;
  }
  throw new Error('Heure inexistante à Paris.');
}

const asyncHarness = (start: number, store?: MemoryGameStore) =>
  new Harness(1234, { mode: 'async', start, ...(store ? { store } : {}) });

describe('partie asynchrone', () => {
  it('le salon annonce son mode ; le placement dure une heure au plus', () => {
    const h = asyncHarness(paris(2026, 12, 1, 10, 0));
    const { a } = h.lobby();
    expect(h.room(a).mode).toBe('async');
    h.send(a, { type: 'launch' });
    expect(h.room(a).phaseEndsInMs).toBe(gameConfig.clock.async.placementMinutes * MINUTE);
  });

  it('un tour se résout à l’heure pile, pas avant', () => {
    const h = asyncHarness(paris(2026, 12, 1, 10, 20));
    const { a } = h.started();
    expect(h.last(a, 'game')?.nextTurnInMs).toBe(40 * MINUTE);
    h.clock.advance(39 * MINUTE);
    expect(h.game(a).turn).toBe(0);
    h.clock.advance(MINUTE);
    expect(h.game(a).turn).toBe(1);
    expect(h.last(a, 'game')?.nextTurnInMs).toBe(HOUR);
  });

  it('donne l’heure du tour (horloge du jeu) et le temps réel restant, horloge accélérée comprise', () => {
    const start = paris(2026, 12, 1, 10, 20);
    const h = new Harness(1234, { mode: 'async', start, scale: 3600 });
    const { a } = h.started();
    const message = h.last(a, 'game');
    // Une heure de jeu par seconde : le tour de 11 h tombe 40 min de jeu plus tard, 0,67 s réelle.
    expect(message?.nextTurnAt).toBe(start + 40 * MINUTE);
    expect(message?.nextTurnInMs).toBeCloseTo((40 * MINUTE) / 3600, 6);
    h.clock.advance(Math.ceil((40 * MINUTE) / 3600));
    expect(h.game(a).turn).toBe(1);
    expect(h.last(a, 'game')?.nextTurnAt).toBe(start + 100 * MINUTE);
  });

  it('la nuit est gelée : après le tour de 22 h, le suivant tombe à 9 h', () => {
    const h = asyncHarness(paris(2026, 12, 1, 21, 30));
    const { a } = h.started();
    h.clock.advance(30 * MINUTE);
    expect(h.game(a).turn).toBe(1);
    expect(h.last(a, 'game')?.nextTurnInMs).toBe(11 * HOUR);
    h.clock.advance(11 * HOUR - MINUTE);
    expect(h.game(a).turn).toBe(1);
    h.clock.advance(MINUTE);
    expect(h.game(a).turn).toBe(2);
  });

  it('se joue jusqu’au bout sans personne de connecté, puis la partie finie est purgée', async () => {
    const store = new MemoryGameStore();
    const h = asyncHarness(paris(2026, 12, 1, 10, 20), store);
    const { a, b, roomId } = h.started();
    // A lance une poussée puis tout le monde part : les ordres continuent sans lui.
    h.send(a, { type: 'expand', target: { x: 40, y: 30 }, share: 0.25 });
    h.rooms.disconnect(a);
    h.rooms.disconnect(b);
    for (let hour = 0; hour < 4 * 24; hour++) h.clock.advance(HOUR);
    await h.rooms.flush();
    const [room] = await store.loadRooms();
    expect(room?.phase).toBe('ended');
    expect(room?.state?.turn).toBe(gameConfig.clock.turnsPerGame);
    expect(room?.state?.outcome?.reason).toBe('ranking');
    // 12 tours le 1er (11 h à 22 h), 14 le 2, 10 le 3 : le dernier à 18 h, environ 2,3 jours.
    expect(room?.endedAt).toBe(paris(2026, 12, 3, 18));
    const turns = await store.loadTurns(roomId);
    expect(turns.map((t) => t.turn)).toEqual([...Array(37).keys()]);
    expect(turns[1]?.orders.some((o) => o.type === 'expand' && o.player === 'p1')).toBe(true);
    // Gardée 48 h pour le classement, puis effacée de la mémoire et de la base.
    h.clock.advance(gameConfig.server.endedRoomRetentionHours * HOUR);
    await h.rooms.flush();
    expect(h.rooms.roomCount).toBe(0);
    expect(await store.loadRooms()).toEqual([]);
  });

  it('limite les pings à 3 par tour', () => {
    const h = asyncHarness(paris(2026, 12, 1, 10, 20));
    const { a } = h.started();
    for (let i = 0; i < 4; i++) h.send(a, { type: 'ping', cell: { x: 5, y: 5 }, phrase: null });
    expect(h.messages(a).filter((m) => m.type === 'chat')).toHaveLength(3);
    expect(h.errors(a)).toEqual(['pingCooldown']);
    h.clock.advance(40 * MINUTE);
    h.send(a, { type: 'ping', cell: { x: 5, y: 5 }, phrase: null });
    expect(h.messages(a).filter((m) => m.type === 'chat')).toHaveLength(4);
  });
});

describe('redémarrage du serveur', () => {
  it('reprend une partie asynchrone sans perdre un tour, ordres en attente compris', async () => {
    const store = new MemoryGameStore();
    const start = paris(2026, 12, 1, 10, 20);
    const first = asyncHarness(start, store);
    const { a } = first.started();
    const token = first.last(a, 'session')?.token ?? '';
    first.send(a, { type: 'expand', target: { x: 40, y: 30 }, share: 0.25 });
    await first.rooms.flush();
    first.rooms.dispose();

    // Le serveur revient à 13 h 30 : les tours de 11 h, 12 h et 13 h sont rattrapés.
    const clock = new ManualClock(paris(2026, 12, 1, 13, 30));
    const second = new Harness(1234, { mode: 'async', clock, store });
    second.rooms.restore(await store.loadRooms());
    const again = second.connect();
    const [saved] = await store.loadRooms();
    second.send(again, { type: 'resume', roomId: saved?.id ?? '', token });
    expect(second.game(again).turn).toBe(3);
    expect(second.last(again, 'game')?.nextTurnInMs).toBe(30 * MINUTE);
    await second.rooms.flush();
    const turns = await store.loadTurns(saved?.id ?? '');
    expect(turns.map((t) => t.turn)).toEqual([0, 1, 2, 3]);
    expect(turns[1]?.orders.map((o) => o.type)).toEqual(['expand']);
    // La partie continue à l'heure pile.
    second.clock.advance(30 * MINUTE);
    expect(second.game(again).turn).toBe(4);
  });

  it('reprend une partie en temps réel : le tour échu se résout, la suivante 30 s après', async () => {
    const store = new MemoryGameStore();
    const first = new Harness(1234, { store, start: 1_000_000 });
    const { a, roomId } = first.started();
    const token = first.last(a, 'session')?.token ?? '';
    first.clock.advance(TURN_MS);
    expect(first.game(a).turn).toBe(1);
    await first.rooms.flush();
    first.rooms.dispose();

    const clock = new ManualClock(1_000_000 + 5 * TURN_MS);
    const second = new Harness(1234, { clock, store });
    second.rooms.restore(await store.loadRooms());
    const again = second.connect();
    second.send(again, { type: 'resume', roomId, token });
    expect(second.game(again).turn).toBe(2);
    expect(second.last(again, 'game')?.nextTurnInMs).toBe(TURN_MS);
  });

  it('ne garde que l’empreinte des jetons, jamais le jeton', async () => {
    const store = new MemoryGameStore();
    const h = asyncHarness(paris(2026, 12, 1, 10, 20), store);
    const { a, b } = h.started();
    await h.rooms.flush();
    const saved = JSON.stringify(await store.loadRooms());
    for (const connection of [a, b]) {
      const token = h.last(connection, 'session')?.token ?? 'absent';
      expect(saved).not.toContain(token);
    }
    expect((await store.loadRooms())[0]?.players.map((p) => p.id)).toEqual([
      'p1' as PlayerId,
      'p2' as PlayerId,
    ]);
  });
});

describe('redémarrage après la fin prévue', () => {
  it('rattrape tous les tours manqués et date la fin à l’heure prévue', async () => {
    const store = new MemoryGameStore();
    const first = asyncHarness(paris(2026, 12, 1, 10, 20), store);
    first.started();
    await first.rooms.flush();
    first.rooms.dispose();
    // Serveur arrêté quatre jours : la partie s'est jouée sans lui.
    const clock = new ManualClock(paris(2026, 12, 5, 12));
    const second = new Harness(1234, { mode: 'async', clock, store });
    second.rooms.restore(await store.loadRooms());
    await second.rooms.flush();
    const [room] = await store.loadRooms();
    expect(room?.phase).toBe('ended');
    expect(room?.state?.turn).toBe(gameConfig.clock.turnsPerGame);
    expect(room?.endedAt).toBe(paris(2026, 12, 3, 18));
    // Aucune minuterie orpheline : rien ne bouge ensuite.
    second.clock.advance(5 * HOUR);
    await second.rooms.flush();
    expect((await store.loadTurns(room?.id ?? '')).length).toBe(37);
  });
});

describe('durée de vie des salons asynchrones', () => {
  it('un salon asynchrone vide est gardé 24 h, puis effacé de la base', async () => {
    const store = new MemoryGameStore();
    const h = asyncHarness(paris(2026, 12, 1, 10), store);
    const { a, b } = h.lobby();
    h.rooms.disconnect(a);
    h.rooms.disconnect(b);
    h.clock.advance(gameConfig.server.asyncLobbyRetentionHours * HOUR - MINUTE);
    expect(h.rooms.roomCount).toBe(1);
    h.clock.advance(MINUTE);
    await h.rooms.flush();
    expect(h.rooms.roomCount).toBe(0);
    expect(await store.loadRooms()).toEqual([]);
  });

  it('une partie asynchrone en cours n’expire jamais, même sans personne', () => {
    const h = asyncHarness(paris(2026, 12, 1, 10, 20));
    const { a, b } = h.started();
    h.rooms.disconnect(a);
    h.rooms.disconnect(b);
    h.clock.advance(20 * HOUR);
    expect(h.rooms.roomCount).toBe(1);
  });
});
