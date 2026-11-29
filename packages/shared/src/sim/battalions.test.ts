import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../deepFreeze.ts';
import { gameConfig } from '../gameConfig.ts';
import { estimatePower, viewFor } from '../net/view.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { freshCombatFields } from './battalionOrders.ts';
import { emptyComposition, speedOn, strength } from './battalions.ts';
import { createGame } from './createGame.ts';
import { applyOrder } from './orders.ts';
import { findPath, pathTurns } from './pathfinding.ts';
import { hashState, runGame } from './replay.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type { BattalionState, Composition, GameState, Order } from './state.ts';
import { fabricatedMap, uniformMap } from './testing/fabricatedMap.ts';
import { advanceTurn } from './turn.ts';
import { visibleCells } from './vision.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const { types } = gameConfig.battalions;

const comp = (partial: Partial<Composition>): Composition => ({
  ...emptyComposition(),
  ...partial,
});

function start(map: SimMap, hqs: CellCoord[] = [{ x: 5, y: 5 }], seed = 3): GameState {
  const ids = [P1, P2];
  const result = createGame(
    map,
    hqs.map((hq, i) => ({ id: ids[i] ?? P1, hq })),
    seed,
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

function ok(map: SimMap, state: GameState, order: Order): GameState {
  const result = applyOrder(map, state, order);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

/** Ajoute un bataillon fabriqué à l'état. */
function withBattalion(
  map: SimMap,
  state: GameState,
  at: CellCoord,
  men: Partial<Composition>,
  owner = 0,
  extra: Partial<BattalionState> = {},
): GameState {
  const battalion: BattalionState = {
    id: state.nextBattalionId,
    owner,
    men: comp(men),
    cell: cellIndex(map, at),
    path: [],
    progress: 0,
    posture: 'march',
    experience: 0,
    disorganization: 0,
    holdTurns: 0,
    ...freshCombatFields(),
    ...extra,
  };
  return {
    ...state,
    battalions: [...state.battalions, battalion],
    nextBattalionId: state.nextBattalionId + 1,
  };
}

const move = (battalion: number, destination: CellCoord, waypoints: CellCoord[] = []): Order => ({
  type: 'move',
  player: P1,
  battalion,
  destination,
  waypoints,
});

const at = (map: SimMap, state: GameState, id: number) => {
  const cell = state.battalions.find((b) => b.id === id)?.cell ?? -1;
  return { x: cell % map.width, y: Math.floor(cell / map.width) };
};

/** Fait marcher un bataillon un tour et renvoie sa position. */
function oneTurn(map: SimMap, state: GameState, to: CellCoord): CellCoord {
  const moved = advanceTurn(map, state, [move(1, to)]).state;
  return at(map, moved, 1);
}

describe('vitesses par terrain (§ Types et coûts)', () => {
  it('infanterie : 20 cellules par tour sur route, 10 en plaine, 5 en forêt', () => {
    for (const [code, cells] of [
      ['=', 20],
      ['.', 10],
      ['f', 5],
    ] as const) {
      const map = uniformMap(60, code);
      const state = withBattalion(map, start(map), { x: 2, y: 50 }, { infantry: 30 });
      expect(oneTurn(map, state, { x: 50, y: 50 })).toEqual({ x: 2 + cells, y: 50 });
    }
  });

  it('cavalerie 35 / 18 / 6, éclaireurs 30 / 20 / 10', () => {
    const expected: [string, Partial<Composition>, number][] = [
      ['=', { cavalry: 10 }, 35],
      ['.', { cavalry: 10 }, 18],
      ['f', { cavalry: 10 }, 6],
      ['=', { scouts: 10 }, 30],
      ['.', { scouts: 10 }, 20],
      ['f', { scouts: 10 }, 10],
    ];
    for (const [code, men, cells] of expected) {
      const map = uniformMap(60, code);
      const state = withBattalion(map, start(map), { x: 2, y: 50 }, men);
      expect(oneTurn(map, state, { x: 55, y: 50 })).toEqual({ x: 2 + cells, y: 50 });
    }
  });

  it('un bataillon mixte avance à la vitesse de son type le plus lent', () => {
    expect(speedOn(comp({ cavalry: 50, infantry: 1 }), 'road')).toBe(20);
    expect(speedOn(comp({ cavalry: 50, scouts: 1 }), 'forest')).toBe(6);
    // Pente comme forêt, pont comme route (Q6) ; artillerie interdite en forêt et sur pente (Q5).
    expect(speedOn(comp({ infantry: 1 }), 'slope')).toBe(5);
    expect(speedOn(comp({ infantry: 1 }), 'bridge')).toBe(20);
    expect(speedOn(comp({ artillery: 1 }), 'plain')).toBe(3);
    expect(speedOn(comp({ artillery: 1, infantry: 9 }), 'forest')).toBeNull();
    expect(speedOn(comp({ infantry: 1 }), 'river')).toBeNull();
  });

  it('un pas en diagonale vaut √2 cellule (DÉFAUT Q52)', () => {
    const map = uniformMap(60, '.');
    const state = withBattalion(map, start(map), { x: 2, y: 2 }, { infantry: 10 });
    // 10 cellules par tour : 7 pas en diagonale (7 × √2 ≈ 9,9).
    expect(oneTurn(map, state, { x: 40, y: 40 })).toEqual({ x: 9, y: 9 });
  });

  it('la vitesse dépend de la cellule où l’on entre, au micro-tick près', () => {
    // 5 cellules de route puis de la plaine : 5 / 20 = 0,25 tour, puis 7,5 cellules de plaine.
    const map = fabricatedMap(
      Array.from({ length: 12 }, () => '.=====' + '.'.repeat(24)),
      [{ name: 'Vaour', type: 'vaour', cell: { x: 15, y: 6 } }],
    );
    const state = withBattalion(
      map,
      start(map, [{ x: 20, y: 2 }]),
      { x: 0, y: 10 },
      {
        infantry: 10,
      },
    );
    const after = advanceTurn(map, state, [move(1, { x: 29, y: 10 })]);
    // 5 cases de route (0,25 tour) puis 7 cases de plaine entières (0,7 tour), 0,5 case entamée.
    expect(at(map, after.state, 1)).toEqual({ x: 12, y: 10 });
    const track = after.tracks[0]?.cells ?? [];
    expect(track).toHaveLength(gameConfig.clock.microTicksPerTurn + 1);
    expect(track[15]).toBe(cellIndex(map, { x: 5, y: 10 }));
    expect(after.state.battalions[0]?.progress).toBeCloseTo(0.5, 6);
  });
});

describe('itinéraire (A*)', () => {
  const rows = ['..........', '....=.....', '~~~~b~~~~~', '....=.....', '..........', '..........'];
  const map = fabricatedMap(
    rows.map((row) => row + '.'.repeat(30)),
    [{ name: 'Vaour', type: 'vaour', cell: { x: 20, y: 4 } }],
  );

  it('ne franchit une rivière que par un pont, sans couper le coin', () => {
    const men = comp({ infantry: 10 });
    const path = findPath(map, cellIndex(map, { x: 0, y: 0 }), cellIndex(map, { x: 0, y: 5 }), men);
    expect(path).not.toBeNull();
    expect(path).toContain(cellIndex(map, { x: 4, y: 2 }));
    const crossings = (path ?? []).filter((cell) => map.terrain[cell] === 'river');
    expect(crossings).toHaveLength(0);
    // Pas de diagonale qui longe la rivière : on entre sur le pont et on en sort tout droit.
    const bridge = (path ?? []).indexOf(cellIndex(map, { x: 4, y: 2 }));
    expect(path?.[bridge - 1]).toBe(cellIndex(map, { x: 4, y: 1 }));
    expect(path?.[bridge + 1]).toBe(cellIndex(map, { x: 4, y: 3 }));
  });

  it('refuse une destination inaccessible', () => {
    const men = comp({ infantry: 10 });
    expect(findPath(map, 0, cellIndex(map, { x: 0, y: 2 }), men)).toBeNull();
    const state = withBattalion(
      map,
      start(map, [{ x: 34, y: 4 }]),
      { x: 0, y: 0 },
      {
        infantry: 5,
      },
    );
    const result = applyOrder(map, state, move(1, { x: 0, y: 2 }));
    expect(result.ok ? null : result.error.code).toBe('noPath');
  });

  it('préfère un détour par la route quand il est plus rapide', () => {
    const detour = fabricatedMap(
      [
        '=========================',
        '=fffffffffffffffffffffff=',
        '=fffffffffffffffffffffff=',
        '.' + '.'.repeat(24),
        '.' + '.'.repeat(24),
        '.' + '.'.repeat(24),
        '.' + '.'.repeat(24),
        '.' + '.'.repeat(24),
      ],
      [{ name: 'Vaour', type: 'vaour', cell: { x: 12, y: 6 } }],
    );
    const men = comp({ infantry: 10 });
    const from = cellIndex(detour, { x: 0, y: 1 });
    const to = cellIndex(detour, { x: 24, y: 1 });
    const path = findPath(detour, from, to, men) ?? [];
    expect(path.every((cell) => detour.terrain[cell] !== 'forest')).toBe(true);
    // 22 pas droits et 2 diagonales de route à 1/20 de tour, contre 24 cellules de forêt à 1/5.
    expect(pathTurns(detour, from, path, men)).toBeCloseTo((22 + 2 * Math.SQRT2) / 20, 6);
  });

  it('suit les points de passage dans l’ordre', () => {
    const open = uniformMap(30, '.');
    const state = withBattalion(open, start(open), { x: 20, y: 20 }, { infantry: 10 });
    const ordered = ok(open, state, move(1, { x: 20, y: 28 }, [{ x: 28, y: 20 }]));
    const path = ordered.battalions[0]?.path ?? [];
    expect(path).toContain(cellIndex(open, { x: 28, y: 20 }));
    expect(path.at(-1)).toBe(cellIndex(open, { x: 20, y: 28 }));
    const tooMany = Array.from({ length: gameConfig.battalions.movement.maxWaypoints + 1 }, () => ({
      x: 21,
      y: 20,
    }));
    const refused = applyOrder(open, state, move(1, { x: 22, y: 20 }, tooMany));
    expect(refused.ok ? null : refused.error.code).toBe('tooManyWaypoints');
  });
});

describe('recrutement (§ Bataillons, DÉFAUT Q51)', () => {
  const map = uniformMap(40, '.');
  const recruit = (men: Partial<Composition>, player = P1): Order => ({
    type: 'recruit',
    player,
    men: comp(men),
  });

  it('crée un bataillon au QG et paie Troupes et Argent à plein tarif', () => {
    const state = start(map);
    const next = ok(map, state, recruit({ infantry: 40, cavalry: 20, scouts: 10 }));
    const battalion = next.battalions[0];
    expect(battalion).toMatchObject({
      id: 1,
      owner: 0,
      cell: cellIndex(map, { x: 5, y: 5 }),
      posture: 'march',
      experience: 0,
      disorganization: 0,
      path: [],
    });
    expect(strength(battalion?.men ?? comp({}))).toBe(70);
    expect(next.players[0]?.reserve).toBe(gameConfig.start.reserveTroops - 70);
    expect(next.players[0]?.money).toBeCloseTo(
      gameConfig.start.money - (40 * 0.5 + 20 * 2 + 10 * 1.5),
      9,
    );
    expect(next.nextBattalionId).toBe(2);
  });

  it('refuse le génie et l’artillerie, plus de 100 hommes, un bataillon vide', () => {
    const state = start(map);
    const code = (o: Order) => {
      const result = applyOrder(map, state, o);
      return result.ok ? null : result.error.code;
    };
    expect(code(recruit({ engineers: 5 }))).toBe('typeLocked');
    expect(code(recruit({ artillery: 5 }))).toBe('typeLocked');
    expect(code(recruit({ infantry: 101 }))).toBe('tooManyMen');
    expect(code(recruit({}))).toBe('invalidComposition');
    expect(code(recruit({ infantry: 1.5 }))).toBe('invalidComposition');
    expect(code(recruit({ infantry: -1, cavalry: 3 }))).toBe('invalidComposition');
  });

  it('refuse sans assez de troupes ou d’Argent', () => {
    const state = start(map);
    const poor = {
      ...state,
      players: state.players.map((p) => ({ ...p, money: 10, reserve: 30 })),
    };
    const code = (o: Order) => {
      const result = applyOrder(map, poor, o);
      return result.ok ? null : result.error.code;
    };
    expect(code(recruit({ infantry: 31 }))).toBe('noTroops');
    expect(code(recruit({ cavalry: 6 }))).toBe('noMoney');
    expect(code(recruit({ infantry: 20 }))).toBeNull();
  });

  it('compte les hommes des bataillons comme troupes engagées dans la jauge', () => {
    const state = ok(map, start(map), recruit({ infantry: 40 }));
    const view = viewFor(map, state, P1);
    expect(view.own?.engaged).toBe(40);
    expect(view.own?.reserve).toBe(gameConfig.start.reserveTroops - 40);
    expect(view.own?.upkeep).toBeCloseTo(40 * types.infantry.upkeep, 9);
  });
});

describe('détachement, fusion, posture', () => {
  const map = uniformMap(40, '.');
  const base = withBattalion(map, start(map), { x: 20, y: 20 }, { infantry: 40, cavalry: 20 });

  it('détache une part d’un type : le sous-groupe va à sa propre vitesse', () => {
    const split = ok(map, base, {
      type: 'split',
      player: P1,
      battalion: 1,
      share: 1,
      types: ['cavalry'],
    });
    expect(split.battalions.map((b) => b.men)).toEqual([
      comp({ infantry: 40 }),
      comp({ cavalry: 20 }),
    ]);
    expect(split.battalions[1]?.cell).toBe(split.battalions[0]?.cell);
    const moved = advanceTurn(map, split, [
      move(1, { x: 39, y: 20 }),
      move(2, { x: 39, y: 20 }),
    ]).state;
    expect(at(map, moved, 1).x).toBe(30);
    expect(at(map, moved, 2).x).toBe(38);
  });

  it('détache une part de tous les types', () => {
    const split = ok(map, base, {
      type: 'split',
      player: P1,
      battalion: 1,
      share: 0.25,
      types: [],
    });
    expect(split.battalions[1]?.men).toEqual(comp({ infantry: 10, cavalry: 5 }));
    const refuse = (share: number) => {
      const result = applyOrder(map, base, {
        type: 'split',
        player: P1,
        battalion: 1,
        share,
        types: [],
      });
      return result.ok ? null : result.error.code;
    };
    expect(refuse(1)).toBe('invalidComposition');
    expect(refuse(0)).toBe('invalidComposition');
    expect(refuse(0.001)).toBe('invalidComposition');
  });

  it('fusionne sur la même cellule, expérience moyenne pondérée moins 50 %', () => {
    let state = withBattalion(map, base, { x: 20, y: 20 }, { scouts: 20 }, 0, { experience: 0.1 });
    state = {
      ...state,
      battalions: state.battalions.map((b) => (b.id === 1 ? { ...b, experience: 0.2 } : b)),
    };
    const merged = ok(map, state, { type: 'merge', player: P1, battalion: 2, into: 1 });
    expect(merged.battalions).toHaveLength(1);
    expect(merged.battalions[0]?.men).toEqual(comp({ infantry: 40, cavalry: 20, scouts: 20 }));
    expect(merged.battalions[0]?.experience).toBeCloseTo(((0.2 * 60 + 0.1 * 20) / 80) * 0.5, 9);
  });

  it('refuse une fusion à plus de 100 hommes ou sur deux cellules', () => {
    const big = withBattalion(map, base, { x: 20, y: 20 }, { infantry: 41 });
    const far = withBattalion(map, base, { x: 21, y: 20 }, { infantry: 5 });
    const code = (state: GameState) => {
      const result = applyOrder(map, state, { type: 'merge', player: P1, battalion: 2, into: 1 });
      return result.ok ? null : result.error.code;
    };
    expect(code(big)).toBe('tooManyMen');
    expect(code(far)).toBe('notSameCell');
  });

  it('enregistre la posture, refuse les bataillons des autres', () => {
    const held = ok(map, base, { type: 'setPosture', player: P1, battalion: 1, posture: 'hold' });
    expect(held.battalions[0]?.posture).toBe('hold');
    const twoPlayers = start(map, [
      { x: 5, y: 5 },
      { x: 34, y: 34 },
    ]);
    const enemy = withBattalion(map, twoPlayers, { x: 30, y: 30 }, { infantry: 5 }, 1);
    const result = applyOrder(map, enemy, move(1, { x: 20, y: 20 }));
    expect(result.ok ? null : result.error.code).toBe('notYourBattalion');
    const missing = applyOrder(map, enemy, move(9, { x: 20, y: 20 }));
    expect(missing.ok ? null : missing.error.code).toBe('unknownBattalion');
  });
});

describe('vision (§ Vision)', () => {
  // Une colline à l'est : altitude de 300 m (ouest) à 400 m (colonne 39).
  const map = fabricatedMap(
    Array.from({ length: 40 }, (_, y) =>
      y === 30 ? '.'.repeat(30) + 'f'.repeat(10) : '.'.repeat(40),
    ),
    [{ name: 'Vaour', type: 'vaour', cell: { x: 20, y: 20 } }],
    ({ x }) => (x >= 35 ? 400 : 300),
  );

  it('portée par type, doublée au sommet de la carte', () => {
    const low = visibleCells(map, [{ cell: cellIndex(map, { x: 10, y: 10 }), range: 4 }]);
    expect(low[cellIndex(map, { x: 14, y: 10 })]).toBe(1);
    expect(low[cellIndex(map, { x: 15, y: 10 })]).toBe(0);
    const high = visibleCells(map, [{ cell: cellIndex(map, { x: 38, y: 10 }), range: 4 }]);
    expect(high[cellIndex(map, { x: 30, y: 10 })]).toBe(1);
    expect(high[cellIndex(map, { x: 29, y: 10 })]).toBe(0);
  });

  it('un bataillon caché en forêt n’est vu qu’à demi-portée', () => {
    const viewer = { cell: cellIndex(map, { x: 22, y: 30 }), range: 8 };
    const visible = visibleCells(map, [viewer]);
    expect(visible[cellIndex(map, { x: 29, y: 30 })]).toBe(1); // plaine à 7
    expect(visible[cellIndex(map, { x: 30, y: 30 })]).toBe(0); // forêt à 8 > 4
    expect(visible[cellIndex(map, { x: 26, y: 30 })]).toBe(1);
  });
});

describe('brouillard dans viewFor', () => {
  const map = uniformMap(60, '.');
  const base = start(map, [
    { x: 5, y: 5 },
    { x: 54, y: 54 },
  ]);
  // Éclaireurs de p1 en (20, 20), vision 8 ; infanterie de p2 en (40, 40) puis en (25, 20).
  const scouts = withBattalion(map, base, { x: 20, y: 20 }, { scouts: 10 });

  it('un bataillon ennemi hors de portée n’apparaît dans aucun message', () => {
    const state = withBattalion(map, scouts, { x: 40, y: 40 }, { infantry: 37, cavalry: 5 }, 1);
    const view = viewFor(map, state, P1);
    expect(view.seen).toEqual([]);
    const json = JSON.stringify(view);
    expect(json).not.toContain(String(cellIndex(map, { x: 40, y: 40 })));
    expect(json).not.toContain('"infantry":37');
    // L'autre joueur voit bien ses propres hommes.
    expect(viewFor(map, state, P2).battalions[0]?.men.infantry).toBe(37);
  });

  it('un ennemi vu : taille approximative et type dominant, jamais la composition', () => {
    const state = withBattalion(map, scouts, { x: 25, y: 20 }, { infantry: 37, cavalry: 5 }, 1);
    const view = viewFor(map, state, P1);
    expect(view.seen).toEqual([
      {
        id: 2,
        owner: 1,
        approxStrength: 40,
        dominantType: 'infantry',
        track: [cellIndex(map, { x: 25, y: 20 })],
        power: estimatePower(40, 'infantry', true),
        entrenched: false,
        routed: false,
      },
    ]);
    expect(JSON.stringify(view.seen)).not.toContain('"men"');
  });

  it('suit la visibilité micro-tick par micro-tick pendant le déplacement', () => {
    const state = withBattalion(map, scouts, { x: 40, y: 20 }, { cavalry: 10 }, 1);
    const order: Order = {
      type: 'move',
      player: P2,
      battalion: 2,
      destination: { x: 10, y: 20 },
      waypoints: [],
    };
    const result = advanceTurn(map, state, [order]);
    const view = viewFor(map, result.state, P1, result.tracks);
    const track = view.seen[0]?.track ?? [];
    expect(track).toHaveLength(gameConfig.clock.microTicksPerTurn + 1);
    // Invisible au départ (20 cellules), visible à l'arrivée à 8 cellules ou moins.
    expect(track[0]).toBe(-1);
    expect(track.at(-1)).toBe(cellIndex(map, { x: 22, y: 20 }));
    const firstSeen = track.findIndex((cell) => cell >= 0);
    expect(firstSeen).toBeGreaterThan(0);
    expect((track[firstSeen] ?? 0) % map.width).toBeLessThanOrEqual(28);
  });

  it('les garnisons des lieux voient comme une petite troupe (DÉFAUT Q54)', () => {
    const near = withBattalion(map, base, { x: 8, y: 5 }, { infantry: 10 }, 1);
    expect(viewFor(map, near, P1).seen).toHaveLength(1);
    const far = withBattalion(map, base, { x: 15, y: 5 }, { infantry: 10 }, 1);
    expect(viewFor(map, far, P1).seen).toHaveLength(0);
  });
});

describe('capture par les bataillons (§ Capture par les bataillons)', () => {
  const map = uniformMap(60, '.');
  const base = start(map, [
    { x: 8, y: 8 },
    { x: 40, y: 40 },
  ]);
  // Une cellule du territoire de p2 loin de son QG (à l'est de son territoire de départ).
  const target = { x: 42, y: 41 };
  const enemyCells = (state: GameState) =>
    state.owner.reduce((sum, owner) => sum + (owner === 2 ? 1 : 0), 0);

  it('un bataillon immobile un tour entier sur une zone ennemie prend le rayon de 2 cellules', () => {
    expect(base.owner[cellIndex(map, target)]).toBe(2);
    const state = withBattalion(map, base, target, { cavalry: 20 });
    const after = advanceTurn(map, state, []).state;
    const captured = after.owner.filter((owner, cell) => owner === 1 && base.owner[cell] === 2);
    // Disque de rayon 2 (13 cellules) : ses cellules ennemies, hors lieux (pris par siège seulement).
    const disk = base.owner.filter((owner, cell) => {
      const dx = (cell % map.width) - target.x;
      const dy = Math.floor(cell / map.width) - target.y;
      return owner === 2 && Math.hypot(dx, dy) <= 2;
    });
    expect(disk.length).toBeGreaterThanOrEqual(8);
    expect(captured).toHaveLength(disk.length);
    expect(after.owner[cellIndex(map, target)]).toBe(1);
    expect(enemyCells(after)).toBe(enemyCells(base) - disk.length);
    // Le QG, lieu à garnison, ne se prend pas ainsi, même au contact.
    const onHq = advanceTurn(
      map,
      withBattalion(map, base, { x: 41, y: 40 }, { cavalry: 20 }),
      [],
    ).state;
    expect(onHq.owner[cellIndex(map, { x: 40, y: 40 })]).toBe(2);
  });

  it('un bataillon qui arrive pendant le tour ne prend rien avant d’avoir tenu un tour entier', () => {
    const state = withBattalion(map, base, { x: 48, y: 40 }, { cavalry: 20 });
    const arrived = advanceTurn(map, state, [move(1, target)]).state;
    expect(arrived.owner[cellIndex(map, target)]).toBe(2);
    const held = advanceTurn(map, arrived, []).state;
    expect(held.owner[cellIndex(map, target)]).toBe(1);
  });

  it('rien n’est pris si un bataillon adverse est dans le rayon', () => {
    let state = withBattalion(map, base, target, { cavalry: 20 });
    state = withBattalion(map, state, { x: 43, y: 42 }, { infantry: 5 }, 1);
    const after = advanceTurn(map, state, []).state;
    expect(after.owner[cellIndex(map, target)]).toBe(2);
  });

  it('les cellules prises reviennent au neutre après 5 tours, sauf si l’expansion les relie', () => {
    const state = withBattalion(map, base, target, { cavalry: 20 });
    let current = advanceTurn(map, state, []).state;
    // Le bataillon repart : les cellules restent coupées de tout lieu de p1.
    current = advanceTurn(map, current, [move(1, { x: 50, y: 50 })]).state;
    const capturedCell = cellIndex(map, target);
    for (let turn = 2; turn <= 5; turn++) {
      expect(current.owner[capturedCell]).toBe(1);
      current = advanceTurn(map, current, []).state;
    }
    expect(current.owner[capturedCell]).toBe(0);

    // Reliées au territoire de p1 (fabriqué jusqu'au bord de la zone), elles restent.
    const linked = {
      ...state,
      owner: state.owner.map((owner, cell) => {
        const x = cell % map.width;
        const y = Math.floor(cell / map.width);
        return y === 40 && x >= 8 && x <= 41 ? 1 : owner;
      }),
    };
    let kept = advanceTurn(map, linked, []).state;
    for (let turn = 0; turn < 6; turn++) kept = advanceTurn(map, kept, []).state;
    expect(kept.owner[capturedCell]).toBe(1);
  });
});

describe('entretien et désorganisation (§ Argent, § Ravitaillement et renforts)', () => {
  const map = uniformMap(60, '.');
  const base = start(map, [{ x: 8, y: 8 }]);

  it('chaque bataillon coûte son entretien en Argent par tour', () => {
    const state = withBattalion(map, base, { x: 9, y: 9 }, { infantry: 50, cavalry: 10 });
    const noArmy = advanceTurn(map, base, []).state.players[0]?.money ?? 0;
    const withArmy = advanceTurn(map, state, []).state.players[0]?.money ?? 0;
    expect(noArmy - withArmy).toBeCloseTo(50 * 0.1 + 10 * 0.3, 9);
  });

  it('sans Argent, le bataillon se désorganise de 10 % par tour jusqu’à 30 %, puis se reprend', () => {
    let state = withBattalion(map, base, { x: 9, y: 9 }, { cavalry: 100 });
    state = { ...state, players: state.players.map((p) => ({ ...p, money: 0 })) };
    // Le revenu du QG (5) ne couvre pas l'entretien (30).
    const levels: number[] = [];
    for (let turn = 0; turn < 4; turn++) {
      state = advanceTurn(map, state, []).state;
      levels.push(state.battalions[0]?.disorganization ?? -1);
      expect(state.players[0]?.money).toBe(0);
    }
    expect(levels.map((l) => Math.round(l * 100))).toEqual([10, 20, 30, 30]);
    state = { ...state, players: state.players.map((p) => ({ ...p, money: 1000 })) };
    state = advanceTurn(map, state, []).state;
    expect(state.battalions[0]?.disorganization).toBeCloseTo(0.2, 9);
  });

  it('hors ravitaillement, loin du territoire relié, il se désorganise aussi', () => {
    const near = withBattalion(map, base, { x: 14, y: 8 }, { infantry: 10 });
    const far = withBattalion(map, base, { x: 40, y: 40 }, { infantry: 10 });
    expect(advanceTurn(map, near, []).state.battalions[0]?.disorganization).toBe(0);
    expect(advanceTurn(map, far, []).state.battalions[0]?.disorganization).toBeCloseTo(0.1, 9);
  });
});

describe('reproductibilité et pureté', () => {
  const map = uniformMap(60, '.');
  const setup = {
    seed: 11,
    players: [
      { id: P1, hq: { x: 8, y: 8 } },
      { id: P2, hq: { x: 50, y: 50 } },
    ],
  };
  const script = (state: GameState): Order[] => {
    const orders: Order[] = [];
    for (const [index, player] of state.players.entries()) {
      const own = state.battalions.filter((b) => b.owner === index);
      if (state.turn % 6 === 0 && player.reserve > 30) {
        orders.push({ type: 'recruit', player: player.id, men: comp({ infantry: 15, scouts: 5 }) });
      }
      for (const battalion of own) {
        if (battalion.path.length === 0) {
          const x = (battalion.id * 17 + state.turn * 7) % 60;
          const y = (battalion.id * 29 + state.turn * 11) % 60;
          orders.push({
            type: 'move',
            player: player.id,
            battalion: battalion.id,
            destination: { x, y },
            waypoints: [],
          });
        }
      }
      if (player.pushes.length === 0) {
        orders.push({ type: 'expand', player: player.id, target: { x: 30, y: 30 }, share: 0.25 });
      }
    }
    return orders;
  };

  it('36 tours avec bataillons : même résultat sur deux exécutions', () => {
    const first = runGame(map, setup, script);
    const second = runGame(map, setup, script);
    expect(second.turnHashes).toEqual(first.turnHashes);
    expect(first.finalState.turn).toBe(36);
    expect(first.finalState.battalions.length).toBeGreaterThanOrEqual(4);
    expect(first.states.some((s) => s.battalions.some((b) => b.path.length > 0))).toBe(true);
  });

  it('un état gelé traverse advanceTurn sans être modifié', () => {
    const created = start(map, [
      { x: 8, y: 8 },
      { x: 50, y: 50 },
    ]);
    let state = withBattalion(map, created, { x: 10, y: 10 }, { infantry: 20 });
    state = withBattalion(map, state, { x: 44, y: 50 }, { cavalry: 20 }, 1);
    const frozen = deepFreeze(JSON.parse(JSON.stringify(state)) as GameState);
    const before = hashState(frozen);
    const result = advanceTurn(map, frozen, [
      move(1, { x: 30, y: 30 }),
      { type: 'split', player: P1, battalion: 1, share: 0.5, types: [] },
      { type: 'recruit', player: P2, men: comp({ infantry: 10 }) },
    ]);
    expect(result.rejected).toEqual([]);
    expect(hashState(frozen)).toBe(before);
    expect(result.state.battalions).toHaveLength(4);
  });
});
