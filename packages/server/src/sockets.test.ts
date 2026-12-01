import type { AddressInfo } from 'node:net';
import {
  CLIENT_EVENT,
  SERVER_EVENT,
  gameConfig,
  type ClientMessage,
  type ServerMessage,
} from '@rip/shared';
import { io as connect, type Socket } from 'socket.io-client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { ManualClock } from './clock.ts';
import { loadMaps } from './map.ts';
import { originAllowed, parseAllowedOrigins } from './security.ts';

const ORIGIN = 'http://localhost:5173';
const clock = new ManualClock();
const { app } = await buildApp({ maps: loadMaps(), clock, allowedOrigins: [ORIGIN] });
let url = '';
const sockets: Socket[] = [];

beforeAll(async () => {
  await app.listen({ port: 0, host: '127.0.0.1' });
  url = `http://127.0.0.1:${String((app.server.address() as AddressInfo).port)}`;
});

afterAll(async () => {
  for (const socket of sockets) socket.disconnect();
  await app.close();
});

interface Client {
  readonly socket: Socket;
  readonly inbox: ServerMessage[];
  send(message: ClientMessage | Record<string, unknown>): void;
  next(type: ServerMessage['type']): Promise<ServerMessage>;
}

async function client(origin = ORIGIN): Promise<Client> {
  const socket = connect(url, {
    transports: ['websocket'],
    extraHeaders: { origin },
    reconnection: false,
    forceNew: true,
  });
  sockets.push(socket);
  const inbox: ServerMessage[] = [];
  const waiters: { type: string; resolve: (m: ServerMessage) => void }[] = [];
  socket.on(SERVER_EVENT, (message: ServerMessage) => {
    const waiter = waiters.find((w) => w.type === message.type);
    if (waiter) {
      waiters.splice(waiters.indexOf(waiter), 1);
      waiter.resolve(message);
    } else {
      inbox.push(message);
    }
  });
  await new Promise<void>((resolve, reject) => {
    socket.on('connect', resolve);
    socket.on('connect_error', reject);
  });
  return {
    socket,
    inbox,
    send: (message) => socket.emit(CLIENT_EVENT, message),
    next: (type) => {
      const index = inbox.findIndex((m) => m.type === type);
      if (index >= 0) return Promise.resolve(inbox.splice(index, 1)[0] as ServerMessage);
      return new Promise((resolve) => waiters.push({ type, resolve }));
    },
  };
}

describe('transport Socket.io', () => {
  it('refuse une origine non autorisée', async () => {
    await expect(client('https://malveillant.example')).rejects.toThrow();
  });

  it('crée et rejoint un salon par le réseau', async () => {
    const a = await client();
    a.send({ type: 'createRoom', name: 'Ana' });
    const session = await a.next('session');
    const room = await a.next('room');
    expect(session.type === 'session' && session.token.length).toBe(43);
    const b = await client();
    b.send({ type: 'joinRoom', roomId: room.type === 'room' ? room.room.id : '', name: 'Bruno' });
    await b.next('session');
    const seen = await b.next('room');
    expect(seen.type === 'room' && seen.room.players.map((p) => p.name)).toEqual(['Ana', 'Bruno']);
  });

  it('rejette les messages mal formés, inconnus ou trop gros', async () => {
    const c = await client();
    c.send({ type: 'expand', target: 'ici' });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'malformed' });
    c.socket.emit('autre', { type: 'launch' });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'malformed' });
    c.send({ type: 'createRoom', name: 'x'.repeat(gameConfig.server.maxMessageBytes) });
    expect(await c.next('error')).toEqual({ type: 'error', code: 'tooLarge' });
  });

  it('coupe au-delà du débit autorisé, une seule alerte par rafale', async () => {
    const c = await client();
    for (let i = 0; i < gameConfig.server.rateLimit.burst + 5; i++) c.send({ type: 'launch' });
    const done = await client();
    done.send({ type: 'launch' });
    await done.next('error');
    // Les messages d'un même client arrivent dans l'ordre : la rafale est traitée.
    c.send({ type: 'launch' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const codes = c.inbox.flatMap((m) => (m.type === 'error' ? [m.code] : []));
    expect(codes.filter((code) => code === 'notInRoom')).toHaveLength(
      gameConfig.server.rateLimit.burst,
    );
    expect(codes.filter((code) => code === 'rateLimited')).toHaveLength(1);
    // Le seau se remplit avec le temps (horloge du serveur).
    clock.advance(1000);
    c.send({ type: 'launch' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(c.inbox.at(-1)).toEqual({ type: 'error', code: 'notInRoom' });
  });
});

describe('origines autorisées', () => {
  it('lit la liste et accepte les sous-domaines déclarés par *.', () => {
    const allowed = parseAllowedOrigins('http://localhost:5173, https://*.e2b.app');
    expect(allowed).toEqual(['http://localhost:5173', 'https://*.e2b.app']);
    expect(originAllowed('http://localhost:5173', allowed)).toBe(true);
    expect(originAllowed('https://5173-abc.e2b.app', allowed)).toBe(true);
    expect(originAllowed('https://e2b.app.evil.com', allowed)).toBe(false);
    expect(originAllowed('https://x.evil.com/.e2b.app', allowed)).toBe(false);
    expect(originAllowed('http://5173-abc.e2b.app', allowed)).toBe(false);
    expect(originAllowed(undefined, allowed)).toBe(true);
    expect(parseAllowedOrigins(undefined)).toContain('http://localhost:5173');
  });
});
