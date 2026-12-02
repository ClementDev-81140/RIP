/**
 * Une exception dans le traitement d'un message ou d'une minuterie ne doit ni arrêter le serveur
 * ni bloquer les autres salons : elle est journalisée et le client reçoit `internal`.
 */
import { gameConfig, type ServerMessage } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { RoomManager } from './rooms.ts';
import { nodeSecurity } from './security.ts';
import { HQ_A, HQ_B, TURN_MS, maps } from './testing/harness.ts';

/** `createRoom` complet (protocole M10-bis : couleur et options de partie). */
const createRoom = (name: string, color = 0) => ({
  type: 'createRoom' as const,
  name,
  mode: 'realtime' as const,
  color,
  map: 'vaour' as const,
  maxPlayers: 8,
  turnSeconds: gameConfig.clock.realtime.turnSeconds,
});

function setup(shouldThrow: (message: ServerMessage) => boolean) {
  const clock = new ManualClock(0);
  const inbox = new Map<string, ServerMessage[]>();
  const logs: { event: string; details: Record<string, unknown> }[] = [];
  const rooms = new RoomManager({
    maps,
    security: nodeSecurity,
    clock,
    seed: () => 7,
    log: (event, details) => {
      logs.push({ event, details });
    },
    send: (connection, message) => {
      if (shouldThrow(message)) throw new Error('panne simulée');
      inbox.get(connection)?.push(message);
    },
  });
  let next = 1;
  const connect = () => {
    const connection = `c${String(next++)}`;
    inbox.set(connection, []);
    rooms.connect(connection);
    return connection;
  };
  const errors = (connection: string) =>
    (inbox.get(connection) ?? []).flatMap((m) => (m.type === 'error' ? [m.code] : []));
  return { clock, inbox, logs, rooms, connect, errors };
}

describe('garde contre les exceptions', () => {
  it('une exception pendant un message est journalisée et renvoie « internal »', () => {
    let armed = true;
    const t = setup((m) => armed && m.type === 'room');
    const a = t.connect();
    expect(() => {
      t.rooms.handle(a, createRoom('Ana'));
    }).not.toThrow();
    expect(t.errors(a)).toEqual(['internal']);
    expect(t.logs.map((l) => l.event)).toContain('internalError');
    // Le journal ne contient que le type du message, pas son contenu (nom du joueur).
    expect(JSON.stringify(t.logs)).not.toContain('Ana');
    armed = false;
    // Le serveur continue de répondre aux autres connexions.
    const b = t.connect();
    t.rooms.handle(b, createRoom('Bruno'));
    expect(t.errors(b)).toEqual([]);
  });

  it('une exception dans une minuterie de tour ne remonte pas jusqu’à la boucle', () => {
    let armed = false;
    const t = setup((m) => armed && m.type === 'game');
    const a = t.connect();
    t.rooms.handle(a, createRoom('Ana'));
    const room = (t.inbox.get(a) ?? []).find((m) => m.type === 'room');
    if (room?.type !== 'room') throw new Error('salon absent');
    const b = t.connect();
    t.rooms.handle(b, { type: 'joinRoom', roomId: room.room.id, name: 'Bruno' });
    t.rooms.handle(a, { type: 'launch' });
    t.rooms.handle(a, { type: 'placeHq', cell: HQ_A });
    t.rooms.handle(b, { type: 'placeHq', cell: HQ_B });
    t.rooms.handle(a, { type: 'setReady', ready: true });
    t.rooms.handle(b, { type: 'setReady', ready: true });
    armed = true;
    expect(() => {
      t.clock.advance(TURN_MS);
    }).not.toThrow();
    expect(
      t.logs.some((l) => l.event === 'internalError' && l.details['message'] === 'timer'),
    ).toBe(true);
  });
});
