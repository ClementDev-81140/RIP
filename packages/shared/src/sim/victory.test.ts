/**
 * Victoire, classement et élimination à 4 joueurs (GDD « Victoire et fin de partie », jalon M8).
 * Les trois scénarios de fin demandés par le jalon : seuil (et tous les QG), classement au
 * 36e tour, éliminations jusqu'au dernier joueur en jeu. Cas numérotés V1, V2…
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { viewFor } from '../net/view.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { applyOrder } from './orders.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type { GameState } from './state.ts';
import { run, withBattalions, withPact } from './testing/diplomacyArena.ts';
import { fabricatedMap, type FabricatedPlace } from './testing/fabricatedMap.ts';
import { territoryShare, trophyRecruitDiscount } from './territory.ts';
import { advanceTurn } from './turn.ts';
import { isGameOver, nextThreshold, ranking } from './victory.ts';

const W = 60;
const H = 41;
const IDS = ['p1', 'p2', 'p3', 'p4'] as PlayerId[];
const HQS: CellCoord[] = [
  { x: 3, y: 3 },
  { x: 56, y: 3 },
  { x: 3, y: 37 },
  { x: 56, y: 37 },
];
const VAOUR: FabricatedPlace = { name: 'Vaour', type: 'vaour', cell: { x: 30, y: 20 } };
const VILLAGE_B: FabricatedPlace = { name: 'Bellevue', type: 'village', cell: { x: 45, y: 10 } };
const VILLAGE_C: FabricatedPlace = { name: 'Lacapelle', type: 'village', cell: { x: 10, y: 30 } };
const HAMLET_D: FabricatedPlace = { name: 'Le Mas', type: 'hamlet', cell: { x: 45, y: 30 } };

/**
 * Partie à 4 sur une plaine de 60 × 41 ; `zone(x, y)` donne le propriétaire de chaque cellule
 * (indice + 1, 0 neutre). Par défaut, quatre quarts de 600 cellules et la ligne y = 20 neutre.
 */
function game(zone: (x: number, y: number) => number = quarters): {
  map: SimMap;
  state: GameState;
} {
  const rows = Array.from({ length: H }, () => '.'.repeat(W));
  const map = fabricatedMap(rows, [VAOUR, VILLAGE_B, VILLAGE_C, HAMLET_D]);
  const created = createGame(
    map,
    IDS.map((id, i) => ({ id, hq: HQS[i] ?? { x: 0, y: 0 } })),
    11,
    { combatRandomness: false },
  );
  if (!created.ok) throw new Error(created.error.message);
  const owner = map.terrain.map((_, cell) => zone(cell % W, Math.floor(cell / W)));
  return { map, state: { ...created.state, owner } };
}

function quarters(x: number, y: number): number {
  if (y === 20) return 0;
  return (y < 20 ? 1 : 3) + (x < 30 ? 0 : 1);
}

const at = (map: SimMap, x: number, y: number) => cellIndex(map, { x, y });
const withOwner = (state: GameState, changes: readonly (readonly [number, number])[]) => {
  const owner = [...state.owner];
  for (const [cell, who] of changes) owner[cell] = who;
  return { ...state, owner };
};
const share = (state: GameState, i: number) => territoryShare(state, IDS[i] ?? ('' as PlayerId));

describe('V1 — scénario 1 : victoire au seuil (GDD § Seuil dégressif)', () => {
  // A tient tout sauf trois coins (B, C, D gardent leur QG) : 1 962 cellules sur 2 460.
  const big = (x: number, y: number) => {
    if (x >= 50) return y < 20 ? 2 : 4;
    if (x < 8 && y >= 30) return 3;
    return 1;
  };

  it('75 % au tour 1 : A gagne aussitôt, la partie se fige', () => {
    const { map, state } = game(big);
    expect(share(state, 0)).toBeCloseTo(1962 / 2460, 9);
    const { state: after } = run(map, state, 1);
    expect(after.outcome).toMatchObject({ winner: 0, reason: 'threshold', turn: 1 });
    expect(after.outcome?.ranking.map((r) => r.playerId)).toEqual(['p1', 'p4', 'p2', 'p3']);
    expect(after.log).toContainEqual({ kind: 'victory', turn: 1, player: 0, reason: 'threshold' });
    expect(isGameOver(after)).toBe(true);
    // Plus aucun ordre ni tour.
    const refused = applyOrder(map, after, {
      type: 'expand',
      player: IDS[1] ?? ('' as PlayerId),
      target: { x: 40, y: 5 },
      share: 1,
    });
    expect(refused.ok ? null : refused.error.code).toBe('gameOver');
    expect(advanceTurn(map, after, []).state).toBe(after);
    // La vue l'annonce à tous.
    const view = viewFor(map, after, IDS[2] ?? ('' as PlayerId));
    expect(view.over).toBe(true);
    expect(view.outcome).toMatchObject({ winner: 0, reason: 'threshold' });
    expect(view.ranking?.[0]?.playerId).toBe('p1');
  });

  it('le seuil baisse : 70 % ne suffit pas au tour 18, suffit au tour 19 (60 %)', () => {
    // A tient x < 43 sauf le coin de C : 43 × 41 − 88 = 1 675 cellules, 68 %.
    const mid = (x: number, y: number) => {
      if (x >= 43) return y < 20 ? 2 : 4;
      if (x < 8 && y >= 30) return 3;
      return 1;
    };
    const { map, state } = game(mid);
    expect(share(state, 0)).toBeCloseTo(1675 / 2460, 9);
    const at17 = advanceTurn(map, { ...state, turn: 17 }, []).state;
    expect(at17.turn).toBe(18);
    expect(at17.outcome).toBeNull();
    const at18 = advanceTurn(map, at17, []).state;
    expect(at18.outcome).toMatchObject({ winner: 0, reason: 'threshold', turn: 19 });
    expect(nextThreshold(1)).toEqual({ share: 0.6, fromTurn: 19 });
    expect(nextThreshold(19)).toEqual({ share: 0.5, fromTurn: 28 });
    expect(nextThreshold(30)).toBeNull();
  });

  it('alertes publiques à 85 % puis 95 % du seuil, une fois chacune', () => {
    // 42 colonnes : 1 634 cellules, 66,4 % ≥ 0,85 × 75 % ; 45 colonnes : 1 757, 71,4 % ≥ 0,95 × 75 %.
    const cols = (k: number) => (x: number, y: number) => {
      if (x >= k) return y < 20 ? 2 : 4;
      if (x < 8 && y >= 30) return 3;
      return 1;
    };
    const { map, state } = game(cols(42));
    const { state: t1 } = run(map, state, 2);
    const alerts = t1.log.filter((e) => e.kind === 'thresholdAlert');
    expect(alerts).toEqual([
      { kind: 'thresholdAlert', turn: 1, player: 0, level: 0.85, threshold: 0.75 },
    ]);
    const owner = game(cols(45)).state.owner;
    const { state: t3 } = run(map, { ...t1, owner }, 1);
    expect(t3.log.filter((e) => e.kind === 'thresholdAlert')).toEqual([
      ...alerts,
      { kind: 'thresholdAlert', turn: 3, player: 0, level: 0.95, threshold: 0.75 },
    ]);
    expect(t3.outcome).toBeNull();
  });

  it('tous les QG : victoire immédiate, même loin du seuil', () => {
    const { map, state } = game();
    const hqs = HQS.slice(1).map((c) => [at(map, c.x, c.y), 1] as const);
    const start = withOwner(state, hqs);
    expect(share(start, 0)).toBeLessThan(0.3);
    const { state: after } = run(map, start, 1);
    expect(after.outcome).toMatchObject({ winner: 0, reason: 'allHqs', turn: 1 });
    expect(after.log.filter((e) => e.kind === 'placeCaptured')).toEqual([]);
  });
});

describe('V2 — scénario 2 : classement au 36e tour (GDD § Seuil dégressif, ligne « Fin »)', () => {
  it('égalité de territoire : les QG, puis les villages, puis Vaour départagent', () => {
    const { map, state } = game();
    // A prend le QG de C (et lui rend une cellule ordinaire) ; D prend Vaour (et en lâche une).
    const start = withOwner({ ...state, turn: 35 }, [
      [at(map, 3, 37), 1],
      [at(map, 10, 10), 3],
      [at(map, 30, 20), 4],
      [at(map, 50, 30), 0],
    ]);
    for (let i = 0; i < 4; i++) expect(share(start, i)).toBeCloseTo(600 / 2460, 9);
    const { state: after } = run(map, start, 1);
    expect(after.turn).toBe(36);
    expect(after.outcome).toMatchObject({ winner: 0, reason: 'ranking', turn: 36 });
    expect(after.outcome?.ranking).toEqual([
      expect.objectContaining({ playerId: 'p1', rank: 1, hqs: 2, villages: 0, vaour: 0 }),
      expect.objectContaining({ playerId: 'p2', rank: 2, hqs: 1, villages: 1, vaour: 0 }),
      // Le hameau de D ne compte pas comme village (DÉFAUT Q71) ; Vaour le place devant C.
      expect.objectContaining({ playerId: 'p4', rank: 3, hqs: 1, villages: 0, vaour: 1 }),
      expect.objectContaining({ playerId: 'p3', rank: 4, hqs: 0, villages: 1, vaour: 0 }),
    ]);
    expect(after.log.at(-1)).toEqual({ kind: 'victory', turn: 36, player: 0, reason: 'ranking' });
  });

  it('le territoire passe avant tout le reste', () => {
    const { map, state } = game();
    const start = withOwner({ ...state, turn: 35 }, [
      [at(map, 3, 37), 1],
      [at(map, 0, 20), 4],
      [at(map, 1, 20), 4],
    ]);
    const { state: after } = run(map, start, 1);
    expect(after.outcome).toMatchObject({ winner: 3, reason: 'ranking' });
  });

  it('égalité parfaite : match nul, même rang pour tous (DÉFAUT Q71)', () => {
    const { map, state } = game((x, y) => {
      // Quatre quarts sans village ni Vaour : on rend les villages et le hameau neutres.
      const plain = quarters(x, y);
      if ((x === 45 && y === 10) || (x === 10 && y === 30) || (x === 45 && y === 30)) return 0;
      return plain;
    });
    const balanced = withOwner({ ...state, turn: 35 }, [
      [at(map, 0, 20), 2],
      [at(map, 59, 20), 3],
      [at(map, 1, 20), 4],
    ]);
    const { state: after } = run(map, balanced, 1);
    expect(after.outcome).toMatchObject({ winner: -1, reason: 'draw', turn: 36 });
    expect(after.outcome?.ranking.map((r) => r.rank)).toEqual([1, 1, 1, 1]);
    expect(after.log.some((e) => e.kind === 'victory')).toBe(false);
  });
});

describe('V3 — scénario 3 : éliminations jusqu’au dernier en jeu (GDD § Élimination)', () => {
  it('B tombe aussitôt, C tient 3 tours de dernier souffle, puis D, et A gagne seul', () => {
    // A et D se partagent la carte ; B et C n'ont plus rien. C garde un bataillon, chez son allié A
    // (il ne peut rien y prendre).
    const { map, state } = game((x) => (x < 30 ? 1 : 4));
    const start = withBattalions(map, withPact(state, 0, 2, 'alliance'), [
      [2, { x: 20, y: 30 }, { infantry: 60 }],
    ]);
    const { state: t1 } = run(map, start, 1);
    expect(t1.log).toContainEqual({ kind: 'eliminated', turn: 1, player: 1 });
    expect(t1.log).toContainEqual({ kind: 'lastStand', turn: 1, player: 2 });
    expect(t1.players.map((p) => p.eliminatedTurn)).toEqual([-1, 1, -1, -1]);
    expect(t1.players[2]?.lastStand).toBe(3);
    // B ne joue plus et regarde tout en spectateur.
    const refused = applyOrder(map, t1, {
      type: 'expand',
      player: IDS[1] ?? ('' as PlayerId),
      target: { x: 40, y: 5 },
      share: 1,
    });
    expect(refused.ok ? null : refused.error.code).toBe('eliminated');
    const spectator = viewFor(map, t1, IDS[1] ?? ('' as PlayerId));
    expect(spectator.spectator).toBe(true);
    expect(spectator.seen).toMatchObject([{ id: 1, owner: 2, approxStrength: 60 }]);
    // C ne voit que ce que voit son bataillon.
    expect(viewFor(map, t1, IDS[2] ?? ('' as PlayerId)).spectator).toBe(false);

    const { state: t3 } = run(map, t1, 2);
    expect(t3.players[2]).toMatchObject({ lastStand: 1, eliminatedTurn: -1 });
    const { state: t4 } = run(map, t3, 1);
    expect(t4.players[2]).toMatchObject({ lastStand: -1, eliminatedTurn: 4 });
    expect(t4.battalions.filter((b) => b.owner === 2)).toEqual([]);
    // Un éliminé sort de ses pactes.
    expect(t4.diplomacy.pacts).toEqual([]);
    expect(t4.outcome).toBeNull();

    // D perd ses terres (rendues neutres) : il est éliminé, A est le dernier en jeu.
    const lost = { ...t4, owner: t4.owner.map((o) => (o === 4 ? 0 : o)) };
    const { state: t5 } = run(map, lost, 1);
    expect(t5.outcome).toMatchObject({ winner: 0, reason: 'lastStanding', turn: 5 });
    // Les éliminés passent derrière, le dernier éliminé devant (DÉFAUT Q71).
    expect(t5.outcome?.ranking.map((r) => [r.playerId, r.rank, r.eliminatedTurn])).toEqual([
      ['p1', 1, -1],
      ['p4', 2, 5],
      ['p3', 3, 4],
      ['p2', 4, 1],
    ]);
  });

  it('reprendre une cellule pendant le dernier souffle annule le compte à rebours', () => {
    const { map, state } = game((x) => (x < 30 ? 1 : 4));
    const start = withBattalions(map, withPact(state, 0, 2, 'alliance'), [
      [2, { x: 20, y: 30 }, { infantry: 60 }],
    ]);
    const { state: t2 } = run(map, start, 2);
    expect(t2.players[2]?.lastStand).toBe(2);
    const back = withOwner(t2, [[at(map, 20, 30), 3]]);
    const { state: t3 } = run(map, back, 1);
    expect(t3.players[2]).toMatchObject({ lastStand: -1, eliminatedTurn: -1 });
  });

  it('perdre son QG n’élimine pas', () => {
    const { map, state } = game();
    const { state: after } = run(map, withOwner(state, [[at(map, 56, 3), 1]]), 2);
    expect(after.players[1]?.eliminatedTurn).toBe(-1);
  });
});

describe('V4 — QG trophée (DÉFAUT Q31)', () => {
  it('+10 % d’Argent et de troupes par QG ennemi tenu ; le trophée suit le QG', () => {
    // A tient x < 30 (son QG, celui de C, le village de C) ; D le reste (son QG, celui de B,
    // le village de B, le hameau et Vaour).
    const { map, state } = game((x) => (x < 30 ? 1 : 4));
    const gain = (s: GameState, i: number) =>
      (advanceTurn(map, s, []).state.players[i]?.money ?? 0) - (s.players[i]?.money ?? 0);
    const income = gameConfig.money.placeIncome;
    const bonus = 1 + gameConfig.elimination.hqTrophy.productionBonusPerHq;
    expect(gain(state, 0)).toBeCloseTo((2 * income.hq + income.village) * bonus, 9);
    expect(gain(state, 3)).toBeCloseTo(
      (2 * income.hq + income.village + income.hamlet + income.vaour) * bonus,
      9,
    );
    // A prend aussi le QG de B : deux trophées.
    const both = withOwner(state, [[at(map, 56, 3), 1]]);
    expect(gain(both, 0)).toBeCloseTo((3 * income.hq + income.village) * (1 + 2 * (bonus - 1)), 9);
    expect(gain(both, 3)).toBeCloseTo(income.hq + income.village + income.hamlet + income.vaour, 9);
  });

  it('recrues 10 % moins chères par QG, au plus 30 %', () => {
    expect(trophyRecruitDiscount(0)).toBe(0);
    expect(trophyRecruitDiscount(1)).toBeCloseTo(0.1, 9);
    expect(trophyRecruitDiscount(3)).toBeCloseTo(0.3, 9);
    expect(trophyRecruitDiscount(5)).toBeCloseTo(
      gameConfig.elimination.hqTrophy.maxRecruitCostReduction,
      9,
    );
  });
});

describe('V5 — classement sans fin de partie', () => {
  it('ranking() classe par part de territoire', () => {
    const { state } = game((x, y) => (x < 40 ? 1 : quarters(x, y)));
    expect(ranking(state).map((r) => r.playerId)).toEqual(['p1', 'p2', 'p4', 'p3']);
  });
});
