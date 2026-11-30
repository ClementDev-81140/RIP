import {
  emptyComposition,
  gameConfig,
  type BuildingView,
  type GameView,
  type OwnBattalionView,
  type OwnView,
  type PlayerId,
  type SimMap,
  type StructureView,
  type TerrainType,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import {
  bridgeTargets,
  buildableCells,
  buildingSprites,
  heavyActions,
  heavyOptions,
  heavyStatus,
  lightOptions,
  lightStatus,
  ownWorkAt,
  recruitCamps,
  riverHorizontalAt,
  spanHorizontal,
  structureLines,
} from './buildingView.ts';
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

describe('menu des bâtiments lourds', () => {
  it('donne le coût du prochain exemplaire (×1,5 par exemplaire) et la durée', () => {
    const options = heavyOptions(view({ buildings: [building()] }));
    const farm = options.find((o) => o.type === 'farm');
    expect(farm?.cost).toBe(B.heavy.farm.cost * 1.5);
    expect(farm?.turns).toBe(B.heavy.farm.buildTurns);
    expect(options.find((o) => o.type === 'market')?.cost).toBe(B.heavy.market.cost);
  });

  it('refuse ce qu’on ne peut pas payer, et un troisième poste de commandement', () => {
    const posts = [
      building({ id: 1, type: 'commandPost' }),
      building({ id: 2, type: 'commandPost', cell: at(3, 0) }),
    ];
    const options = heavyOptions(view({ buildings: posts }));
    expect(options.find((o) => o.type === 'workshop')?.problem).toMatch(/Argent/);
    expect(options.find((o) => o.type === 'commandPost')?.problem).toMatch(/2 postes/);
    expect(options.find((o) => o.type === 'farm')?.problem).toBeNull();
  });
});

describe('menu du génie', () => {
  it('allonge la durée quand le génie compte moins de 100 hommes', () => {
    const options = lightOptions(view(), battalion());
    const wall = options.find((o) => o.type === 'woodenWall');
    expect(wall?.turns).toBe(Math.ceil((B.light.woodenWall.buildTurns * 100) / 50));
    expect(wall?.problem).toBeNull();
  });

  it('refuse sans génie, en déroute ou sans Argent', () => {
    const noEngineers = battalion({ men: { ...emptyComposition(), infantry: 50 } });
    expect(lightOptions(view(), noEngineers).every((o) => o.problem !== null)).toBe(true);
    expect(lightOptions(view(), battalion({ routed: true }))[0]?.problem).toMatch(/déroute/);
    const poor = view({ own: { ...OWN, money: 50 } });
    expect(lightOptions(poor, battalion()).find((o) => o.type === 'bridge')?.problem).toMatch(
      /Argent/,
    );
  });
});

describe('cellules où bâtir', () => {
  it('son territoire seulement, hors eau, lieux, QG et structures, loin des bâtiments', () => {
    const map = testMap();
    const v = view({
      buildings: [building({ cell: at(3, 5) })],
      structures: [structure({ cells: [at(8, 8)] })],
    });
    const cells = buildableCells(v, owners(), map);
    expect(cells[at(12, 5)]).toBe(0); // territoire ennemi
    expect(cells[at(10, 5)]).toBe(0); // rivière
    expect(cells[at(2, 2)]).toBe(0); // QG
    expect(cells[at(8, 8)]).toBe(0); // structure
    expect(cells[at(5, 5)]).toBe(0); // à moins de 6 cellules de la ferme
    expect(cells[at(9, 5)]).toBe(1); // à 6 cellules pile
    expect(cells[at(9, 0)]).toBe(1);
  });

  it('rien pour un spectateur ou sans propriétaires', () => {
    expect(buildableCells(view({ own: null }), owners(), testMap()).every((c) => c === 0)).toBe(
      true,
    );
    expect(buildableCells(view(), null, testMap()).every((c) => c === 0)).toBe(true);
  });
});

describe('ponts', () => {
  it('propose la rivière voisine quand la rive d’en face est accessible', () => {
    const map = testMap();
    expect(bridgeTargets(map, view(), battalion())).toEqual([at(10, 6)]);
    expect(bridgeTargets(map, view(), battalion({ cell: at(5, 6) }))).toEqual([]);
  });

  it('pas sur une travée déjà occupée par une structure', () => {
    const v = view({ structures: [structure({ type: 'bridge', cells: [at(10, 6)] })] });
    expect(bridgeTargets(testMap(), v, battalion())).toEqual([]);
  });

  it('sens de la rivière et de la travée', () => {
    const map = testMap();
    expect(riverHorizontalAt(map, at(10, 2))).toBe(false);
    expect(spanHorizontal(map, [at(10, 6)])).toBe(true);
    expect(spanHorizontal(map, [at(4, 3), at(4, 4)])).toBe(false);
  });
});

describe('données de dessin', () => {
  it('jauge de chantier, couleur du joueur, ordres en attente', () => {
    const site = building({ level: 0, hp: 0, buildTurnsLeft: 1, buildTurns: 2 });
    const { heavy, light, pendingHeavy, pendingLight } = buildingSprites(
      view({ buildings: [site], structures: [structure({ progress: 0.5, owner: 1 })] }),
      [3, 5],
      testMap(),
      [
        { type: 'build', building: 'market', at: { x: 7, y: 7 } },
        { type: 'build', building: 'farm', at: { x: 3, y: 5 } },
        { type: 'buildLight', battalion: 4, structure: 'roadblock', at: { x: 6, y: 2 } },
      ],
    );
    expect(heavy[0]).toMatchObject({ player: 3, progress: 0.5, level: 0 });
    expect(light[0]).toMatchObject({ player: 5, progress: 0.5 });
    expect(pendingHeavy).toEqual([at(7, 7)]); // la ferme existe déjà : amélioration
    expect(pendingLight).toEqual([at(6, 2)]);
  });

  it('pont réel endommagé : neutre, solidité entamée', () => {
    const { light } = buildingSprites(
      view({ structures: [structure({ type: 'bridge', owner: -1, hp: 50, maxHp: 200 })] }),
      [3],
      testMap(),
    );
    expect(light[0]).toMatchObject({ player: 0, integrity: 0.25 });
  });
});

describe('fiche d’un bâtiment', () => {
  it('trouve ses bâtiments et structures, pas ceux des autres', () => {
    const v = view({
      buildings: [building(), building({ id: 2, owner: 1, cell: at(15, 5) })],
      structures: [structure()],
    });
    expect(ownWorkAt(v, at(3, 5))?.kind).toBe('heavy');
    expect(ownWorkAt(v, at(5, 5))?.kind).toBe('light');
    expect(ownWorkAt(v, at(15, 5))).toBeNull();
  });

  it('améliorer, raser ; annuler un chantier rend la moitié', () => {
    const idle = heavyActions(view(), building());
    expect(idle.upgrade).toEqual({ cost: B.heavy.farm.cost, turns: B.heavy.farm.buildTurns });
    expect(idle.raze).toBe(true);
    expect(idle.cancel).toBeNull();
    const site = heavyActions(
      view(),
      building({ level: 0, hp: 0, buildTurnsLeft: 2, buildTurns: 2 }),
    );
    expect(site.cancel).toBe('site');
    expect(site.refund).toBe(B.heavy.farm.cost * B.cancelRefundShare);
    expect(site.upgrade).toBeNull();
  });

  it('niveau maximal, ruine, démolitions pleines', () => {
    expect(heavyActions(view(), building({ level: 3, hp: 600 })).upgrade).toBeNull();
    const ruin = heavyActions(view(), building({ level: 0, hp: 0, ruined: true }));
    expect(ruin.rebuild?.cost).toBe(B.heavy.farm.cost * B.ruinRebuildCostFactor);
    const full = view({ own: { ...OWN, limits: { ...OWN.limits, razes: 2 } } });
    expect(heavyActions(full, building()).raze).toBe(false);
  });

  it('textes d’état', () => {
    expect(heavyStatus(building({ level: 0, buildTurnsLeft: 2, buildTurns: 2 }))).toMatch(
      /niveau 1 : encore 2 tours/,
    );
    expect(heavyStatus(building({ level: 0, ruined: true }))).toBe('En ruine');
    expect(heavyStatus(building({ razing: 0 }))).toMatch(/un niveau perdu dans 2 tours/);
    expect(heavyStatus(building({ level: 2, hp: 300 }))).toMatch(/Niveau 2 · solidité 300/);
    expect(lightStatus(structure({ progress: 0.4 }))).toMatch(/40/);
    expect(lightStatus(structure({ hp: 60 }))).toBe('Solidité 60 / 100');
  });
});

describe('camps et journal', () => {
  it('ses camps actifs sur son territoire', () => {
    const camps = [
      building({ id: 1, type: 'troopCamp', cell: at(3, 5) }),
      building({ id: 2, type: 'troopCamp', cell: at(3, 8), level: 0, buildTurnsLeft: 1 }),
      building({ id: 3, type: 'troopCamp', cell: at(15, 5) }),
    ];
    expect(recruitCamps(view({ buildings: camps }), owners())).toEqual([at(3, 5)]);
  });

  it('une ligne par évènement, mauvaise nouvelle en rouge', () => {
    const names = { player: (i: number) => ['Ana', 'Bruno'][i] ?? '?', place: () => '' };
    const lines = structureLines(
      view({
        structureEvents: [
          { kind: 'built', structure: 'farm', owner: 0, cell: 1, by: -1 },
          { kind: 'destroyed', structure: 'bridge', owner: 0, cell: 2, by: 1 },
          { kind: 'captured', structure: 'market', owner: 1, cell: 3, by: 0 },
          { kind: 'destroyed', structure: 'woodenWall', owner: 1, cell: 4, by: 1 },
        ],
      }),
      names,
    );
    expect(lines.map((l) => l.text)).toEqual([
      'Chantier terminé : Ferme',
      'Pont (Ana) détruit par Bruno',
      'Ana prend Marché (Bruno)',
      'Mur en bois rasé par Bruno',
    ]);
    expect(lines.map((l) => l.bad)).toEqual([false, true, false, false]);
  });
});
