import {
  canPlaceHq,
  cellCoord,
  cellDistance,
  cellIndex,
  gameConfig,
  type CellCoord,
  type ClientMessage,
  type GameView,
  type RoomView,
  type ServerMessage,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { ManualClock } from './clock.ts';
import { loadMap } from './map.ts';
import { RoomManager } from './rooms.ts';

const map = loadMap();
const TURN_MS = gameConfig.clock.realtime.turnSeconds * 1000;
const PLACEMENT_MS = gameConfig.server.placementSeconds * 1000;
const MIN_HQ_DISTANCE = gameConfig.start.minHqDistanceMeters / gameConfig.map.cellSizeMeters;

/** Première cellule où un QG peut être posé, en balayant depuis `from`. */
function validHq(from: CellCoord, others: readonly number[] = []): CellCoord {
  for (let i = cellIndex(map, from); i < map.size; i++) {
    if (canPlaceHq(map, cellCoord(map, i), others)) return cellCoord(map, i);
  }
  throw new Error('Aucune cellule valide.');
}

const HQ_A = validHq({ x: 30, y: 30 });
const HQ_B = validHq({ x: 30, y: 105 }, [cellIndex(map, HQ_A)]);
/** Cellule valide en soi, mais trop près du QG de A. */
const NEAR_A = validHq({ x: HQ_A.x + 3, y: HQ_A.y + 3 });

type Of<T extends ServerMessage['type']> = Extract<ServerMessage, { type: T }>;

class Harness {
  readonly clock = new ManualClock();
  readonly inbox = new Map<string, ServerMessage[]>();
  readonly rooms: RoomManager;
  private nextConnection = 1;

  constructor(seed = 1234) {
    this.rooms = new RoomManager({
      map,
      clock: this.clock,
      seed: () => seed,
      send: (connection, message) => {
        this.inbox.get(connection)?.push(message);
      },
    });
  }

  connect(): string {
    const connection = `c${String(this.nextConnection++)}`;
    this.inbox.set(connection, []);
    this.rooms.connect(connection);
    return connection;
  }

  send(connection: string, message: ClientMessage): void {
    this.rooms.handle(connection, message);
  }

  messages(connection: string): ServerMessage[] {
    return this.inbox.get(connection) ?? [];
  }

  last<T extends ServerMessage['type']>(connection: string, type: T): Of<T> | undefined {
    return this.messages(connection)
      .filter((m): m is Of<T> => m.type === type)
      .at(-1);
  }

  room(connection: string): RoomView {
    const room = this.last(connection, 'room')?.room;
    if (!room) throw new Error(`Pas de salon pour ${connection}.`);
    return room;
  }

  game(connection: string): GameView {
    const view = this.last(connection, 'game')?.view;
    if (!view) throw new Error(`Pas de partie pour ${connection}.`);
    return view;
  }

  errors(connection: string): string[] {
    return this.messages(connection).flatMap((m) => (m.type === 'error' ? [m.code] : []));
  }

  /** Salon de deux joueurs : A le crée, B le rejoint. */
  lobby(): { a: string; b: string; roomId: string } {
    const a = this.connect();
    this.send(a, { type: 'createRoom', name: 'Ana' });
    const roomId = this.room(a).id;
    const b = this.connect();
    this.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
    return { a, b, roomId };
  }

  /** Salon lancé, QG posés et validés : la partie commence. */
  started(): { a: string; b: string; roomId: string } {
    const players = this.lobby();
    this.send(players.a, { type: 'launch' });
    this.send(players.a, { type: 'placeHq', cell: HQ_A });
    this.send(players.b, { type: 'placeHq', cell: HQ_B });
    this.send(players.a, { type: 'setReady', ready: true });
    this.send(players.b, { type: 'setReady', ready: true });
    return players;
  }
}

/** Toutes les valeurs numériques et paires de coordonnées d'un message. */
function scan(value: unknown, numbers: number[] = [], cells: string[] = []) {
  if (typeof value === 'number') numbers.push(value);
  if (typeof value === 'object' && value !== null) {
    const record = value as Record<string, unknown>;
    if (typeof record.x === 'number' && typeof record.y === 'number') {
      cells.push(`${String(record.x)},${String(record.y)}`);
    }
    for (const child of Object.values(record)) scan(child, numbers, cells);
  }
  return { numbers, cells };
}

describe('cycle de vie d’un salon', () => {
  it('crée un salon avec un lien long et aléatoire, et un jeton de session privé', () => {
    const h = new Harness();
    const { a, b, roomId } = h.lobby();
    const sessionA = h.last(a, 'session');
    const sessionB = h.last(b, 'session');
    expect(roomId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(sessionA?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(sessionA?.token).not.toBe(sessionB?.token);
    // Le jeton d'un joueur n'est jamais envoyé à un autre.
    expect(JSON.stringify(h.messages(b))).not.toContain(sessionA?.token);
    expect(JSON.stringify(h.messages(a))).not.toContain(sessionB?.token);
    const room = h.room(a);
    expect(room.phase).toBe('lobby');
    expect(room.creator).toBe(sessionA?.playerId);
    expect(room.players.map((p) => [p.name, p.color, p.connected])).toEqual([
      ['Ana', 0, true],
      ['Bruno', 1, true],
    ]);
  });

  it('refuse un salon inconnu, plein ou déjà lancé, et une double entrée', () => {
    const h = new Harness();
    const lost = h.connect();
    h.send(lost, { type: 'joinRoom', roomId: 'Z'.repeat(22), name: 'X' });
    expect(h.errors(lost)).toEqual(['roomNotFound']);

    const { a, roomId } = h.lobby();
    h.send(a, { type: 'createRoom', name: 'Encore' });
    expect(h.errors(a)).toEqual(['alreadyInRoom']);
    for (let i = 2; i < gameConfig.players.max; i++) {
      h.send(h.connect(), { type: 'joinRoom', roomId, name: `J${String(i)}` });
    }
    expect(h.room(a).players.map((p) => p.color)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    const ninth = h.connect();
    h.send(ninth, { type: 'joinRoom', roomId, name: 'Neuf' });
    expect(h.errors(ninth)).toEqual(['roomFull']);

    const other = h.lobby();
    h.send(other.a, { type: 'launch' });
    const late = h.connect();
    h.send(late, { type: 'joinRoom', roomId: other.roomId, name: 'Tard' });
    expect(h.errors(late)).toEqual(['roomStarted']);
  });

  it('seul le créateur lance, à partir de deux joueurs', () => {
    const h = new Harness();
    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana' });
    h.send(a, { type: 'launch' });
    expect(h.errors(a)).toEqual(['notEnoughPlayers']);
    const b = h.connect();
    h.send(b, { type: 'joinRoom', roomId: h.room(a).id, name: 'Bruno' });
    h.send(b, { type: 'launch' });
    expect(h.errors(b)).toEqual(['notCreator']);
    h.send(a, { type: 'launch' });
    expect(h.room(b).phase).toBe('placement');
    expect(h.room(b).phaseEndsInMs).toBe(PLACEMENT_MS);
    h.send(a, { type: 'launch' });
    expect(h.errors(a)).toEqual(['notEnoughPlayers', 'wrongPhase']);
  });

  it('passe la main quand le créateur part, et ferme le salon vide', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    h.send(a, { type: 'leaveRoom' });
    expect(h.last(a, 'left')).toBeDefined();
    const room = h.room(b);
    expect(room.players.map((p) => p.name)).toEqual(['Bruno']);
    expect(room.creator).toBe(room.you);
    expect(room.players[0]?.color).toBe(0);
    h.send(b, { type: 'leaveRoom' });
    expect(h.rooms.roomCount).toBe(0);
  });

  it('refuse les commandes hors salon et hors phase', () => {
    const h = new Harness();
    const lone = h.connect();
    h.send(lone, { type: 'launch' });
    h.send(lone, { type: 'expand', target: { x: 1, y: 1 }, share: 0.5 });
    expect(h.errors(lone)).toEqual(['notInRoom', 'notInRoom']);
    const { a } = h.lobby();
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.send(a, { type: 'setReady', ready: true });
    h.send(a, { type: 'expand', target: { x: 1, y: 1 }, share: 0.5 });
    expect(h.errors(a)).toEqual(['wrongPhase', 'wrongPhase', 'wrongPhase']);
  });

  it('limite le nombre de salons ouverts', () => {
    const h = new Harness();
    for (let i = 0; i < gameConfig.server.maxRooms; i++) {
      h.send(h.connect(), { type: 'createRoom', name: 'X' });
    }
    const extra = h.connect();
    h.send(extra, { type: 'createRoom', name: 'X' });
    expect(h.errors(extra)).toEqual(['serverFull']);
  });

  it('supprime un salon sans joueur connecté après le délai de conservation', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    h.rooms.disconnect(a);
    h.rooms.disconnect(b);
    h.clock.advance(gameConfig.server.emptyRoomRetentionSeconds * 1000 - 1);
    expect(h.rooms.roomCount).toBe(1);
    h.clock.advance(1);
    expect(h.rooms.roomCount).toBe(0);
  });
});

describe('placement secret des QG', () => {
  it('ne révèle rien d’un QG avant le lancement, même dans les refus', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'placeHq', cell: HQ_A });
    expect(h.last(a, 'placement')).toEqual({ type: 'placement', result: 'accepted', hq: HQ_A });
    h.send(a, { type: 'setReady', ready: true });

    // B vise une cellule valide en soi, mais trop près de A : refus générique.
    h.send(b, { type: 'placeHq', cell: NEAR_A });
    expect(h.last(b, 'placement')).toEqual({ type: 'placement', result: 'refused', hq: null });
    // Même réponse pour une cellule invalide en soi (hors carte).
    h.send(b, { type: 'placeHq', cell: { x: -5, y: 3 } });
    expect(h.last(b, 'placement')).toEqual({ type: 'placement', result: 'refused', hq: null });
    expect(h.room(b).players[0]?.ready).toBe(true);
    expect(h.room(b).yourHq).toBeNull();

    const hqA = cellIndex(map, HQ_A);
    const { numbers, cells } = scan(h.messages(b));
    expect(numbers).not.toContain(hqA);
    expect(cells).not.toContain(`${String(HQ_A.x)},${String(HQ_A.y)}`);
    expect(JSON.stringify(h.messages(b))).not.toContain('hqTooClose');

    h.send(b, { type: 'placeHq', cell: HQ_B });
    h.send(b, { type: 'setReady', ready: true });
    // Au lancement, tous les QG sont révélés.
    const view = h.game(b);
    expect(view.turn).toBe(0);
    expect(view.players.map((p) => p.hqCell)).toEqual([hqA, cellIndex(map, HQ_B)]);
  });

  it('déplacer son QG annule sa validation ; valider sans QG est refusé', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    h.send(a, { type: 'launch' });
    h.send(b, { type: 'setReady', ready: true });
    expect(h.errors(b)).toEqual(['noHq']);
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.send(a, { type: 'setReady', ready: true });
    expect(h.room(b).players[0]?.ready).toBe(true);
    const moved = validHq({ x: HQ_A.x, y: HQ_A.y + 2 });
    h.send(a, { type: 'placeHq', cell: moved });
    expect(h.room(b).players[0]?.ready).toBe(false);
    expect(h.room(a).yourHq).toEqual(moved);
  });

  it('place au hasard le QG d’un joueur qui n’a rien posé à la fin du délai', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.clock.advance(PLACEMENT_MS - 1);
    expect(h.room(a).phase).toBe('placement');
    h.clock.advance(1);
    expect(h.room(a).phase).toBe('playing');
    const view = h.game(b);
    const [hqA = 0, hqB = 0] = view.players.map((p) => p.hqCell);
    expect(hqA).toBe(cellIndex(map, HQ_A));
    expect(cellDistance(map, hqA, hqB)).toBeGreaterThanOrEqual(MIN_HQ_DISTANCE);
  });

  it('un joueur qui part pendant le placement est retiré de la partie', () => {
    const h = new Harness();
    const { a, b } = h.lobby();
    const c = h.connect();
    h.send(c, { type: 'joinRoom', roomId: h.room(a).id, name: 'Chloé' });
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'placeHq', cell: HQ_A });
    h.send(b, { type: 'placeHq', cell: HQ_B });
    h.send(a, { type: 'setReady', ready: true });
    h.send(b, { type: 'setReady', ready: true });
    h.send(c, { type: 'leaveRoom' });
    expect(h.room(a).phase).toBe('playing');
    expect(h.game(a).players).toHaveLength(2);
    expect(h.room(a).players[2]?.left).toBe(true);
  });
});

describe('partie en temps réel', () => {
  it('applique un ordre au tour suivant, vu par l’autre joueur', () => {
    const h = new Harness();
    const { a, b } = h.started();
    const before = h.game(b);
    expect(h.last(b, 'game')?.nextTurnInMs).toBe(TURN_MS);
    const target = { x: HQ_A.x + 12, y: HQ_A.y };
    h.send(a, { type: 'expand', target, share: 0.5 });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'accepted' });
    expect(h.last(a, 'game')?.pending).toEqual([{ type: 'expand', target, share: 0.5 }]);
    // Rien ne change avant la fin du tour.
    expect(h.game(b)).toEqual(before);
    h.clock.advance(TURN_MS);
    const after = h.game(b);
    expect(after.turn).toBe(1);
    expect(after.players[0]?.territoryShare).toBeGreaterThan(
      before.players[0]?.territoryShare ?? Infinity,
    );
    expect(after.players[0]?.pushes.length).toBeLessThanOrEqual(1);
    expect(h.game(a).own?.reserve).toBeLessThan(150);
  });

  it('recrute et déplace un bataillon ; le brouillard le cache à l’autre joueur hors de portée', () => {
    const h = new Harness();
    const { a, b } = h.started();
    h.send(a, {
      type: 'recruit',
      men: { infantry: 0, cavalry: 30, scouts: 0, engineers: 0, artillery: 0 },
    });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'accepted' });
    expect(h.last(a, 'game')?.pending).toEqual([
      {
        type: 'recruit',
        men: { infantry: 0, cavalry: 30, scouts: 0, engineers: 0, artillery: 0 },
        at: null,
      },
    ]);
    h.clock.advance(TURN_MS);
    const battalion = h.game(a).battalions[0];
    expect(battalion?.men.cavalry).toBe(30);
    expect(battalion?.cell).toBe(cellIndex(map, HQ_A));
    expect(h.game(b).seen).toEqual([]);
    expect(h.game(b).battalions).toEqual([]);

    const id = battalion?.id ?? 0;
    // S'arrête à 3 cellules du QG de B, à portée de sa garnison sans l'assiéger (jalon M6).
    const nearB = { x: HQ_B.x, y: HQ_B.y - 3 };
    h.send(a, { type: 'move', battalion: id, destination: nearB, waypoints: [] });
    const pending = h.last(a, 'game')?.pending[0];
    expect(pending?.type).toBe('move');
    expect(pending?.type === 'move' ? pending.path.at(-1) : null).toBe(cellIndex(map, nearB));

    // Portée maximale d'une garnison de B : 4 cellules, doublées au plus par l'altitude.
    const maxReach = 2 * gameConfig.battalions.types.infantry.vision;
    const hqB = cellIndex(map, HQ_B);
    let seenOnce = false;
    for (let turn = 0; turn < 12; turn++) {
      const before = h.messages(b).length;
      h.clock.advance(TURN_MS);
      const track = h.game(a).battalions[0]?.track ?? [];
      const closest = Math.min(...track.map((cell) => cellDistance(map, cell, hqB)));
      for (const message of h.messages(b).slice(before)) {
        if (message.type !== 'game') continue;
        if (closest > maxReach) {
          expect(message.view.seen).toEqual([]);
          // B n'a aucun bataillon : aucun trajet ne figure dans ses messages.
          expect(JSON.stringify(message)).not.toContain('"track"');
        } else if (message.view.seen.length > 0) {
          seenOnce = true;
          expect(message.view.seen[0]).toMatchObject({
            owner: 0,
            approxStrength: 30,
            dominantType: 'cavalry',
          });
          expect(JSON.stringify(message.view.seen)).not.toContain('"men"');
        }
      }
    }
    expect(seenOnce).toBe(true);
  });

  it('deux joueurs se battent : chacun reçoit le journal du combat (jalon M6)', () => {
    const h = new Harness();
    const { a, b } = h.started();
    const men = { infantry: 0, cavalry: 40, scouts: 0, engineers: 0, artillery: 0 };
    h.send(a, { type: 'recruit', men });
    h.send(b, { type: 'recruit', men });
    h.clock.advance(TURN_MS);
    const idA = h.game(a).battalions[0]?.id ?? 0;
    const idB = h.game(b).battalions[0]?.id ?? 0;
    // Rendez-vous entre les deux QG, en charge, repli seulement en déroute.
    const meet = { x: HQ_A.x, y: Math.round((HQ_A.y + HQ_B.y) / 2) };
    const withdraw = { kind: 'losses', remainingShare: 0.25 } as const;
    h.send(a, { type: 'move', battalion: idA, destination: meet, waypoints: [], withdraw });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'accepted' });
    h.send(b, {
      type: 'move',
      battalion: idB,
      destination: meet,
      waypoints: [],
      arrivalPosture: 'hold',
    });
    expect(h.last(b, 'game')?.pending[0]).toMatchObject({ type: 'move', arrivalPosture: 'hold' });
    h.send(a, { type: 'setWithdraw', battalion: idA, withdraw, retreatTo: null });
    expect(h.last(a, 'game')?.pending[1]).toEqual({
      type: 'setWithdraw',
      battalion: idA,
      withdraw,
      retreatTo: -1,
    });
    let fought = false;
    for (let turn = 0; turn < 12 && !fought; turn++) {
      h.clock.advance(TURN_MS);
      const combats = h.game(a).combats;
      if (combats.length === 0) continue;
      fought = true;
      expect(combats.find((c) => c.kind === 'battalion' && c.battalion === idA)).toBeDefined();
      const enemy = h.game(b).combats.find((c) => c.kind === 'battalion' && c.battalion === idA);
      // Pertes d'un ennemi arrondies à 5 (DÉFAUT Q63).
      expect(
        enemy?.kind === 'battalion' ? enemy.lost % gameConfig.combat.enemyLossRounding : -1,
      ).toBe(0);
    }
    expect(fought).toBe(true);
  });

  it('refuse les ordres invalides avec le code de la simulation', () => {
    const h = new Harness();
    const { a } = h.started();
    const far = { x: HQ_A.x + 20, y: HQ_A.y };
    h.send(a, { type: 'expand', target: far, share: 0.3 });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'rejected', code: 'invalidShare' });
    h.send(a, { type: 'expand', target: HQ_A, share: 0.5 });
    expect(h.last(a, 'order')).toMatchObject({ code: 'targetOwned' });
    h.send(a, { type: 'expand', target: { x: 500, y: 2 }, share: 0.5 });
    expect(h.last(a, 'order')).toMatchObject({ code: 'targetOutsideMap' });
    h.send(a, { type: 'expand', target: far, share: 0.25 });
    h.send(a, { type: 'expand', target: far, share: 0.25 });
    h.send(a, { type: 'expand', target: far, share: 0.25 });
    expect(h.last(a, 'order')).toMatchObject({ code: 'tooManyPushes' });
    expect(h.last(a, 'game')?.pending).toHaveLength(2);
  });

  it('reprend une partie avec le bon jeton, refuse un mauvais jeton', () => {
    const h = new Harness();
    const { a, b, roomId } = h.started();
    const token = h.last(a, 'session')?.token ?? '';
    h.rooms.disconnect(a);
    expect(h.room(b).players[0]?.connected).toBe(false);

    const intruder = h.connect();
    h.send(intruder, { type: 'resume', roomId, token: 'x'.repeat(43) });
    expect(h.errors(intruder)).toEqual(['badSession']);
    expect(h.messages(intruder).some((m) => m.type === 'game')).toBe(false);

    const back = h.connect();
    h.send(back, { type: 'resume', roomId, token });
    expect(h.last(back, 'session')?.playerId).toBe(h.room(b).players[0]?.id);
    expect(h.room(back).phase).toBe('playing');
    expect(h.game(back).own?.index).toBe(0);
    expect(h.room(b).players[0]?.connected).toBe(true);

    // Un second onglet avec le même jeton prend la place du premier.
    const second = h.connect();
    h.send(second, { type: 'resume', roomId, token });
    expect(h.errors(back)).toEqual(['replaced']);
    h.send(back, { type: 'expand', target: { x: HQ_A.x + 12, y: HQ_A.y }, share: 0.5 });
    expect(h.errors(back)).toEqual(['replaced', 'notInRoom']);

    // Après un départ volontaire, le jeton ne vaut plus rien.
    h.send(second, { type: 'leaveRoom' });
    const again = h.connect();
    h.send(again, { type: 'resume', roomId, token });
    expect(h.errors(again)).toEqual(['badSession']);
  });

  it('joue 36 tours avec deux joueurs scriptés, au même résultat sur deux exécutions', () => {
    const play = () => {
      const h = new Harness(99);
      const { a, b } = h.started();
      const targets = [
        { x: HQ_A.x + 25, y: HQ_A.y + 10 },
        { x: HQ_B.x + 25, y: HQ_B.y - 10 },
      ];
      for (let turn = 0; turn < gameConfig.clock.turnsPerGame; turn++) {
        h.send(a, { type: 'expand', target: targets[0] ?? HQ_A, share: 0.25 });
        h.send(b, { type: 'expand', target: targets[1] ?? HQ_B, share: 0.5 });
        h.clock.advance(TURN_MS);
      }
      return { h, a, b };
    };
    const first = play();
    const second = play();
    const view = first.h.game(first.b);
    expect(view.turn).toBe(gameConfig.clock.turnsPerGame);
    expect(view.over).toBe(true);
    expect(first.h.room(first.a).phase).toBe('ended');
    expect(view.ranking).toHaveLength(2);
    expect(view.players.every((p) => p.territoryShare > 60 / map.controllableCells)).toBe(true);
    expect(second.h.game(second.b)).toEqual(view);
    expect(second.h.game(second.a)).toEqual(first.h.game(first.a));
    // Plus aucun tour programmé après la fin.
    first.h.clock.advance(TURN_MS * 3);
    expect(first.h.game(first.b).turn).toBe(gameConfig.clock.turnsPerGame);
  });
});

describe('diplomatie et communication (jalon M8)', () => {
  const chats = (h: Harness, connection: string) =>
    h.messages(connection).flatMap((m) => (m.type === 'chat' ? [m.chat] : []));

  it('signe une alliance par le réseau : proposition, réponse, pacte public', () => {
    const h = new Harness();
    const { a, b } = h.started();
    const idA = h.game(a).players[0]?.id;
    const idB = h.game(a).players[1]?.id;
    if (!idA || !idB) throw new Error('Joueurs absents.');
    h.send(a, { type: 'proposePact', to: idB, pact: 'alliance' });
    expect(h.last(a, 'order')).toEqual({ type: 'order', result: 'accepted' });
    expect(h.last(a, 'game')?.pending).toEqual([
      { type: 'proposePact', to: idB, pact: 'alliance' },
    ]);
    h.clock.advance(TURN_MS);
    expect(h.game(b).diplomacy.proposals).toEqual([
      { from: 0, to: 1, kind: 'alliance', lastTurn: 4 },
    ]);
    h.send(b, { type: 'answerPact', from: idA, accept: true });
    h.clock.advance(TURN_MS);
    expect(h.game(a).diplomacy.pacts).toEqual([
      { a: 0, b: 1, kind: 'alliance', sinceTurn: 2, lastTurn: -1 },
    ]);
    expect(h.game(a).players[1]?.relation).toBe('alliance');
    expect(h.game(b).log).toContainEqual({
      kind: 'pactSigned',
      turn: 2,
      a: 0,
      b: 1,
      pact: 'alliance',
    });
    // Trahison : immédiate, publique, comptée au badge du traître.
    h.send(a, { type: 'breakPact', with: idB, mode: 'betray' });
    h.clock.advance(TURN_MS);
    expect(h.game(b).players[0]?.betrayals).toBe(1);
    expect(h.game(b).diplomacy.pacts).toEqual([]);
  });

  it('relaie phrases et emojis à tous ou à un seul, avec un délai par joueur', () => {
    const h = new Harness();
    const { a, b } = h.started();
    const idA = h.game(a).players[0]?.id;
    const idB = h.game(a).players[1]?.id;
    h.send(a, { type: 'say', phrase: 'alliance', to: null });
    const said = { kind: 'say', from: idA, phrase: 'alliance', to: null };
    expect(chats(h, a)).toEqual([said]);
    expect(chats(h, b)).toEqual([said]);
    // Trop tôt : 1 message toutes les 2 secondes (DÉFAUT Q72).
    h.send(a, { type: 'emoji', emoji: 'handshake', to: null });
    expect(h.errors(a)).toEqual(['messageCooldown']);
    h.clock.advance(gameConfig.communication.realtimeMessageCooldownSeconds * 1000);
    h.send(b, { type: 'emoji', emoji: 'dagger', to: idA ?? null });
    expect(chats(h, a).at(-1)).toEqual({ kind: 'emoji', from: idB, emoji: 'dagger', to: idA });
    // On ne s'écrit pas à soi-même ; un inconnu n'est pas un destinataire.
    h.clock.advance(gameConfig.communication.realtimeMessageCooldownSeconds * 1000);
    h.send(b, { type: 'say', phrase: 'thanks', to: idB ?? null });
    h.send(b, { type: 'say', phrase: 'thanks', to: 'p999' as never });
    expect(h.errors(b)).toEqual(['invalidRecipient', 'invalidRecipient']);
  });

  it('les pings ne vont qu’aux alliés, un toutes les 5 secondes, sur la carte', () => {
    const h = new Harness();
    const { a, b } = h.started();
    const idA = h.game(a).players[0]?.id;
    const idB = h.game(a).players[1]?.id;
    if (!idA || !idB) throw new Error('Joueurs absents.');
    const cell = { x: HQ_A.x + 3, y: HQ_A.y };
    h.send(a, { type: 'ping', cell, phrase: 'attackHere' });
    // Sans alliance, seul l'auteur reçoit son ping.
    expect(chats(h, a)).toEqual([{ kind: 'ping', from: idA, cell, phrase: 'attackHere' }]);
    expect(chats(h, b)).toEqual([]);
    h.send(a, { type: 'ping', cell, phrase: null });
    expect(h.errors(a)).toEqual(['pingCooldown']);
    h.send(a, { type: 'ping', cell: { x: map.width, y: 0 }, phrase: null });
    expect(h.errors(a)).toEqual(['pingCooldown', 'malformed']);
    // Alliance signée : le ping arrive aussi chez l'allié.
    h.send(a, { type: 'proposePact', to: idB, pact: 'alliance' });
    h.clock.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: idA, accept: true });
    h.clock.advance(TURN_MS);
    h.send(a, { type: 'ping', cell, phrase: 'defendHere' });
    expect(chats(h, b)).toEqual([{ kind: 'ping', from: idA, cell, phrase: 'defendHere' }]);
  });

  it('refuse la communication hors partie', () => {
    const h = new Harness();
    const { a } = h.lobby();
    h.send(a, { type: 'say', phrase: 'alliance', to: null });
    expect(h.errors(a)).toEqual(['wrongPhase']);
  });
});
