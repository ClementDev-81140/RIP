/**
 * Options de partie (jalon M10-bis) : carte, nombre de joueurs, durée du tour et couleur choisis
 * à la création, visibles de tous dans la salle d'attente, figés au lancement, appliqués à la
 * partie et gardés à la reprise.
 */
import {
  canPlaceHq,
  cellCoord,
  gameConfig,
  type CellCoord,
  type ClientMessage,
  type MapId,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { MemoryGameStore } from './store.ts';
import { Harness, maps } from './testing/harness.ts';

/** QG valides et assez éloignés sur la carte `id` : un à chaque bout de la carte. */
function hqsOn(id: MapId, count: number): CellCoord[] {
  const map = maps[id];
  const chosen: number[] = [];
  for (let i = 0; i < map.size && chosen.length < count; i += 3) {
    if (canPlaceHq(map, cellCoord(map, i), chosen)) chosen.push(i);
  }
  if (chosen.length < count) throw new Error(`${id} : pas assez de QG.`);
  return chosen.map((cell) => cellCoord(map, cell));
}

const create = (
  options: Partial<Extract<ClientMessage, { type: 'createRoom' }>> = {},
): ClientMessage => ({
  type: 'createRoom',
  name: 'Ana',
  mode: 'realtime',
  map: 'saint-antonin',
  maxPlayers: 3,
  turnSeconds: 15,
  color: 5,
  ...options,
});

/** Salon de Saint-Antonin-Noble-Val, 3 joueurs, tours de 15 s ; A (cyan) le crée, B le rejoint. */
function lobby(h: Harness, options: Partial<Extract<ClientMessage, { type: 'createRoom' }>> = {}) {
  const a = h.connect();
  h.send(a, create(options));
  const roomId = h.room(a).id;
  const b = h.connect();
  h.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
  return { a, b, roomId };
}

/** Lance la partie et pose les QG de A et B sur la carte du salon. */
function start(h: Harness, a: string, b: string, map: MapId = 'saint-antonin') {
  const [hqA, hqB] = hqsOn(map, 2);
  h.send(a, { type: 'launch' });
  h.send(a, { type: 'placeHq', cell: hqA ?? { x: 0, y: 0 } });
  h.send(b, { type: 'placeHq', cell: hqB ?? { x: 0, y: 0 } });
  h.send(a, { type: 'setReady', ready: true });
  h.send(b, { type: 'setReady', ready: true });
}

describe('options du salon', () => {
  it('montre carte, joueurs au plus, durée et couleurs à tous dans la salle d’attente', () => {
    const h = new Harness();
    const { a, b } = lobby(h);
    for (const connection of [a, b]) {
      const room = h.room(connection);
      expect(room).toMatchObject({ map: 'saint-antonin', maxPlayers: 3, turnSeconds: 15 });
      // A a choisi le cyan (6ᵉ couleur) ; B reçoit la première libre, le rouge.
      expect(room.players.map((p) => [p.name, p.color])).toEqual([
        ['Ana', 5],
        ['Bruno', 0],
      ]);
    }
  });

  it('refuse un joueur de plus que le maximum choisi', () => {
    const h = new Harness();
    const { roomId } = lobby(h);
    const c = h.connect();
    h.send(c, { type: 'joinRoom', roomId, name: 'Chloé' });
    const d = h.connect();
    h.send(d, { type: 'joinRoom', roomId, name: 'Denis' });
    expect(h.errors(c)).toEqual([]);
    expect(h.errors(d)).toEqual(['roomFull']);
  });

  it('le créateur change les options jusqu’au lancement, puis elles sont figées', () => {
    const h = new Harness();
    const { a, b } = lobby(h);
    h.send(b, { type: 'setRoomOptions', map: 'vaour', maxPlayers: 8, turnSeconds: 60 });
    expect(h.errors(b)).toEqual(['notCreator']);
    // Pas moins de joueurs que le salon n'en compte déjà.
    const c = h.connect();
    h.send(c, { type: 'joinRoom', roomId: h.room(a).id, name: 'Chloé' });
    h.send(a, { type: 'setRoomOptions', map: 'gresigne', maxPlayers: 2, turnSeconds: 60 });
    expect(h.errors(a)).toEqual(['invalidOptions']);
    h.send(a, { type: 'setRoomOptions', map: 'gresigne', maxPlayers: 4, turnSeconds: 120 });
    expect(h.room(b)).toMatchObject({ map: 'gresigne', maxPlayers: 4, turnSeconds: 120 });
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'setRoomOptions', map: 'vaour', maxPlayers: 8, turnSeconds: 30 });
    expect(h.errors(a)).toEqual(['invalidOptions', 'wrongPhase']);
    expect(h.room(a)).toMatchObject({ phase: 'placement', map: 'gresigne', turnSeconds: 120 });
  });
});

describe('couleurs', () => {
  it('chacun choisit une couleur libre ; une couleur prise reste au premier arrivé', () => {
    const h = new Harness();
    const { a, b } = lobby(h);
    h.send(b, { type: 'setColor', color: 5 });
    expect(h.errors(b)).toEqual(['colorTaken']);
    expect(h.room(b).players.map((p) => p.color)).toEqual([5, 0]);
    h.send(b, { type: 'setColor', color: 2 });
    expect(h.room(a).players.map((p) => p.color)).toEqual([5, 2]);
    // A peut reprendre le rouge, libéré par B.
    h.send(a, { type: 'setColor', color: 0 });
    expect(h.room(b).players.map((p) => p.color)).toEqual([0, 2]);
    // Après le lancement, plus de changement.
    h.send(a, { type: 'launch' });
    h.send(b, { type: 'setColor', color: 7 });
    expect(h.errors(b)).toEqual(['colorTaken', 'wrongPhase']);
  });

  it('la couleur suit le joueur, pas sa place : un départ ne décale personne', () => {
    const h = new Harness();
    const { a, b, roomId } = lobby(h, { maxPlayers: 4 });
    const c = h.connect();
    h.send(c, { type: 'joinRoom', roomId, name: 'Chloé' });
    h.send(b, { type: 'leaveRoom' });
    expect(h.room(a).players.map((p) => [p.name, p.color])).toEqual([
      ['Ana', 5],
      ['Chloé', 1],
    ]);
    // Le rouge libéré revient au prochain arrivé.
    const d = h.connect();
    h.send(d, { type: 'joinRoom', roomId, name: 'Denis' });
    expect(h.room(d).players.map((p) => p.color)).toEqual([5, 1, 0]);
  });

  it('les bots prennent les couleurs libres, dans l’ordre du GDD', () => {
    const h = new Harness();
    const a = h.connect();
    const bot = { personality: 'strategist', difficulty: 'normal' } as const;
    h.send(a, {
      type: 'createSolo',
      name: 'Ana',
      mode: 'realtime',
      bots: [bot, bot, bot],
      map: 'gresigne',
      turnSeconds: 60,
      color: 1,
    });
    const room = h.room(a);
    expect(room).toMatchObject({ map: 'gresigne', maxPlayers: 4, turnSeconds: 60 });
    expect(room.players.map((p) => p.color)).toEqual([1, 0, 2, 3]);
  });

  it('la couleur ne dit rien de plus : ni QG des autres, ni couleur dans la vue de partie', () => {
    const h = new Harness();
    const { a, b } = lobby(h);
    const [hqA] = hqsOn('saint-antonin', 1);
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'placeHq', cell: hqA ?? { x: 0, y: 0 } });
    const seenByB = h.room(b);
    expect(seenByB.yourHq).toBeNull();
    expect(JSON.stringify(seenByB)).not.toContain(JSON.stringify(hqA));
    start(h, a, b);
    expect(JSON.stringify(h.game(b))).not.toMatch(/colou?r/i);
  });
});

describe('partie sur la carte et au rythme choisis', () => {
  for (const map of ['saint-antonin', 'gresigne', 'vaour'] as const) {
    it(`${map} : placement et partie sur cette carte`, () => {
      const h = new Harness();
      const { a, b } = lobby(h, { map, maxPlayers: 2 });
      start(h, a, b, map);
      expect(h.room(a).phase).toBe('playing');
      expect(h.game(a).mapId).toBe(maps[map].id);
      expect(h.game(b).mapId).toBe(maps[map].id);
    });
  }

  it('un QG valable sur Vaour mais hors de la carte de 2 km est refusé', () => {
    const h = new Harness();
    const { a } = lobby(h);
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'placeHq', cell: { x: 120, y: 120 } });
    expect(h.last(a, 'placement')?.result).toBe('refused');
  });

  it.each(gameConfig.clock.realtime.turnSecondsOptions)('un tour toutes les %i s', (seconds) => {
    const h = new Harness();
    const { a, b } = lobby(h, { turnSeconds: seconds });
    start(h, a, b);
    expect(h.last(a, 'game')?.nextTurnInMs).toBe(seconds * 1000);
    h.clock.advance(seconds * 1000 - 1);
    expect(h.game(a).turn).toBe(0);
    h.clock.advance(1);
    expect(h.game(a).turn).toBe(1);
  });
});

describe('reprise', () => {
  it('garde carte, joueurs au plus, durée et couleurs après un redémarrage', async () => {
    const store = new MemoryGameStore();
    const first = new Harness(1234, { store, start: 1_000_000 });
    const { a, b, roomId } = lobby(first, { map: 'gresigne', maxPlayers: 2, turnSeconds: 60 });
    first.send(b, { type: 'setColor', color: 6 });
    start(first, a, b, 'gresigne');
    const token = first.last(a, 'session')?.token ?? '';
    await first.rooms.flush();
    first.rooms.dispose();

    const [saved] = await store.loadRooms();
    expect(saved).toMatchObject({ map: 'gresigne', maxPlayers: 2, turnSeconds: 60 });
    expect(saved?.players.map((p) => p.color)).toEqual([5, 6]);

    const clock = new ManualClock(1_000_000 + 10_000);
    const second = new Harness(1234, { clock, store });
    second.rooms.restore(await store.loadRooms());
    const again = second.connect();
    second.send(again, { type: 'resume', roomId, token });
    expect(second.room(again)).toMatchObject({ map: 'gresigne', maxPlayers: 2, turnSeconds: 60 });
    expect(second.room(again).players.map((p) => p.color)).toEqual([5, 6]);
    expect(second.game(again).mapId).toBe(maps.gresigne.id);
    // Le tour suivant tombe toujours 60 s après le début.
    expect(second.last(again, 'game')?.nextTurnInMs).toBe(50_000);
  });

  it('écarte un salon dont la carte a changé depuis le début de la partie', async () => {
    const store = new MemoryGameStore();
    const first = new Harness(1234, { store, start: 1_000_000 });
    const { a, b } = lobby(first, { map: 'gresigne', maxPlayers: 2 });
    start(first, a, b, 'gresigne');
    await first.rooms.flush();
    first.rooms.dispose();
    const [saved] = await store.loadRooms();
    if (!saved) throw new Error('Salon non enregistré.');
    const second = new Harness(1234, { clock: new ManualClock(1_000_000), store });
    second.rooms.restore([{ ...saved, map: 'saint-antonin' }]);
    expect(second.rooms.roomCount).toBe(0);
    second.rooms.restore([saved]);
    expect(second.rooms.roomCount).toBe(1);
  });
});
