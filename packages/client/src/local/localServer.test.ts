import {
  canPlaceHq,
  cellCoord,
  gameConfig,
  prepareMap,
  type GameMap,
  type ServerMessage,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import vaourMap from '../../../mapgen/maps/vaour.json';
import { LocalClock, type ClockHost } from './localClock.ts';
import { LocalServer } from './localServer.ts';
import {
  hasLocalSave,
  loadLocalSession,
  saveLocalSession,
  type KeyValueStorage,
} from './localStore.ts';

const map = prepareMap(vaourMap as GameMap);
const TURN_MS = gameConfig.clock.realtime.turnSeconds * 1000;

/** Hôte manuel : le temps n'avance que par `advance`. */
class ManualHost implements ClockHost {
  time = 0;
  private timers = new Map<number, { at: number; callback: () => void }>();
  private next = 1;
  now() {
    return this.time;
  }
  setTimeout(callback: () => void, ms: number) {
    const id = this.next++;
    this.timers.set(id, { at: this.time + ms, callback });
    return id;
  }
  clearTimeout(handle: unknown) {
    this.timers.delete(handle as number);
  }
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const due = [...this.timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at);
      const first = due[0];
      if (!first) break;
      this.timers.delete(first[0]);
      this.time = first[1].at;
      first[1].callback();
    }
    this.time = end;
  }
}

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: (key) => {
      data.delete(key);
    },
  };
}

function firstHq() {
  for (let i = 0; i < map.size; i++) {
    const cell = cellCoord(map, (i * 7919) % map.size);
    if (canPlaceHq(map, cell, [])) return cell;
  }
  throw new Error('aucune cellule');
}

function open(storage: KeyValueStorage, host: ManualHost) {
  const inbox: ServerMessage[] = [];
  const server = new LocalServer({
    mapId: 'vaour',
    map,
    storage,
    host,
    start: Date.UTC(2026, 10, 28, 10),
    onMessage: (message) => {
      inbox.push(message);
      // Ce que fait le client (`useRoomClient`) : garder sa session sur l'appareil.
      if (message.type === 'session') saveLocalSession(storage, message);
    },
  });
  const last = <T extends ServerMessage['type']>(type: T) =>
    inbox.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type).at(-1);
  return { server, inbox, last };
}

describe('horloge du solo hors ligne', () => {
  it('s’arrête en pause, repart, et saute à l’échéance', () => {
    const host = new ManualHost();
    const clock = new LocalClock(1000, host);
    const fired: number[] = [];
    clock.setTimeout(() => fired.push(clock.now()), 5000);
    host.advance(2000);
    clock.pause();
    host.advance(60_000);
    expect(clock.now()).toBe(3000);
    expect(fired).toEqual([]);
    clock.resume();
    host.advance(2999);
    expect(fired).toEqual([]);
    host.advance(1);
    expect(fired).toEqual([6000]);
    clock.setTimeout(() => fired.push(clock.now()), 30_000);
    expect(clock.skip()).toBe(true);
    expect(fired).toEqual([6000, 36_000]);
    expect(clock.skip()).toBe(false);
  });
});

describe('solo hors ligne', () => {
  it('joue une partie contre des bots, la sauvegarde et la reprend sans rattraper le temps fermé', async () => {
    const storage = memoryStorage();
    const host = new ManualHost();
    const a = open(storage, host);
    await a.server.start();
    a.server.send({
      type: 'createSolo',
      name: 'Ana',
      mode: 'realtime',
      bots: [
        { personality: 'warmonger', difficulty: 'hard' },
        { personality: 'pacifist', difficulty: 'easy' },
      ],
      map: 'vaour',
      turnSeconds: gameConfig.clock.realtime.turnSeconds,
      color: 0,
    });
    expect(a.last('room')?.room.phase).toBe('placement');
    a.server.send({ type: 'placeHq', cell: firstHq() });
    a.server.send({ type: 'setReady', ready: true });
    expect(a.last('room')?.room.phase).toBe('playing');
    expect(a.last('game')?.view.turn).toBe(0);

    // Un ordre, puis trois tours : un en attendant, deux par « Finir le tour ».
    a.server.send({
      type: 'recruit',
      men: { infantry: 20, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
    });
    expect(a.last('order')).toEqual({ type: 'order', result: 'accepted' });
    host.advance(TURN_MS);
    a.server.skip();
    a.server.skip();
    const view = a.last('game')?.view;
    expect(view?.turn).toBe(3);
    expect(view?.battalions).toHaveLength(1);
    // Les bots jouent : ils ont grandi.
    const start = a.inbox.find((m) => m.type === 'game');
    const before = start?.type === 'game' ? start.view.players.map((p) => p.territoryShare) : [];
    expect(view?.players.slice(1).every((p, i) => p.territoryShare > (before[i + 1] ?? 1))).toBe(
      true,
    );

    // Pause : le tour n'avance plus.
    a.server.pause();
    host.advance(10 * TURN_MS);
    expect(a.last('game')?.view.turn).toBe(3);
    a.server.send({ type: 'expand', target: { x: 0, y: 0 }, share: 0.5 });
    await a.server.flush();
    a.server.dispose();
    expect(hasLocalSave(storage)).toBe(true);

    // Page rouverte des heures plus tard : la partie reprend au tour 3, sans rattrapage.
    host.advance(5 * 3_600_000);
    const b = open(storage, host);
    await b.server.start();
    const session = loadLocalSession(storage);
    if (!session) throw new Error('session absente');
    b.server.send({ type: 'resume', ...session });
    expect(b.last('game')?.view.turn).toBe(3);
    expect(b.last('game')?.view.battalions).toHaveLength(1);
    host.advance(TURN_MS - 1);
    expect(b.last('game')?.view.turn).toBe(3);
    b.server.skip();
    expect(b.last('game')?.view.turn).toBe(4);
    b.server.dispose();
  });

  it('abandonner efface la sauvegarde ; un message mal formé est refusé', async () => {
    const storage = memoryStorage();
    const host = new ManualHost();
    const a = open(storage, host);
    await a.server.start();
    a.server.send({ type: 'nimporte' });
    expect(a.last('error')).toEqual({ type: 'error', code: 'malformed' });
    a.server.send({
      type: 'createSolo',
      name: 'Ana',
      mode: 'realtime',
      bots: [{ personality: 'opportunist', difficulty: 'normal' }],
      map: 'vaour',
      turnSeconds: gameConfig.clock.realtime.turnSeconds,
      color: 0,
    });
    a.server.send({ type: 'placeHq', cell: firstHq() });
    a.server.send({ type: 'setReady', ready: true });
    await a.server.flush();
    expect(hasLocalSave(storage)).toBe(true);
    a.server.send({ type: 'leaveRoom' });
    expect(a.last('left')).toEqual({ type: 'left' });
    await a.server.discard();
    expect(storage.data.size).toBe(0);
  });
});
