import { describe, expect, it } from 'vitest';
import { loadMap } from '../maps.ts';
import { LocalServer } from './localServer.ts';
import { loadLocalSession, saveLocalSession, type KeyValueStorage } from './localStore.ts';
import type { ServerMessage } from '@rip/shared';

class MemoryStorage implements KeyValueStorage {
  private readonly values = new Map<string, string>();
  getItem(key: string) {
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    this.values.set(key, value);
  }
  removeItem(key: string) {
    this.values.delete(key);
  }
}

describe('Moteur solo local V2', () => {
  it('HL1 : crée, résout un tour, reprend et conserve les ordres en attente', async () => {
    const storage = new MemoryStorage();
    let messages: ServerMessage[] = [];
    const makeServer = () =>
      new LocalServer({
        mapId: 'vaour',
        map: loadMap('vaour'),
        storage,
        onMessage: (m) => messages.push(m),
        start: 0,
      });
    let server = makeServer();
    await server.start();
    server.send({
      type: 'createSolo',
      name: 'Anne',
      mode: 'realtime',
      map: 'vaour',
      turnSeconds: 30,
      color: 0,
      bots: [{ personality: 'opportunist', difficulty: 'normal' }],
    });
    const session = messages.find((m) => m.type === 'session');
    if (!session) throw new Error('Session absente');
    saveLocalSession(storage, { roomId: session.roomId, token: session.token });
    server.send({ type: 'launch' });
    server.send({ type: 'chooseStart', startIndex: 0 });
    server.send({ type: 'setReady', ready: true });
    expect(messages.findLast((m) => m.type === 'game')?.type).toBe('game');
    server.skip();
    const turn = messages.findLast((m) => m.type === 'game');
    if (!turn) throw new Error('Partie absente');
    expect(turn.view.turn).toBe(1);
    const unit = turn.view.battalions[0];
    if (!unit) throw new Error('Bataillon absent');
    const destination = unit.zone + 1;
    server.send({
      type: 'move',
      battalion: unit.id,
      destination,
      waypoints: [],
      arrivalPosture: 'hold',
      fleeThreshold: 0.4,
    });
    expect(messages.findLast((m) => m.type === 'order')).toMatchObject({ result: 'accepted' });
    await server.flush();
    server.dispose();
    messages = [];
    server = makeServer();
    await server.start();
    const saved = loadLocalSession(storage);
    if (!saved) throw new Error('Session sauvegardée absente');
    server.send({ type: 'resume', roomId: saved.roomId, token: saved.token });
    const restored = messages.findLast((m) => m.type === 'game');
    if (!restored) throw new Error('Partie non restaurée');
    expect(restored.view.turn).toBe(1);
    expect(restored.pending).toHaveLength(1);
    server.skip();
    const next = messages.findLast((m) => m.type === 'game');
    if (!next) throw new Error('Tour non résolu');
    expect(next.view.turn).toBe(2);
    expect(next.pending).toHaveLength(0);
    await server.flush();
    server.dispose();
  });
});
