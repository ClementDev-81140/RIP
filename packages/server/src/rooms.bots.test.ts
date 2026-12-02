/**
 * Bots dans les salons (jalon M9) : partie solo, bot gardien d'un joueur absent, sortie sans malus
 * d'un pacte avec un inactif, reprise après redémarrage.
 */
import { gameConfig, type BotProfile, type GameState } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { localTime } from './schedule.ts';
import { MemoryGameStore } from './store.ts';
import { DEFAULT_ROOM, Harness, HQ_A, TURN_MS } from './testing/harness.ts';

const THREE_BOTS: BotProfile[] = [
  { personality: 'warmonger', difficulty: 'hard' },
  { personality: 'opportunist', difficulty: 'normal' },
  { personality: 'strategist', difficulty: 'easy' },
];

/** Salon solo : le joueur pose son QG et le valide, la partie commence. */
function solo(h: Harness, bots = THREE_BOTS, mode: 'realtime' | 'async' = 'realtime') {
  const a = h.connect();
  h.send(a, {
    type: 'createSolo',
    name: 'Ana',
    mode,
    bots,
    map: DEFAULT_ROOM.map,
    turnSeconds: DEFAULT_ROOM.turnSeconds,
    color: DEFAULT_ROOM.color,
  });
  const roomId = h.room(a).id;
  return { a, roomId };
}

async function finalState(store: MemoryGameStore): Promise<GameState | null> {
  await Promise.resolve();
  const [room] = await store.loadRooms();
  return room?.state ?? null;
}

describe('partie solo', () => {
  it('crée le salon avec ses bots, signalés comme tels, et lance le placement', () => {
    const h = new Harness();
    const { a } = solo(h);
    const room = h.room(a);
    expect(room.phase).toBe('placement');
    expect(room.players.map((p) => [p.name, p.bot?.personality ?? null, p.ready])).toEqual([
      ['Ana', null, false],
      ['Bertrand', 'warmonger', true],
      ['Jeanne', 'opportunist', true],
      ['Guilhem', 'strategist', true],
    ]);
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.send(a, { type: 'setReady', ready: true });
    const game = h.game(a);
    expect(game.players).toHaveLength(4);
    // Les bots ont un QG tiré au hasard et jouent dès le premier tour.
    expect(new Set(game.players.map((p) => p.hqCell)).size).toBe(4);
  });

  it('1 humain et 3 bots : la partie va jusqu’au bout sans intervention', async () => {
    const store = new MemoryGameStore();
    const h = new Harness(4321, { store });
    const { a } = solo(h);
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.send(a, { type: 'setReady', ready: true });
    let elapsed = 0;
    while (h.game(a).outcome === null && elapsed < gameConfig.clock.turnsPerGame + 2) {
      h.clock.advance(TURN_MS);
      elapsed++;
    }
    const view = h.game(a);
    expect(h.room(a).phase).toBe('ended');
    expect(['threshold', 'allHqs', 'lastStanding', 'ranking']).toContain(view.outcome?.reason);
    expect(view.ranking?.length).toBe(4);
    await h.rooms.flush();
    const state = await finalState(store);
    // Les bots ont vraiment joué : chacun a gagné du terrain, recruté et donné des ordres à chaque tour.
    const cells = [1, 2, 3].map((i) => state?.owner.filter((o) => o === i + 1).length ?? 0);
    for (const n of cells) expect(n).toBeGreaterThan(gameConfig.start.territoryCells * 2);
    const turns = await store.loadTurns(h.room(a).id);
    const orders = turns.flatMap((t) => t.orders.filter((o) => o.player !== 'p1'));
    expect(new Set(orders.filter((o) => o.type === 'recruit').map((o) => o.player)).size).toBe(3);
    expect(turns.slice(1).every((t) => t.orders.some((o) => o.player !== 'p1'))).toBe(true);
  });
});

describe('bot gardien', () => {
  it('remplace un joueur absent depuis 60 s ; son allié le quitte sans malus ; il reprend la main', () => {
    const h = new Harness();
    const { a, b, roomId } = h.started();
    const tokenB = h.last(b, 'session')?.token ?? '';
    // A et B signent une alliance.
    h.send(a, { type: 'proposePact', to: 'p2' as never, pact: 'alliance' });
    h.clock.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: 'p1' as never, accept: true });
    h.clock.advance(TURN_MS);
    expect(h.game(a).players[1]?.relation).toBe('alliance');

    // B se déconnecte : rien pendant 60 s, puis le gardien le remplace (public).
    h.rooms.disconnect(b);
    h.clock.advance(TURN_MS);
    expect(h.game(a).players[1]?.inactive).toBe(false);
    h.clock.advance(TURN_MS);
    expect(h.game(a).players[1]?.inactive).toBe(true);

    // A quitte l'alliance tout de suite, sans malus ni marque de traître.
    h.send(a, { type: 'breakPact', with: 'p2' as never, mode: 'abandon' });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.clock.advance(TURN_MS);
    const view = h.game(a);
    expect(view.players[1]?.relation).toBe('none');
    expect(view.diplomacy.betrayals).toEqual([0, 0]);
    expect(view.diplomacy.modifiers).toEqual([]);
    expect(view.log.at(-1)?.kind).toBe('pactAbandoned');

    // B revient : le gardien s'efface aussitôt.
    const again = h.connect();
    h.send(again, { type: 'resume', roomId, token: tokenB });
    expect(h.game(a).players[1]?.inactive).toBe(false);
  });

  it('on ne quitte pas ainsi un partenaire présent', () => {
    const h = new Harness();
    const { a, b } = h.started();
    h.send(a, { type: 'proposePact', to: 'p2' as never, pact: 'nonAggression' });
    h.clock.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: 'p1' as never, accept: true });
    h.clock.advance(TURN_MS);
    h.send(a, { type: 'breakPact', with: 'p2' as never, mode: 'abandon' });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'rejected', code: 'invalidBreak' });
  });

  it('en asynchrone, le gardien arrive après 3 tours d’absence', () => {
    // Mardi 1er décembre 2026, 10 h 20 à Paris.
    const start = Date.UTC(2026, 11, 1, 9, 20);
    expect(localTime(start, 'Europe/Paris').hour).toBe(10);
    const h = new Harness(1234, { mode: 'async', start });
    const { a, b } = h.started();
    h.rooms.disconnect(b);
    h.clock.advance(40 * 60_000); // tour de 11 h
    h.clock.advance(60 * 60_000); // 12 h
    expect(h.game(a).players[1]?.inactive).toBe(false);
    h.clock.advance(60 * 60_000); // 13 h : trois tours sans lui
    expect(h.game(a).players[1]?.inactive).toBe(true);
  });
});

describe('redémarrage avec des bots', () => {
  it('les bots d’une partie solo asynchrone reprennent après le redémarrage', async () => {
    const store = new MemoryGameStore();
    const start = Date.UTC(2026, 11, 1, 9, 20);
    const first = new Harness(99, { mode: 'async', start, store });
    const { a, roomId } = solo(first, THREE_BOTS, 'async');
    const token = first.last(a, 'session')?.token ?? '';
    first.send(a, { type: 'placeHq', cell: HQ_A });
    first.send(a, { type: 'setReady', ready: true });
    await first.rooms.flush();
    first.rooms.dispose();

    const clock = new ManualClock(start + 40 * 60_000 + 2 * 3_600_000);
    const second = new Harness(99, { mode: 'async', clock, store });
    second.rooms.restore(await store.loadRooms());
    const again = second.connect();
    second.send(again, { type: 'resume', roomId, token });
    expect(
      second
        .room(again)
        .players.slice(1)
        .map((p) => p.bot?.personality),
    ).toEqual(['warmonger', 'opportunist', 'strategist']);
    expect(second.game(again).turn).toBe(3);
    await second.rooms.flush();
    // Les bots ont donné des ordres à chaque tour rattrapé.
    const turns = await store.loadTurns(roomId);
    for (const turn of turns.slice(1)) {
      expect(turn.orders.some((o) => o.player !== 'p1')).toBe(true);
    }
  });

  it('reprend un état enregistré avant les bots (sans drapeaux d’absence)', async () => {
    const store = new MemoryGameStore();
    const first = new Harness(7, { store });
    const { a, roomId } = first.started();
    const tokenA = first.last(a, 'session')?.token ?? '';
    first.clock.advance(TURN_MS);
    await first.rooms.flush();
    first.rooms.dispose();

    const [saved] = await store.loadRooms();
    if (!saved?.state) throw new Error('Pas d’état enregistré.');
    const legacy: Record<string, unknown> = { ...saved.state.diplomacy };
    delete legacy.inactive;
    const old = { ...saved, state: { ...saved.state, diplomacy: legacy as never } };
    const second = new Harness(7, { clock: new ManualClock(first.clock.now()), store });
    second.rooms.restore([old]);
    const again = second.connect();
    second.send(again, { type: 'resume', roomId, token: tokenA });
    expect(second.game(again).players.map((p) => p.inactive)).toEqual([false, false]);
    // B, déconnecté depuis l'arrêt, passe au gardien comme dans une partie récente.
    second.clock.advance(3 * TURN_MS);
    expect(second.game(again).players[1]?.inactive).toBe(true);
  });
});
