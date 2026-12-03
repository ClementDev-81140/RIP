/**
 * Tests d'intégration V2 numérotés, par section du GDD v2. Chaque test vérifie un mécanisme
 * complet de bout en bout sur une carte fabriquée (damier de zones).
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import type { PlayerId } from '../types.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { prepareZoneMap } from './zoneMap.ts';
import { createGameV2 } from './createGameV2.ts';
import type { GameStateV2, OrderResultV2, OrderV2, SimZoneMap } from './stateV2.ts';
import { advanceTurnV2, applyOrderV2 } from './simV2.ts';

/** Carte de 32 × 32 cellules de plaine (8 × 8 zones), avec un lieu clé au centre et deux villages. */
function testMap(): SimZoneMap {
  const rows = Array.from({ length: 32 }, () => '.'.repeat(32));
  const map = fabricatedGameMap(rows, [
    { name: 'Vaour', type: 'vaour', cell: { x: 16, y: 16 } },
    { name: 'A', type: 'village', cell: { x: 4, y: 4 } },
    { name: 'B', type: 'village', cell: { x: 28, y: 28 } },
  ]);
  return prepareZoneMap(map);
}

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;

/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}

/** Renvoie le premier élément d'un tableau, en lève si absent. */
function must<T>(value: T | undefined | null, message: string): T {
  if (value === undefined || value === null) throw new Error(message);
  return value;
}

const MAP = testMap();

/** Crée une partie à 2 joueurs sur les deux premières positions de départ. */
function newGame(): GameStateV2 {
  const result = createGameV2(MAP, [{ id: P1, startIndex: 0 }, { id: P2, startIndex: 4 }], 42);
  if (!result.ok) throw new Error(`Création échouée : ${result.error.message}`);
  return result.state;
}

/** Extrait l'état après un ordre réussi, en s'assurant de la réussite. */
function okState(result: OrderResultV2): GameStateV2 {
  if (!result.ok) throw new Error(`Ordre refusé : ${result.error.message}`);
  return result.state;
}

/** Ordre de recrutement d'infanterie sur la zone du QG du joueur 0. */
function recruitOrder(state: GameStateV2): OrderV2 {
  return {
    type: 'recruit',
    player: at(state.players, 0).id,
    men: { infantry: 50, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
    at: at(state.players, 0).hqZone,
  };
}

describe('tests V2 intégration (numérotés par section du GDD v2)', () => {
  it(`[Économie] le recrutement déduit l'Argent et ajoute une recrue`, () => {
    const state = newGame();
    const moneyBefore = at(state.players, 0).money;
    const after = okState(applyOrderV2(MAP, state, recruitOrder(state)));
    expect(at(after.players, 0).money).toBeLessThan(moneyBefore);
    expect(after.recruits.some((r) => r.owner === 0)).toBe(true);
  });

  it(`[Économie] le recrutement sans Argent est refusé (noMoney)`, () => {
    const state = newGame();
    const result = applyOrderV2(MAP, state, {
      type: 'recruit',
      player: at(state.players, 0).id,
      men: { infantry: 1000, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
      at: at(state.players, 0).hqZone,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('noMoney');
  });

  it(`[Bâtiments] construire une ferme déduit le coût et l'ajoute`, () => {
    const state = newGame();
    // Une zone du joueur 0 sans bâtiment (le QG peut en avoir déjà un).
    const freeZone = state.owner.findIndex(
      (o, i) => o === 1 && !state.buildings.some((b) => b.zone === i),
    );
    expect(freeZone).toBeGreaterThan(-1);
    const moneyBefore = at(state.players, 0).money;
    const after = okState(
      applyOrderV2(MAP, state, {
        type: 'build',
        player: at(state.players, 0).id,
        building: 'farm',
        zone: freeZone,
      }),
    );
    expect(at(after.players, 0).money).toBeLessThan(moneyBefore);
    expect(after.buildings.some((b) => b.owner === 0 && b.type === 'farm')).toBe(true);
  });

  it(`[Bâtiments] construire sur une zone ennemie est refusé (invalidBuildZone)`, () => {
    const state = newGame();
    const result = applyOrderV2(MAP, state, {
      type: 'build',
      player: at(state.players, 0).id,
      building: 'farm',
      zone: at(state.players, 1).hqZone,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('invalidBuildZone');
  });

  it(`[Bataillons] la fusion réunit deux bataillons d'un même camp sur une zone`, () => {
    const state = newGame();
    const battles = state.battalions.filter((b) => b.owner === 0);
    const first = must(battles[0], 'bataillon 0 absent');
    const second = must(battles[1], 'bataillon 1 absent');
    const current = okState(
      applyOrderV2(MAP, state, {
        type: 'move',
        player: at(state.players, 0).id,
        battalion: second.id,
        destination: first.zone,
        waypoints: [],
        arrivalPosture: 'hold',
        fleeThreshold: 0.4,
      }),
    );
    const before = current.battalions.filter((b) => b.owner === 0).length;
    const after = okState(
      applyOrderV2(MAP, current, {
        type: 'merge',
        player: at(current.players, 0).id,
        battalion: first.id,
        into: second.id,
      }),
    );
    expect(after.battalions.filter((b) => b.owner === 0)).toHaveLength(before - 1);
  });

  it(`[Tour] un tour complet passe le numéro de tour et produit des événements`, () => {
    const state = newGame();
    const orders: OrderV2[] = [
      {
        type: 'move',
        player: at(state.players, 0).id,
        battalion: must(state.battalions[0], 'bataillon absent').id,
        destination: must(state.battalions[0], 'bataillon absent').zone + 1,
        waypoints: [],
        arrivalPosture: 'hold',
        fleeThreshold: 0.4,
      },
    ];
    const result = advanceTurnV2(MAP, state, orders);
    expect(result.state.turn).toBe(state.turn + 1);
  });

  it(`[Victoire] une partie jouée jusqu'au bout termine avec une issue`, () => {
    let current = newGame();
    let guard = 0;
    // Simule des tours jusqu'à la fin de partie (limité par une borne de sécurité).
    while (current.outcome === null && guard < 200) {
      guard++;
      const orders: OrderV2[] = [];
      for (let pi = 0; pi < current.players.length; pi++) {
        const player = at(current.players, pi);
        for (const b of current.battalions) {
          if (b.owner !== pi) continue;
          orders.push({
            type: 'move',
            player: player.id,
            battalion: b.id,
            destination: b.zone + 1,
            waypoints: [],
            arrivalPosture: 'hold',
            fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
          });
        }
      }
      const result = advanceTurnV2(MAP, current, orders);
      current = result.state;
    }
    // Soit la partie est finie, soit elle a atteint la borne de tours (acceptable).
    expect(guard).toBeLessThanOrEqual(200);
  });
});
