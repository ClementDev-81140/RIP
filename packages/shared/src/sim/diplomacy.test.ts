/**
 * Tests de la diplomatie (GDD « Diplomatie », jalon M8). Chaque cas est numéroté (D1, D2…) et repris
 * dans le tableau de la PR. Les pertes attendues suivent la formule du GDD
 * (`Pertes_A = 0,20 × Puissance_B ÷ Défense_A`), hasard désactivé.
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { viewFor } from '../net/view.ts';
import { strength } from './battalions.ts';
import { modifiersOf, relationOf, setInactive } from './diplomacy.ts';
import { applyOrder } from './orders.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type {
  BattalionCombatReport,
  GameState,
  Order,
  StructureState,
  TurnResult,
} from './state.ts';
import {
  A,
  B,
  C,
  arena,
  battalionOf,
  run,
  WIDTH,
  withBattalions,
  withPact,
} from './testing/diplomacyArena.ts';
import { advanceTurn } from './turn.ts';

const { diplomacy: rules, combat } = gameConfig;
const march = combat.postures.march;
const gddLoss = (power: number, defense: number) => (combat.lossCoefficient * power) / defense;

const men = (state: GameState, id: number) =>
  strength(battalionOf(state, id)?.men ?? ({} as never));
const exactLoss = (state: GameState, id: number, before: number) =>
  before - men(state, id) + (battalionOf(state, id)?.pendingLoss ?? 0);
const report = (result: TurnResult | undefined, id: number) =>
  result?.combats.find(
    (r): r is BattalionCombatReport => r.kind === 'battalion' && r.battalion === id,
  );
const ok = (map: SimMap, state: GameState, order: Order): GameState => {
  const result = applyOrder(map, state, order);
  if (!result.ok) throw new Error(`${result.error.code} : ${result.error.message}`);
  return result.state;
};
const errorOf = (map: SimMap, state: GameState, order: Order) => {
  const result = applyOrder(map, state, order);
  return result.ok ? null : result.error.code;
};
const chebyshev = (a: number, b: number) =>
  Math.max(
    Math.abs((a % WIDTH) - (b % WIDTH)),
    Math.abs(Math.floor(a / WIDTH) - Math.floor(b / WIDTH)),
  );

describe('D1 — trois états, bilatéraux et non transitifs (GDD § Trois états)', () => {
  it('une proposition acceptée au tour suivant donne le pacte, public, avant les combats', () => {
    const { map, state } = arena();
    const { state: proposed } = run(map, state, 1, () => [
      { type: 'proposePact', player: A, to: C, pact: 'alliance' },
    ]);
    expect(relationOf(proposed.diplomacy, 0, 2)).toBe('none');
    expect(viewFor(map, proposed, C).diplomacy.proposals).toEqual([
      { from: 0, to: 2, kind: 'alliance', lastTurn: 4 },
    ]);
    // Les propositions sont privées : B ne les voit pas.
    expect(viewFor(map, proposed, B).diplomacy.proposals).toEqual([]);
    const { state: signed } = run(map, proposed, 1, () => [
      { type: 'answerPact', player: C, from: A, accept: true },
    ]);
    expect(relationOf(signed.diplomacy, 0, 2)).toBe('alliance');
    expect(signed.log).toContainEqual({
      kind: 'pactSigned',
      turn: 2,
      a: 0,
      b: 2,
      pact: 'alliance',
    });
    // Le pacte est public : B le voit.
    expect(viewFor(map, signed, B).diplomacy.pacts).toEqual([
      { a: 0, b: 2, kind: 'alliance', sinceTurn: 2, lastTurn: -1 },
    ]);
    expect(viewFor(map, signed, B).players[0]?.relation).toBe('none');
    expect(viewFor(map, signed, C).players[0]?.relation).toBe('alliance');
  });

  it('l’allié de mon allié n’est pas mon allié : A et B se battent malgré A–C et C–B', () => {
    const { map, state } = arena();
    let start = withPact(withPact(state, 0, 2, 'alliance'), 2, 1, 'alliance');
    start = withBattalions(map, start, [
      [0, { x: 30, y: 10 }, { infantry: 100 }],
      [1, { x: 31, y: 10 }, { infantry: 100 }],
    ]);
    const { results } = run(map, start, 1);
    expect(report(results[0], 1)?.enemies).toEqual([1]);
    expect(report(results[0], 1)?.lost).toBe(20);
  });

  it('un refus efface la proposition ; on ne vise ni soi-même ni un joueur inconnu', () => {
    const { map, state } = arena();
    const proposed = ok(map, state, {
      type: 'proposePact',
      player: A,
      to: C,
      pact: 'nonAggression',
    });
    const refused = ok(map, proposed, { type: 'answerPact', player: C, from: A, accept: false });
    expect(refused.diplomacy.proposals).toEqual([]);
    expect(refused.diplomacy.pacts).toEqual([]);
    expect(errorOf(map, state, { type: 'proposePact', player: A, to: A, pact: 'alliance' })).toBe(
      'selfTarget',
    );
    expect(errorOf(map, state, { type: 'answerPact', player: C, from: B, accept: true })).toBe(
      'noProposal',
    );
  });
});

describe('D2 — propositions : 3 tours de validité, une par cible tous les 2 tours (DÉFAUT Q29)', () => {
  it('reste valable 3 tours puis disparaît', () => {
    const { map, state } = arena();
    const { state: after3 } = run(map, state, 3, (turn) =>
      turn === 1 ? [{ type: 'proposePact', player: A, to: C, pact: 'nonAggression' }] : [],
    );
    expect(after3.diplomacy.proposals).toHaveLength(1);
    // Réponse au tour 4 : encore valable.
    const { state: signed } = run(map, after3, 1, () => [
      { type: 'answerPact', player: C, from: A, accept: true },
    ]);
    expect(relationOf(signed.diplomacy, 0, 2)).toBe('nonAggression');
    // Sans réponse, elle disparaît à la fin du tour 4.
    const { state: after4 } = run(map, after3, 1);
    expect(after4.diplomacy.proposals).toEqual([]);
  });

  it('une seule proposition à la même cible tous les 2 tours', () => {
    const { map, state } = arena();
    const { state: after1 } = run(map, state, 1, () => [
      { type: 'proposePact', player: A, to: C, pact: 'nonAggression' },
    ]);
    const again: Order = { type: 'proposePact', player: A, to: C, pact: 'alliance' };
    expect(errorOf(map, after1, again)).toBe('proposalCooldown');
    // Une autre cible reste possible.
    expect(errorOf(map, after1, { ...again, to: B })).toBeNull();
    const { state: after2 } = run(map, after1, 1);
    expect(errorOf(map, after2, again)).toBeNull();
  });
});

describe('D3 — PNA : pas d’attaque, pas de passage (GDD § Trois états)', () => {
  it('deux bataillons au contact ne se battent pas', () => {
    const { map, state } = arena();
    const start = withBattalions(map, withPact(state, 0, 2, 'nonAggression'), [
      [0, { x: 19, y: 30 }, { infantry: 100 }],
      [2, { x: 20, y: 30 }, { infantry: 100 }],
    ]);
    const { state: after, results } = run(map, start, 2);
    expect(results.flatMap((r) => r.combats)).toEqual([]);
    expect(men(after, 1)).toBe(100);
    expect(men(after, 2)).toBe(100);
  });

  it('une poussée ne prend rien chez le partenaire, alors qu’elle mord un ennemi', () => {
    const { map, state } = arena();
    const push: Order = { type: 'expand', player: A, target: { x: 30, y: 33 }, share: 1 };
    const countC = (s: GameState) => s.owner.filter((o) => o === 3).length;
    const { state: peace } = run(map, withPact(state, 0, 2, 'nonAggression'), 1, () => [push]);
    expect(countC(peace)).toBe(countC(state));
    const { state: war } = run(map, state, 1, () => [push]);
    expect(countC(war)).toBeLessThan(countC(state));
  });

  it('un déplacement vers le territoire du partenaire est refusé ; en sortir est permis', () => {
    const { map, state } = arena();
    const pna = withPact(state, 0, 2, 'nonAggression');
    const start = withBattalions(map, pna, [
      [0, { x: 18, y: 30 }, { infantry: 50 }],
      [0, { x: 25, y: 30 }, { infantry: 50 }],
    ]);
    expect(
      errorOf(map, start, {
        type: 'move',
        player: A,
        battalion: 1,
        destination: { x: 25, y: 30 },
        waypoints: [],
      }),
    ).toBe('noPassage');
    expect(
      errorOf(map, start, {
        type: 'move',
        player: A,
        battalion: 2,
        destination: { x: 15, y: 30 },
        waypoints: [],
      }),
    ).toBeNull();
  });
});

describe('D4 — alliance : vision, libre passage, empilement (GDD § Ce qui se partage)', () => {
  it('la vision est partagée, non transitive, et l’allié se voit en entier', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [2, { x: 38, y: 30 }, { infantry: 30, cavalry: 10 }],
      [1, { x: 41, y: 30 }, { infantry: 50 }],
    ]);
    // Sans pacte, A ne voit rien de ce coin de la carte.
    expect(viewFor(map, start, A).seen).toEqual([]);
    const allied = withPact(start, 0, 2, 'alliance');
    const view = viewFor(map, allied, A);
    expect(view.seen.map((s) => s.id)).toEqual([2]);
    expect(view.allies).toMatchObject([{ id: 1, owner: 2, men: { infantry: 30, cavalry: 10 } }]);
    // Non transitif : B, allié de C seulement, ne prête pas ses yeux à A. Le bataillon de B au
    // fond de son territoire reste invisible ; celui que C voit reste un ennemi pour A.
    const far = withBattalions(map, start, [[1, { x: 55, y: 3 }, { infantry: 20 }]]);
    const chain = withPact(withPact(far, 2, 1, 'alliance'), 0, 2, 'alliance');
    expect(viewFor(map, chain, A).seen.map((s) => s.id)).toEqual([2]);
    expect(viewFor(map, chain, A).allies.map((s) => s.id)).toEqual([1]);
    expect(
      viewFor(map, chain, C)
        .allies.map((s) => s.id)
        .sort(),
    ).toEqual([2, 3]);
  });

  it('libre passage : on traverse le territoire allié sans combat ni capture', () => {
    const { map, state } = arena();
    const allied = withPact(state, 0, 2, 'alliance');
    const start = withBattalions(map, allied, [[0, { x: 18, y: 30 }, { infantry: 50 }]]);
    const moved = ok(map, start, {
      type: 'move',
      player: A,
      battalion: 1,
      destination: { x: 25, y: 30 },
      waypoints: [],
    });
    const { state: after, results } = run(map, moved, 4);
    expect(battalionOf(after, 1)?.cell).toBe(cellIndex(map, { x: 25, y: 30 }));
    expect(results.flatMap((r) => r.combats)).toEqual([]);
    expect(after.owner.filter((o) => o === 3).length).toBe(
      state.owner.filter((o) => o === 3).length,
    );
  });

  it('empilement : pertes au prorata et largeur de front partagée', () => {
    // Route de 3 cellules (largeur 60) ; A 80 et C 40 empilés sur la route, B 60 en plaine à côté.
    const road = [23, 24, 25].map((x) => ({ at: { x, y: 30 }, code: '=' }));
    const { map, state } = arena({ cells: road });
    const start = withBattalions(map, withPact(state, 0, 2, 'alliance'), [
      [0, { x: 24, y: 30 }, { infantry: 80 }],
      [2, { x: 24, y: 30 }, { infantry: 40 }],
      [1, { x: 25, y: 31 }, { infantry: 60 }],
    ]);
    const { state: after } = run(map, start, 1);
    // B (puissance 48) se répartit au prorata des effectifs : 2/3 sur A, 1/3 sur C.
    expect(exactLoss(after, 1, 80)).toBeCloseTo(gddLoss(48 * (2 / 3), march.defense), 6);
    expect(exactLoss(after, 2, 40)).toBeCloseTo(gddLoss(48 * (1 / 3), march.defense), 6);
    expect(exactLoss(after, 1, 80)).toBeCloseTo(2 * exactLoss(after, 2, 40), 6);
    // 120 hommes sur une route de largeur 60 : la moitié de chacun combat. Puissance 96 × 0,5.
    expect(exactLoss(after, 3, 60)).toBeCloseTo(gddLoss(96 * 0.5, march.defense), 6);
  });

  it('ravitaillement dans le réseau allié : pas de désorganisation chez l’allié', () => {
    const { map, state } = arena();
    const deep = withBattalions(map, state, [[0, { x: 30, y: 32 }, { infantry: 50 }]]);
    const { state: alone } = run(map, deep, 1);
    expect(battalionOf(alone, 1)?.disorganization).toBeCloseTo(
      gameConfig.supply.disorganizationPerTurn,
      9,
    );
    const { state: allied } = run(map, withPact(deep, 0, 2, 'alliance'), 1);
    expect(battalionOf(allied, 1)?.disorganization).toBe(0);
  });

  it('le territoire et les lieux d’un allié sont intouchables', () => {
    const village = { name: 'Bellevue', type: 'village' as const, cell: { x: 30, y: 30 } };
    const { map, state } = arena({ places: [village] });
    const at = cellIndex(map, village.cell);
    const owner = state.owner.map((o, cell) => (cell === at ? 3 : o));
    const start = withBattalions(map, withPact({ ...state, owner }, 0, 2, 'alliance'), [
      [0, village.cell, { infantry: 100 }],
      [0, { x: 25, y: 30 }, { infantry: 100 }],
    ]);
    const garrison = start.places.find((p) => p.cell === at)?.garrison;
    const { state: after, results } = run(map, start, 4);
    expect(results.flatMap((r) => r.combats)).toEqual([]);
    expect(after.places.find((p) => p.cell === at)?.garrison).toBeGreaterThanOrEqual(garrison ?? 0);
    expect(after.owner.filter((o) => o === 3).length).toBe(owner.filter((o) => o === 3).length);
  });
});

describe('D5 — alliance vers PNA : immédiat, 2 tours pour partir (GDD § Sortir d’un pacte)', () => {
  it('coupe la vision tout de suite, puis reconduit les troupes restées après 2 tours', () => {
    const { map, state } = arena();
    const start = withBattalions(map, withPact(state, 0, 2, 'alliance'), [
      [0, { x: 30, y: 32 }, { infantry: 50 }],
      [2, { x: 38, y: 30 }, { infantry: 30 }],
    ]);
    expect(viewFor(map, start, A).allies).toHaveLength(1);
    const { state: after1 } = run(map, start, 1, () => [
      { type: 'breakPact', player: A, with: C, mode: 'downgrade' },
    ]);
    expect(relationOf(after1.diplomacy, 0, 2)).toBe('nonAggression');
    expect(after1.log).toContainEqual({ kind: 'allianceEnded', turn: 1, by: 0, other: 2 });
    expect(viewFor(map, after1, A).allies).toEqual([]);
    expect(viewFor(map, after1, A).diplomacy.graces).toEqual([{ guest: 0, host: 2, lastTurn: 2 }]);
    const { state: after2 } = run(map, after1, 1);
    expect(battalionOf(after2, 1)?.cell).toBe(cellIndex(map, { x: 30, y: 32 }));
    const { state: after3 } = run(map, after2, 1);
    const cell = battalionOf(after3, 1)?.cell ?? -1;
    expect(after3.owner[cell]).not.toBe(3);
    expect(chebyshev(cell, cellIndex(map, { x: 30, y: 32 }))).toBe(7);
    expect(after3.diplomacy.graces).toEqual([]);
  });

  it('seule une alliance redevient un PNA', () => {
    const { map, state } = arena();
    const pna = withPact(state, 0, 2, 'nonAggression');
    expect(errorOf(map, pna, { type: 'breakPact', player: A, with: C, mode: 'downgrade' })).toBe(
      'invalidBreak',
    );
    expect(errorOf(map, state, { type: 'breakPact', player: A, with: C, mode: 'notice' })).toBe(
      'noPact',
    );
  });
});

describe('D6 — PNA vers sans pacte : préavis de 2 tours sans attaque', () => {
  it('pas de combat pendant le préavis, combat au 3e tour', () => {
    const { map, state } = arena();
    const start = withBattalions(map, withPact(state, 0, 2, 'nonAggression'), [
      [0, { x: 19, y: 30 }, { infantry: 100 }],
      [2, { x: 20, y: 30 }, { infantry: 100 }],
    ]);
    const { state: after, results } = run(map, start, 3, (turn) =>
      turn === 1 ? [{ type: 'breakPact', player: A, with: C, mode: 'notice' }] : [],
    );
    expect(results[0]?.state.log).toContainEqual({
      kind: 'noticeGiven',
      turn: 1,
      by: 0,
      other: 2,
      lastTurn: 2,
    });
    expect(results[0]?.combats).toEqual([]);
    expect(results[1]?.combats).toEqual([]);
    expect(report(results[2], 1)?.lost).toBe(20);
    expect(after.log).toContainEqual({ kind: 'pactEnded', turn: 3, a: 0, b: 2 });
    // Pas de malus : ce n'est pas une trahison.
    expect(after.diplomacy.betrayals).toEqual([0, 0, 0]);
  });
});

describe('D7 — trahison : malus chiffrés, badge, délai de 6 tours (GDD § Malus de trahison)', () => {
  it('PNA trahi : traître −15 % (2 tours), victime +15 % de défense (2 tours)', () => {
    const { map, state } = arena();
    const start = withBattalions(map, withPact(state, 0, 2, 'nonAggression'), [
      [0, { x: 19, y: 30 }, { infantry: 100 }],
      [2, { x: 20, y: 30 }, { infantry: 100 }],
    ]);
    const { state: after, results } = run(map, start, 1, () => [
      { type: 'breakPact', player: A, with: C, mode: 'betray' },
    ]);
    const traitor = 1 - rules.betrayal.nonAggression.penalty;
    const victim = 1 + rules.betrayal.victimDefenseBonus;
    // Traître : 0,2 × 80 ÷ (0,8 × 0,85) = 23,53 ; victime : 0,2 × 80 × 0,85 ÷ (0,8 × 1,15) = 14,78.
    expect(exactLoss(after, 1, 100)).toBeCloseTo(gddLoss(80, march.defense * traitor), 6);
    expect(exactLoss(after, 2, 100)).toBeCloseTo(gddLoss(80 * traitor, march.defense * victim), 6);
    expect(exactLoss(after, 1, 100)).toBeCloseTo(23.529, 3);
    expect(exactLoss(after, 2, 100)).toBeCloseTo(14.783, 3);
    expect(report(results[0], 1)?.enemies).toEqual([2]);
    expect(after.log).toContainEqual({
      kind: 'betrayal',
      turn: 1,
      traitor: 0,
      victim: 2,
      pact: 'nonAggression',
    });
    expect(after.diplomacy.betrayals).toEqual([1, 0, 0]);
    expect(viewFor(map, after, B).players[0]?.betrayals).toBe(1);
    // 2 tours d'effet : les résolutions qui partent de 0 et 1 tours résolus.
    expect(modifiersOf(start.diplomacy, 0, 0)).toEqual({ attack: 1, defense: 1 });
    expect(modifiersOf(after.diplomacy, 0, 1)).toEqual({ attack: traitor, defense: traitor });
    expect(modifiersOf(after.diplomacy, 2, 1)).toEqual({ attack: 1, defense: victim });
    const { state: later } = run(map, after, 1);
    expect(modifiersOf(later.diplomacy, 0, 2)).toEqual({ attack: 1, defense: 1 });
    expect(later.diplomacy.modifiers).toEqual([]);
  });

  it('alliance trahie : −25 % pendant 3 tours', () => {
    const { map, state } = arena();
    const { state: after } = run(map, withPact(state, 0, 2, 'alliance'), 1, () => [
      { type: 'breakPact', player: C, with: A, mode: 'betray' },
    ]);
    const penalty = 1 - rules.betrayal.alliance.penalty;
    expect(penalty).toBe(0.75);
    expect(after.diplomacy.modifiers).toContainEqual({
      player: 2,
      reason: 'traitor',
      attack: penalty,
      defense: penalty,
      until: 3,
    });
    expect(viewFor(map, after, B).diplomacy.modifiers).toContainEqual({
      player: 2,
      reason: 'traitor',
      attack: penalty,
      defense: penalty,
      lastTurn: 3,
    });
  });

  it('pas de nouveau pacte avec la même personne pendant 6 tours', () => {
    const { map, state } = arena();
    const { state: betrayed } = run(map, withPact(state, 0, 2, 'nonAggression'), 1, () => [
      { type: 'breakPact', player: A, with: C, mode: 'betray' },
    ]);
    const again: Order = { type: 'proposePact', player: C, to: A, pact: 'nonAggression' };
    const { state: at5 } = run(map, betrayed, 4);
    expect(errorOf(map, at5, again)).toBe('pactCooldown');
    expect(viewFor(map, at5, C).diplomacy.cooldowns).toEqual([{ player: 0, turn: 7 }]);
    const { state: at6 } = run(map, at5, 1);
    expect(errorOf(map, at6, again)).toBeNull();
    // Les autres restent libres.
    expect(errorOf(map, betrayed, { ...again, to: B })).toBeNull();
  });
});

describe('D8 — cessez-le-feu en plein combat (GDD § Cas limites)', () => {
  it('un PNA signé au contact sépare les bataillons d’une cellule, sans perte ni poursuite', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 19, y: 30 }, { infantry: 100 }],
      [2, { x: 20, y: 30 }, { infantry: 100 }],
    ]);
    const { state: fought, results: war } = run(map, start, 1, () => [
      { type: 'proposePact', player: C, to: A, pact: 'nonAggression' },
    ]);
    expect(report(war[0], 1)?.lost).toBe(20);
    const before = [men(fought, 1), men(fought, 2)];
    const { state: after, results } = run(map, fought, 1, () => [
      { type: 'answerPact', player: A, from: C, accept: true },
    ]);
    expect(results[0]?.combats).toEqual([]);
    expect([men(after, 1), men(after, 2)]).toEqual(before);
    const a = battalionOf(after, 1)?.cell ?? 0;
    const c = battalionOf(after, 2)?.cell ?? 0;
    expect(chebyshev(a, c)).toBeGreaterThan(combat.contactDistanceCells);
    // Chacun recule chez lui.
    expect(after.owner[a]).toBe(1);
    expect(after.owner[c]).toBe(3);
    expect(battalionOf(after, 1)?.contactTurns).toBe(0);
  });
});

describe('D9 — échanges entre alliés : frais et plafonds (GDD § Échanges)', () => {
  const allied = () => {
    const { map, state } = arena();
    return { map, state: withPact(state, 0, 2, 'alliance') };
  };

  it('Argent : 10 % de frais, au plus 50 % du solde du début du tour', () => {
    const { map, state } = allied();
    expect(state.players[0]?.money).toBe(200);
    const sent = ok(map, state, { type: 'trade', player: A, to: C, money: 100, troops: 0 });
    expect(sent.players[0]?.money).toBe(100);
    expect(sent.players[2]?.money).toBeCloseTo(200 + 90, 9);
    expect(errorOf(map, state, { type: 'trade', player: A, to: C, money: 101, troops: 0 })).toBe(
      'tradeLimit',
    );
    const half = ok(map, state, { type: 'trade', player: A, to: C, money: 60, troops: 0 });
    expect(errorOf(map, half, { type: 'trade', player: A, to: C, money: 41, troops: 0 })).toBe(
      'tradeLimit',
    );
    expect(
      errorOf(map, half, { type: 'trade', player: A, to: C, money: 40, troops: 0 }),
    ).toBeNull();
  });

  it('troupes : 20 % de frais, au plus 30 % de la réserve ; le plafond repart à chaque tour', () => {
    const { map, state } = allied();
    expect(state.players[0]?.reserve).toBe(150);
    const sent = ok(map, state, { type: 'trade', player: A, to: C, money: 0, troops: 45 });
    expect(sent.players[0]?.reserve).toBe(105);
    expect(sent.players[2]?.reserve).toBeCloseTo(150 + 36, 9);
    expect(errorOf(map, state, { type: 'trade', player: A, to: C, money: 0, troops: 46 })).toBe(
      'tradeLimit',
    );
    const { state: next } = run(map, sent, 1);
    expect(next.diplomacy.allowances[0]?.troops).toBeCloseTo(
      (next.players[0]?.reserve ?? 0) * rules.transfers.troops.maxShareOfReservePerTurn,
      9,
    );
  });

  it('entre alliés seulement, montant valide', () => {
    const { map, state } = arena();
    expect(errorOf(map, state, { type: 'trade', player: A, to: C, money: 10, troops: 0 })).toBe(
      'notAllied',
    );
    const pna = withPact(state, 0, 2, 'nonAggression');
    expect(errorOf(map, pna, { type: 'trade', player: A, to: C, money: 10, troops: 0 })).toBe(
      'notAllied',
    );
    const { state: allies } = allied();
    expect(errorOf(map, allies, { type: 'trade', player: A, to: C, money: 0, troops: 0 })).toBe(
      'invalidTrade',
    );
    expect(errorOf(map, allies, { type: 'trade', player: A, to: C, money: -5, troops: 0 })).toBe(
      'invalidTrade',
    );
  });
});

describe('D10 — capture à plusieurs (GDD § Cas limites)', () => {
  const village = { name: 'Mazerolles', type: 'village' as const, cell: { x: 45, y: 20 } };

  it('le plus gros effectif prend le lieu', () => {
    const { map, state } = arena({ places: [village] });
    const at = cellIndex(map, village.cell);
    const places = state.places.map((p) => (p.cell === at ? { ...p, garrison: 0 } : p));
    const start = withBattalions(map, withPact({ ...state, places }, 0, 2, 'alliance'), [
      [2, village.cell, { infantry: 40 }],
      [0, village.cell, { infantry: 60 }],
    ]);
    const { state: after } = run(map, start, 1);
    expect(after.owner[at]).toBe(1);
    expect(after.log).toContainEqual(
      expect.objectContaining({ kind: 'placeCaptured', cell: at, by: 0, from: 1 }),
    );
  });

  it('à effectif égal, celui qui a infligé le plus de dégâts à la garnison', () => {
    const { map, state } = arena({ places: [village] });
    const at = cellIndex(map, village.cell);
    const places = state.places.map((p) => (p.cell === at ? { ...p, garrison: 4 } : p));
    const start = withBattalions(map, withPact({ ...state, places }, 0, 2, 'alliance'), [
      [0, village.cell, { infantry: 50 }],
      [2, village.cell, { infantry: 50 }, { posture: 'charge' }],
    ]);
    const { state: after } = run(map, start, 1);
    expect(after.owner[at]).toBe(3);
  });
});

describe('D11 — deux poussées vers la même cellule neutre (GDD § Cas limites)', () => {
  it('le premier arrivé la garde : l’autre poussée ne la reprend pas ce tour-ci', () => {
    const { map, state } = arena();
    // Une colonne neutre (x = 20) entre A et C, en bas de la carte.
    const owner = state.owner.map((o, cell) =>
      cell % WIDTH === 20 && Math.floor(cell / WIDTH) >= 26 ? 0 : o,
    );
    const target = { x: 20, y: 30 };
    const { state: after } = run(map, { ...state, owner }, 1, () => [
      { type: 'expand', player: A, target, share: 1 },
      { type: 'expand', player: C, target, share: 1 },
    ]);
    // Au tour 1, A pousse en premier (ordre tournant) : la cellule reste à A.
    expect(after.owner[cellIndex(map, target)]).toBe(1);
  });
});

describe('D12 — l’artillerie ne tire jamais sur un allié (GDD § Cas limites)', () => {
  it('tire sur l’ennemi à portée, jamais sur l’allié', () => {
    const { map, state } = arena();
    const start = withBattalions(map, withPact(state, 0, 2, 'alliance'), [
      [0, { x: 25, y: 30 }, { artillery: 20, infantry: 40 }],
      [2, { x: 27, y: 30 }, { infantry: 50 }],
    ]);
    const { results } = run(map, start, 1);
    expect(report(results[0], 2)).toBeUndefined();
    const enemies = withBattalions(map, state, [
      [0, { x: 25, y: 30 }, { artillery: 20, infantry: 40 }],
      [2, { x: 27, y: 30 }, { infantry: 50 }],
    ]);
    const { results: war } = run(map, enemies, 1);
    expect(report(war[0], 2)?.shelled).toBe(true);
  });
});

describe('D13 — structures d’un partenaire intouchables (GDD § Ce qui se partage)', () => {
  it('un bataillon ne peut pas démolir le mur d’un allié', () => {
    const { map, state } = arena();
    const cell = cellIndex(map, { x: 25, y: 30 });
    const wall: StructureState = {
      id: 1,
      type: 'woodenWall',
      owner: 2,
      cells: [cell],
      progress: 1,
      hp: 100,
      builder: -1,
      razing: -1,
      natural: false,
    };
    const base = withBattalions(map, { ...state, structures: [wall], nextStructureId: 2 }, [
      [0, { x: 24, y: 30 }, { infantry: 50 }],
    ]);
    const order: Order = { type: 'demolish', player: A, at: { x: 25, y: 30 }, battalion: 1 };
    expect(errorOf(map, withPact(base, 0, 2, 'alliance'), order)).toBe('nothingToDemolish');
    expect(errorOf(map, base, order)).toBeNull();
  });
});

describe('D14 — ordres de diplomatie avant les combats, joueurs éliminés', () => {
  it('un joueur éliminé ne donne plus d’ordre et sort de ses pactes', () => {
    const { map, state } = arena();
    const players = state.players.map((p, i) => (i === 1 ? { ...p, eliminatedTurn: 3 } : p));
    const out = { ...state, players };
    expect(errorOf(map, out, { type: 'proposePact', player: B, to: A, pact: 'alliance' })).toBe(
      'eliminated',
    );
    expect(errorOf(map, out, { type: 'proposePact', player: A, to: B, pact: 'alliance' })).toBe(
      'eliminated',
    );
    const next = advanceTurn(map, withPact(out, 0, 1, 'alliance'), []).state;
    expect(next.diplomacy.pacts).toEqual([]);
  });
});

describe('D15 — quitter un partenaire inactif, sans malus (DÉFAUT Q79, jalon M9)', () => {
  it('refusé tant que le partenaire est présent', () => {
    const { map, state } = arena();
    const allied = withPact(state, 0, 2, 'alliance');
    expect(errorOf(map, allied, { type: 'breakPact', player: A, with: C, mode: 'abandon' })).toBe(
      'invalidBreak',
    );
  });

  it('pacte rompu tout de suite, sans malus, sans délai, sans marque, et public', () => {
    const { map, state } = arena();
    let start = withPact(withPact(state, 0, 2, 'alliance'), 0, 1, 'nonAggression');
    start = setInactive(start, 2, true);
    expect(viewFor(map, start, B).players[2]?.inactive).toBe(true);
    const { state: after } = run(map, start, 1, () => [
      { type: 'breakPact', player: A, with: C, mode: 'abandon' },
    ]);
    expect(relationOf(after.diplomacy, 0, 2)).toBe('none');
    // Les autres pactes ne bougent pas.
    expect(relationOf(after.diplomacy, 0, 1)).toBe('nonAggression');
    expect(after.diplomacy.modifiers).toEqual([]);
    expect(after.diplomacy.cooldowns).toEqual([]);
    expect(after.diplomacy.betrayals).toEqual([0, 0, 0]);
    expect(after.log).toContainEqual({ kind: 'pactAbandoned', turn: 1, by: 0, other: 2 });
    // Le joueur revenu peut reproposer un pacte aussitôt.
    const back = setInactive(after, 2, false);
    expect(
      errorOf(map, back, { type: 'proposePact', player: C, to: A, pact: 'nonAggression' }),
    ).toBeNull();
  });

  it('un PNA aussi, sans les 2 tours de préavis ; sans pacte, rien à quitter', () => {
    const { map, state } = arena();
    const pna = setInactive(withPact(state, 0, 2, 'nonAggression'), 2, true);
    const after = ok(map, pna, { type: 'breakPact', player: A, with: C, mode: 'abandon' });
    expect(after.diplomacy.pacts).toEqual([]);
    expect(
      errorOf(map, setInactive(state, 2, true), {
        type: 'breakPact',
        player: A,
        with: C,
        mode: 'abandon',
      }),
    ).not.toBeNull();
  });

  it('setInactive ne recrée pas l’état sans changement', () => {
    const { state } = arena();
    expect(setInactive(state, 1, false)).toBe(state);
    expect(setInactive(state, 1, true).diplomacy.inactive).toEqual([false, true, false]);
  });
});
