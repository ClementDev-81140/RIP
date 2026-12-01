/**
 * Placement sur la carte (retour de bêta « l'outil BÂTIR ne fonctionne pas ») : état du mode
 * (menu replié, Maj + clic, Échap qui rouvre le menu) et avertissement calculé par les règles du
 * serveur sur la vue plus les ordres en attente.
 */
import {
  buildQuote,
  emptyComposition,
  gameConfig,
  type BuildingView,
  type GameView,
  type OwnBattalionView,
  type OwnView,
  type PendingOrderView,
  type PlayerId,
  type SimMap,
  type StructureView,
  type TerrainType,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import {
  heavyCheck,
  lightCheck,
  NO_PLACEMENT,
  placementCells,
  placementReducer,
  REASONS,
  siteContext,
  type PlacementAction,
  type PlacementState,
} from './placement.ts';
import { noDiplomacy, playerDefaults } from './testing/viewDefaults.ts';

const B = gameConfig.buildings;

/**
 * Carte 20 × 10 : plaine, rivière verticale en x = 10 (une travée d'une cellule), pont réel en
 * (10, 2), route sur la ligne y = 2.
 */
const W = 20;
const H = 10;
function testMap(): SimMap {
  const terrain: TerrainType[] = [];
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      terrain.push(x === 10 ? (y === 2 ? 'bridge' : 'river') : y === 2 ? 'road' : 'plain');
    }
  }
  const size = W * H;
  return {
    id: 'test',
    width: W,
    height: H,
    size,
    terrain,
    neutralCost: terrain.map((t) => (t === 'river' ? null : 1)),
    isRoad: Uint8Array.from(terrain.map((t) => (t === 'road' || t === 'bridge' ? 1 : 0))),
    places: [],
    isLocality: new Uint8Array(size),
    controllableCells: size - H,
    visionFactor: new Array<number>(size).fill(1),
  };
}
const at = (x: number, y: number) => y * W + x;

const building = (overrides: Partial<BuildingView> = {}): BuildingView => ({
  id: 1,
  type: 'farm',
  owner: 0,
  cell: at(3, 5),
  level: 1,
  hp: 200,
  buildTurnsLeft: 0,
  buildTurns: 0,
  razing: -1,
  ruined: false,
  ...overrides,
});

const structure = (overrides: Partial<StructureView> = {}): StructureView => ({
  id: 1,
  type: 'woodenWall',
  owner: 0,
  cells: [at(5, 5)],
  progress: 1,
  hp: 100,
  maxHp: 100,
  builder: -1,
  razing: -1,
  ...overrides,
});

const battalion = (overrides: Partial<OwnBattalionView> = {}): OwnBattalionView => ({
  id: 4,
  men: { ...emptyComposition(), engineers: 50 },
  cell: at(9, 6),
  path: [],
  posture: 'march',
  experience: 0,
  disorganization: 0,
  track: [at(9, 6)],
  arrivalPosture: null,
  withdraw: { kind: 'losses', remainingShare: 0.4 },
  retreatTo: -1,
  routed: false,
  contactTurns: 0,
  holdingTurns: 0,
  combatStartMen: 0,
  demolishTarget: -1,
  estimate: null,
  ...overrides,
});

const OWN: OwnView = {
  index: 0,
  reserve: 100,
  reserveCap: 300,
  money: 150,
  engaged: 0,
  upkeep: 0,
  limits: {
    maxStrength: 100,
    maxPushes: 2,
    lockedTypes: ['engineers', 'artillery'],
    razes: 0,
    maxRazes: 2,
  },
};

const view = (overrides: Partial<GameView> = {}): GameView => ({
  mapId: 'test',
  turn: 5,
  turnsPerGame: 36,
  over: false,
  own: OWN,
  players: [
    { id: 'a' as PlayerId, hqCell: at(2, 2), territoryShare: 0.1, pushes: [], ...playerDefaults },
    { id: 'b' as PlayerId, hqCell: at(17, 7), territoryShare: 0.1, pushes: [], ...playerDefaults },
  ],
  ownerRuns: [],
  places: [{ cell: at(2, 2), type: 'hq', garrison: 200 }],
  ranking: null,
  ...noDiplomacy,
  buildings: [],
  structures: [],
  brokenBridges: [],
  structureEvents: [],
  battalions: [],
  seen: [],
  combats: [],
  ...overrides,
});

/** Joueur 1 (indice 0) tient x < 10, joueur 2 x > 10. */
const owners = (): Uint8Array => {
  const out = new Uint8Array(W * H);
  for (let i = 0; i < out.length; i++) {
    const x = i % W;
    out[i] = x < 10 ? 1 : x > 10 ? 2 : 0;
  }
  return out;
};

const run = (actions: readonly PlacementAction[], from: PlacementState = NO_PLACEMENT) =>
  actions.reduce(placementReducer, from);
const farm = { kind: 'heavy', building: 'farm' } as const;
const market = { kind: 'heavy', building: 'market' } as const;

describe('mode placement : état', () => {
  it('choisir un bâtiment replie le menu et attend une cellule', () => {
    const state = run([{ type: 'toggleMenu' }, { type: 'choose', target: farm }]);
    expect(state).toEqual({ menu: 'collapsed', target: farm });
  });

  it('un clic pose et sort du mode ; Maj + clic garde le type pour en poser un autre', () => {
    const placing = run([{ type: 'toggleMenu' }, { type: 'choose', target: farm }]);
    expect(placementReducer(placing, { type: 'placed', keep: true })).toBe(placing);
    expect(placementReducer(placing, { type: 'placed', keep: false })).toEqual({
      menu: 'collapsed',
      target: null,
    });
  });

  it('Échap ou clic droit annule et rouvre le menu déplié', () => {
    const state = run([
      { type: 'toggleMenu' },
      { type: 'choose', target: farm },
      { type: 'cancel' },
    ]);
    expect(state).toEqual({ menu: 'open', target: null });
  });

  it('fermer le menu ne perd pas le type choisi en silence : le mode continue', () => {
    const state = run([
      { type: 'toggleMenu' },
      { type: 'choose', target: farm },
      { type: 'closeMenu' },
    ]);
    expect(state).toEqual({ menu: 'closed', target: farm });
    // Le rouvrir garde le choix.
    expect(placementReducer(state, { type: 'toggleMenu' })).toEqual({ menu: 'open', target: farm });
  });

  it('changer de type, recliquer le même pour le désélectionner, replier à la main', () => {
    const placing = run([{ type: 'toggleMenu' }, { type: 'choose', target: farm }]);
    expect(placementReducer(placing, { type: 'choose', target: market }).target).toEqual(market);
    expect(placementReducer(placing, { type: 'choose', target: farm })).toEqual({
      menu: 'open',
      target: null,
    });
    expect(placementReducer(placing, { type: 'collapseMenu', collapsed: false }).menu).toBe('open');
    expect(run([{ type: 'collapseMenu', collapsed: true }]).menu).toBe('closed');
  });

  it('structure du génie : même geste, sans toucher au menu BÂTIR', () => {
    const wall = { kind: 'light', structure: 'woodenWall', battalion: 4 } as const;
    const state = run([{ type: 'choose', target: wall }]);
    expect(state).toEqual({ menu: 'closed', target: wall });
    expect(placementReducer(state, { type: 'cancel' })).toEqual(NO_PLACEMENT);
    expect(placementReducer(state, { type: 'reset' })).toBe(NO_PLACEMENT);
  });
});

describe('mode placement : avertissement', () => {
  const map = testMap();

  it('raisons : hors territoire, trop près, sur un lieu ou l’eau, pas assez d’Argent', () => {
    const ctx = siteContext(view({ buildings: [building({ cell: at(3, 5) })] }), owners(), map, []);
    if (!ctx) throw new Error('contexte');
    expect(heavyCheck(ctx, 'farm', at(14, 5))).toMatchObject({
      ok: false,
      reason: REASONS.outside,
    });
    expect(heavyCheck(ctx, 'farm', at(5, 5))).toMatchObject({
      ok: false,
      reason: REASONS.tooClose,
    });
    expect(heavyCheck(ctx, 'farm', at(2, 2))).toMatchObject({ ok: false });
    expect(heavyCheck(ctx, 'farm', at(9, 5))).toMatchObject({ ok: true, cells: [at(9, 5)] });
    const poor = siteContext(
      view({ own: { ...OWN, money: 10 }, buildings: [] }),
      owners(),
      map,
      [],
    );
    if (!poor) throw new Error('contexte');
    const check = heavyCheck(poor, 'farm', at(9, 5));
    expect(check.ok).toBe(false);
    expect(check.ok ? '' : check.reason).toMatch(/^Pas assez d’Argent/);
  });

  it('cause du bug : un chantier déjà commandé ce tour compte (espacement, prix, Argent)', () => {
    const pending: PendingOrderView[] = [{ type: 'build', building: 'farm', at: { x: 6, y: 5 } }];
    const before = siteContext(view(), owners(), map, []);
    const after = siteContext(view(), owners(), map, pending);
    if (!before || !after) throw new Error('contexte');
    // Sans les ordres en attente, la cellule voisine semblait libre ; le serveur la refuse.
    expect(heavyCheck(before, 'farm', at(7, 5)).ok).toBe(true);
    expect(heavyCheck(after, 'farm', at(7, 5))).toMatchObject({
      ok: false,
      reason: REASONS.tooClose,
    });
    // L'Argent du chantier est déjà engagé, et la deuxième ferme coûte 1,5 fois plus : avec
    // 150 A, la première passe (70 A), la deuxième (105 A) non.
    const first = B.heavy.farm.cost;
    const second = first * B.sameTypeCostMultiplier;
    expect(after.money).toBeCloseTo(OWN.money - first);
    expect(heavyCheck(after, 'farm', at(0, 9))).toMatchObject({
      ok: false,
      reason: `Pas assez d’Argent (${String(Math.ceil(second))} A)`,
    });
    const rich = siteContext(view({ own: { ...OWN, money: 1000 } }), owners(), map, pending);
    const next = rich ? heavyCheck(rich, 'farm', at(0, 9)) : null;
    expect(next?.ok ? next.cost : -1).toBeCloseTo(second);
  });

  it('surbrillance = cellules que la silhouette dit vertes (une seule règle)', () => {
    const pending: PendingOrderView[] = [{ type: 'build', building: 'farm', at: { x: 6, y: 5 } }];
    const v = view({ structures: [structure({ cells: [at(1, 8)] })] });
    const ctx = siteContext(v, owners(), map, pending);
    if (!ctx) throw new Error('contexte');
    const cells = placementCells(ctx, { kind: 'heavy', building: 'market' }, []);
    let lit = 0;
    for (let cell = 0; cell < map.size; cell++) {
      expect(cells[cell] === 1).toBe(heavyCheck(ctx, 'market', cell).ok);
      lit += cells[cell] ?? 0;
    }
    expect(lit).toBeGreaterThan(0);
    expect(cells[at(1, 8)]).toBe(0); // structure
    expect(cells[at(12, 5)]).toBe(0); // territoire ennemi
  });

  it('même jugement que le serveur pour chaque cellule sans ordre en attente', () => {
    const v = view({ buildings: [building({ cell: at(3, 5) })] });
    const raw = owners();
    const ctx = siteContext(v, raw, map, []);
    if (!ctx) throw new Error('contexte');
    for (let cell = 0; cell < map.size; cell++) {
      const quote = buildQuote(map, ctx.site, 'farm', cell, 0);
      const serverOk = !('code' in quote) && quote.cost <= OWN.money;
      expect(heavyCheck(ctx, 'farm', cell).ok).toBe(serverOk);
    }
  });

  it('génie : sur sa propre cellule (barrage sur une route), pont sur la rive voisine', () => {
    const onRoad = battalion({ cell: at(8, 2) });
    const offRoad = battalion({ cell: at(8, 6) });
    const ctx = siteContext(view({ battalions: [onRoad] }), owners(), map, []);
    if (!ctx) throw new Error('contexte');
    expect(lightCheck(ctx, 'roadblock', onRoad, at(8, 2)).ok).toBe(true);
    expect(lightCheck(ctx, 'roadblock', offRoad, at(8, 6))).toMatchObject({ ok: false });
    expect(lightCheck(ctx, 'woodenWall', offRoad, at(7, 6))).toMatchObject({
      ok: false,
      reason: 'Le génie construit sur sa propre cellule',
    });
    const bank = battalion({ cell: at(9, 6) });
    const bridge = lightCheck(ctx, 'bridge', bank, at(10, 6));
    expect(bridge).toMatchObject({ ok: true, cells: [at(10, 6)] });
    const cells = placementCells(ctx, { kind: 'light', structure: 'bridge', battalion: 4 }, [bank]);
    expect([...cells.keys()].filter((c) => cells[c])).toEqual([at(10, 6)]);
  });

  it('rien pour un spectateur ou sans propriétaires', () => {
    expect(siteContext(view({ own: null }), owners(), testMap(), [])).toBeNull();
    expect(siteContext(view(), null, testMap(), [])).toBeNull();
  });
});
