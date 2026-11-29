/**
 * Simulation (jalon M2) sur la vraie carte de Vaour (`maps/vaour.json`).
 */
import { readFileSync } from 'node:fs';
import {
  advanceTurn,
  cellCoord,
  cellIndex,
  createGame,
  emptyComposition,
  findPath,
  freshCombatFields,
  pathTurns,
  gameConfig,
  prepareMap,
  runGame,
  territoryCells,
  territoryShare,
  type CellCoord,
  type GameMap,
  type GameState,
  type Order,
  type PlayerId,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';

const map = prepareMap(
  JSON.parse(readFileSync(new URL('../maps/vaour.json', import.meta.url), 'utf8')) as GameMap,
);
const P1 = 'p1' as PlayerId;
/** QG à 9 cellules (environ 220 m) à l'ouest-nord-ouest de Vaour (70, 70). */
const HQ: CellCoord = { x: 62, y: 66 };

/** Engage 50 % de la réserve vers `target` à chaque tour où une poussée est libre. */
const pushToward =
  (target: CellCoord) =>
  (state: GameState): Order[] =>
    (state.players[0]?.pushes.length ?? 0) < gameConfig.start.simultaneousPushes
      ? [{ type: 'expand', player: P1, target, share: 0.5 }]
      : [];

const DIRECTIONS: Record<string, CellCoord> = {
  N: { x: 70, y: 0 },
  NE: { x: 139, y: 0 },
  E: { x: 139, y: 70 },
  SE: { x: 139, y: 139 },
  S: { x: 70, y: 139 },
  SO: { x: 0, y: 139 },
  O: { x: 0, y: 70 },
  NO: { x: 0, y: 0 },
};

describe('carte de Vaour', () => {
  it('compte 51 cellules franchissables isolées, que Q27 laisse dans le territoire contrôlable', () => {
    const start = cellIndex(map, { x: 70, y: 70 });
    const reached = new Uint8Array(map.size);
    reached[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const { x, y } = cellCoord(map, queue[head] ?? 0);
      for (const n of [
        { x: x - 1, y },
        { x: x + 1, y },
        { x, y: y - 1 },
        { x, y: y + 1 },
      ]) {
        if (n.x < 0 || n.y < 0 || n.x >= map.width || n.y >= map.height) continue;
        const index = cellIndex(map, n);
        if (reached[index] === 0 && map.neutralCost[index] !== null) {
          reached[index] = 1;
          queue.push(index);
        }
      }
    }
    const isolated = map.neutralCost
      .map((cost, cell) => (cost !== null && reached[cell] === 0 ? cell : -1))
      .filter((cell) => cell >= 0)
      .map((cell) => cellCoord(map, cell));
    expect(queue.length).toBe(19_390);
    expect(isolated).toHaveLength(51);
    expect(isolated.every(({ x, y }) => x >= 136 && x <= 139 && y >= 107 && y <= 139)).toBe(true);
    // DÉFAUT Q27 : toutes les cellules sauf les rivières, isolées comprises (question Q44).
    expect(map.controllableCells).toBe(19_441);
  });

  it('refuse un QG sur Vaour ou à moins de 800 m d’un autre', () => {
    const code = (hqs: CellCoord[]) => {
      const result = createGame(
        map,
        hqs.map((hq, i) => ({ id: `p${String(i + 1)}` as PlayerId, hq })),
        1,
      );
      return result.ok ? 'ok' : result.error.code;
    };
    expect(code([{ x: 70, y: 70 }])).toBe('hqOnPlace');
    expect(code([HQ, { x: 93, y: 66 }])).toBe('hqTooClose');
    expect(code([HQ, { x: 94, y: 66 }])).toBe('ok');
  });

  it('croît de plusieurs centaines de cellules en 36 tours en poussant à 50 % vers le sud-est', () => {
    const setup = { seed: 1, players: [{ id: P1, hq: HQ }] };
    const finalCells = Object.fromEntries(
      Object.entries(DIRECTIONS).map(([name, target]) => [
        name,
        territoryCells(runGame(map, setup, pushToward(target)).finalState, P1),
      ]),
    );
    const best = Math.max(...Object.values(finalCells));
    expect(finalCells.SE).toBe(best);

    const { states, rejected } = runGame(map, setup, pushToward(DIRECTIONS.SE ?? HQ));
    expect(rejected).toEqual([]);
    const table = [1, 6, 12, 24, 36].map((turn) => {
      const state = states[turn - 1];
      const player = state?.players[0];
      return {
        turn,
        cells: state ? territoryCells(state, P1) : 0,
        troops: Math.round(player?.reserve ?? 0),
        money: Math.round(player?.money ?? 0),
      };
    });
    expect(table).toMatchInlineSnapshot(`
      [
        {
          "cells": 100,
          "money": 205,
          "troops": 87,
          "turn": 1,
        },
        {
          "cells": 239,
          "money": 230,
          "troops": 42,
          "turn": 6,
        },
        {
          "cells": 302,
          "money": 260,
          "troops": 43,
          "turn": 12,
        },
        {
          "cells": 459,
          "money": 320,
          "troops": 55,
          "turn": 24,
        },
        {
          "cells": 654,
          "money": 380,
          "troops": 70,
          "turn": 36,
        },
      ]
    `);
    expect(table.at(-1)?.cells).toBeGreaterThanOrEqual(300);
    const last = states.at(-1);
    expect(last && territoryShare(last, P1)).toBeCloseTo((table.at(-1)?.cells ?? 0) / 19_441, 9);
  });
});

describe('bataillons sur la vraie carte (jalon M5)', () => {
  const infantry = { ...emptyComposition(), infantry: 100 };

  /** Fait marcher un bataillon d'infanterie de `from` à `to` et renvoie le tour d'arrivée. */
  function crossing(from: CellCoord, to: CellCoord): { turns: number; arrival: number } {
    const created = createGame(map, [{ id: P1, hq: HQ }], 1);
    if (!created.ok) throw new Error(created.error.message);
    const start = cellIndex(map, from);
    const path = findPath(map, start, cellIndex(map, to), infantry) ?? [];
    let state: GameState = {
      ...created.state,
      battalions: [
        {
          id: 1,
          owner: 0,
          men: infantry,
          cell: start,
          path: [],
          progress: 0,
          posture: 'march',
          experience: 0,
          disorganization: 0,
          holdTurns: 0,
          ...freshCombatFields(),
        },
      ],
      nextBattalionId: 2,
    };
    const order: Order = { type: 'move', player: P1, battalion: 1, destination: to, waypoints: [] };
    let arrival = 0;
    for (let turn = 1; turn <= 12 && arrival === 0; turn++) {
      state = advanceTurn(map, state, turn === 1 ? [order] : []).state;
      if (state.battalions[0]?.cell === cellIndex(map, to)) arrival = turn;
    }
    return { turns: pathTurns(map, start, path, infantry), arrival };
  }

  // GDD § Types et coûts : « L'infanterie traverse la carte en route en environ 7 tours »
  // (140 cellules à 20 cellules par tour). Tolérance : 7 ± 1 tour, soit ± 15 %. Les routes réelles
  // serpentent et un pas en diagonale vaut √2 cellule (DÉFAUT Q52) : la traversée la plus courte
  // par la route, du nord au sud, prend 7,5 tours ; d'ouest en est, 8 tours.
  it('l’infanterie traverse la carte par la route en environ 7 tours', () => {
    const northSouth = crossing({ x: 55, y: 2 }, { x: 84, y: 137 });
    expect(northSouth.turns).toBeGreaterThanOrEqual(6);
    expect(northSouth.turns).toBeLessThanOrEqual(8);
    expect(northSouth.arrival).toBe(Math.ceil(northSouth.turns));
    const westEast = crossing({ x: 2, y: 98 }, { x: 137, y: 96 });
    expect(westEast.turns).toBeGreaterThanOrEqual(6);
    expect(westEast.turns).toBeLessThanOrEqual(8.5);
  });
});
