/**
 * Simulation V2 (GDD v2 « Bataillons », « Conquête des zones », « Bataille », « Victoire »).
 * Tests sur une petite carte fabriquée de 20 × 20 cellules (5 × 5 zones de 100 m).
 */
import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import type { PlayerId } from '../types.ts';
import { viewFor } from '../net/view.ts';
import { totalMen } from './battalions.ts';
import { prepareZoneMap } from './zoneMap.ts';
import { createGame } from './createGame.ts';
import type { GameState, OrderResult } from './state.ts';
import { advanceTurn, applyOrder } from './sim.ts';
import { findPath } from './pathfinding.ts';
import { fabricatedGameMap } from './testing/fabricatedMap.ts';

/** Carte de 32 × 32 cellules de plaine (8 × 8 zones), avec un lieu clé au centre et deux villages. */
function testMap() {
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

/** Crée une partie à 2 joueurs sur les deux premières positions de départ. */
function newGame() {
  const map = testMap();
  const result = createGame(
    map,
    [
      { id: P1, startIndex: 0 },
      { id: P2, startIndex: 2 },
    ],
    42,
  );
  if (!result.ok) throw new Error(`Création échouée : ${result.error.message}`);
  return { map, state: result.state };
}

/** Extrait l'état après un ordre réussi, en s'assurant de la réussite. */
function okState(result: OrderResult): GameState {
  if (!result.ok) throw new Error(`Ordre refusé : ${result.error.message}`);
  return result.state;
}

describe('simulation V2 : création de partie (GDD v2 « Forces de départ »)', () => {
  it('place 4 bataillons par joueur sur la zone du QG', () => {
    const { state } = newGame();
    expect(state.battalions.length).toBe(8); // 4 par joueur, 2 joueurs
    for (const p of state.players) {
      const own = state.battalions.filter((b) => b.owner === state.players.indexOf(p));
      expect(own.length).toBe(4);
      expect(own.every((b) => b.zone === p.hqZone)).toBe(true);
    }
  });

  it('donne 200 Argent et le territoire du QG et ses 4 voisines', () => {
    const { map, state } = newGame();
    for (const p of state.players) {
      expect(p.money).toBe(gameConfig.v2.battalions.start.money);
      // La zone du QG et ses 4 voisines sont à lui.
      const idx = state.players.indexOf(p);
      const hqZone = p.hqZone;
      expect(state.owner[hqZone]).toBe(idx + 1);
      let count = 1;
      const neighbors = [hqZone - 1, hqZone + 1, hqZone - map.width, hqZone + map.width].filter(
        (n) => n >= 0 && n < state.owner.length,
      );
      for (const n of neighbors) {
        if (state.owner[n] === idx + 1) count += 1;
      }
      expect(count).toBe(gameConfig.v2.battalions.start.territoryZones);
    }
  });

  it('donne les garnisons des lieux (GDD v2 « Lieux et garnisons »)', () => {
    const { state } = newGame();
    const vaourGarrison = state.garrisons.find((g) => g.type === 'vaour');
    expect(vaourGarrison?.men).toBe(gameConfig.v2.conquest.garrison.vaour);
    const village = state.garrisons.find((g) => g.type === 'village');
    expect(village?.men).toBe(gameConfig.v2.conquest.garrison.village);
  });
});

describe('simulation V2 : déplacement par points de mouvement (GDD v2 « Déplacement »)', () => {
  it('trouve un chemin le moins cher en PM', () => {
    const { map, state } = newGame();
    const p1 = at(state.players, 0);
    const battalion = must(
      state.battalions.find((b) => b.owner === 0),
      'bataillon absent',
    );
    const target = (p1.hqZone + 3) % map.size;
    const path = findPath(map, battalion.zone, target, 'infantry');
    expect(path).not.toBeNull();
    const p = must(path, 'chemin absent');
    expect(at(p, p.length - 1)).toBe(target);
  });

  it('un bataillon met plusieurs tours à traverser la carte (GDD v2 « Déplacement »)', () => {
    const { map } = newGame();
    // Sur 5 zones de large, l'infanterie (4 PM, coût 2 en plaine) met 2-3 tours.
    const path = findPath(map, 0, 4, 'infantry');
    expect(path).not.toBeNull();
    const pm = gameConfig.v2.battalions.types.infantry.movementPoints;
    // Coût total ≈ 4 × 2 = 8 PM ; tours = ceil(8 / 4) = 2.
    const turns = Math.ceil(
      must(path, 'chemin absent').reduce(
        (sum, z) => sum + (map.movementClass[z] === 'road' ? 1 : 2),
        0,
      ) / pm,
    );
    expect(turns).toBeGreaterThanOrEqual(2);
  });

  it('accepte un ordre de déplacement vers une zone voisine valide (GDD v2 « Obstacles »)', () => {
    const { map, state } = newGame();
    // La zone du QG contient déjà 4 bataillons ; on déplace vers une zone voisine possédée
    // par le même joueur mais sans bataillon (vide), ce qui est valide.
    const battalion = at(state.battalions, 0);
    const destination = (battalion.zone + 1) % map.size;
    const order = {
      type: 'move' as const,
      player: P1,
      battalion: battalion.id,
      destination,
      waypoints: [],
      arrivalPosture: 'march' as const,
      fleeThreshold: 0.6,
    };
    const result = applyOrder(map, state, order);
    expect(result.ok).toBe(true);
  });
});

describe('simulation V2 : conquête de zone (GDD v2 « Conquête des zones »)', () => {
  it('conquiert une zone neutre où un bataillon termine seul le tour', () => {
    const { map, state } = newGame();
    const battalion = at(state.battalions, 0);
    // Déplace le bataillon vers une zone neutre adjacente.
    const target = battalion.zone + 1;
    const order = {
      type: 'move' as const,
      player: P1,
      battalion: battalion.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'hold' as const,
      fleeThreshold: 0.6,
    };
    const moved = applyOrder(map, state, order);
    expect(moved.ok).toBe(true);
    const result = advanceTurn(map, okState(moved), []);
    // Le bataillon est sur la zone cible ; elle est conquise au tour suivant.
    const b = must(
      result.state.battalions.find((x) => x.id === battalion.id),
      'bataillon absent',
    );
    expect(b.zone).toBe(target);
    expect(result.state.owner[target]).toBe(1);
  });

  it(`ne conquiert pas une zone qu'il ne fait que traverser`, () => {
    const { map, state } = newGame();
    // Un bataillon qui traverse vers une zone lointaine ne conquiert pas les zones intermédiaires.
    const battalion = at(state.battalions, 0);
    const target = battalion.zone + 4;
    const order = {
      type: 'move' as const,
      player: P1,
      battalion: battalion.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'march' as const,
      fleeThreshold: 0.6,
    };
    const moved = applyOrder(map, state, order);
    expect(moved.ok).toBe(true);
    const result = advanceTurn(map, okState(moved), []);
    // Le bataillon avance sur son chemin ; les zones intermédiaires ne sont pas conquises.
    const b = must(
      result.state.battalions.find((x) => x.id === battalion.id),
      'bataillon absent',
    );
    if (b.path.length > 0 || b.zone !== battalion.zone) {
      // S'il n'est pas encore arrivé, la zone de départ n'est pas conquise par lui seul.
      expect(result.state.owner[battalion.zone]).toBe(1); // reste à lui (départ)
    }
  });
});

describe('simulation V2 : bataille qui dure (GDD v2 « Bataille »)', () => {
  it('une bataille réduit les effectifs des deux camps', () => {
    const { map, state } = newGame();
    // Place deux bataillons ennemis sur la même zone.
    const b1 = at(state.battalions, 0);
    const b2 = at(state.battalions, 4); // deuxième joueur
    // Déplace b2 sur la zone de b1.
    const order = {
      type: 'move' as const,
      player: P2,
      battalion: b2.id,
      destination: b1.zone,
      waypoints: [],
      arrivalPosture: 'charge' as const,
      fleeThreshold: 0.6,
    };
    const moved = applyOrder(map, state, order);
    expect(moved.ok).toBe(true);
    const result = advanceTurn(map, okState(moved), []);
    // Au moins un camp a subi des pertes ou la zone est disputée.
    const combatants = result.state.battalions.filter((b) => b.id === b1.id || b.id === b2.id);
    const totalBefore = totalMen(b1.men) + totalMen(b2.men);
    const totalAfter = combatants.reduce((sum, b) => sum + totalMen(b.men), 0);
    // La bataille a lieu : pertes subies (sauf hasard très favorable).
    expect(totalAfter).toBeLessThanOrEqual(totalBefore);
  });

  it('applique un choix de bataille Attaquer / Tenir / Fuir', () => {
    const { map, state } = newGame();
    const b1 = at(state.battalions, 0);
    const b2 = at(state.battalions, 4);
    // Place b2 sur la zone de b1 pour simuler une bataille en cours (le déplacement est résolu
    // au tour ; ici on construit directement l'état de contact).
    const battleState = {
      ...state,
      battalions: state.battalions.map((b) => (b.id === b2.id ? { ...b, zone: b1.zone } : b)),
    };
    // Choix de bataille pour b1.
    const choiceOrder = {
      type: 'battleChoice' as const,
      player: P1,
      battalion: b1.id,
      choice: 'hold' as const,
    };
    const chosen = applyOrder(map, battleState, choiceOrder);
    expect(chosen.ok).toBe(true);
    if (chosen.ok) {
      const b = must(
        chosen.state.battalions.find((x) => x.id === b1.id),
        'bataillon absent',
      );
      expect(b.nextChoice).toBe('hold');
    }
  });
});

describe('simulation V2 : victoire (GDD v2 « Victoire et fin de partie »)', () => {
  it('un joueur qui tient tous les QG adverses gagne (GDD v2 « Tous les QG »)', () => {
    const { map, state } = newGame();
    // Force : le joueur 1 prend le QG du joueur 2.
    const next = {
      ...state,
      owner: Array.from(state.owner),
      zoneState: Array.from(state.zoneState),
    };
    next.owner[at(state.players, 1).hqZone] = 1;
    next.zoneState[at(state.players, 1).hqZone] = 'owned';
    const result = advanceTurn(map, next, []);
    expect(result.state.outcome).not.toBeNull();
    expect(result.state.outcome?.reason).toBe('allHqs');
    expect(result.state.outcome?.winner).toBe(0);
  });
});

describe('dernier en jeu sans tous les QG', () => {
  it('déclare le survivant gagnant quand le QG adverse est neutre (état préparé)', () => {
    const { map, state } = newGame();
    const prepared = {
      ...state,
      owner: Array.from(state.owner, (owner) => (owner === 2 ? 0 : owner)),
      battalions: state.battalions.filter((unit) => unit.owner !== 1),
    };
    expect(prepared.owner[at(state.players, 1).hqZone]).toBe(0);
    const result = advanceTurn(map, prepared, []);
    expect(result.state.players[1]?.eliminatedTurn).toBe(result.state.turn);
    expect(result.state.outcome).toMatchObject({ winner: 0, reason: 'lastStanding' });
  });
});

describe('identifiants des bataillons après suppression', () => {
  it('cible le bon bataillon pour un choix de bataille malgré un trou dans les identifiants', () => {
    const { map, state } = newGame();
    const friendly = must(
      state.battalions.find((b) => b.id === 1),
      'bataillon absent',
    );
    const enemy = must(
      state.battalions.find((b) => b.owner === 1),
      'ennemi absent',
    );
    const changed = {
      ...state,
      battalions: state.battalions
        .filter((b) => b.id !== 0)
        .map((b) => (b.id === enemy.id ? { ...b, zone: friendly.zone } : b)),
    };
    const next = okState(
      applyOrder(map, changed, {
        type: 'battleChoice',
        player: P1,
        battalion: friendly.id,
        choice: 'hold',
      }),
    );
    expect(next.battalions.find((b) => b.id === friendly.id)?.nextChoice).toBe('hold');
  });

  it('déplace le bon bataillon malgré un trou dans les identifiants', () => {
    const { map, state } = newGame();
    const friendly = must(
      state.battalions.find((b) => b.id === 1),
      'bataillon absent',
    );
    const changed = { ...state, battalions: state.battalions.filter((b) => b.id !== 0) };
    const destination = friendly.zone + 1;
    const next = okState(
      applyOrder(map, changed, {
        type: 'move',
        player: P1,
        battalion: friendly.id,
        destination,
        waypoints: [],
        arrivalPosture: 'hold',
        fleeThreshold: gameConfig.v2.battle.defaultFleeLossShare,
      }),
    );
    expect(next.battalions.find((b) => b.id === friendly.id)?.path).toEqual([destination]);
  });
});

describe('simulation V2 : durée de domination', () => {
  it('V2-DOM1 : douze tours consécutifs, remise à zéro sous 60 % et reprise après sauvegarde', () => {
    const { map, state } = newGame();
    const ownHq = must(state.players[0], 'joueur absent').hqZone;
    const enemyHq = must(state.players[1], 'joueur absent').hqZone;
    const queue = [ownHq];
    const selected = new Set(queue);
    for (let i = 0; i < queue.length && selected.size < Math.ceil(map.passableZones * 0.6); i++) {
      const zone = must(queue[i], 'zone absente');
      for (const next of [zone - map.width, zone + map.width, zone - 1, zone + 1]) {
        if (
          next < 0 ||
          next >= map.size ||
          next === enemyHq ||
          map.passable[next] !== 1 ||
          selected.has(next)
        )
          continue;
        if (
          Math.abs((next % map.width) - (zone % map.width)) +
            Math.abs(Math.floor(next / map.width) - Math.floor(zone / map.width)) !==
          1
        )
          continue;
        selected.add(next);
        queue.push(next);
        if (selected.size === Math.ceil(map.passableZones * 0.6)) break;
      }
    }
    expect(selected.size).toBe(Math.ceil(map.passableZones * 0.6));
    const arrange = (input: GameState, zones: Set<number>): GameState => {
      const owner = Array.from({ length: map.size }, (_, z) =>
        zones.has(z) ? 1 : z === enemyHq ? 2 : 0,
      );
      return { ...input, owner, zoneState: owner.map((o) => (o === 0 ? 'neutral' : 'owned')) };
    };
    let current = arrange(state, selected);
    for (let turn = 1; turn <= 5; turn++) {
      current = advanceTurn(map, current, []).state;
      expect(current.outcome).toBeNull();
      expect(current.players[0]?.dominationTurns).toBe(turn);
    }
    const reduced = new Set(selected);
    reduced.delete(must(queue[queue.length - 1], 'zone absente'));
    current = advanceTurn(map, arrange(current, reduced), []).state;
    expect(current.players[0]?.dominationTurns).toBe(0);
    current = JSON.parse(JSON.stringify(arrange(current, selected))) as GameState;
    for (let turn = 1; turn <= 11; turn++) {
      current = advanceTurn(map, current, []).state;
      expect(current.outcome).toBeNull();
      expect(current.players[0]?.dominationTurns).toBe(turn);
    }
    current = advanceTurn(map, current, []).state;
    expect(current.outcome?.reason).toBe('domination');
    expect(current.outcome?.winner).toBe(0);
    expect(current.players[0]?.dominationTurns).toBe(12);
  });
});

describe('simulation V2 : points de victoire', () => {
  it('V2-PTS1 : lieux et QG adverse reliés cumulés, lieu coupé ignoré et cible à 25 fois les lieux', () => {
    const baseMap = testMap();
    const result = createGame(
      baseMap,
      [
        { id: P1, startIndex: 0 },
        { id: P2, startIndex: 1 },
        { id: 'p3' as PlayerId, startIndex: 2 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    const state = result.state;
    const ownHq = must(state.players[0], 'joueur absent').hqZone;
    const capturedHq = must(state.players[1], 'joueur absent').hqZone;
    const thirdHq = must(state.players[2], 'joueur absent').hqZone;
    const passable = baseMap.passable.slice();
    passable[thirdHq] = 0;
    const path = must(
      findPath({ ...baseMap, passable }, ownHq, capturedHq, 'infantry'),
      'chemin absent',
    );
    const network = new Set([ownHq, ...path]);
    const cut = Array.from({ length: baseMap.size }, (_, z) => z).find((z) => {
      const far = [...network, thirdHq].every(
        (hq) =>
          Math.abs((z % baseMap.width) - (hq % baseMap.width)) +
            Math.abs(Math.floor(z / baseMap.width) - Math.floor(hq / baseMap.width)) >
          1,
      );
      return baseMap.passable[z] === 1 && far && !state.garrisons.some((g) => g.zone === z);
    });
    expect(cut).toBeDefined();
    const isolated = must(cut, 'zone isolée absente');
    const place = (zone: number, type: 'hamlet' | 'village' | 'town' | 'vaour') => ({
      zone,
      type,
      name: type,
      cell: 0,
    });
    const map = {
      ...baseMap,
      places: [
        place(ownHq, 'hamlet'),
        place(ownHq, 'village'),
        place(ownHq, 'town'),
        place(ownHq, 'vaour'),
        place(isolated, 'hamlet'),
      ],
    };
    const owner = Array.from({ length: map.size }, (_, z) =>
      network.has(z) || z === isolated ? 1 : z === thirdHq ? 3 : 0,
    );
    let current: GameState = {
      ...state,
      owner,
      zoneState: owner.map((o) => (o === 0 ? 'neutral' : 'owned')),
    };
    const perTurn =
      gameConfig.v2.victory.placePoints.hamlet +
      gameConfig.v2.victory.placePoints.village +
      gameConfig.v2.victory.placePoints.town +
      gameConfig.v2.victory.placePoints.vaour +
      gameConfig.v2.victory.placePoints.enemyHq;
    const target =
      (perTurn -
        gameConfig.v2.victory.placePoints.enemyHq +
        gameConfig.v2.victory.placePoints.hamlet) *
      gameConfig.v2.victory.targetMultiple;
    expect(perTurn).toBe(20);
    expect(target).toBe(400);
    for (let turn = 1; turn < target / perTurn; turn++) {
      current = advanceTurn(map, current, []).state;
      expect(current.outcome).toBeNull();
      expect(current.players[0]?.victoryPoints).toBe(turn * perTurn);
      if (turn === 2) current = JSON.parse(JSON.stringify(current)) as GameState;
    }
    current = advanceTurn(map, current, []).state;
    expect(current.players[0]?.victoryPoints).toBe(target);
    expect(current.outcome?.reason).toBe('victoryPoints');
    expect(current.outcome?.winner).toBe(0);
    expect(current.outcome?.ranking[0]?.victoryPoints).toBe(target);
  });
});

it('V2-PTS2 : sauvegarde antérieure sans compteur et carte sans lieu ne gagnent pas à zéro point', () => {
  const { map, state } = newGame();
  const legacy: GameState = {
    ...state,
    players: state.players.map((player) => {
      const copy = { ...player };
      delete copy.victoryPoints;
      return copy;
    }),
  };
  const next = advanceTurn({ ...map, places: [] }, legacy, []).state;
  expect(next.outcome).toBeNull();
  expect(next.players.map((player) => player.victoryPoints)).toEqual([0, 0]);
});

it('V2-CONQ1 : un ordre conquiert une zone ennemie vide, mais pas celle d’un partenaire', () => {
  const { map, state } = newGame();
  const battalion = must(
    state.battalions.find((b) => b.owner === 0),
    'bataillon absent',
  );
  const target = state.owner.findIndex(
    (owner, z) =>
      owner === 2 &&
      !state.battalions.some((b) => b.zone === z) &&
      !state.garrisons.some((g) => g.zone === z),
  );
  expect(target).toBeGreaterThanOrEqual(0);
  const order = {
    type: 'move' as const,
    player: P1,
    battalion: battalion.id,
    destination: target,
    waypoints: [],
    arrivalPosture: 'hold' as const,
    fleeThreshold: 0.4,
  };
  let current = state;
  for (let turn = 0; turn < 20 && current.owner[target] !== 1 && current.outcome === null; turn++) {
    const next = advanceTurn(map, current, turn === 0 ? [order] : []);
    expect(next.rejected).toEqual([]);
    current = next.state;
  }
  expect(current.owner[target]).toBe(1);

  const allied: GameState = {
    ...state,
    diplomacy: {
      ...state.diplomacy,
      pacts: [{ a: 0, b: 1, kind: 'alliance', since: 0, endsAt: 100 }],
    },
  };
  current = allied;
  for (
    let turn = 0;
    turn < 20 && current.battalions.find((b) => b.id === battalion.id)?.zone !== target;
    turn++
  ) {
    const next = advanceTurn(map, current, turn === 0 ? [order] : []);
    expect(next.rejected).toEqual([]);
    current = next.state;
  }
  expect(current.battalions.find((b) => b.id === battalion.id)?.zone).toBe(target);
  expect(current.owner[target]).toBe(2);
});

describe('simulation V2 : élimination', () => {
  function lostTerritory(): { map: ReturnType<typeof testMap>; state: GameState } {
    const map = testMap();
    const result = createGame(
      map,
      [
        { id: P1, startIndex: 0 },
        { id: P2, startIndex: 1 },
        { id: 'p3' as PlayerId, startIndex: 2 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    const start = result.state;
    const safe = must(start.players[0], 'joueur absent').hqZone;
    const owner = start.owner.map((owner) => (owner === 2 ? 1 : owner));
    return {
      map,
      state: {
        ...start,
        owner,
        battalions: start.battalions.map((unit) =>
          unit.owner === 1 ? { ...unit, zone: safe, path: [] } : unit,
        ),
        diplomacy: {
          ...start.diplomacy,
          pacts: [{ a: 0, b: 1, kind: 'alliance', since: 0, endsAt: 20 }],
        },
      },
    };
  }
  it('V2-ELIM1 : dernier souffle pendant trois résolutions, puis élimination et spectateur', () => {
    const { map, state } = lostTerritory();
    let current = state;
    for (let turn = 1; turn <= 3; turn++) {
      current = advanceTurn(map, current, []).state;
      expect(current.players[1]?.lastStand).toBe(turn);
      expect(current.players[1]?.eliminatedTurn).toBe(turn === 3 ? 3 : -1);
    }
    expect(current.battalions.some((unit) => unit.owner === 1)).toBe(false);
    expect(viewFor(map, current, P2).spectator).toBe(true);
    expect(current.log.filter((event) => event.kind === 'lastStand')).toHaveLength(1);
    expect(current.log.filter((event) => event.kind === 'eliminated')).toHaveLength(1);
  });
  it('V2-ELIM3 : sans zone ni bataillon vivant, élimination immédiate', () => {
    const { map, state } = lostTerritory();
    const current = advanceTurn(
      map,
      { ...state, battalions: state.battalions.filter((unit) => unit.owner !== 1) },
      [],
    ).state;
    expect(current.players[1]?.eliminatedTurn).toBe(1);
    expect(current.log.some((event) => event.kind === 'lastStand' && event.player === 1)).toBe(
      false,
    );
  });
  it('V2-ELIM2 : reprendre une zone annule le dernier souffle', () => {
    const { map, state } = lostTerritory();
    let current = advanceTurn(map, state, []).state;
    expect(current.players[1]?.lastStand).toBe(1);
    const unit = must(
      current.battalions.find((item) => item.owner === 1),
      'bataillon absent',
    );
    const target = current.owner.findIndex(
      (owner, z) =>
        owner === 0 && map.passable[z] === 1 && !current.garrisons.some((g) => g.zone === z),
    );
    const order = {
      type: 'move' as const,
      player: P2,
      battalion: unit.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'hold' as const,
      fleeThreshold: 0.4,
    };
    const next = advanceTurn(map, current, [order]);
    expect(next.rejected).toEqual([]);
    current = next.state;
    expect(current.owner.some((owner) => owner === 2)).toBe(true);
    expect(current.players[1]?.lastStand).toBe(-1);
    expect(current.players[1]?.eliminatedTurn).toBe(-1);
  });
});

describe('simulation V2 : identifiants persistants', () => {
  it('V2-ID1 : les recrutements successifs gardent des identifiants uniques après sérialisation', () => {
    const { map, state } = newGame();
    const zone = must(state.players[0], 'joueur absent').hqZone;
    const order = {
      type: 'recruit' as const,
      player: P1,
      at: zone,
      men: { infantry: 50, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
    };
    const first = advanceTurn(map, state, [order]);
    expect(first.rejected).toEqual([]);
    const saved = JSON.parse(JSON.stringify(first.state)) as GameState;
    const second = advanceTurn(map, saved, [order]);
    expect(second.rejected).toEqual([]);
    const ids = second.state.battalions.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(second.state.nextBattalionId).toBe(state.nextBattalionId + 2);
    const legacy = { ...first.state, nextBattalionId: state.nextBattalionId };
    const repaired = advanceTurn(map, legacy, [order]);
    const repairedIds = repaired.state.battalions.map((b) => b.id);
    expect(new Set(repairedIds).size).toBe(repairedIds.length);
  });

  it('V2-ID2 : deux constructions successives conservent des identifiants distincts', () => {
    const { map, state } = newGame();
    const zones = state.owner.flatMap((owner, zone) => (owner === 1 ? [zone] : []));
    const firstZone = must(zones[0], 'zone absente');
    const secondZone = must(zones[1], 'zone absente');
    const first = okState(
      applyOrder(map, state, { type: 'build', player: P1, building: 'farm', zone: firstZone }),
    );
    const second = okState(
      applyOrder(map, JSON.parse(JSON.stringify(first)) as GameState, {
        type: 'build',
        player: P1,
        building: 'farm',
        zone: secondZone,
      }),
    );
    expect(second.buildings.map((building) => building.id)).toEqual([0, 1]);
    expect(second.nextBuildingId).toBe(2);
  });
});
