/** Tests chiffrés des batailles V2 (GDD v2 « Bataille », « Pertes » et V5). */
import { describe, expect, it } from 'vitest';
import type { BattleChoice, PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { advanceTurn } from './sim.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { prepareZoneMap } from './zoneMap.ts';
import type { GameState } from './state.ts';

const P1 = 'battle-a' as PlayerId;
const P2 = 'battle-b' as PlayerId;
function duel(choiceA: BattleChoice, choiceB: BattleChoice, reverse = false) {
  const map = prepareZoneMap(
    fabricatedGameMap(
      Array.from({ length: 32 }, () => '.'.repeat(32)),
      [],
    ),
  );
  const setup = createGame(
    map,
    [
      { id: P1, startIndex: 0 },
      { id: P2, startIndex: 1 },
    ],
    7,
    { combatRandomness: false, turnLimit: null },
  );
  if (!setup.ok) throw new Error(setup.error.message);
  const first = setup.state.battalions.find(
    (unit) => unit.owner === 0 && unit.men.infantry === 100,
  );
  const second = setup.state.battalions.find(
    (unit) => unit.owner === 1 && unit.men.infantry === 100,
  );
  if (!first || !second) throw new Error('Bataillons absents');
  const zone = setup.state.owner.findIndex((owner) => owner === 0);
  const units = [
    { ...first, zone, lastChoice: choiceA, disorganized: false },
    { ...second, zone, lastChoice: choiceB, disorganized: false },
  ];
  const state: GameState = { ...setup.state, battalions: reverse ? units.reverse() : units };
  return { map, state, first, second, zone };
}

describe('Bataille V2 : pertes simultanées', () => {
  it('V2-BAT1 : 100 contre 100 en plaine, Attaquer contre Attaquer, 35 pertes chacun', () => {
    for (const reverse of [false, true]) {
      const { map, state, first, second, zone } = duel('attack', 'attack', reverse);
      const result = advanceTurn(map, state, []);
      const report = result.battles.find((battle) => battle.zone === zone);
      expect(report?.battalions.find((unit) => unit.id === first.id)).toMatchObject({
        menBefore: 100,
        menAfter: 65,
      });
      expect(report?.battalions.find((unit) => unit.id === second.id)).toMatchObject({
        menBefore: 100,
        menAfter: 65,
      });
    }
  });
  it('V2-BAT2 : Attaquer contre Tenir en plaine, les pertes suivent le tableau du GDD', () => {
    const { map, state, first, second, zone } = duel('attack', 'hold');
    const result = advanceTurn(map, state, []);
    const report = result.battles.find((battle) => battle.zone === zone);
    expect(report?.battalions.find((unit) => unit.id === first.id)).toMatchObject({
      menBefore: 100,
      menAfter: 80,
    });
    expect(report?.battalions.find((unit) => unit.id === second.id)).toMatchObject({
      menBefore: 100,
      menAfter: 78,
    });
  });
});
