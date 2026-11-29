import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { parseClientMessage } from '../net/validate.ts';
import { viewFor } from '../net/view.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { freshCombatFields } from './battalionOrders.ts';
import { emptyComposition, upkeep } from './battalions.ts';
import { fortifiedPostMultiplier, liveMap, wallMultiplier } from './buildings.ts';
import { createGame } from './createGame.ts';
import { applyOrder } from './orders.ts';
import { findPath, pathTurns } from './pathfinding.ts';
import { hashState, runGame } from './replay.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type {
  BattalionState,
  BuildingState,
  Composition,
  GameState,
  Order,
  StructureState,
} from './state.ts';
import { reserveCap } from './territory.ts';
import { fabricatedMap } from './testing/fabricatedMap.ts';
import { advanceTurn } from './turn.ts';
import { toWorld } from './world.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const B = gameConfig.buildings;

const comp = (partial: Partial<Composition>): Composition => ({
  ...emptyComposition(),
  ...partial,
});

/**
 * Carte de 60 × 21 : une rivière d'une cellule de large en x = 16 (pont réel en y = 4), une route
 * sur la ligne y = 10 à gauche de la rivière ; Vaour au centre. QG de p1 en (8, 10), de p2 en
 * (50, 10).
 */
const W = 60;
const H = 21;
const RIVER_X = 16;
const rows = Array.from({ length: H }, (_, y) =>
  Array.from({ length: W }, (_, x) => {
    if (x === RIVER_X) return y === 4 ? 'b' : '~';
    if (y === 4 && (x === RIVER_X - 1 || x === RIVER_X + 1)) return '=';
    if (y === 10 && x < RIVER_X) return '=';
    return '.';
  }).join(''),
);
const map = fabricatedMap(rows, [{ name: 'Vaour', type: 'vaour', cell: { x: 30, y: 10 } }]);
const at = (x: number, y: number) => cellIndex(map, { x, y });

/** Partie telle que créée : territoire de départ de 60 cellules autour de chaque QG. */
function start0(): GameState {
  const result = createGame(
    map,
    [
      { id: P1, hq: { x: 8, y: 10 } },
      { id: P2, hq: { x: 50, y: 10 } },
    ],
    5,
  );
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

/** Partie où p1 tient tout à moins de 7 cellules de son QG, à l'ouest de la rivière. */
function start(): GameState {
  const state = start0();
  return {
    ...state,
    owner: state.owner.map((owner, cell) => {
      const x = cell % W;
      const y = Math.floor(cell / W);
      return x < RIVER_X && Math.hypot(x - 8, y - 10) <= 7 ? 1 : owner;
    }),
  };
}

function ok(state: GameState, order: Order, m: SimMap = map): GameState {
  const result = applyOrder(m, state, order);
  if (!result.ok) throw new Error(result.error.message);
  return result.state;
}

const error = (state: GameState, order: Order, m: SimMap = map) => {
  const result = applyOrder(m, state, order);
  return result.ok ? null : result.error.code;
};

const turns = (state: GameState, count: number, orders: Order[] = [], m: SimMap = map) => {
  let current = state;
  for (let k = 0; k < count; k++) current = advanceTurn(m, current, k === 0 ? orders : []).state;
  return current;
};

function withBattalion(
  state: GameState,
  cell: CellCoord,
  men: Partial<Composition>,
  owner = 0,
  extra: Partial<BattalionState> = {},
  m: SimMap = map,
): GameState {
  const battalion: BattalionState = {
    id: state.nextBattalionId,
    owner,
    men: comp(men),
    cell: cellIndex(m, cell),
    path: [],
    progress: 0,
    posture: 'march',
    experience: 0,
    disorganization: 0,
    holdTurns: 0,
    ...freshCombatFields(),
    ...extra,
  };
  return {
    ...state,
    battalions: [...state.battalions, battalion],
    nextBattalionId: state.nextBattalionId + 1,
  };
}

/** Ajoute un bâtiment lourd bâti (niveau donné) à l'état. */
function withBuilding(
  state: GameState,
  type: BuildingState['type'],
  cell: CellCoord,
  owner = 0,
  level = 1,
  m: SimMap = map,
): GameState {
  const building: BuildingState = {
    id: state.nextStructureId,
    type,
    owner,
    cell: cellIndex(m, cell),
    level,
    hp: level * B.heavyDurabilityPerLevel,
    buildTurnsLeft: 0,
    razing: -1,
    ruined: false,
  };
  return {
    ...state,
    buildings: [...state.buildings, building],
    nextStructureId: state.nextStructureId + 1,
  };
}

/** Ajoute une structure légère bâtie. */
function withStructure(
  state: GameState,
  type: StructureState['type'],
  cells: number[],
  owner = 0,
): GameState {
  const structure: StructureState = {
    id: state.nextStructureId,
    type,
    owner,
    cells,
    progress: 1,
    hp: B.durability[type],
    builder: -1,
    razing: -1,
    natural: false,
  };
  return {
    ...state,
    structures: [...state.structures, structure],
    nextStructureId: state.nextStructureId + 1,
  };
}

const money = (state: GameState, p = 0) => state.players[p]?.money ?? 0;
const reserve = (state: GameState, p = 0) => state.players[p]?.reserve ?? 0;
const build = (building: BuildingState['type'], x: number, y: number, player = P1): Order => ({
  type: 'build',
  player,
  building,
  at: { x, y },
});
const setOwner = (state: GameState, cells: number[], owner: number): GameState => ({
  ...state,
  owner: state.owner.map((o, c) => (cells.includes(c) ? owner : o)),
});

describe('bâtiments lourds : coût, espacement, chantier (§ Bâtiments lourds)', () => {
  it('coûte ×1,5 par exemplaire en plus, à 6 cellules au moins d’un autre bâtiment', () => {
    let state: GameState = {
      ...start(),
      players: start().players.map((p) => ({ ...p, money: 1000 })),
    };
    state = ok(state, build('farm', 6, 8));
    expect(money(state)).toBeCloseTo(1000 - 70, 9);
    expect(error(state, build('farm', 9, 8))).toBe('tooCloseToBuilding');
    expect(error(state, build('market', 6, 12))).toBe('tooCloseToBuilding');
    state = ok(state, build('farm', 12, 8));
    expect(money(state)).toBeCloseTo(1000 - 70 - 105, 9);
    state = ok(state, build('farm', 9, 14));
    expect(money(state)).toBeCloseTo(1000 - 70 - 105 - 157.5, 9);
  });

  it('se bâtit seulement sur son territoire relié, ni sur un lieu ni sur l’eau', () => {
    const state = start();
    expect(error(state, build('farm', 30, 18))).toBe('invalidBuildSite');
    expect(error(state, build('farm', 8, 10))).toBe('invalidBuildSite');
    expect(error({ ...state, players: [] }, build('farm', 6, 8))).toBe('unknownPlayer');
  });

  it('le chantier dure ses tours (ferme : 2) puis le bâtiment est au niveau 1', () => {
    let state = advanceTurn(map, start(), [build('farm', 6, 8)]).state;
    expect(state.buildings[0]).toMatchObject({ level: 0, buildTurnsLeft: 1 });
    const result = advanceTurn(map, state, []);
    state = result.state;
    expect(state.buildings[0]).toMatchObject({ level: 1, buildTurnsLeft: 0, hp: 200 });
    expect(result.structures).toContainEqual(
      expect.objectContaining({ kind: 'built', structure: 'farm', owner: 0 }),
    );
  });

  it('s’améliore au prix et à la durée de base, jusqu’au niveau 3 (DÉFAUT Q3)', () => {
    let state = withBuilding(start(), 'troopCamp', { x: 6, y: 8 });
    state = ok(state, build('troopCamp', 6, 8));
    expect(money(state)).toBeCloseTo(200 - 150, 9);
    state = turns(state, 3);
    expect(state.buildings[0]?.level).toBe(2);
    const full = withBuilding(start(), 'farm', { x: 6, y: 8 }, 0, 3);
    expect(error(full, build('farm', 6, 8))).toBe('buildLimit');
  });

  it('annuler un chantier rend la moitié de l’Argent (DÉFAUT Q66)', () => {
    let state = ok(start(), build('market', 6, 8));
    state = ok(state, { type: 'cancel', player: P1, at: { x: 6, y: 8 } });
    expect(money(state)).toBeCloseTo(200 - 80 + 40, 9);
    expect(state.buildings).toHaveLength(0);
  });
});

describe('effets des bâtiments lourds', () => {
  it('ferme : +4 troupes par tour et +40 au plafond de réserve', () => {
    const base = { ...start(), players: start().players.map((p) => ({ ...p, reserve: 0 })) };
    const farmed = withBuilding(base, 'farm', { x: 6, y: 8 });
    expect(reserveCap(farmed, P1) - reserveCap(base, P1)).toBe(40);
    const without = reserve(advanceTurn(map, base, []).state);
    const withFarm = reserve(advanceTurn(map, farmed, []).state);
    expect(withFarm - without).toBeCloseTo(4, 9);
  });

  it('marché : +6 Argent, +3 par autre marché relié par une route tenue', () => {
    const base = start();
    const plain = money(advanceTurn(map, base, []).state);
    const one = withBuilding(base, 'market', { x: 4, y: 12 });
    expect(money(advanceTurn(map, one, []).state) - plain).toBeCloseTo(6, 9);
    // Deux marchés au bord de la route y = 10 : chacun +6 et +3.
    const two = withBuilding(withBuilding(base, 'market', { x: 5, y: 9 }), 'market', {
      x: 11,
      y: 9,
    });
    expect(money(advanceTurn(map, two, []).state) - plain).toBeCloseTo(18, 9);
    // Sans route entre eux : pas de bonus.
    const apart = withBuilding(withBuilding(base, 'market', { x: 5, y: 13 }), 'market', {
      x: 11,
      y: 13,
    });
    expect(money(advanceTurn(map, apart, []).state) - plain).toBeCloseTo(12, 9);
  });

  it('dépôt : entretien −30 % pour les bataillons proches, ravitaillés même loin du territoire', () => {
    const depot = withBuilding(start(), 'depot', { x: 14, y: 13 });
    const paid = (s: GameState) => money(s) - money(advanceTurn(map, s, []).state);
    const income = paid(depot);
    const cost = upkeep(comp({ infantry: 50 }));
    // À plus de 8 cellules du dépôt et à plus de 4 du territoire : plein tarif et désorganisé.
    const far = withBattalion(depot, { x: 26, y: 16 }, { infantry: 50 });
    expect(paid(far) - income).toBeCloseTo(cost, 9);
    expect(advanceTurn(map, far, []).state.battalions[0]?.disorganization).toBeCloseTo(0.1, 9);
    // À 6 cellules du dépôt, 5 du territoire : entretien réduit et ravitaillé.
    const near = withBattalion(depot, { x: 20, y: 13 }, { infantry: 50 });
    expect(paid(near) - income).toBeCloseTo(cost * 0.7, 9);
    expect(advanceTurn(map, near, []).state.battalions[0]?.disorganization).toBe(0);
    const noDepot = withBattalion(start(), { x: 20, y: 13 }, { infantry: 50 });
    expect(advanceTurn(map, noDepot, []).state.battalions[0]?.disorganization).toBeCloseTo(0.1, 9);
  });

  it('poste de commandement : une poussée simultanée de plus, deux postes au plus', () => {
    let state = withBuilding(start(), 'commandPost', { x: 6, y: 8 });
    const expand = (x: number, y: number): Order => ({
      type: 'expand',
      player: P1,
      target: { x, y },
      share: 0.1,
    });
    state = ok(state, expand(20, 2));
    state = ok(state, expand(20, 18));
    state = ok(state, expand(2, 20));
    expect(error(state, expand(1, 1))).toBe('tooManyPushes');
    const two = withBuilding(withBuilding(start(), 'commandPost', { x: 6, y: 8 }), 'commandPost', {
      x: 12,
      y: 8,
    });
    expect(
      error(
        { ...two, players: two.players.map((p) => ({ ...p, money: 999 })) },
        build('commandPost', 9, 14),
      ),
    ).toBe('buildLimit');
  });

  it('atelier : déverrouille le génie et l’artillerie', () => {
    const recruit: Order = { type: 'recruit', player: P1, men: comp({ engineers: 20 }) };
    expect(error(start(), recruit)).toBe('typeLocked');
    expect(error(withBuilding(start(), 'workshop', { x: 6, y: 8 }), recruit)).toBeNull();
  });
});

describe('recrutement au camp de troupes (§ Bâtiments lourds, DÉFAUT Q8 et Q51)', () => {
  const recruit = (men: Partial<Composition>, where?: CellCoord): Order => ({
    type: 'recruit',
    player: P1,
    men: comp(men),
    ...(where ? { at: where } : {}),
  });

  it('sans camp : au QG, à plein tarif ; avec un camp : au camp, −20 %', () => {
    const noCamp = ok(start(), recruit({ cavalry: 20 }));
    expect(noCamp.battalions[0]?.cell).toBe(at(8, 10));
    expect(money(noCamp)).toBeCloseTo(200 - 40, 9);
    expect(error(start(), recruit({ cavalry: 20 }, { x: 6, y: 8 }))).toBe('invalidSpawn');

    const camp = withBuilding(start(), 'troopCamp', { x: 6, y: 8 });
    const recruited = ok(camp, recruit({ cavalry: 20 }));
    expect(recruited.battalions[0]?.cell).toBe(at(6, 8));
    expect(money(recruited)).toBeCloseTo(200 - 40 * 0.8, 9);
    // Une fois le camp bâti, plus de recrutement au QG.
    expect(error(camp, recruit({ cavalry: 20 }, { x: 8, y: 10 }))).toBe('invalidSpawn');
    const two = withBuilding(camp, 'troopCamp', { x: 12, y: 8 });
    expect(ok(two, recruit({ infantry: 10 }, { x: 12, y: 8 })).battalions[0]?.cell).toBe(at(12, 8));
  });

  it('un camp en chantier ou en ruine ne compte pas ; un camp de niveau 2 permet 150 hommes', () => {
    const site = ok(start(), build('troopCamp', 6, 8));
    expect(ok(site, recruit({ infantry: 10 })).battalions[0]?.cell).toBe(at(8, 10));
    const rich = (s: GameState) => ({
      ...s,
      players: s.players.map((p) => ({ ...p, money: 999, reserve: 999 })),
    });
    expect(
      error(rich(withBuilding(start(), 'troopCamp', { x: 6, y: 8 })), recruit({ infantry: 150 })),
    ).toBe('tooManyMen');
    expect(
      error(
        rich(withBuilding(start(), 'troopCamp', { x: 6, y: 8 }, 0, 2)),
        recruit({ infantry: 150 }),
      ),
    ).toBeNull();
  });

  it('renforts : +20 hommes par tour à 3 cellules d’un camp, ravitaillé et payé', () => {
    const base = withBattalion(
      withBuilding(start(), 'troopCamp', { x: 6, y: 8 }),
      { x: 7, y: 9 },
      {
        infantry: 50,
      },
    );
    const after = advanceTurn(map, base, []).state;
    expect(after.battalions[0]?.men.infantry).toBe(70);
    // Loin du camp : rien.
    const far = withBattalion(
      withBuilding(start(), 'troopCamp', { x: 6, y: 8 }),
      { x: 12, y: 12 },
      {
        infantry: 50,
      },
    );
    expect(advanceTurn(map, far, []).state.battalions[0]?.men.infantry).toBe(50);
    // Sans Argent : ni paye ni renforts.
    const broke = { ...base, players: base.players.map((p) => ({ ...p, money: 0 })) };
    expect(advanceTurn(map, broke, []).state.battalions[0]?.men.infantry).toBe(50);
    // Plafonné à l'effectif maximal.
    const full = withBattalion(
      withBuilding(start(), 'troopCamp', { x: 6, y: 8 }),
      { x: 7, y: 9 },
      {
        infantry: 95,
      },
    );
    expect(advanceTurn(map, full, []).state.battalions[0]?.men.infantry).toBe(100);
  });
});

describe('structures légères du génie (§ Structures légères)', () => {
  const bridgeOrder = (battalion: number, x = RIVER_X, y = 10): Order => ({
    type: 'buildLight',
    player: P1,
    battalion,
    structure: 'bridge',
    at: { x, y },
  });

  it('pont : 100 génie le bâtissent en 3 tours, 50 en 6 ; la rivière devient franchissable', () => {
    const state = withBattalion(start(), { x: RIVER_X - 1, y: 10 }, { engineers: 100 });
    const from = at(RIVER_X - 1, 10);
    const to = at(RIVER_X + 3, 10);
    const men = comp({ infantry: 10 });
    const before = findPath(map, from, to, men);
    expect(before === null || before.length > 10).toBe(true);
    let current = advanceTurn(map, state, [bridgeOrder(1)]).state;
    expect(money(current)).toBeLessThan(200 - 120 + 30);
    current = turns(current, 1);
    expect(current.structures[0]?.progress).toBeCloseTo(2 / 3, 9);
    current = turns(current, 1);
    expect(current.structures[0]?.progress).toBe(1);
    const live = liveMap(map, current);
    expect(live.terrain[at(RIVER_X, 10)]).toBe('bridge');
    expect(findPath(live, from, to, men)).toHaveLength(4);

    let half = advanceTurn(
      map,
      withBattalion(start(), { x: RIVER_X - 1, y: 10 }, { engineers: 50 }),
      [bridgeOrder(1)],
    ).state;
    half = turns(half, 4);
    expect(half.structures[0]?.progress).toBeLessThan(1);
    half = turns(half, 1);
    expect(half.structures[0]?.progress).toBe(1);
  });

  it('seul le génie bâtit ; jamais sur un territoire ennemi ; le pont demande une rive en face', () => {
    const infantry = withBattalion(start(), { x: RIVER_X - 1, y: 10 }, { infantry: 50 });
    expect(error(infantry, bridgeOrder(1))).toBe('notEngineer');
    const engineers = withBattalion(start(), { x: RIVER_X - 1, y: 10 }, { engineers: 50 });
    expect(error(engineers, bridgeOrder(1, RIVER_X - 1, 9))).toBe('invalidBuildSite');
    const enemyCell = at(RIVER_X - 1, 10);
    expect(error(setOwner(engineers, [enemyCell], 2), bridgeOrder(1))).toBe('invalidBuildSite');
    const post: Order = {
      type: 'buildLight',
      player: P1,
      battalion: 1,
      structure: 'roadblock',
      at: { x: RIVER_X - 1, y: 10 },
    };
    expect(error(engineers, post)).toBeNull();
    expect(error(engineers, { ...post, structure: 'roadblock', at: { x: 1, y: 1 } })).toBe(
      'invalidBuildSite',
    );
  });

  it('un chantier attaqué s’interrompt', () => {
    let state = withBattalion(start(), { x: RIVER_X - 1, y: 10 }, { engineers: 100 });
    state = withBattalion(state, { x: RIVER_X - 2, y: 10 }, { infantry: 60 }, 1);
    const after = advanceTurn(map, state, [bridgeOrder(1)]).state;
    expect(after.structures[0]?.progress).toBe(0);
  });

  it('pont défendu : la largeur de front du pont (30) protège son défenseur', () => {
    const losses = (x: number, bridge: boolean) => {
      let state = start();
      if (bridge) state = withStructure(state, 'bridge', [at(x, 10)]);
      state = withBattalion(state, { x, y: 10 }, { infantry: 100 });
      state = withBattalion(state, { x: x + 1, y: 10 }, { infantry: 100 }, 1);
      const after = advanceTurn(map, state, []).state;
      return 100 - (after.battalions.find((b) => b.owner === 0)?.men.infantry ?? 0);
    };
    const onBridge = losses(RIVER_X, true);
    const onPlain = losses(24, false);
    expect(onBridge).toBeGreaterThan(0);
    // 30 attaquants sur 100 frappent : environ 30 % des pertes en plaine (front de 120).
    expect(onBridge / onPlain).toBeCloseTo(0.3, 1);
  });

  it('pont détruit en 2 tours par 100 génie ; un pont réel détruit redevient rivière', () => {
    const built = withStructure(start(), 'bridge', [at(RIVER_X, 10)], 1);
    let state = withBattalion(built, { x: RIVER_X - 1, y: 10 }, { engineers: 100 });
    const demolish: Order = {
      type: 'demolish',
      player: P1,
      at: { x: RIVER_X, y: 10 },
      battalion: 1,
    };
    state = advanceTurn(map, state, [demolish]).state;
    expect(state.structures[0]?.hp).toBeCloseTo(100, 9);
    const result = advanceTurn(map, state, []);
    expect(result.state.structures).toHaveLength(0);
    expect(result.structures).toContainEqual(
      expect.objectContaining({ kind: 'destroyed', structure: 'bridge', by: 0 }),
    );

    let real = withBattalion(start(), { x: RIVER_X - 1, y: 4 }, { engineers: 100 });
    real = advanceTurn(map, real, [{ ...demolish, at: { x: RIVER_X, y: 4 } }]).state;
    expect(real.structures[0]).toMatchObject({ natural: true, hp: 100 });
    real = advanceTurn(map, real, []).state;
    expect(real.brokenBridges).toEqual([at(RIVER_X, 4)]);
    expect(liveMap(map, real).terrain[at(RIVER_X, 4)]).toBe('river');
    expect(
      findPath(liveMap(map, real), at(RIVER_X - 1, 4), at(RIVER_X + 1, 4), comp({ infantry: 5 })),
    ).toBeNull();
  });

  it('un éclaireur prend un pont sans garde ; un pont gardé tient', () => {
    const bridge = withStructure(start(), 'bridge', [at(RIVER_X, 10)], 0);
    const scout = withBattalion(bridge, { x: RIVER_X, y: 10 }, { scouts: 5 }, 1);
    expect(advanceTurn(map, scout, []).state.structures[0]?.owner).toBe(1);
    const guarded = withBattalion(scout, { x: RIVER_X - 1, y: 11 }, { infantry: 20 }, 0);
    expect(advanceTurn(map, guarded, []).state.structures[0]?.owner).toBe(0);
  });

  it('poste fortifié ×1,5 dans un rayon de 3 ; mur ×1,4 au siège ; barrage −60 % sur la route', () => {
    const post = withStructure(start(), 'fortifiedPost', [at(10, 14)]);
    const world = toWorld(map, post);
    expect(fortifiedPostMultiplier(world, 0, at(12, 16))).toBe(1.5);
    expect(fortifiedPostMultiplier(world, 0, at(14, 14))).toBe(1);
    expect(fortifiedPostMultiplier(world, 1, at(10, 14))).toBe(1);
    const wall = toWorld(map, withStructure(start(), 'woodenWall', [at(8, 10)]));
    expect(wallMultiplier(wall, at(8, 10), 0)).toBe(1.4);
    expect(wallMultiplier(wall, at(8, 10), 1)).toBe(1);

    const road = withStructure(start(), 'roadblock', [at(4, 10)]);
    const live = liveMap(map, road);
    const men = comp({ infantry: 10 });
    const path = [at(4, 10)];
    expect(pathTurns(live, at(3, 10), path, men)).toBeCloseTo(
      pathTurns(map, at(3, 10), path, men) / 0.4,
      9,
    );
  });

  it('le mur en bois tombe deux fois plus vite sous l’artillerie (DÉFAUT Q67)', () => {
    const wall = withStructure(start(), 'woodenWall', [at(30, 16)], 1);
    const state = withBattalion(wall, { x: 30, y: 15 }, { artillery: 10 }, 0, {
      demolishTarget: at(30, 16),
    });
    const after = advanceTurn(map, state, []).state;
    expect(after.structures[0]?.hp).toBeCloseTo(100 - 10 * 2.5 * 2, 9);
  });
});

describe('destruction et terre brûlée (§ Destruction et terre brûlée)', () => {
  it('le propriétaire rase : un niveau tous les 2 tours, puis une ruine relevée à moitié prix', () => {
    let state = withBuilding(start(), 'market', { x: 6, y: 8 }, 0, 2);
    state = advanceTurn(map, state, [{ type: 'demolish', player: P1, at: { x: 6, y: 8 } }]).state;
    expect(state.buildings[0]?.level).toBe(2);
    state = turns(state, 1);
    expect(state.buildings[0]?.level).toBe(1);
    state = turns(state, 2);
    expect(state.buildings[0]).toMatchObject({ level: 0, ruined: true });
    const rebuilt = ok(state, build('market', 6, 8));
    expect(money(state) - money(rebuilt)).toBeCloseTo(40, 9);
  });

  it('on ne rase que 2 choses à la fois ; la démolition s’interrompt', () => {
    let state = withBuilding(start(), 'market', { x: 6, y: 8 });
    state = withBuilding(state, 'farm', { x: 12, y: 8 });
    state = withBuilding(state, 'depot', { x: 9, y: 14 });
    const raze = (x: number, y: number): Order => ({ type: 'demolish', player: P1, at: { x, y } });
    state = ok(ok(state, raze(6, 8)), raze(12, 8));
    expect(error(state, raze(9, 14))).toBe('tooManyRazes');
    state = ok(state, { type: 'cancel', player: P1, at: { x: 6, y: 8 } });
    expect(error(state, raze(9, 14))).toBeNull();
  });

  it('le QG est indestructible', () => {
    const state = withBattalion(start(), { x: 49, y: 10 }, { engineers: 100 });
    expect(error(state, { type: 'demolish', player: P1, at: { x: 8, y: 10 } })).toBe(
      'nothingToDemolish',
    );
    expect(error(state, { type: 'demolish', player: P1, at: { x: 50, y: 10 }, battalion: 1 })).toBe(
      'nothingToDemolish',
    );
  });

  it('un bâtiment lourd perd un niveau tous les 200 points de dégâts (artillerie)', () => {
    let state = withBuilding(start(), 'farm', { x: 46, y: 10 }, 1, 2);
    state = withBattalion(state, { x: 45, y: 10 }, { artillery: 40 }, 0, {
      demolishTarget: at(46, 10),
    });
    const result = advanceTurn(map, state, []);
    expect(result.state.buildings[0]).toMatchObject({ level: 2, hp: 300 });
    const next = advanceTurn(map, result.state, []);
    expect(next.state.buildings[0]).toMatchObject({ level: 1, hp: 200 });
  });

  it('pris par l’ennemi : il change de mains avec un niveau en moins', () => {
    let state = withBuilding(start(), 'market', { x: 6, y: 8 }, 0, 2);
    state = withBuilding(state, 'farm', { x: 12, y: 8 }, 0, 1);
    state = setOwner(state, [at(6, 8), at(12, 8)], 2);
    const result = advanceTurn(map, state, []);
    expect(result.state.buildings[0]).toMatchObject({ owner: 1, level: 1, ruined: false });
    expect(result.state.buildings[1]).toMatchObject({ owner: 1, level: 0, ruined: true });
    expect(result.structures.filter((e) => e.kind === 'captured')).toHaveLength(2);
  });
});

describe('territoire coupé et ravitaillement (§ Territoire coupé)', () => {
  /** Poche de p1 loin de tout lieu, sur la route y = 10 (x 1 à 3) de la carte. */
  const pocketCells = [at(20, 16), at(21, 16), at(20, 17), at(21, 17)];

  it('une poche coupée tombe en 5 tours', () => {
    let state = setOwner(start0(), pocketCells, 1);
    for (let turn = 1; turn <= 4; turn++) {
      state = advanceTurn(map, state, []).state;
      expect(state.owner[at(20, 16)]).toBe(1);
      expect(state.cutTurns[at(20, 16)]).toBe(turn);
    }
    state = advanceTurn(map, state, []).state;
    expect(pocketCells.every((cell) => state.owner[cell] === 0)).toBe(true);
  });

  it('une route tenue par un bataillon relie la poche', () => {
    // Route y = 10 de x = 0 à 15 ; le territoire de p1 la tient jusqu'à x ≈ 12.
    const road = [at(14, 10), at(15, 10)];
    const pocket = [at(15, 9), at(15, 11)];
    let state = setOwner(start0(), pocket, 1);
    // Sans troupes sur la route : coupée (si la route n'est pas déjà à p1).
    const cut = advanceTurn(map, setOwner(state, road, 0), []).state;
    expect(cut.cutTurns[at(15, 9)]).toBeGreaterThan(0);
    state = withBattalion(setOwner(state, road, 0), { x: 14, y: 10 }, { infantry: 10 });
    state = withBattalion(state, { x: 15, y: 10 }, { infantry: 10 });
    const linked = advanceTurn(map, state, []).state;
    expect(linked.cutTurns[at(15, 9)]).toBe(0);
  });
});

describe('vue, protocole et reproductibilité', () => {
  it('la vue montre ses bâtiments, pas ceux de l’adversaire hors de vue', () => {
    const state = withBuilding(
      withBuilding(start(), 'farm', { x: 6, y: 8 }),
      'market',
      {
        x: 52,
        y: 12,
      },
      1,
    );
    const view = viewFor(map, state, P1);
    expect(view.buildings.map((b) => b.type)).toEqual(['farm']);
    expect(view.own?.limits).toMatchObject({ maxStrength: 100, maxPushes: 2 });
    expect(viewFor(map, state, P2).buildings.map((b) => b.type)).toEqual(['market']);
  });

  it('valide la forme des nouveaux ordres', () => {
    expect(parseClientMessage({ type: 'build', building: 'farm', at: { x: 1, y: 2 } })).toEqual({
      type: 'build',
      building: 'farm',
      at: { x: 1, y: 2 },
    });
    expect(
      parseClientMessage({ type: 'build', building: 'castle', at: { x: 1, y: 2 } }),
    ).toBeNull();
    expect(
      parseClientMessage({
        type: 'buildLight',
        battalion: 3,
        structure: 'bridge',
        at: { x: 1, y: 2 },
        extra: 1,
      }),
    ).toEqual({ type: 'buildLight', battalion: 3, structure: 'bridge', at: { x: 1, y: 2 } });
    expect(parseClientMessage({ type: 'demolish', at: { x: 1, y: 2 }, battalion: 0 })).toBeNull();
    expect(parseClientMessage({ type: 'cancel', at: { x: 1, y: 2 } })).toEqual({
      type: 'cancel',
      at: { x: 1, y: 2 },
    });
    expect(
      parseClientMessage({ type: 'recruit', men: { infantry: 5 }, at: { x: 3, y: 4 } }),
    ).toMatchObject({ at: { x: 3, y: 4 } });
  });

  it('une partie avec chantiers, recrutement au camp et démolition se rejoue à l’identique', () => {
    const script = (state: GameState): Order[] => {
      switch (state.turn) {
        case 0:
          return [build('troopCamp', 10, 13)];
        case 6:
          return [build('farm', 6, 8)];
        case 9:
          return [{ type: 'demolish', player: P1, at: { x: 6, y: 8 } }];
        case 14:
          return [{ type: 'recruit', player: P1, men: comp({ infantry: 30 }) }];
        default:
          return [];
      }
    };
    const setup = {
      players: [
        { id: P1, hq: { x: 8, y: 10 } },
        { id: P2, hq: { x: 50, y: 10 } },
      ],
      seed: 9,
    };
    const a = runGame(map, setup, script);
    const b = runGame(map, setup, script);
    expect(a.turnHashes).toEqual(b.turnHashes);
    expect(hashState(a.finalState)).toBe(hashState(b.finalState));
    expect(a.rejected).toEqual([]);
    expect(a.finalState.buildings.find((x) => x.type === 'troopCamp')?.level).toBe(1);
    expect(a.finalState.buildings.find((x) => x.type === 'farm')).toMatchObject({ ruined: true });
    expect(a.finalState.battalions[0]?.cell).toBe(at(10, 13));
  });
});
