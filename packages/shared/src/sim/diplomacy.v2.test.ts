import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { viewFor } from '../net/view.ts';
import type { PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { advanceTurn, applyOrder } from './sim.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { prepareZoneMap } from './zoneMap.ts';

const A = 'a' as PlayerId;
const B = 'b' as PlayerId;
const C = 'c' as PlayerId;
const map = prepareZoneMap(
  fabricatedGameMap(
    Array.from({ length: 32 }, () => '.'.repeat(32)),
    [
      { name: 'Centre', type: 'vaour', cell: { x: 16, y: 16 } },
      { name: 'Est', type: 'village', cell: { x: 28, y: 28 } },
      { name: 'Ouest', type: 'village', cell: { x: 4, y: 4 } },
    ],
  ),
);
function game() {
  const result = createGame(
    map,
    [
      { id: A, startIndex: 0 },
      { id: B, startIndex: 1 },
      { id: C, startIndex: 2 },
    ],
    123,
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}
function must<T extends { ok: boolean }>(result: T): Extract<T, { ok: true }> {
  if (!result.ok) throw new Error('Ordre refusé');
  return result as Extract<T, { ok: true }>;
}

describe('Diplomatie V2 — accord et confidentialité', () => {
  for (const kind of ['nonAggression', 'alliance'] as const) {
    it(`D1-${kind} : proposition privée, accord uniquement après acceptation`, () => {
      const initial = game();
      const proposal = must(
        applyOrder(map, initial, {
          type: 'diplomacy',
          player: A,
          target: B,
          action: 'propose',
          kind,
        }),
      ).state;
      expect(initial.diplomacy.proposals).toHaveLength(0);
      expect(proposal.diplomacy.pacts).toHaveLength(0);
      expect(viewFor(map, proposal, A).diplomacy.proposals).toHaveLength(1);
      expect(viewFor(map, proposal, B).diplomacy.proposals).toHaveLength(1);
      expect(viewFor(map, proposal, C).diplomacy.proposals).toHaveLength(0);
      expect(viewFor(map, proposal, null).diplomacy.proposals).toHaveLength(0);
      const forged = applyOrder(map, proposal, {
        type: 'diplomacy',
        player: C,
        target: A,
        action: 'accept',
      });
      expect(forged.ok).toBe(false);
      const accepted = must(
        applyOrder(map, proposal, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
      ).state;
      expect(accepted.diplomacy.pacts.map((p) => p.kind)).toEqual([kind]);
      expect(accepted.diplomacy.proposals).toHaveLength(0);
      expect(viewFor(map, accepted, C).diplomacy.pacts).toHaveLength(1);
    });
  }
  it('D2 : refus et expiration ne créent aucun pacte', () => {
    const proposal = must(
      applyOrder(map, game(), {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'alliance',
      }),
    ).state;
    const refused = must(
      applyOrder(map, proposal, { type: 'diplomacy', player: B, target: A, action: 'reject' }),
    ).state;
    expect(refused.diplomacy.pacts).toHaveLength(0);
    expect(refused.diplomacy.proposals).toHaveLength(0);
    let expired = proposal;
    for (let i = 0; i <= gameConfig.communication.pactProposalValidityTurns; i++)
      expired = advanceTurn(map, expired, []).state;
    expect(expired.diplomacy.proposals).toHaveLength(0);
    expect(
      applyOrder(map, expired, { type: 'diplomacy', player: B, target: A, action: 'accept' }).ok,
    ).toBe(false);
  });
  it('D3 : délai entre propositions et trahison unilatérale avec malus', () => {
    const proposal = must(
      applyOrder(map, game(), {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'alliance',
      }),
    ).state;
    expect(
      applyOrder(map, proposal, {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'alliance',
      }).ok,
    ).toBe(false);
    const accepted = must(
      applyOrder(map, proposal, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
    ).state;
    const betrayed = must(
      applyOrder(map, accepted, { type: 'diplomacy', player: A, target: B, action: 'betray' }),
    ).state;
    expect(betrayed.diplomacy.pacts).toHaveLength(0);
    expect(betrayed.diplomacy.betrayals[0]).toBe(1);
    expect(
      applyOrder(map, betrayed, {
        type: 'diplomacy',
        player: B,
        target: A,
        action: 'propose',
        kind: 'alliance',
      }).ok,
    ).toBe(false);
    expect(betrayed.diplomacy.betrayalPenalties[0]?.attack).toBe(
      -gameConfig.diplomacy.betrayal.alliance.penalty,
    );
  });
});

describe('Durée des pactes V2', () => {
  it('D4 : pacte valable pendant la durée configurée, expiration publique sans reconduction', () => {
    const proposed = must(
      applyOrder(map, game(), {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'alliance',
      }),
    ).state;
    let state = must(
      applyOrder(map, proposed, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
    ).state;
    expect(state.diplomacy.pacts[0]?.endsAt).toBe(
      state.turn + gameConfig.diplomacy.pactDurationTurns,
    );
    for (let i = 0; i < gameConfig.diplomacy.pactDurationTurns; i++) {
      state = advanceTurn(map, state, []).state;
      expect(state.diplomacy.pacts).toHaveLength(1);
    }
    state = advanceTurn(map, state, []).state;
    expect(state.diplomacy.pacts).toHaveLength(0);
    expect(state.diplomacy.betrayals).toEqual([0, 0, 0]);
    expect(state.diplomacy.betrayalPenalties).toHaveLength(0);
    expect(state.log.filter((event) => event.kind === 'pactExpired')).toHaveLength(1);
    expect(viewFor(map, state, C).log.some((event) => event.kind === 'pactExpired')).toBe(true);
  });
});

describe('Sortie loyale du PNA', () => {
  it('D5 : préavis unilatéral de deux tours avant la fin, sans trahison', () => {
    const proposed = must(
      applyOrder(map, game(), {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'nonAggression',
      }),
    ).state;
    const signed = must(
      applyOrder(map, proposed, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
    ).state;
    let state = must(
      applyOrder(map, signed, { type: 'diplomacy', player: A, target: B, action: 'notice' }),
    ).state;
    expect(state.diplomacy.pacts[0]?.noticeEndsAt).toBe(
      state.turn + gameConfig.diplomacy.nonAggressionNoticeTurns,
    );
    expect(
      applyOrder(map, state, { type: 'diplomacy', player: B, target: A, action: 'notice' }).ok,
    ).toBe(false);
    for (let i = 0; i < gameConfig.diplomacy.nonAggressionNoticeTurns; i++) {
      state = advanceTurn(map, state, []).state;
      expect(state.diplomacy.pacts).toHaveLength(1);
    }
    state = advanceTurn(map, state, []).state;
    expect(state.diplomacy.pacts).toHaveLength(0);
    expect(state.diplomacy.betrayals).toEqual([0, 0, 0]);
    expect(state.diplomacy.betrayalPenalties).toHaveLength(0);
    expect(state.log.some((entry) => entry.kind === 'noticeGiven')).toBe(true);
    expect(state.log.some((entry) => entry.kind === 'noticeEnded')).toBe(true);
  });
});

describe('Durée des malus de trahison', () => {
  for (const kind of ['nonAggression', 'alliance'] as const) {
    it(`D6-${kind} : malus et bonus de victime ont leurs propres durées`, () => {
      const proposed = must(
        applyOrder(map, game(), {
          type: 'diplomacy',
          player: A,
          target: B,
          action: 'propose',
          kind,
        }),
      ).state;
      const signed = must(
        applyOrder(map, proposed, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
      ).state;
      let state = must(
        applyOrder(map, signed, { type: 'diplomacy', player: A, target: B, action: 'betray' }),
      ).state;
      const traitorTurns = gameConfig.diplomacy.betrayal[kind].turns;
      const victimTurns = gameConfig.diplomacy.betrayal.victimBonusTurns;
      for (let i = 0; i < Math.max(traitorTurns, victimTurns); i++) {
        const penalty = state.diplomacy.betrayalPenalties[0];
        expect(penalty?.attack ?? 0).toBe(
          i < traitorTurns ? -gameConfig.diplomacy.betrayal[kind].penalty : 0,
        );
        expect(penalty?.victimDefense ?? 0).toBe(
          i < victimTurns ? gameConfig.diplomacy.betrayal.victimDefenseBonus : 0,
        );
        state = advanceTurn(map, state, []).state;
      }
      expect(state.diplomacy.betrayalPenalties).toHaveLength(0);
    });
  }
});

describe('Sortie d’alliance', () => {
  it('D7 : passage unilatéral en PNA, deux tours de sortie puis reconduite sans combat', () => {
    const proposed = must(
      applyOrder(map, game(), {
        type: 'diplomacy',
        player: A,
        target: B,
        action: 'propose',
        kind: 'alliance',
      }),
    ).state;
    let state = must(
      applyOrder(map, proposed, { type: 'diplomacy', player: B, target: A, action: 'accept' }),
    ).state;
    const guest = state.battalions.find((b) => b.owner === 0);
    if (!guest) throw new Error('Bataillon absent');
    const partnerZone = state.players[1]?.hqZone;
    if (partnerZone === undefined) throw new Error('QG absent');
    const otherZone = partnerZone + 1;
    state = {
      ...state,
      battalions: state.battalions.map((b) => (b.id === guest.id ? { ...b, zone: otherZone } : b)),
    };
    expect(state.owner[otherZone]).toBe(2);
    state = must(
      applyOrder(map, state, { type: 'diplomacy', player: A, target: B, action: 'downgrade' }),
    ).state;
    expect(state.diplomacy.pacts[0]?.kind).toBe('nonAggression');
    expect(state.diplomacy.betrayals[0]).toBe(0);
    for (let i = 0; i < gameConfig.diplomacy.allianceExitGraceTurns; i++) {
      state = advanceTurn(map, state, []).state;
      expect(state.battalions.find((b) => b.id === guest.id)?.zone).toBe(otherZone);
    }
    state = advanceTurn(map, state, []).state;
    const moved = state.battalions.find((b) => b.id === guest.id);
    if (!moved) throw new Error('Bataillon disparu');
    expect(state.owner[moved.zone]).not.toBe(2);
    expect(moved.path).toEqual([]);
    expect(state.log.some((e) => e.kind === 'allianceDowngraded')).toBe(true);
    expect(
      applyOrder(map, state, {
        type: 'move',
        player: A,
        battalion: guest.id,
        destination: otherZone,
        waypoints: [],
        arrivalPosture: 'hold',
        fleeThreshold: 0.5,
      }).ok,
    ).toBe(false);
  });
});
