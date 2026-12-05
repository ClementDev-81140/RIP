/** Partie complète utilisant uniquement des ordres V2, sans préparer les effectifs ni la carte en jeu. */
import { expect, it } from 'vitest';
import type { PlayerId } from '../types.ts';
import { createGame } from './createGame.ts';
import { advanceTurn } from './sim.ts';
import { dominantType } from './battalions.ts';
import { findPath } from './pathfinding.ts';
import type { Order } from './state.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { forEachZoneNeighbor, prepareZoneMap } from './zoneMap.ts';

it('V2-FIN2 : dernière élimination et tous les QG simultanés après une partie complète', () => {
  const map = prepareZoneMap(
    fabricatedGameMap(
      Array.from({ length: 32 }, () => '.'.repeat(32)),
      [],
    ),
  );
  const p1 = 'last-p1' as PlayerId;
  const p2 = 'last-p2' as PlayerId;
  const setup = createGame(
    map,
    [
      { id: p1, startIndex: 0 },
      { id: p2, startIndex: 1 },
    ],
    42,
    { combatRandomness: false, turnLimit: null },
  );
  if (!setup.ok) throw new Error(setup.error.message);
  let state = setup.state;
  const ownHq = state.players[0]?.hqZone;
  const enemyHq = state.players[1]?.hqZone;
  if (ownHq === undefined || enemyHq === undefined) throw new Error('QG absent');
  expect(state.garrisons.find((g) => g.zone === enemyHq && g.type === 'hq')?.men).toBe(200);
  let assault = false;
  let hqFights = 0;
  let enemyLosses = 0;
  let recruits = 0;
  let enemyArmyDestroyed = false;

  for (let turn = 0; turn < 300 && !state.outcome; turn++) {
    const orders: Order[] = [];
    const enemyUnits = state.battalions.filter((u) => u.owner === 1);
    if (enemyUnits.length) {
      // Le joueur 2 attaque par vagues le QG adverse, défendu par sa garnison et ses bataillons.
      let attackers = enemyUnits.filter((u) => u.zone === ownHq || u.path.includes(ownHq)).length;
      for (const unit of enemyUnits.filter(
        (u) =>
          !u.routed &&
          u.path.length === 0 &&
          !state.disputed.some((d) => d.battalions.includes(u.id)) &&
          u.zone !== ownHq,
      )) {
        if (attackers >= 3) break;
        orders.push({
          type: 'move',
          player: p2,
          battalion: unit.id,
          destination: ownHq,
          waypoints: [],
          arrivalPosture: 'charge',
          fleeThreshold: 0.75,
        });
        attackers++;
      }
    } else {
      enemyArmyDestroyed = true;
      const expanding = state.owner.filter((owner) => owner === 1).length < 24;
      const otherEnemyZones = state.owner.some((owner, zone) => owner === 2 && zone !== enemyHq);
      const units = state.battalions.filter((u) => u.owner === 0);
      const hasNonInfantry = units.some((u) => u.men.scouts + u.men.cavalry > 0);
      const staging: number[] = [];
      forEachZoneNeighbor(map, enemyHq, (zone) => {
        if (state.owner[zone] === 1) staging.push(zone);
      });
      if (
        !expanding &&
        !otherEnemyZones &&
        units.length >= 9 &&
        hasNonInfantry &&
        units.filter((u) => staging.includes(u.zone)).length >= 6
      )
        assault = true;
      const stagingCounts = staging.map(
        (zone) => units.filter((u) => u.zone === zone || u.path.includes(zone)).length,
      );
      const reserved = new Set<number>();
      let attackers = units.filter((u) => u.zone === enemyHq || u.path.includes(enemyHq)).length;
      for (const unit of units.filter(
        (u) =>
          !u.routed &&
          !state.disputed.some((d) => d.battalions.includes(u.id)) &&
          u.path.length === 0,
      )) {
        const distance = (zone: number) =>
          Math.abs((zone % map.width) - (unit.zone % map.width)) +
          Math.abs(Math.floor(zone / map.width) - Math.floor(unit.zone / map.width));
        if (expanding || otherEnemyZones) {
          const targets = Array.from({ length: map.size }, (_, zone) => zone)
            .filter(
              (zone) =>
                map.passable[zone] === 1 &&
                !reserved.has(zone) &&
                zone !== enemyHq &&
                (expanding ? state.owner[zone] === 0 : state.owner[zone] === 2),
            )
            .sort((a, b) => distance(a) - distance(b) || a - b);
          const target = targets.find(
            (zone) => (findPath(map, unit.zone, zone, dominantType(unit.men))?.length ?? 0) > 0,
          );
          if (target !== undefined) {
            reserved.add(target);
            orders.push({
              type: 'move',
              player: p1,
              battalion: unit.id,
              destination: target,
              waypoints: [],
              arrivalPosture: 'hold',
              fleeThreshold: 0.4,
            });
          }
        } else if (!assault && !staging.includes(unit.zone)) {
          // Ne pas traverser le QG ennemi pour rejoindre une zone de regroupement.
          const index = staging.findIndex(
            (zone, i) =>
              (stagingCounts[i] ?? 0) < 3 &&
              !(findPath(map, unit.zone, zone, dominantType(unit.men)) ?? []).includes(enemyHq),
          );
          const target = staging[index];
          if (target !== undefined) {
            stagingCounts[index] = (stagingCounts[index] ?? 0) + 1;
            orders.push({
              type: 'move',
              player: p1,
              battalion: unit.id,
              destination: target,
              waypoints: [],
              arrivalPosture: 'hold',
              fleeThreshold: 0.4,
            });
          }
        } else if (
          assault &&
          unit.zone !== enemyHq &&
          attackers < 3 &&
          (unit.men.scouts + unit.men.cavalry === 0 ||
            (state.garrisons.find((g) => g.zone === enemyHq)?.men ?? 0) < 20)
        ) {
          orders.push({
            type: 'move',
            player: p1,
            battalion: unit.id,
            destination: enemyHq,
            waypoints: [],
            arrivalPosture: 'charge',
            fleeThreshold: 0.75,
          });
          attackers++;
        }
      }
      if (!expanding && (state.players[0]?.money ?? 0) >= 150 && units.length < 12) {
        const men = hasNonInfantry
          ? { infantry: 100, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 }
          : { infantry: 0, cavalry: 0, scouts: 50, engineers: 0, artillery: 0 };
        const spawn = state.owner.findIndex(
          (owner, zone) => owner === 1 && units.filter((u) => u.zone === zone).length < 3,
        );
        if (spawn >= 0) {
          orders.push({ type: 'recruit', player: p1, at: spawn, men });
          recruits++;
        }
      }
    }
    const result = advanceTurn(map, state, orders);
    expect(result.rejected).toEqual([]);
    const ids = result.state.battalions.map((unit) => unit.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const unit of result.state.battalions) {
      if (unit.zone === ownHq && unit.owner === 0) continue; // Quatre unités de départ au QG.
      expect(
        result.state.battalions.filter(
          (other) => other.owner === unit.owner && other.zone === unit.zone,
        ).length,
      ).toBeLessThanOrEqual(3);
    }
    expect(
      result.state.battalions.filter((unit) => unit.owner === 0 && unit.zone === enemyHq).length,
    ).toBeLessThanOrEqual(3);
    if (
      result.battles.some(
        (battle) => battle.zone === enemyHq && (battle.garrison?.menBefore ?? 0) > 0,
      )
    )
      hqFights++;
    if (
      result.battles.some(
        (battle) =>
          battle.zone === ownHq &&
          battle.battalions.some((unit) => unit.owner === 1 && unit.menAfter < unit.menBefore),
      )
    )
      enemyLosses++;
    state = result.state;
  }
  expect(enemyArmyDestroyed).toBe(true);
  expect(enemyLosses).toBeGreaterThan(0);
  expect(recruits).toBeGreaterThan(2);
  expect(hqFights).toBeGreaterThan(1);
  expect(state.garrisons.find((g) => g.zone === enemyHq && g.type === 'hq')?.men).toBe(0);
  expect(state.players[1]?.eliminatedTurn).toBe(state.turn);
  expect(state.owner[enemyHq]).toBe(1);
  expect(state.players.filter((player) => player.eliminatedTurn < 0)).toHaveLength(1);
  // Les deux conditions surviennent au même tour : conserver la priorité existante des QG (Q96).
  expect(state.outcome).toMatchObject({ winner: 0, reason: 'allHqs', turn: 149 });
});
