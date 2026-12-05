/** Scénarios complets depuis createGame jusqu'à l'issue (GDD v2 « Victoire et fin de partie »). */
import { describe, expect, it } from 'vitest';
import type { PlayerId } from '../types.ts';
import { dominantType } from './battalions.ts';
import { findPath } from './pathfinding.ts';
import type { Order } from './state.ts';
import { createGame } from './createGame.ts';
import { advanceTurn } from './sim.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { prepareZoneMap, type SimZoneMap } from './zoneMap.ts';

const P1 = 'victory-p1' as PlayerId;
const P2 = 'victory-p2' as PlayerId;
function scenarioMap(): SimZoneMap {
  const map = prepareZoneMap(
    fabricatedGameMap(
      Array.from({ length: 32 }, () => '.'.repeat(32)),
      [],
    ),
  );
  const first = map.startPositions[0];
  const second = map.startPositions[1];
  if (!first || !second) throw new Error('Positions absentes');
  const places: SimZoneMap['places'] = [
    { zone: first.zone, type: 'village', name: 'Premier village', cell: 0 },
    { zone: second.zone, type: 'village', name: 'Second village', cell: 0 },
  ];
  return {
    ...map,
    places,
    placeIndices: Array.from({ length: map.size }, (_, z) =>
      places.flatMap((p, i) => (p.zone === z ? [i] : [])),
    ),
  };
}

describe('V2 : parties complètes jusqu’à victoire', () => {
  it('V2-FIN3 : conquêtes par ordres puis maintien de 60 % pendant douze tours', () => {
    const map = scenarioMap();
    const result = createGame(
      map,
      [
        { id: P1, startIndex: 0 },
        { id: P2, startIndex: 1 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    let state = result.state;
    let submitted = 0;
    let firstQualifyingTurn = 0;
    for (let turn = 1; turn <= 49 && !state.outcome; turn++) {
      const orders: Order[] = [];
      const reserved = new Set<number>();
      const count = state.owner.filter((owner) => owner === 1).length;
      if (count / map.passableZones < 0.6) {
        for (const unit of state.battalions.filter(
          (unit) => unit.owner === 0 && unit.path.length === 0,
        )) {
          const distance = (z: number) =>
            Math.abs((z % map.width) - (unit.zone % map.width)) +
            Math.abs(Math.floor(z / map.width) - Math.floor(unit.zone / map.width));
          const targets = Array.from({ length: map.size }, (_, zone) => zone)
            .filter(
              (zone) => state.owner[zone] === 0 && map.passable[zone] === 1 && !reserved.has(zone),
            )
            .sort((a, b) => distance(a) - distance(b) || a - b);
          const destination = targets.find((zone) => {
            const path = findPath(map, unit.zone, zone, dominantType(unit.men));
            return path !== null && path.length > 0;
          });
          if (destination === undefined) continue;
          reserved.add(destination);
          orders.push({
            type: 'move',
            player: P1,
            battalion: unit.id,
            destination,
            waypoints: [],
            arrivalPosture: 'hold',
            fleeThreshold: 0.4,
          });
        }
      }
      submitted += orders.length;
      const next = advanceTurn(map, state, orders);
      expect(next.rejected).toEqual([]);
      state = next.state;
      if (state.players[0]?.dominationTurns === 1) firstQualifyingTurn = turn;
    }
    expect(submitted).toBeGreaterThan(10);
    expect(state.outcome).toMatchObject({ winner: 0, reason: 'domination' });
    expect(state.turn - firstQualifyingTurn).toBe(11);
  });

  it('V2-FIN4 : chaque joueur tient un village ; les points décident au cinquantième tour', () => {
    const map = scenarioMap();
    const result = createGame(
      map,
      [
        { id: P1, startIndex: 0 },
        { id: P2, startIndex: 1 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    let state = result.state;
    expect(state.outcome).toBeNull();
    for (let turn = 1; turn <= 50; turn++) {
      const next = advanceTurn(map, state, []);
      expect(next.rejected).toEqual([]);
      state = next.state;
      expect(state.turn).toBe(turn);
      expect(state.players.map((player) => player.victoryPoints)).toEqual([turn * 2, turn * 2]);
      if (turn < 50) expect(state.outcome).toBeNull();
    }
    expect(state.outcome).toMatchObject({ winner: 0, reason: 'victoryPoints', turn: 50 });
    expect(advanceTurn(map, state, []).state).toBe(state);
  });
  it('V2-FIN1 : tous les QG après des ordres, des recrutements et un vrai siège', () => {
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
      42,
      { combatRandomness: false, turnLimit: null },
    );
    if (!setup.ok) throw new Error(setup.error.message);
    let state = setup.state;
    const target = state.players[1]?.hqZone;
    const hq = state.players[0]?.hqZone;
    if (target === undefined || hq === undefined) throw new Error('QG absent');
    expect(state.garrisons.find((g) => g.zone === target && g.type === 'hq')?.men).toBe(200);
    let assault = false;
    let fights = 0;
    let recruits = 0;
    for (let turn = 0; turn < 120 && !state.outcome; turn++) {
      const orders: Order[] = [];
      // Le défenseur déploie ses quatre bataillons en deux groupes, sans toucher à sa garnison.
      if (turn === 0)
        for (const [index, unit] of state.battalions.filter((u) => u.owner === 1).entries()) {
          orders.push({
            type: 'move',
            player: P2,
            battalion: unit.id,
            destination: target + (index < 2 ? 1 : map.width),
            waypoints: [],
            arrivalPosture: 'hold',
            fleeThreshold: 0.4,
          });
        }
      const expanding = state.owner.filter((owner) => owner === 1).length < 24;
      if (!expanding && state.battalions.filter((unit) => unit.owner === 0).length >= 7)
        assault = true;
      const reserved = new Set<number>();
      let attackers = state.battalions.filter(
        (u) => u.owner === 0 && (u.zone === target || u.path.includes(target)),
      ).length;
      for (const unit of state.battalions.filter(
        (u) =>
          u.owner === 0 &&
          !u.routed &&
          !state.disputed.some((d) => d.battalions.includes(u.id)) &&
          u.path.length === 0,
      )) {
        if (expanding) {
          const distance = (z: number) =>
            Math.abs((z % map.width) - (unit.zone % map.width)) +
            Math.abs(Math.floor(z / map.width) - Math.floor(unit.zone / map.width));
          const candidates = Array.from({ length: map.size }, (_, z) => z)
            .filter((z) => map.passable[z] === 1 && state.owner[z] === 0 && !reserved.has(z))
            .sort((a, b) => distance(a) - distance(b));
          const destination = candidates.find(
            (z) => (findPath(map, unit.zone, z, dominantType(unit.men))?.length ?? 0) > 0,
          );
          if (destination === undefined) continue;
          reserved.add(destination);
          orders.push({
            type: 'move',
            player: P1,
            battalion: unit.id,
            destination,
            waypoints: [],
            arrivalPosture: 'hold',
            fleeThreshold: 0.4,
          });
        } else if (
          assault &&
          unit.zone !== target &&
          attackers < 3 &&
          (unit.men.scouts === 0 || (state.garrisons.find((g) => g.zone === target)?.men ?? 0) < 20)
        ) {
          orders.push({
            type: 'move',
            player: P1,
            battalion: unit.id,
            destination: target,
            waypoints: [],
            arrivalPosture: 'charge',
            fleeThreshold: 0.75,
          });
          attackers++;
        }
      }
      if (
        !expanding &&
        (state.players[0]?.money ?? 0) >= 150 &&
        state.battalions.filter((u) => u.owner === 0).length < 8
      ) {
        orders.push({
          type: 'recruit',
          player: P1,
          at: hq,
          men: { infantry: 100, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
        });
        recruits++;
      }
      const result = advanceTurn(map, state, orders);
      expect(result.rejected).toEqual([]);
      const ids = result.state.battalions.map((unit) => unit.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const unit of result.state.battalions) {
        if (unit.zone === hq && unit.owner === 0) continue; // Quatre unités de départ au QG.
        expect(
          result.state.battalions.filter(
            (other) => other.owner === unit.owner && other.zone === unit.zone,
          ).length,
        ).toBeLessThanOrEqual(3);
      }
      if (
        result.battles.some(
          (battle) => battle.zone === target && battle.garrison && battle.garrison.menBefore > 0,
        )
      )
        fights++;
      expect(
        result.state.battalions.filter((u) => u.owner === 0 && u.zone === target).length,
      ).toBeLessThanOrEqual(3);
      state = result.state;
    }
    expect(recruits).toBeGreaterThan(2);
    expect(fights).toBeGreaterThan(1);
    expect(state.garrisons.find((g) => g.zone === target && g.type === 'hq')?.men).toBe(0);
    expect(state.outcome).toMatchObject({ winner: 0, reason: 'allHqs', turn: 55 });
    expect(state.owner[target]).toBe(1);
  });
});
