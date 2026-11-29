/**
 * Couche réseau du combat (jalon M6) : validation des ordres de combat, estimation du rapport de
 * force et journal des combats filtré par `viewFor`.
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { freshCombatFields } from '../sim/battalionOrders.ts';
import { emptyComposition } from '../sim/battalions.ts';
import { createGame } from '../sim/createGame.ts';
import { cellIndex } from '../sim/simMap.ts';
import type { BattalionState, Composition, GameState } from '../sim/state.ts';
import { uniformMap } from '../sim/testing/fabricatedMap.ts';
import { advanceTurn } from '../sim/turn.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { parseClientMessage } from './validate.ts';
import { estimatePower, roundEnemyLoss, viewFor } from './view.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const P3 = 'p3' as PlayerId;

describe('validation des ordres de combat', () => {
  it('accepte un déplacement avec posture d’arrivée, condition et lieu de repli', () => {
    expect(
      parseClientMessage({
        type: 'move',
        battalion: 2,
        destination: { x: 4, y: 5 },
        arrivalPosture: 'hold',
        withdraw: { kind: 'ratio', ratio: 2, extra: 1 },
        retreatTo: null,
      }),
    ).toEqual({
      type: 'move',
      battalion: 2,
      destination: { x: 4, y: 5 },
      waypoints: [],
      arrivalPosture: 'hold',
      withdraw: { kind: 'ratio', ratio: 2 },
      retreatTo: null,
    });
    expect(
      parseClientMessage({
        type: 'setWithdraw',
        battalion: 2,
        withdraw: { kind: 'losses', remainingShare: 0.5 },
        retreatTo: { x: 1, y: 1 },
      }),
    ).toEqual({
      type: 'setWithdraw',
      battalion: 2,
      withdraw: { kind: 'losses', remainingShare: 0.5 },
      retreatTo: { x: 1, y: 1 },
    });
  });

  it('refuse les champs de combat mal formés', () => {
    const move = { type: 'move', battalion: 2, destination: { x: 4, y: 5 } };
    expect(parseClientMessage({ ...move, arrivalPosture: 'dance' })).toBeNull();
    expect(parseClientMessage({ ...move, withdraw: { kind: 'ratio', ratio: 'x' } })).toBeNull();
    expect(parseClientMessage({ ...move, withdraw: { kind: 'luck' } })).toBeNull();
    expect(parseClientMessage({ ...move, retreatTo: 'home' })).toBeNull();
    expect(
      parseClientMessage({ type: 'setWithdraw', battalion: 2, withdraw: { kind: 'losses' } }),
    ).toBeNull();
    expect(
      parseClientMessage({
        type: 'setWithdraw',
        battalion: 2,
        withdraw: { kind: 'losses', remainingShare: 0.5 },
      }),
    ).toBeNull();
  });
});

describe('vue du combat (viewFor)', () => {
  const map = uniformMap(60, '.');
  const comp = (partial: Partial<Composition>): Composition => ({
    ...emptyComposition(),
    ...partial,
  });

  function battle(): GameState {
    const created = createGame(
      map,
      [
        { id: P1, hq: { x: 5, y: 5 } },
        { id: P2, hq: { x: 54, y: 54 } },
        { id: P3, hq: { x: 5, y: 54 } },
      ],
      3,
      { combatRandomness: false },
    );
    if (!created.ok) throw new Error(created.error.message);
    const make = (
      id: number,
      owner: number,
      at: CellCoord,
      men: Partial<Composition>,
    ): BattalionState => ({
      id,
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
    });
    return {
      ...created.state,
      battalions: [
        make(1, 0, { x: 20, y: 40 }, { infantry: 100 }),
        make(2, 1, { x: 21, y: 40 }, { infantry: 63 }),
      ],
      nextBattalionId: 3,
    };
  }

  it('montre ses pertes exactes et celles de l’ennemi arrondies à 5 ; rien à un tiers', () => {
    const result = advanceTurn(map, battle(), []);
    const mine = viewFor(map, result.state, P1, result.tracks, result.combats);
    const own = mine.combats.find((c) => c.kind === 'battalion' && c.battalion === 1);
    const enemy = mine.combats.find((c) => c.kind === 'battalion' && c.battalion === 2);
    // Pertes du 1 : 0,2 × 63 × 0,8 ÷ 0,8 = 12,6 → 12 hommes retirés.
    expect(own).toMatchObject({ lost: 12, menBefore: 100 });
    // Pertes du 2 : 20 → arrondies à 20 ; effectif 63 → 60.
    expect(enemy).toMatchObject({ lost: 20, menBefore: 60 });
    const third = viewFor(map, result.state, P3, result.tracks, result.combats);
    expect(third.combats).toEqual([]);
    expect(roundEnemyLoss(12.4)).toBe(10);
    expect(roundEnemyLoss(12.6)).toBe(15);
  });

  it('estime le rapport de force en fourchette, à partir de ce que le joueur voit', () => {
    const state = battle();
    const view = viewFor(map, state, P1);
    const enemy = view.seen.find((s) => s.id === 2);
    expect(enemy?.approxStrength).toBe(60);
    const { seenSpread } = gameConfig.combat.estimate;
    expect(enemy?.power.low).toBeCloseTo(55 * 1 * (1 - seenSpread), 9);
    expect(enemy?.power.high).toBeCloseTo(65 * 1 * (1 + seenSpread), 9);
    // Puissance propre : 100 × 1.
    expect(view.battalions[0]?.estimate?.low).toBeCloseTo((55 * (1 - seenSpread)) / 100, 9);
    expect(view.battalions[0]?.estimate?.high).toBeCloseTo((65 * (1 + seenSpread)) / 100, 9);
    // Plus large pour un ennemi seulement vu en cours de tour.
    const lost = estimatePower(60, 'infantry', false);
    expect(lost.high - lost.low).toBeGreaterThan(
      (enemy?.power.high ?? 0) - (enemy?.power.low ?? 0),
    );
    // Aucun ennemi vu à portée : pas d'estimation.
    expect(viewFor(map, state, P3).battalions).toEqual([]);
    const alone = { ...state, battalions: state.battalions.slice(0, 1) };
    expect(viewFor(map, alone, P1).battalions[0]?.estimate).toBeNull();
  });

  it('ne dit jamais la composition ni les champs de combat privés d’un ennemi', () => {
    const view = viewFor(map, battle(), P1);
    const text = JSON.stringify(view.seen);
    for (const key of ['"men"', 'withdraw', 'retreatTo', 'combatStartMen', 'pendingLoss']) {
      expect(text).not.toContain(key);
    }
  });
});
