import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import type { PlayerId } from '../types.ts';
import { createGame, hqSiteError } from './createGame.ts';
import { autoPlaceHqs, canPlaceHq } from './placement.ts';
import { cellCoord, cellDistance, cellIndex } from './simMap.ts';
import { reserveCap, reserveCapFor, victoryThreshold } from './territory.ts';
import { ranking } from './victory.ts';
import { fabricatedMap, uniformMap } from './testing/fabricatedMap.ts';
import { advanceTurn } from './turn.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const minDistance = gameConfig.start.minHqDistanceMeters / gameConfig.map.cellSizeMeters;

describe('placement des QG (§ Départ, économie et expansion par clic)', () => {
  const map = uniformMap(40, '.', [{ name: 'Ferme', type: 'locality', cell: { x: 3, y: 30 } }]);

  it('reprend les règles de createGame : carte, franchissable, hors lieu, 32 cellules', () => {
    expect(hqSiteError(map, { x: -1, y: 0 }, [])).toBe('hqOutsideMap');
    expect(hqSiteError(map, { x: 20, y: 20 }, [])).toBe('hqOnPlace');
    expect(hqSiteError(map, { x: 3, y: 30 }, [])).toBe('hqOnPlace');
    const other = cellIndex(map, { x: 3, y: 3 });
    expect(hqSiteError(map, { x: 3 + minDistance - 1, y: 3 }, [other])).toBe('hqTooClose');
    expect(hqSiteError(map, { x: 3 + minDistance, y: 3 }, [other])).toBeNull();
  });

  it('refuse une cellule infranchissable ou trop enclavée pour 60 cellules de départ', () => {
    const rows = [
      '~~~~~~~~~~~~',
      '~.....~.....',
      '~.....~.....',
      '~~~~~~~.....',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
      '............',
    ];
    const small = fabricatedMap(rows, [{ name: 'Vaour', type: 'vaour', cell: { x: 6, y: 6 } }]);
    expect(canPlaceHq(small, { x: 0, y: 0 }, [])).toBe(false);
    expect(canPlaceHq(small, { x: 2, y: 1 }, [])).toBe(false);
    expect(canPlaceHq(small, { x: 2, y: 8 }, [])).toBe(true);
  });

  it('complète les QG manquants avec des cellules valides, toujours les mêmes pour une graine', () => {
    const big = uniformMap(80, '.');
    const placed = cellIndex(big, { x: 10, y: 10 });
    const first = autoPlaceHqs(big, [placed, null, null], 42);
    expect(autoPlaceHqs(big, [placed, null, null], 42)).toEqual(first);
    expect(first[0]).toBe(placed);
    const cells = first.filter((cell): cell is number => cell !== null);
    expect(cells).toHaveLength(3);
    for (const [i, cell] of cells.entries()) {
      expect(canPlaceHq(big, cellCoord(big, cell), cells.slice(0, i))).toBe(true);
      for (const other of cells.slice(0, i)) {
        expect(cellDistance(big, cell, other)).toBeGreaterThanOrEqual(minDistance);
      }
    }
    const setup = cells.map((cell, i) => ({
      id: `p${String(i + 1)}` as PlayerId,
      hq: cellCoord(big, cell),
    }));
    expect(createGame(big, setup, 42).ok).toBe(true);
  });

  it('rend null quand il ne reste aucune cellule valide', () => {
    const tiny = uniformMap(20, '.');
    expect(autoPlaceHqs(tiny, [cellIndex(tiny, { x: 4, y: 4 }), null], 1)).toEqual([
      cellIndex(tiny, { x: 4, y: 4 }),
      null,
    ]);
  });
});

describe('plafond de réserve et classement', () => {
  const map = uniformMap(80, '.');
  const created = createGame(
    map,
    [
      { id: P1, hq: { x: 10, y: 10 } },
      { id: P2, hq: { x: 60, y: 60 } },
    ],
    3,
  );
  if (!created.ok) throw new Error(created.error.message);
  const state = created.state;

  it('plafond = 200 + 2 par cellule + 50 par lieu compté (le QG compte, DÉFAUT Q18)', () => {
    expect(reserveCapFor(60, 1)).toBe(200 + 2 * 60 + 50);
    expect(reserveCap(state, P1)).toBe(200 + 2 * 60 + 50);
    expect(reserveCap(state, 'inconnu' as PlayerId)).toBe(0);
  });

  it('classe par part du territoire, avec le même rang en cas d’égalité', () => {
    expect(ranking(state).map((entry) => entry.rank)).toEqual([1, 1]);
    const owner = [...state.owner];
    owner[cellIndex(map, { x: 30, y: 30 })] = 2;
    const next = { ...state, owner };
    expect(ranking(next).map((entry) => [entry.playerId, entry.rank])).toEqual([
      [P2, 1],
      [P1, 2],
    ]);
  });

  it('le plafond de la production est inchangé par la factorisation', () => {
    const { state: after } = advanceTurn(map, state, []);
    expect(after.players[0]?.reserve).toBeGreaterThan(state.players[0]?.reserve ?? Infinity);
  });
});

describe('seuil de victoire (§ Seuil dégressif)', () => {
  it('75 % aux tours 1-18, 60 % aux tours 19-27, 50 % aux tours 28-36', () => {
    expect([1, 18, 19, 27, 28, 36].map(victoryThreshold)).toEqual([0.75, 0.75, 0.6, 0.6, 0.5, 0.5]);
  });
});
