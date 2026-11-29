import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../deepFreeze.ts';
import { gameConfig } from '../gameConfig.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { applyOrder } from './orders.ts';
import { hashState, runGame } from './replay.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type { GameState, Order, PlayerSetup } from './state.ts';
import { territoryCells, territoryShare } from './territory.ts';
import { fabricatedMap, uniformMap } from './testing/fabricatedMap.ts';
import { advanceTurn } from './turn.ts';
import { captureCost, toWorld, transferCell } from './world.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const HQ: CellCoord = { x: 5, y: 5 };

function start(map: SimMap, players: readonly PlayerSetup[] = [{ id: P1, hq: HQ }], seed = 1) {
  const result = createGame(map, players, seed);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

function order(map: SimMap, state: GameState, o: Order): GameState {
  const result = applyOrder(map, state, o);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

const expand = (target: CellCoord, share: number, player = P1): Order => ({
  type: 'expand',
  player,
  target,
  share,
});

/** Donne des cellules à un joueur (1 = premier joueur) dans une copie de l'état. */
function withOwner(map: SimMap, state: GameState, cells: CellCoord[], owner = 1): GameState {
  const next = [...state.owner];
  for (const cell of cells) next[cellIndex(map, cell)] = owner;
  return { ...state, owner: next };
}

function block(x0: number, y0: number, x1: number, y1: number): CellCoord[] {
  const cells: CellCoord[] = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) cells.push({ x, y });
  return cells;
}

const { troops, start: startConfig } = gameConfig;
const cap = (cells: number, places: number) =>
  troops.reserveCap.base + troops.reserveCap.perCell * cells + troops.reserveCap.perPlace * places;

describe('createGame (§ Départ, économie et expansion par clic)', () => {
  const map = uniformMap(40, '.');

  it('donne au joueur 60 cellules d’un seul tenant autour du QG, 150 troupes, 200 Argent', () => {
    const state = start(map);
    expect(state.turn).toBe(0);
    expect(territoryCells(state, P1)).toBe(startConfig.territoryCells);
    expect(state.owner[cellIndex(map, HQ)]).toBe(1);
    const [player] = state.players;
    expect(player).toMatchObject({ reserve: 150, money: 200, pushes: [] });
    const hq = state.places.find((place) => place.type === 'hq');
    expect(hq).toEqual({ cell: cellIndex(map, HQ), type: 'hq', garrison: 200 });
  });

  it('accepte deux QG à 32 cellules (800 m) et refuse à 31', () => {
    expect(
      createGame(
        map,
        [
          { id: P1, hq: { x: 3, y: 3 } },
          { id: P2, hq: { x: 35, y: 3 } },
        ],
        1,
      ).ok,
    ).toBe(true);
    const tooClose = createGame(
      map,
      [
        { id: P1, hq: { x: 3, y: 3 } },
        { id: P2, hq: { x: 34, y: 3 } },
      ],
      1,
    );
    expect(tooClose.ok || tooClose.error.code).toBe('hqTooClose');
  });

  it('refuse les mises en place invalides avec une erreur typée', () => {
    const streamMap = fabricatedMap(
      Array.from({ length: 40 }, (_, y) =>
        Array.from({ length: 40 }, (_, x) =>
          (x === 6 && y <= 9) || (y === 9 && x <= 6) ? '~' : '.',
        ).join(''),
      ),
      [
        { name: 'Vaour', type: 'vaour', cell: { x: 20, y: 20 } },
        { name: 'Le Hameau', type: 'hamlet', cell: { x: 30, y: 30 } },
      ],
    );
    const code = (players: PlayerSetup[], seed = 1) => {
      const result = createGame(streamMap, players, seed);
      return result.ok ? 'ok' : result.error.code;
    };
    expect(code([{ id: P1, hq: HQ }], 1.5)).toBe('invalidSeed');
    expect(code([])).toBe('playerCount');
    expect(
      code([
        { id: P1, hq: { x: 20, y: 30 } },
        { id: P1, hq: { x: 20, y: 0 } },
      ]),
    ).toBe('duplicatePlayer');
    expect(code([{ id: P1, hq: { x: 40, y: 0 } }])).toBe('hqOutsideMap');
    expect(code([{ id: P1, hq: { x: 6, y: 2 } }])).toBe('hqImpassable');
    expect(code([{ id: P1, hq: { x: 30, y: 30 } }])).toBe('hqOnPlace');
    // Enclos de 6 × 9 = 54 cellules fermé par un ruisseau : pas de place pour 60 cellules.
    expect(code([{ id: P1, hq: { x: 2, y: 4 } }])).toBe('hqTooEnclosed');
  });
});

describe('production (§ Troupes, § Argent)', () => {
  it('produit 0,04 troupe par cellule + 10 au QG, ralentie près du plafond, et 5 Argent au QG', () => {
    const map = uniformMap(40, '.');
    const { state } = advanceTurn(map, start(map), []);
    const [player] = state.players;
    // Plafond 200 + 2 × 60 + 50 × 1 (le QG) = 370 ; (0,04 × 60 + 10) × (1 − 150 / 370) ≈ 7,373.
    expect(cap(60, 1)).toBe(370);
    expect(player?.reserve).toBeCloseTo(150 + 12.4 * (1 - 150 / 370), 9);
    expect(player?.reserve).toBeCloseTo(157.373, 3);
    expect(player?.money).toBe(205);
    expect(state.turn).toBe(1);
  });

  it('ajoute hameau, lieu-dit et route reliant deux lieux du joueur', () => {
    const rows = Array.from({ length: 40 }, (_, y) =>
      Array.from({ length: 40 }, (_, x) => (y === 5 && x >= 4 && x <= 10 ? '=' : '.')).join(''),
    );
    const map = fabricatedMap(rows, [
      { name: 'Vaour', type: 'vaour', cell: { x: 20, y: 20 } },
      { name: 'Le Hameau', type: 'hamlet', cell: { x: 9, y: 5 } },
      { name: 'Le Mas', type: 'locality', cell: { x: 6, y: 6 } },
    ]);
    const state = withOwner(map, start(map), block(4, 5, 10, 5));
    const cells = territoryCells(state, P1);
    const { state: next } = advanceTurn(map, state, []);
    const [player] = next.players;
    // Troupes : 0,04 par cellule + QG 10 + hameau 3, plafond avec 2 lieux.
    expect(player?.reserve).toBeCloseTo(150 + (0.04 * cells + 13) * (1 - 150 / cap(cells, 2)), 9);
    // Argent : QG 5 + hameau 2 + lieu-dit 1 + 7 cellules de route × 0,15.
    expect(player?.money).toBeCloseTo(200 + 5 + 2 + 1 + 7 * 0.15, 9);
  });

  it('ne compte pas la route si elle ne relie pas deux lieux du joueur', () => {
    const rows = Array.from({ length: 40 }, (_, y) =>
      Array.from({ length: 40 }, (_, x) => (y === 5 && x >= 4 && x <= 10 ? '=' : '.')).join(''),
    );
    const map = fabricatedMap(rows, [
      { name: 'Vaour', type: 'vaour', cell: { x: 20, y: 20 } },
      { name: 'Le Hameau', type: 'hamlet', cell: { x: 9, y: 5 } },
    ]);
    const { state } = advanceTurn(map, start(map), []);
    expect(state.players[0]?.money).toBe(205);
  });

  it('ne produit plus de troupes au plafond de réserve', () => {
    const map = uniformMap(40, '.');
    const initial = start(map);
    const atCap: GameState = {
      ...initial,
      players: initial.players.map((p) => ({ ...p, reserve: cap(60, 1) })),
    };
    expect(advanceTurn(map, atCap, []).state.players[0]?.reserve).toBe(cap(60, 1));
    const above: GameState = {
      ...initial,
      players: initial.players.map((p) => ({ ...p, reserve: 500 })),
    };
    expect(advanceTurn(map, above, []).state.players[0]?.reserve).toBe(500);
  });

  it('reconstitue la garnison d’un lieu tenu de 10 % de son maximum par tour (DÉFAUT Q17)', () => {
    const map = uniformMap(40, '.', [{ name: 'Le Hameau', type: 'hamlet', cell: { x: 9, y: 5 } }]);
    const initial = withOwner(map, start(map), [{ x: 9, y: 5 }]);
    const hamletCell = cellIndex(map, { x: 9, y: 5 });
    let state: GameState = {
      ...initial,
      places: initial.places.map((p) => (p.cell === hamletCell ? { ...p, garrison: 0 } : p)),
    };
    state = advanceTurn(map, state, []).state;
    expect(state.places.find((p) => p.cell === hamletCell)?.garrison).toBeCloseTo(2, 9);
    for (let i = 0; i < 12; i++) state = advanceTurn(map, state, []).state;
    expect(state.places.find((p) => p.cell === hamletCell)?.garrison).toBe(20);
  });
});

describe('expansion (§ Expansion par clic)', () => {
  const afterOnePush = (code: string, share: number) => {
    const map = uniformMap(40, code);
    const state = order(map, start(map), expand({ x: 39, y: 39 }, share));
    return { map, state: advanceTurn(map, state, []).state };
  };

  it('coûte 0,5 troupe par cellule de route, 1 en plaine, 2 en forêt ou en pente', () => {
    // 10 % de 150 = 15 troupes engagées.
    expect(territoryCells(afterOnePush('=', 0.1).state, P1)).toBe(60 + 30);
    expect(territoryCells(afterOnePush('.', 0.1).state, P1)).toBe(60 + 15);
    expect(territoryCells(afterOnePush('f', 0.1).state, P1)).toBe(60 + 7);
    expect(territoryCells(afterOnePush('/', 0.1).state, P1)).toBe(60 + 7);
  });

  it('rend à la réserve les troupes d’une poussée qui ne peut plus rien payer', () => {
    const { state } = afterOnePush('f', 0.1);
    const [player] = state.players;
    expect(player?.pushes).toEqual([]);
    // 150 − 15 engagées + 1 rendue, puis la production du tour sur 67 cellules.
    const reserve = 136;
    expect(player?.reserve).toBeCloseTo(reserve + 12.68 * (1 - reserve / cap(67, 1)), 9);
  });

  it('capture 40 cellules par tour au maximum et garde la poussée pour le tour suivant', () => {
    const map = uniformMap(60, '.');
    let state = order(map, start(map), expand({ x: 59, y: 59 }, 1));
    state = advanceTurn(map, state, []).state;
    expect(territoryCells(state, P1)).toBe(100);
    expect(state.players[0]?.pushes).toEqual([
      { id: 1, targetCell: cellIndex(map, { x: 59, y: 59 }), troops: 110 },
    ]);
    state = advanceTurn(map, state, []).state;
    expect(territoryCells(state, P1)).toBe(140);
    expect(state.players[0]?.pushes[0]?.troops).toBeCloseTo(70, 9);
  });

  it('limite à 2 poussées simultanées', () => {
    const map = uniformMap(60, '.');
    let state = order(map, start(map), expand({ x: 59, y: 59 }, 0.25));
    state = order(map, state, expand({ x: 0, y: 59 }, 0.25));
    const third = applyOrder(map, state, expand({ x: 59, y: 0 }, 0.25));
    expect(third.ok || third.error.code).toBe('tooManyPushes');
    const turn = advanceTurn(map, state, [expand({ x: 59, y: 0 }, 0.1)]);
    expect(turn.rejected.map((r) => r.error.code)).toEqual(['tooManyPushes']);
    // 25 % de 150 = 37,5 troupes, puis 25 % des 112,5 restantes = 28,125 troupes, en plaine.
    expect(territoryCells(turn.state, P1)).toBe(60 + 37 + 28);
  });

  it('s’arrête quand la cible est prise', () => {
    const map = uniformMap(40, '.');
    const state = order(map, start(map), expand({ x: 10, y: 5 }, 1));
    const next = advanceTurn(map, state, []).state;
    expect(next.owner[cellIndex(map, { x: 10, y: 5 })]).toBe(1);
    expect(next.players[0]?.pushes).toEqual([]);
    expect(territoryCells(next, P1)).toBeLessThan(100);
  });

  it('ne franchit pas un ruisseau sans pont, mais passe sur un pont (Q4, Q36)', () => {
    const rows = (withBridge: boolean) =>
      Array.from({ length: 40 }, (_, y) =>
        Array.from({ length: 40 }, (_, x) => {
          if (withBridge && y === 5 && (x === 11 || x === 13)) return '=';
          if (x === 12) return withBridge && y === 5 ? 'b' : '~';
          return '.';
        }).join(''),
      );
    const vaour = [{ name: 'Vaour', type: 'vaour' as const, cell: { x: 20, y: 20 } }];
    const play = (map: SimMap) => {
      let state = start(map);
      for (let turn = 0; turn < 8; turn++) {
        const orders = state.players[0]?.pushes.length === 0 ? [expand({ x: 30, y: 5 }, 0.5)] : [];
        state = advanceTurn(map, state, orders).state;
      }
      return state.owner.filter((owner, cell) => owner === 1 && cell % 40 > 12).length;
    };
    expect(play(fabricatedMap(rows(false), vaour))).toBe(0);
    expect(play(fabricatedMap(rows(true), vaour))).toBeGreaterThan(0);
  });

  it('capture un lieu neutre en payant sa garnison, qui tombe à zéro (DÉFAUT Q39)', () => {
    const map = uniformMap(40, '.', [{ name: 'Le Hameau', type: 'hamlet', cell: { x: 9, y: 5 } }]);
    const hamlet = cellIndex(map, { x: 9, y: 5 });
    // 10 % = 15 troupes : moins que plaine 1 + garnison 20.
    let state = advanceTurn(map, order(map, start(map), expand({ x: 9, y: 5 }, 0.1)), []).state;
    expect(state.owner[hamlet]).toBe(0);
    state = advanceTurn(map, order(map, start(map), expand({ x: 9, y: 5 }, 0.25)), []).state;
    expect(state.owner[hamlet]).toBe(1);
    // Garnison payée (0), puis reconstituée de 10 % pendant le tour.
    expect(state.places.find((p) => p.cell === hamlet)?.garrison).toBeCloseTo(2, 9);
  });

  it('coûte 2 × le terrain + la densité de défense pour une cellule ennemie (DÉFAUT Q21, Q22, Q41)', () => {
    const map = uniformMap(60, '.', [
      { name: 'Le Hameau', type: 'hamlet', cell: { x: 10, y: 50 } },
    ]);
    const state = start(map, [
      { id: P1, hq: HQ },
      { id: P2, hq: { x: 50, y: 5 } },
    ]);
    const world = toWorld(map, state);
    const enemyCell = cellIndex(map, { x: 50, y: 7 });
    // Densité : réserve non engagée 150 ÷ 60 cellules = 2,5.
    expect(captureCost(world, enemyCell, 0)).toBeCloseTo(2 * 1 + 2.5, 9);
    expect(captureCost(world, cellIndex(map, { x: 50, y: 5 }), 0)).toBeNull();
    expect(captureCost(world, cellIndex(map, { x: 10, y: 50 }), 0)).toBe(1 + 20);
    expect(captureCost(world, cellIndex(map, HQ), 0)).toBeNull();
    transferCell(world, enemyCell, 0);
    expect(world.players[1]?.reserve).toBe(150);
    expect(world.owner[enemyCell]).toBe(1);
    expect(world.cellCount).toEqual([61, 59]);
  });
});

describe('territoire coupé (§ Territoire coupé)', () => {
  const map = uniformMap(40, '.', [
    { name: 'Le Hameau', type: 'hamlet', cell: { x: 31, y: 31 } },
    { name: 'Le Village', type: 'village', cell: { x: 31, y: 36 } },
  ]);
  const cutBlock = block(30, 30, 32, 32);
  const setup = () => withOwner(map, start(map), [...cutBlock, ...block(30, 35, 32, 37)]);

  it('perd 10 % de production par tour puis redevient neutre après 5 tours (DÉFAUT Q23)', () => {
    let state = setup();
    const cells = territoryCells(state, P1);
    state = advanceTurn(map, state, []).state;
    const cut = cellIndex(map, { x: 30, y: 30 });
    expect(state.cutTurns[cut]).toBe(1);
    // 9 cellules coupées produisent à 90 %, hameau compris (3 troupes, 2 Argent).
    const weighted = cells - 9 * 0.1;
    expect(state.players[0]?.reserve).toBeCloseTo(
      150 + (0.04 * weighted + 10 + 3 * 0.9 + 6) * (1 - 150 / cap(cells, 3)),
      9,
    );
    expect(state.players[0]?.money).toBeCloseTo(200 + 5 + 2 * 0.9 + 4, 9);
    for (let turn = 2; turn <= 5; turn++) state = advanceTurn(map, state, []).state;
    expect(state.owner[cut]).toBe(1);
    expect(state.cutTurns[cut]).toBe(5);
    state = advanceTurn(map, state, []).state;
    expect(state.owner[cut]).toBe(0);
    expect(territoryCells(state, P1)).toBe(cells - 9);
  });

  it('un village rattache son territoire, pas un hameau (DÉFAUT Q24)', () => {
    const state = advanceTurn(map, setup(), []).state;
    expect(state.cutTurns[cellIndex(map, { x: 31, y: 31 })]).toBe(1);
    expect(state.cutTurns[cellIndex(map, { x: 30, y: 35 })]).toBe(0);
  });

  it('une cellule de nouveau reliée repart à zéro', () => {
    const initial = start(map);
    const cell = cellIndex(map, { x: 6, y: 5 });
    const state = { ...initial, cutTurns: initial.cutTurns.map((t, i) => (i === cell ? 3 : t)) };
    expect(advanceTurn(map, state, []).state.cutTurns[cell]).toBe(0);
  });

  it('une garnison coupée ne se reconstitue pas', () => {
    const initial = setup();
    const hamlet = cellIndex(map, { x: 31, y: 31 });
    const state = {
      ...initial,
      places: initial.places.map((p) => (p.cell === hamlet ? { ...p, garrison: 0 } : p)),
    };
    expect(advanceTurn(map, state, []).state.places.find((p) => p.cell === hamlet)?.garrison).toBe(
      0,
    );
  });
});

describe('ordres invalides', () => {
  const map = uniformMap(40, '.');
  const state = deepFreeze(start(map));
  const code = (o: Order, s: GameState = state) => {
    const result = applyOrder(map, s, o);
    return result.ok ? 'ok' : result.error.code;
  };

  it('renvoie une erreur typée sans exception ni modification de l’état', () => {
    const before = JSON.stringify(state);
    expect(code(expand({ x: 30, y: 30 }, 0.5, 'inconnu' as PlayerId))).toBe('unknownPlayer');
    expect(code(expand({ x: 30, y: 30 }, 0.3))).toBe('invalidShare');
    expect(code(expand({ x: 40, y: 3 }, 0.5))).toBe('targetOutsideMap');
    expect(code(expand({ x: -1, y: 3 }, 0.5))).toBe('targetOutsideMap');
    expect(code(expand(HQ, 0.5))).toBe('targetOwned');
    const noReserve = { ...state, players: state.players.map((p) => ({ ...p, reserve: 0 })) };
    expect(code(expand({ x: 30, y: 30 }, 0.5), noReserve)).toBe('noTroops');
    expect(code(expand({ x: 30, y: 30 }, 0.5), { ...state, turn: 36 })).toBe('gameOver');
    expect(code(expand({ x: 30, y: 30 }, 0.5))).toBe('ok');
    expect(code(expand({ x: 30, y: 30 }, 0.5), { ...state, mapId: 'autre' })).toBe('wrongMap');
    expect(JSON.stringify(state)).toBe(before);
  });

  it('refuse une poussée sans aucune cellule capturable au bord du territoire', () => {
    // Enclos de 6 × 10 = 60 cellules fermé par un ruisseau.
    const enclosed = fabricatedMap(
      Array.from({ length: 40 }, (_, y) =>
        Array.from({ length: 40 }, (_, x) =>
          (x === 6 && y <= 10) || (y === 10 && x <= 6) ? '~' : '.',
        ).join(''),
      ),
      [{ name: 'Vaour', type: 'vaour', cell: { x: 20, y: 20 } }],
    );
    const s = start(enclosed, [{ id: P1, hq: { x: 2, y: 4 } }]);
    const result = applyOrder(enclosed, s, expand({ x: 30, y: 30 }, 0.5));
    expect(result.ok || result.error.code).toBe('noFrontier');
  });

  it('ne joue plus après le dernier tour', () => {
    const over = { ...state, turn: gameConfig.clock.turnsPerGame };
    expect(advanceTurn(map, over, []).state).toBe(over);
  });
});

describe('état et reproductibilité', () => {
  const map = uniformMap(40, '.', [{ name: 'Le Hameau', type: 'hamlet', cell: { x: 30, y: 8 } }]);
  const script = (state: GameState): Order[] =>
    (state.players[0]?.pushes.length ?? 0) < 2
      ? [expand({ x: 39, y: 39 - (state.turn % 30) }, 0.5)]
      : [];

  it('passe un état gelé en profondeur dans advanceTurn sans erreur', () => {
    const state = deepFreeze(order(map, start(map), expand({ x: 39, y: 39 }, 0.5)));
    expect(() => advanceTurn(map, state, [expand({ x: 0, y: 39 }, 0.25)])).not.toThrow();
  });

  it('reste sérialisable en JSON sans perte', () => {
    const { finalState } = runGame(map, { seed: 7, players: [{ id: P1, hq: HQ }] }, script);
    expect(JSON.parse(JSON.stringify(finalState))).toEqual(finalState);
  });

  it('donne exactement la même partie avec la même graine', () => {
    const a = runGame(map, { seed: 7, players: [{ id: P1, hq: HQ }] }, script);
    const b = runGame(map, { seed: 7, players: [{ id: P1, hq: HQ }] }, script);
    expect(a.turnHashes).toHaveLength(gameConfig.clock.turnsPerGame);
    expect(a.turnHashes).toEqual(b.turnHashes);
    expect(hashState(a.finalState)).toBe(a.turnHashes.at(-1));
  });

  it('n’utilise pas encore le hasard : une autre graine ne change que la graine', () => {
    const a = runGame(map, { seed: 7, players: [{ id: P1, hq: HQ }] }, script).finalState;
    const b = runGame(map, { seed: 8, players: [{ id: P1, hq: HQ }] }, script).finalState;
    expect(hashState(a)).not.toBe(hashState(b));
    expect({ ...b, seed: a.seed, rngState: a.rngState }).toEqual(a);
  });

  it('mesure la part du territoire contrôlable (DÉFAUT Q27)', () => {
    const state = start(map);
    expect(territoryShare(state, P1)).toBe(60 / 1600);
    expect(territoryShare(state, 'inconnu' as PlayerId)).toBe(0);
  });

  it('refuse un état créé sur une autre carte', () => {
    const other = uniformMap(40, 'f');
    expect(() => advanceTurn(other, start(map), [])).toThrow(/Carte différente/);
  });
});
