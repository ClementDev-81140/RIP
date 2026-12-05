/** Tests chiffrés des batailles V2 (GDD v2 « Bataille », « Pertes » et V5). */
import { describe, expect, it } from 'vitest';
import type { BattleChoice, PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { advanceTurn } from './sim.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { forEachZoneNeighbor, prepareZoneMap } from './zoneMap.ts';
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
    { ...first, zone, nextChoice: choiceA, disorganized: false },
    { ...second, zone, nextChoice: choiceB, disorganized: false },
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

describe('Bataille V2 : milice neutre', () => {
  it('V2-MIL1 : ordre réel, combat de plusieurs tours, lieu neutre jusqu’à défaite de la milice', () => {
    const raw = fabricatedGameMap(
      Array.from({ length: 32 }, () => '.'.repeat(32)),
      [{ name: 'Village neutre', type: 'village', cell: { x: 16, y: 16 } }],
    );
    const map = prepareZoneMap(raw);
    const created = createGame(
      map,
      [
        { id: P1, startIndex: 0 },
        { id: P2, startIndex: 1 },
      ],
      7,
      { combatRandomness: false, turnLimit: null },
    );
    if (!created.ok) throw new Error(created.error.message);
    const village = map.places[0]?.zone;
    const unit = created.state.battalions.find((b) => b.owner === 0 && b.men.infantry === 100);
    if (village === undefined || !unit) throw new Error('Village ou bataillon absent');
    expect(created.state.owner[village]).toBe(0);
    const beyond = [village - map.width, village + map.width, village - 1, village + 1].find(
      (z) =>
        z >= 0 &&
        z < map.size &&
        map.passable[z] === 1 &&
        Math.abs((z % map.width) - (village % map.width)) +
          Math.abs(Math.floor(z / map.width) - Math.floor(village / map.width)) ===
          1,
    );
    if (beyond === undefined) throw new Error('Voisin absent');
    let state = created.state;
    let fought = 0;
    let firstGarrison = 0;
    let firstSoldiers = 0;
    for (let turn = 0; turn < 30 && state.owner[village] === 0; turn++) {
      const result = advanceTurn(
        map,
        state,
        turn === 0
          ? [
              {
                type: 'move',
                player: P1,
                battalion: unit.id,
                destination: beyond,
                waypoints: [village],
                arrivalPosture: 'charge',
                fleeThreshold: 0.4,
              },
            ]
          : [],
      );
      expect(result.rejected).toEqual([]);
      const report = result.battles.find((battle) => battle.zone === village);
      if (report) {
        fought++;
        if (fought === 1) {
          firstGarrison = report.garrison?.menAfter ?? 0;
          firstSoldiers = report.battalions.find((b) => b.id === unit.id)?.menAfter ?? 0;
          expect(result.state.battalions.find((b) => b.id === unit.id)?.zone).toBe(village);
          expect(result.state.battalions.find((b) => b.id === unit.id)?.path).toContain(beyond);
          expect(result.state.owner[village]).toBe(0);
          expect(result.state.zoneState[village]).toBe('disputed');
          expect(result.state.disputed.some((battle) => battle.zone === village)).toBe(true);
          expect(report.capturedBy).toBe(-1);
        }
      }
      state = result.state;
    }
    expect(fought).toBeGreaterThan(1);
    expect(firstGarrison).toBeGreaterThan(0);
    expect(firstGarrison).toBeLessThan(40);
    expect(firstSoldiers).toBeLessThan(100);
    expect(state.garrisons.find((g) => g.zone === village)?.men).toBe(0);
    expect(state.owner[village]).toBe(1);
    expect(state.zoneState[village]).toBe('owned');
    expect(state.disputed.some((battle) => battle.zone === village)).toBe(false);
  });
});

it('V2-MIL2 : toutes les milices d’une zone défendent, sans attaquer leur propre camp', () => {
  const { map, state, first, second, zone } = duel('attack', 'attack');
  const owner = [...state.owner];
  owner[zone] = 1;
  const prepared: GameState = {
    ...state,
    owner,
    garrisons: [
      { zone, type: 'hamlet', men: 20, max: 20 },
      { zone, type: 'village', men: 40, max: 40 },
    ],
  };
  const result = advanceTurn(map, prepared, []);
  const report = result.battles.find((battle) => battle.zone === zone);
  expect(report?.garrison?.menBefore).toBe(60);
  expect(report?.garrison?.menAfter).toBeGreaterThan(0);
  expect(report?.garrison?.menAfter).toBeLessThan(60);
  const friendly = report?.battalions.find((b) => b.id === first.id);
  const attacker = report?.battalions.find((b) => b.id === second.id);
  expect(friendly?.menAfter).toBeGreaterThan(attacker?.menAfter ?? 0);
  expect(result.state.owner[zone]).toBe(1);
  expect(result.state.zoneState[zone]).toBe('disputed');
});

it('V2-BAT3 : choix privés pour un tour puis défaut selon le propriétaire', () => {
  const { map, state, first, second, zone } = duel('hold', 'hold');
  const owner = [...state.owner];
  owner[zone] = 1;
  const started = advanceTurn(map, { ...state, owner }, []);
  expect(started.battles[0]?.battalions.map((unit) => unit.choice)).toEqual(['hold', 'hold']);
  const explicit = advanceTurn(map, started.state, [
    { type: 'battleChoice', player: P1, battalion: first.id, choice: 'attack' },
    { type: 'battleChoice', player: P2, battalion: second.id, choice: 'hold' },
  ]);
  expect(explicit.rejected).toEqual([]);
  expect(explicit.battles[0]?.battalions.map((unit) => unit.choice)).toEqual(['attack', 'hold']);
  expect(explicit.state.battalions.find((unit) => unit.id === first.id)?.nextChoice).toBeNull();
  const next = advanceTurn(map, explicit.state, []);
  const report = next.battles.find((battle) => battle.zone === zone);
  expect(report?.battalions.find((unit) => unit.id === first.id)?.choice).toBe('hold');
  expect(report?.battalions.find((unit) => unit.id === second.id)?.choice).toBe('attack');
  expect(next.state.battalions.find((unit) => unit.id === first.id)?.holdingTurns).toBe(1);
  expect(next.state.battalions.find((unit) => unit.id === second.id)?.holdingTurns).toBe(0);
});

it('V2-BAT4 : tenir plusieurs tours augmente la défense dans la limite prévue', () => {
  const { map, state, first, zone } = duel('hold', 'attack');
  const fresh = advanceTurn(map, state, []);
  const entrenched: GameState = {
    ...state,
    battalions: state.battalions.map((b) => (b.id === first.id ? { ...b, holdingTurns: 3 } : b)),
  };
  const held = advanceTurn(map, entrenched, []);
  const freshMen =
    fresh.battles.find((battle) => battle.zone === zone)?.battalions.find((b) => b.id === first.id)
      ?.menAfter ?? 0;
  const heldMen =
    held.battles.find((battle) => battle.zone === zone)?.battalions.find((b) => b.id === first.id)
      ?.menAfter ?? 0;
  expect(heldMen).toBeGreaterThan(freshMen);
});

describe('Bataille V2 : fuite', () => {
  it('V2-FUI1 : Fuir réduit les pertes de poursuite et rejoint une voisine amie', () => {
    const { map, state, first, second, zone } = duel('attack', 'flee');
    const neighbors: number[] = [];
    forEachZoneNeighbor(map, zone, (z) => {
      if (map.passable[z] === 1) neighbors.push(z);
    });
    const target = neighbors[0];
    if (target === undefined) throw new Error('Voisin absent');
    const owner = [...state.owner];
    owner[target] = 2;
    const result = advanceTurn(map, { ...state, owner }, [
      { type: 'battleChoice', player: P2, battalion: second.id, choice: 'flee' },
    ]);
    expect(result.rejected).toEqual([]);
    const report = result.battles.find((battle) => battle.zone === zone);
    expect(report?.battalions.find((b) => b.id === first.id)).toMatchObject({
      menBefore: 100,
      menAfter: 100,
    });
    expect(report?.battalions.find((b) => b.id === second.id)).toMatchObject({
      menBefore: 100,
      menAfter: 96,
      choice: 'flee',
      outcome: 'fled',
    });
    expect(result.state.battalions.find((b) => b.id === second.id)?.zone).toBe(target);
    expect(result.state.disputed.some((battle) => battle.zone === zone)).toBe(false);
  });

  it('V2-FUI2 : forêt et vitesse supérieure annulent la poursuite', () => {
    const { map, state, second, zone } = duel('attack', 'flee');
    const neighbors: number[] = [];
    forEachZoneNeighbor(map, zone, (z) => {
      if (map.passable[z] === 1) neighbors.push(z);
    });
    const target = neighbors[0];
    if (target === undefined) throw new Error('Voisin absent');
    const owner = [...state.owner];
    owner[target] = 2;
    const zoneType = [...map.zoneType];
    zoneType[target] = 'forest';
    const forest = advanceTurn({ ...map, zoneType }, { ...state, owner }, []);
    expect(forest.battles[0]?.battalions.find((b) => b.id === second.id)?.menAfter).toBe(100);
    const scouts: GameState = {
      ...state,
      owner,
      battalions: state.battalions.map((b) =>
        b.id === second.id
          ? { ...b, men: { infantry: 0, cavalry: 0, scouts: 100, engineers: 0, artillery: 0 } }
          : b,
      ),
    };
    const fast = advanceTurn(map, scouts, []);
    expect(fast.battles[0]?.battalions.find((b) => b.id === second.id)?.menAfter).toBe(100);
  });

  it('V2-FUI4 : la cavalerie inflige davantage de pertes de poursuite', () => {
    const { map, state, first, second, zone } = duel('attack', 'flee');
    const neighbors: number[] = [];
    forEachZoneNeighbor(map, zone, (z) => {
      if (map.passable[z] === 1) neighbors.push(z);
    });
    const target = neighbors[0];
    if (target === undefined) throw new Error('Voisin absent');
    const owner = [...state.owner];
    owner[target] = 2;
    const cavalry: GameState = {
      ...state,
      owner,
      battalions: state.battalions.map((b) =>
        b.id === first.id
          ? { ...b, men: { infantry: 0, cavalry: 100, scouts: 0, engineers: 0, artillery: 0 } }
          : b,
      ),
    };
    const result = advanceTurn(map, cavalry, []);
    expect(result.battles[0]?.battalions.find((b) => b.id === second.id)?.menAfter).toBe(93);
    expect(result.state.battalions.find((b) => b.id === second.id)?.zone).toBe(target);
  });

  it('V2-FUI3 : la fuite encerclée est refusée et le bataillon reste combattre', () => {
    const { map, state, second, zone } = duel('attack', 'attack');
    const passable = map.passable.slice();
    forEachZoneNeighbor(map, zone, (z) => {
      passable[z] = 0;
    });
    const result = advanceTurn({ ...map, passable }, state, [
      { type: 'battleChoice', player: P2, battalion: second.id, choice: 'flee' },
    ]);
    expect(result.rejected).toHaveLength(1);
    expect(result.rejected[0]?.error.code).toBe('invalidChoice');
    expect(result.state.battalions.find((b) => b.id === second.id)?.zone).toBe(zone);
    expect(result.battles[0]?.battalions.find((b) => b.id === second.id)?.choice).toBe('attack');
  });
});

describe('Bataille V2 : garnisons des QG', () => {
  it('V2-QG1 : chaque QG commence avec sa garnison et régénère seulement hors combat', () => {
    const { map, state } = duel('attack', 'attack');
    for (const player of state.players) {
      const hq = state.garrisons.find((g) => g.type === 'hq' && g.zone === player.hqZone);
      expect(hq).toMatchObject({ men: 200, max: 200 });
    }
    const ownHq = state.players[0]?.hqZone;
    if (ownHq === undefined) throw new Error('QG absent');
    const damaged: GameState = {
      ...state,
      battalions: [],
      garrisons: state.garrisons.map((g) =>
        g.zone === ownHq && g.type === 'hq' ? { ...g, men: 100 } : g,
      ),
    };
    const next = advanceTurn(map, damaged, []).state;
    expect(next.garrisons.find((g) => g.zone === ownHq && g.type === 'hq')?.men).toBe(120);
  });

  it('V2-QG2 : une infanterie seule ne conquiert pas un QG ennemi sans garnison', () => {
    const { map, state, first, second } = duel('attack', 'attack');
    const target = state.players[1]?.hqZone;
    if (target === undefined) throw new Error('QG absent');
    const prepared: GameState = {
      ...state,
      battalions: [
        { ...first, zone: target, nextChoice: null },
        { ...second, zone: state.players[0]?.hqZone ?? 0 },
      ],
      garrisons: state.garrisons.map((g) =>
        g.zone === target && g.type === 'hq' ? { ...g, men: 0 } : g,
      ),
    };
    const next = advanceTurn(map, prepared, []).state;
    expect(next.owner[target]).toBe(2);
  });
});

it('V2-QG3 : la garnison du QG défend en bataille et ne se régénère pas ce tour', () => {
  const { map, state, first, second } = duel('attack', 'attack');
  const target = state.players[1]?.hqZone;
  if (target === undefined) throw new Error('QG absent');
  const prepared: GameState = {
    ...state,
    battalions: [
      {
        ...first,
        zone: target,
        men: { infantry: 0, cavalry: 100, scouts: 0, engineers: 0, artillery: 0 },
      },
      { ...second, zone: state.players[0]?.hqZone ?? 0 },
    ],
  };
  const result = advanceTurn(map, prepared, []);
  const report = result.battles.find((battle) => battle.zone === target);
  expect(report?.garrison?.menBefore).toBe(200);
  expect(report?.garrison?.menAfter).toBeGreaterThan(0);
  expect(report?.garrison?.menAfter).toBeLessThan(200);
  expect(result.state.garrisons.find((g) => g.type === 'hq' && g.zone === target)?.men).toBe(
    report?.garrison?.menAfter,
  );
  expect(result.state.owner[target]).toBe(2);
  expect(result.state.zoneState[target]).toBe('disputed');
});

it('V2-QG4 : un ordre de déplacement avec cavalerie peut prendre un QG vidé', () => {
  const { map, state, first, second } = duel('attack', 'attack');
  const target = state.players[1]?.hqZone;
  if (target === undefined) throw new Error('QG absent');
  const neighbors: number[] = [];
  forEachZoneNeighbor(map, target, (z) => {
    if (map.passable[z] === 1) neighbors.push(z);
  });
  const start = neighbors.find((z) => z !== state.players[0]?.hqZone);
  if (start === undefined) throw new Error('Voisin absent');
  const prepared: GameState = {
    ...state,
    battalions: [
      {
        ...first,
        zone: start,
        nextChoice: null,
        men: { infantry: 0, cavalry: 100, scouts: 0, engineers: 0, artillery: 0 },
      },
      { ...second, zone: state.players[0]?.hqZone ?? 0, nextChoice: null },
    ],
    garrisons: state.garrisons.map((g) => (g.zone === target ? { ...g, men: 0 } : g)),
  };
  const result = advanceTurn(map, prepared, [
    {
      type: 'move',
      player: P1,
      battalion: first.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'charge',
      fleeThreshold: 0.4,
    },
  ]);
  expect(result.rejected).toEqual([]);
  expect(result.state.battalions.find((b) => b.id === first.id)?.zone).toBe(target);
  expect(result.state.owner[target]).toBe(1);
});

describe('Bataille V2 : front et replis simples', () => {
  it('V2-FRONT1 : deux bataillons partagent le front et les pertes au prorata', () => {
    for (const reverse of [false, true]) {
      const { map, state, first, second, zone } = duel('attack', 'attack');
      const units = [
        { ...first, zone, nextChoice: 'attack' as const },
        { ...first, id: first.id + 100, zone, nextChoice: 'attack' as const },
        { ...second, zone, nextChoice: 'attack' as const },
      ];
      const result = advanceTurn(
        map,
        { ...state, battalions: reverse ? units.reverse() : units },
        [],
      );
      const report = result.battles.find((b) => b.zone === zone);
      expect(report?.battalions.find((b) => b.id === first.id)?.menAfter).toBe(83);
      expect(report?.battalions.find((b) => b.id === first.id + 100)?.menAfter).toBe(83);
      expect(report?.battalions.find((b) => b.id === second.id)?.menAfter).toBe(58);
    }
  });

  it('V2-REPLI1 : les pertes déclenchent le repli automatique vers la zone amie la plus proche', () => {
    const { map, state, first, second, zone } = duel('attack', 'attack');
    const neighbors: number[] = [];
    forEachZoneNeighbor(map, zone, (z) => {
      if (map.passable[z] === 1) neighbors.push(z);
    });
    const target = neighbors[0];
    if (target === undefined) throw new Error('Voisin absent');
    const owner = [...state.owner].map(() => 0);
    owner[target] = 1;
    const units = state.battalions.map((b) =>
      b.id === first.id
        ? { ...b, men: { ...b.men, infantry: 55 }, battleStartMen: 100, fleeThreshold: 0.4 }
        : { ...b, men: { ...b.men, infantry: 40 } },
    );
    const prepared: GameState = {
      ...state,
      owner,
      battalions: units,
      disputed: [{ zone, defender: -1, battalions: [first.id, second.id], garrison: -1, turns: 1 }],
    };
    const result = advanceTurn(map, prepared, []);
    expect(result.state.battalions.find((b) => b.id === first.id)?.zone).toBe(target);
    expect(result.battles[0]?.battalions.find((b) => b.id === first.id)?.outcome).toBe('fled');
    expect(result.state.battalions.find((b) => b.id === second.id)?.zone).toBe(zone);
  });

  it('V2-REPLI2 : la déroute quitte le combat et bloque les ordres tant que la sortie est impossible', () => {
    const { map, state, first, second, zone } = duel('attack', 'attack');
    const passable = map.passable.slice();
    forEachZoneNeighbor(map, zone, (z) => {
      passable[z] = 0;
    });
    const units = state.battalions.map((b) =>
      b.id === first.id
        ? { ...b, men: { ...b.men, infantry: 30 }, battleStartMen: 100, fleeThreshold: 0.99 }
        : { ...b, men: { ...b.men, infantry: 40 } },
    );
    const prepared: GameState = {
      ...state,
      battalions: units,
      disputed: [{ zone, defender: -1, battalions: [first.id, second.id], garrison: -1, turns: 1 }],
    };
    const blocked = advanceTurn({ ...map, passable }, prepared, []);
    expect(blocked.state.battalions.find((b) => b.id === first.id)).toMatchObject({
      zone,
      routed: true,
    });
    expect(blocked.battles[0]?.battalions.find((b) => b.id === first.id)?.outcome).toBe('routed');
    const choice = advanceTurn({ ...map, passable }, blocked.state, [
      { type: 'battleChoice', player: P1, battalion: first.id, choice: 'hold' },
    ]);
    expect(choice.rejected[0]?.error.code).toBe('routed');
    const neighbor: number[] = [];
    forEachZoneNeighbor(map, zone, (z) => {
      if (map.passable[z] === 1) neighbor.push(z);
    });
    const target = neighbor[0];
    if (target === undefined) throw new Error('Voisin absent');
    const owner = [...blocked.state.owner];
    owner[target] = 1;
    const escaped = advanceTurn(map, { ...blocked.state, owner }, []);
    expect(escaped.state.battalions.find((b) => b.id === first.id)?.zone).toBe(target);
  });
});

it('V2-REPLI3 : un repli automatique distant progresse sans ordre sur plusieurs tours', () => {
  const { map, state, first, second, zone } = duel('attack', 'attack');
  const neighbors: number[] = [];
  forEachZoneNeighbor(map, zone, (z) => {
    if (map.passable[z] === 1) neighbors.push(z);
  });
  const firstStep = neighbors[0];
  if (firstStep === undefined) throw new Error('Voisin absent');
  const distanceTwo: number[] = [];
  forEachZoneNeighbor(map, firstStep, (z) => {
    if (z !== zone && !neighbors.includes(z) && map.passable[z] === 1) distanceTwo.push(z);
  });
  const target = distanceTwo[0];
  if (target === undefined) throw new Error('Cible absente');
  const owner = state.owner.map(() => 0);
  owner[target] = 1;
  const enemyHq = state.players[1]?.hqZone;
  if (enemyHq === undefined || enemyHq === target) throw new Error('QG absent');
  owner[enemyHq] = 2;
  const battalions = state.battalions.map((b) =>
    b.id === first.id
      ? { ...b, men: { ...b.men, infantry: 55 }, battleStartMen: 100, fleeThreshold: 0.4 }
      : { ...b, men: { ...b.men, infantry: 40 } },
  );
  const prepared: GameState = {
    ...state,
    owner,
    battalions,
    disputed: [{ zone, defender: -1, battalions: [first.id, second.id], garrison: -1, turns: 1 }],
  };
  const firstTurn = advanceTurn(map, prepared, []).state;
  const retreating = firstTurn.battalions.find((b) => b.id === first.id);
  expect(retreating?.zone).not.toBe(zone);
  expect(retreating?.path).toEqual([target]);
  const secondTurn = advanceTurn(map, firstTurn, []).state;
  expect(secondTurn.battalions.find((b) => b.id === first.id)).toMatchObject({
    zone: target,
    path: [],
    arrivalPosture: null,
  });
});

it('V2-FRONT2 : une déroute ne réduit pas rétroactivement la puissance simultanée', () => {
  const results: number[] = [];
  for (const reverse of [false, true]) {
    const { map, state, first, second, zone } = duel('attack', 'attack');
    const passable = map.passable.slice();
    forEachZoneNeighbor(map, zone, (z) => {
      passable[z] = 0;
    });
    const battalions = state.battalions.map((b) =>
      b.id === first.id
        ? { ...b, men: { ...b.men, infantry: 30 }, battleStartMen: 100, fleeThreshold: 0.99 }
        : { ...b, men: { ...b.men, infantry: 40 } },
    );
    const prepared: GameState = {
      ...state,
      battalions: reverse ? battalions.reverse() : battalions,
      disputed: [{ zone, defender: -1, battalions: [first.id, second.id], garrison: -1, turns: 1 }],
    };
    const result = advanceTurn({ ...map, passable }, prepared, []);
    expect(result.battles[0]?.battalions.find((b) => b.id === first.id)?.outcome).toBe('routed');
    results.push(result.battles[0]?.battalions.find((b) => b.id === second.id)?.menAfter ?? -1);
  }
  expect(results).toEqual([30, 30]);
});
