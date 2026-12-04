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
              (zone) =>
                state.owner[zone] === 0 &&
                map.passable[zone] === 1 &&
                !reserved.has(zone) &&
                !map.places.some((place) => place.zone === zone),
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
});
