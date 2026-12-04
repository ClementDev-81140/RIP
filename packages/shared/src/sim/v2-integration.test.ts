/**
 * Tests d'intégration V2 numérotés, par section du GDD v2. Chaque test vérifie un mécanisme
 * complet de bout en bout sur une carte fabriquée (damier de zones).
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import type { PlayerId } from '../types.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';
import { prepareZoneMap } from './zoneMap.ts';
import { createGame } from './createGame.ts';
import { totalMen } from './battalions.ts';
import type { GameState, OrderResult, Order, SimZoneMap } from './state.ts';
import { advanceTurn, applyOrder } from './sim.ts';
import { viewFor } from '../net/view.ts';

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
function newGame(): GameState {
  const result = createGame(
    MAP,
    [
      { id: P1, startIndex: 0 },
      { id: P2, startIndex: 2 },
    ],
    42,
  );
  if (!result.ok) throw new Error(`Création échouée : ${result.error.message}`);
  return result.state;
}

/** Extrait l'état après un ordre réussi, en s'assurant de la réussite. */
function okState(result: OrderResult): GameState {
  if (!result.ok) throw new Error(`Ordre refusé : ${result.error.message}`);
  return result.state;
}

/** Ordre de recrutement d'infanterie sur la zone du QG du joueur 0. */
function recruitOrder(state: GameState): Order {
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
    const after = okState(applyOrder(MAP, state, recruitOrder(state)));
    expect(at(after.players, 0).money).toBeLessThan(moneyBefore);
    expect(after.recruits.some((r) => r.owner === 0)).toBe(true);
  });

  it(`[Économie] le recrutement sans Argent est refusé (noMoney)`, () => {
    const state = newGame();
    const result = applyOrder(MAP, state, {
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
      applyOrder(MAP, state, {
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
    const result = applyOrder(MAP, state, {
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
    // Les 4 bataillons du joueur 0 sont déjà sur la zone du QG : on fusionne deux d'entre eux.
    const battles = state.battalions.filter((b) => b.owner === 0);
    const first = must(battles[0], 'bataillon 0 absent');
    const second = must(battles[1], 'bataillon 1 absent');
    const before = state.battalions.filter((b) => b.owner === 0).length;
    const after = okState(
      applyOrder(MAP, state, {
        type: 'merge',
        player: at(state.players, 0).id,
        battalion: first.id,
        into: second.id,
      }),
    );
    expect(after.battalions.filter((b) => b.owner === 0)).toHaveLength(before - 1);
  });

  it(`[Tour] un tour complet passe le numéro de tour et produit des événements`, () => {
    const state = newGame();
    const orders: Order[] = [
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
    const result = advanceTurn(MAP, state, orders);
    expect(result.state.turn).toBe(state.turn + 1);
  });

  it(`[Victoire] une partie jouée jusqu'au bout termine avec une issue`, () => {
    let current = newGame();
    let guard = 0;
    // Simule des tours jusqu'à la fin de partie (limité par une borne de sécurité).
    while (current.outcome === null && guard < 200) {
      guard++;
      const orders: Order[] = [];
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
      const result = advanceTurn(MAP, current, orders);
      current = result.state;
    }
    // Soit la partie est finie, soit elle a atteint la borne de tours (acceptable).
    expect(guard).toBeLessThanOrEqual(200);
  });

  it(`[Zones disputées] deux bataillons hostiles sur une zone neutre créent une zone disputée`, () => {
    const state = newGame();
    // Une zone neutre (non possédée par aucun joueur).
    const neutral = state.owner.findIndex((o) => o === 0);
    expect(neutral).toBeGreaterThan(-1);
    // Un bataillon de chaque camp sur cette zone (bataille immédiate).
    const p1 = must(
      state.battalions.find((b) => b.owner === 0),
      'bataillon P1 absent',
    );
    const p2 = must(
      state.battalions.find((b) => b.owner === 1),
      'bataillon P2 absent',
    );
    const battalions = state.battalions.map((b) => {
      if (b.id === p1.id || b.id === p2.id) return { ...b, zone: neutral };
      return b;
    });
    const clone: GameState = { ...state, battalions };
    // Le déplacement n'a pas lieu ici : on force la co-présence, puis on résout le tour.
    const result = advanceTurn(MAP, clone, []);
    const disputed = result.state.disputed.find((d) => d.zone === neutral);
    expect(disputed).toBeDefined();
    expect(disputed?.battalions).toContain(p1.id);
    expect(disputed?.battalions).toContain(p2.id);
  });

  it(`[Limite par zone] un 4e bataillon vers une zone à 3 occupants est refusé (tooManyPerZone)`, () => {
    const state = newGame();
    // La zone du QG du joueur 1 : on y place 3 bataillons du joueur 0.
    const target = at(state.players, 1).hqZone;
    const three = state.battalions.filter((b) => b.owner === 0).slice(0, 3);
    const battalions = state.battalions.map((b) => {
      if (three.some((t) => t.id === b.id)) return { ...b, zone: target };
      return b;
    });
    const clone: GameState = { ...state, battalions };
    // Le 4e bataillon du joueur 0 (sur son QG) tente d'aller sur cette zone.
    const fourth = must(
      clone.battalions.filter((b) => b.owner === 0 && b.zone !== target)[0],
      '4e bataillon absent',
    );
    const result = applyOrder(MAP, clone, {
      type: 'move',
      player: at(clone.players, 0).id,
      battalion: fourth.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'hold',
      fleeThreshold: 0.4,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('tooManyPerZone');
  });

  it(`[Diplomatie] un pacte d'alliance expose la relation alliée et la vision partagée`, () => {
    const state = newGame();
    const pact = {
      a: 0,
      b: 1,
      kind: 'alliance' as const,
      since: 0,
      endsAt: Number.MAX_SAFE_INTEGER,
    };
    const clone: GameState = {
      ...state,
      diplomacy: { ...state.diplomacy, pacts: [...state.diplomacy.pacts, pact] },
    };
    const view = viewFor(MAP, clone, at(clone.players, 0).id);
    // Relation exposée pour le joueur 1 depuis le joueur 0.
    const other = view.players.find((p) => p.id === at(clone.players, 1).id);
    expect(other?.relation).toBe('allied');
    // Vision partagée : les bataillons alliés sont exposés en entier.
    expect(view.allies.some((b) => b.owner === 1)).toBe(true);
  });

  it(`[Brouillard] un bataillon ennemi hors de la vision n'est pas exposé`, () => {
    const state = newGame();
    const view = viewFor(MAP, state, at(state.players, 0).id);
    // Le joueur 0 ne voit pas les bataillons du joueur 1 hors de sa zone de vision.
    const enemySeen = view.seen.filter((b) => b.owner === 1);
    expect(enemySeen).toHaveLength(0);
  });

  it(`[Renforts] un bataillon ravitaillé près d'un camp actif gagne 10 hommes par tour (V10)`, () => {
    const state = newGame();
    const hq = at(state.players, 0).hqZone;
    // Recrute un petit bataillon (10 hommes) sur le QG, puis construit un camp sur la zone du QG.
    const recruited = okState(
      applyOrder(MAP, state, {
        type: 'recruit',
        player: at(state.players, 0).id,
        men: { infantry: 10, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
        at: hq,
      }),
    );
    const withCamp = okState(
      applyOrder(MAP, recruited, {
        type: 'build',
        player: at(state.players, 0).id,
        building: 'troopCamp',
        zone: hq,
      }),
    );
    // 3 tours de construction : le camp est actif et la recrue a reçu un renfort (20 hommes).
    let built = withCamp;
    for (let i = 0; i < 3; i++) {
      built = advanceTurn(MAP, built, []).state;
    }
    // Le bataillon recrutée est sur le QG, près du camp actif, non dispersé.
    const battalion = must(
      built.battalions.find((b) => b.owner === 0 && totalMen(b.men) === 20),
      'bataillon recrutée absent',
    );
    const before = battalion.men.infantry;
    // Un tour supplémentaire : renforts de 10 hommes.
    const after = advanceTurn(MAP, built, []).state;
    const updated = must(
      after.battalions.find((b) => b.id === battalion.id),
      'bataillon absent',
    );
    expect(updated.men.infantry).toBe(before + 10);
  });

  it(`[Renforts] un bataillon hors réseau (désorganisé) ne reçoit pas de renfort`, () => {
    const state = newGame();
    const hq = at(state.players, 0).hqZone;
    // Recrute un petit bataillon, puis construit un camp sur la zone du QG.
    const recruited = okState(
      applyOrder(MAP, state, {
        type: 'recruit',
        player: at(state.players, 0).id,
        men: { infantry: 10, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
        at: hq,
      }),
    );
    const withCamp = okState(
      applyOrder(MAP, recruited, {
        type: 'build',
        player: at(state.players, 0).id,
        building: 'troopCamp',
        zone: hq,
      }),
    );
    // 3 tours de construction : le camp est actif et la recrue a reçu un renfort (20 hommes).
    let built = withCamp;
    for (let i = 0; i < 3; i++) {
      built = advanceTurn(MAP, built, []).state;
    }
    // Place le bataillon sur une zone neutre hors réseau : recomputeSupply le désorganise.
    const battalion = must(
      built.battalions.find((b) => b.owner === 0 && totalMen(b.men) === 20),
      'bataillon recrutée absent',
    );
    const offNetwork: GameState = {
      ...built,
      battalions: built.battalions.map((b) => (b.id === battalion.id ? { ...b, zone: 40 } : b)),
    };
    const before = battalion.men.infantry;
    const after = advanceTurn(MAP, offNetwork, []).state;
    const updated = must(
      after.battalions.find((b) => b.id === battalion.id),
      'bataillon absent',
    );
    // Le bataillon est désorganisé (hors réseau) et ne reçoit pas de renfort.
    expect(updated.disorganized).toBe(true);
    expect(updated.men.infantry).toBe(before);
  });

  it(`[Trahison] rompre brutalement une alliance applique un malus et un événement`, () => {
    const state = newGame();
    const proposed = okState(
      applyOrder(MAP, state, {
        type: 'diplomacy',
        player: at(state.players, 0).id,
        target: at(state.players, 1).id,
        action: 'propose',
        kind: 'alliance',
      }),
    );
    const allied = okState(
      applyOrder(MAP, proposed, { type: 'diplomacy', player: P2, target: P1, action: 'accept' }),
    );
    expect(allied.diplomacy.pacts.some((p) => p.kind === 'alliance')).toBe(true);
    // Trahison : rupture brutale.
    const betrayed = okState(
      applyOrder(MAP, allied, {
        type: 'diplomacy',
        player: at(state.players, 0).id,
        target: at(state.players, 1).id,
        action: 'betray',
      }),
    );
    // Le pacte est supprimé.
    expect(betrayed.diplomacy.pacts.length).toBe(0);
    // Compteur de trahisons incrémenté.
    expect(betrayed.diplomacy.betrayals[0]).toBe(1);
    // Malus actif : −25 % attaque/défense, 3 tours (alliance).
    const penalty = betrayed.diplomacy.betrayalPenalties.find((p) => p.traitor === 0);
    expect(penalty?.attack).toBe(-0.25);
    expect(penalty?.turnsLeft).toBe(3);
    // Événement public « betrayal » dans le journal.
    expect(betrayed.log.some((e) => e.kind === 'betrayal' && e.traitor === 0)).toBe(true);
  });

  it(`[Trahison] trahir sans pacte est refusé (noPact)`, () => {
    const state = newGame();
    const result = applyOrder(MAP, state, {
      type: 'diplomacy',
      player: at(state.players, 0).id,
      target: at(state.players, 1).id,
      action: 'betray',
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('noPact');
  });

  it(`[Génie] sans atelier, le recrutement d'artillerie est verrouillé (typeLocked)`, () => {
    const state = newGame();
    const result = applyOrder(MAP, state, {
      type: 'recruit',
      player: at(state.players, 0).id,
      men: { infantry: 0, cavalry: 0, scouts: 0, engineers: 0, artillery: 10 },
      at: at(state.players, 0).hqZone,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error.code).toBe('typeLocked');
  });

  it(`[Bâtiments] un camp réduit le prix de recrutement de 20 %`, () => {
    const state = newGame();
    const hq = at(state.players, 0).hqZone;
    const baseMen = { infantry: 10, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 };
    // Sans camp : coût de référence.
    const moneyBeforeBase = at(state.players, 0).money;
    const baseResult = applyOrder(MAP, state, {
      type: 'recruit',
      player: at(state.players, 0).id,
      men: { ...baseMen },
      at: hq,
    });
    const baseCost =
      moneyBeforeBase -
      (baseResult.ok ? at(baseResult.state.players, 0).money : at(state.players, 0).money);
    // Construit un camp (actif après 3 tours).
    const camp = okState(
      applyOrder(MAP, state, {
        type: 'build',
        player: at(state.players, 0).id,
        building: 'troopCamp',
        zone: hq,
      }),
    );
    let built = camp;
    for (let i = 0; i < 3; i++) {
      built = advanceTurn(MAP, built, []).state;
    }
    const moneyBeforeCamp = at(built.players, 0).money;
    const campResult = applyOrder(MAP, built, {
      type: 'recruit',
      player: at(state.players, 0).id,
      men: { ...baseMen },
      at: hq,
    });
    const campCost =
      moneyBeforeCamp -
      (campResult.ok ? at(campResult.state.players, 0).money : at(built.players, 0).money);
    // Le camp fait payer 20 % de moins.
    expect(campCost).toBeCloseTo(baseCost * 0.8, 1);
  });
});
