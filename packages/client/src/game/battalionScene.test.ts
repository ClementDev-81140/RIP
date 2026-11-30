import { emptyComposition, gameConfig, type GameView } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { campCost, recruitProblem } from '../hud/BattalionPanels.tsx';
import { blockColumns, blockLayout, dashSegments } from '../scene/battalions.ts';
import {
  battalionAt,
  battalionBlocks,
  battalionRoutes,
  lastSeenCell,
  menByType,
  ownViewers,
  playbackTick,
  trackPosition,
  updateGhosts,
} from './battalionScene.ts';
import { noDiplomacy } from './testing/viewDefaults.ts';

const W = 10;
const TICKS = gameConfig.clock.microTicksPerTurn;

/** Trajet de 61 cellules : de la cellule 0 à la cellule 6 en ligne droite (pas de 10 ticks). */
const straight = Array.from({ length: TICKS + 1 }, (_, i) => Math.floor(i / 10));

const men = (infantry: number, cavalry = 0) => ({ ...emptyComposition(), infantry, cavalry });

/** Champs de combat d'un ennemi vu, sans intérêt pour ces tests. */
const unknownPower = { power: { low: 0, high: 0 }, entrenched: false, routed: false };

const view = (overrides: Partial<GameView> = {}): GameView => ({
  mapId: 'test',
  turn: 4,
  turnsPerGame: 36,
  over: false,
  own: {
    index: 0,
    reserve: 50,
    reserveCap: 300,
    money: 20,
    engaged: 40,
    upkeep: 4,
    limits: {
      maxStrength: 100,
      maxPushes: 2,
      lockedTypes: ['engineers', 'artillery'],
      razes: 0,
      maxRazes: 2,
    },
  },
  players: [],
  ownerRuns: [],
  places: [{ cell: 55, type: 'hq', garrison: 10 }],
  ranking: null,
  ...noDiplomacy,
  buildings: [],
  structures: [],
  brokenBridges: [],
  structureEvents: [],
  battalions: [
    {
      id: 3,
      men: men(30, 10),
      cell: 6,
      path: [7, 8],
      posture: 'march',
      experience: 0,
      disorganization: 0,
      track: straight,
      arrivalPosture: null,
      withdraw: { kind: 'losses', remainingShare: 0.4 },
      retreatTo: -1,
      routed: false,
      contactTurns: 0,
      holdingTurns: 0,
      combatStartMen: 0,
      demolishTarget: -1,
      estimate: null,
    },
  ],
  seen: [],
  combats: [],
  ...overrides,
});

describe('lecture du tour', () => {
  it('fait avancer le micro-tick avec le temps, borné au tour', () => {
    expect(playbackTick(1000, 1000, 30_000)).toBe(0);
    expect(playbackTick(16_000, 1000, 30_000)).toBe(30);
    expect(playbackTick(99_000, 1000, 30_000)).toBe(TICKS);
    expect(playbackTick(500, 1000, 30_000)).toBe(0);
    // Tour sans échéance (fin de partie) : position finale tout de suite.
    expect(playbackTick(0, 0, 0)).toBe(TICKS);
  });

  it('interpole la position entre deux micro-ticks', () => {
    expect(trackPosition(straight, 0, W)).toEqual({ x: 0.5, y: 0.5 });
    expect(trackPosition(straight, 5, W)).toEqual({ x: 0.5, y: 0.5 });
    expect(trackPosition(straight, 9.5, W)?.x).toBeCloseTo(1, 6);
    expect(trackPosition(straight, 59.5, W)?.x).toBeCloseTo(5.5 + 0.5, 6);
    expect(trackPosition(straight, TICKS, W)).toEqual({ x: 6.5, y: 0.5 });
    // Bataillon qui vient d'apparaître : une seule cellule.
    expect(trackPosition([12], 30, W)).toEqual({ x: 2.5, y: 1.5 });
  });

  it("ne place pas un ennemi là où il n'était pas vu", () => {
    const track = [...Array<number>(30).fill(-1), ...Array<number>(31).fill(42)];
    expect(trackPosition(track, 10, W)).toBeNull();
    expect(trackPosition(track, 45, W)).toEqual({ x: 2.5, y: 4.5 });
    expect(lastSeenCell(track, 10)).toBeNull();
    expect(lastSeenCell(track, TICKS)).toBe(42);
    const leaving = [...Array<number>(20).fill(42), ...Array<number>(41).fill(-1)];
    expect(lastSeenCell(leaving, TICKS)).toBe(42);
  });
});

describe('blocs de bataillons', () => {
  it('dessine les siens au complet et les ennemis par taille approximative', () => {
    const v = view({
      seen: [
        {
          id: 9,
          owner: 1,
          approxStrength: 20,
          dominantType: 'cavalry',
          track: Array<number>(TICKS + 1).fill(77),
          ...unknownPower,
        },
      ],
    });
    const blocks = battalionBlocks(v, [3, 5], TICKS, W, 3, new Map());
    expect(blocks).toHaveLength(2);
    const own = blocks.find((b) => b.own);
    expect(own).toMatchObject({ id: 3, player: 3, selected: true, ghost: false });
    expect(own?.groups).toEqual([
      { type: 'infantry', count: 30 },
      { type: 'cavalry', count: 10 },
    ]);
    const enemy = blocks.find((b) => !b.own);
    expect(enemy).toMatchObject({ id: 9, player: 5, ghost: false, center: { x: 7.5, y: 7.5 } });
    expect(enemy?.groups).toEqual([{ type: 'cavalry', count: 20 }]);
  });

  it("garde un fantôme à la dernière position connue d'un ennemi perdu de vue", () => {
    const seenTrack = [...Array<number>(20).fill(42), ...Array<number>(41).fill(-1)];
    const v1 = view({
      seen: [
        {
          id: 9,
          owner: 1,
          approxStrength: 30,
          dominantType: 'infantry',
          track: seenTrack,
          ...unknownPower,
        },
      ],
    });
    // Pendant le tour : vu au début, fantôme ensuite.
    const during = battalionBlocks(v1, [3, 5], 40, W, null, new Map());
    expect(during.find((b) => b.id === 9)).toMatchObject({
      ghost: true,
      center: { x: 2.5, y: 4.5 },
    });
    // Tour suivant : plus dans `seen`, le fantôme du client reste.
    const ghosts = updateGhosts(new Map(), v1, 3);
    expect(ghosts.get(9)).toMatchObject({ cell: 42, turn: 4 });
    const v2 = view({ turn: 5 });
    const next = battalionBlocks(v2, [3, 5], 0, W, null, ghosts);
    expect(next.find((b) => b.id === 9)).toMatchObject({ ghost: true, own: false });
    // Puis il s'efface.
    expect(updateGhosts(ghosts, view({ turn: 8 }), 3).size).toBe(0);
    expect(updateGhosts(ghosts, view({ turn: 7 }), 3).size).toBe(1);
  });

  it('sélectionne le bataillon le plus proche du clic, siens seulement', () => {
    const blocks = battalionBlocks(view(), [3, 5], TICKS, W, null, new Map());
    expect(battalionAt(blocks, { x: 6, y: 0 }, 1.5)).toBe(3);
    expect(battalionAt(blocks, { x: 7, y: 1 }, 1.5)).toBe(3);
    expect(battalionAt(blocks, { x: 9, y: 4 }, 1.5)).toBeNull();
  });

  it('compte les hommes par type', () => {
    expect(menByType(view())).toMatchObject({ infantry: 30, cavalry: 10, scouts: 0 });
  });
});

describe('itinéraires', () => {
  it("prolonge la fin du trajet en cours par l'itinéraire restant", () => {
    const [route] = battalionRoutes(view(), [], 30, W, null);
    expect(route?.pending).toBe(false);
    const cells = route?.points.map((p) => Math.floor(p.y) * W + Math.floor(p.x));
    expect(cells?.[0]).toBe(3);
    expect(cells?.slice(-3)).toEqual([6, 7, 8]);
  });

  it("montre tout de suite l'itinéraire d'un ordre accepté", () => {
    const [route] = battalionRoutes(
      view(),
      [{ type: 'move', battalion: 3, path: [16, 26], arrivalPosture: null }],
      TICKS,
      W,
      null,
    );
    expect(route?.pending).toBe(true);
    expect(route?.points.at(-1)).toEqual({ x: 6.5, y: 2.5 });
  });

  it('montre les points de passage posés avant de valider', () => {
    const [route] = battalionRoutes(view(), [], TICKS, W, {
      battalion: 3,
      waypoints: [{ x: 2, y: 5 }],
    });
    expect(route?.waypoints).toEqual([{ x: 2.5, y: 5.5 }]);
    expect(route?.points).toEqual([
      { x: 6.5, y: 0.5 },
      { x: 2.5, y: 5.5 },
    ]);
  });

  it("n'en dessine pas pour un bataillon à l'arrêt", () => {
    const still = view();
    const battalion = still.battalions[0];
    if (!battalion) throw new Error('fixture');
    const v = view({ battalions: [{ ...battalion, path: [] }] });
    expect(battalionRoutes(v, [], TICKS, W, null)).toEqual([]);
  });
});

describe('brouillard', () => {
  it('fait voir ses bataillons, à leur position du moment, et ses garnisons', () => {
    const owners = new Uint8Array(100);
    owners[55] = 1;
    const viewers = ownViewers(view(), owners, 30);
    expect(viewers).toEqual([
      { cell: 3, range: gameConfig.battalions.types.cavalry.vision },
      { cell: 55, range: gameConfig.battalions.types.infantry.vision },
    ]);
    // Garnison d'un lieu qui n'est plus à soi : ne voit pas.
    owners[55] = 2;
    expect(ownViewers(view(), owners, 30)).toHaveLength(1);
    // Spectateur : pas de brouillard propre.
    expect(ownViewers(view({ own: null }), owners, 30)).toEqual([]);
  });
});

describe('dessin des blocs', () => {
  it('range 100 hommes en 20 × 5, un sous-bloc par type', () => {
    expect(blockColumns(100)).toBe(20);
    expect(blockColumns(1)).toBe(2);
    const { dots, halfWidth } = blockLayout([
      { type: 'infantry', count: 60 },
      { type: 'cavalry', count: 40 },
    ]);
    expect(dots).toHaveLength(100);
    expect(dots.filter((d) => d.type === 'cavalry')).toHaveLength(40);
    // Centré : symétrique en largeur.
    const xs = dots.map((d) => d.dx);
    expect(Math.min(...xs)).toBeCloseTo(-halfWidth, 6);
    expect(Math.max(...xs)).toBeCloseTo(halfWidth, 6);
    // La cavalerie commence un nouveau rang, sous l'infanterie.
    const lowestInfantry = Math.max(...dots.filter((d) => d.type === 'infantry').map((d) => d.dy));
    const highestCavalry = Math.min(...dots.filter((d) => d.type === 'cavalry').map((d) => d.dy));
    expect(highestCavalry).toBeGreaterThan(lowestInfantry);
  });
});

describe('recrutement', () => {
  const own = view().own;
  if (!own) throw new Error('fixture');
  it('refuse ce que le serveur refuserait, sans en décider', () => {
    expect(recruitProblem(emptyComposition(), own)).toMatch(/Ajoute/);
    expect(recruitProblem(men(10), own)).toBeNull();
    expect(recruitProblem(men(60), own)).toMatch(/troupes/);
    expect(recruitProblem(men(0, 15), own)).toMatch(/Argent/);
    expect(recruitProblem(men(101), { ...own, reserve: 500, money: 500 })).toMatch(/100/);
  });

  it('suit les limites données par les bâtiments (camp de niveau 2, atelier)', () => {
    const rich = { ...own, reserve: 900, money: 900 };
    const camp2 = { ...rich, limits: { ...own.limits, maxStrength: 150, lockedTypes: [] } };
    expect(recruitProblem(men(140), camp2)).toBeNull();
    const engineers = { ...emptyComposition(), engineers: 5 };
    expect(
      recruitProblem(engineers, { ...rich, limits: { ...own.limits, lockedTypes: ['engineers'] } }),
    ).toMatch(/atelier/);
    expect(recruitProblem(engineers, camp2)).toBeNull();
  });

  it('au camp, l’Argent baisse de 20 %', () => {
    expect(campCost(men(10), true).money).toBeCloseTo(campCost(men(10), false).money * 0.8, 9);
    expect(campCost(men(10), true).troops).toBe(campCost(men(10), false).troops);
  });
});

describe('pointillé des itinéraires', () => {
  it('pose un trait par période et s’arrête avant la flèche', () => {
    const dashes = dashSegments(
      [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
      ],
      0.2,
      0.3,
      1,
    );
    expect(dashes).toHaveLength(18);
    expect(dashes[0]).toEqual([
      { x: 0, y: 0 },
      { x: 0.2, y: 0 },
    ]);
    expect(dashes.at(-1)?.at(-1)?.x).toBeLessThanOrEqual(9);
  });

  it('suit les virages et se termine même sur des longueurs mal arrondies', () => {
    // Itinéraire en escalier de cellules (diagonales √2) : l'ancienne version bouclait sans fin.
    const points = Array.from({ length: 400 }, (_, i) => ({
      x: 0.5 + Math.ceil(i / 2),
      y: 0.5 + Math.floor(i / 2) + (i % 3) * Math.SQRT1_2,
    }));
    const dashes = dashSegments(points, 0.18, 0.2, 0.38);
    expect(dashes.length).toBeGreaterThan(100);
    for (const dash of dashes) expect(dash.length).toBeGreaterThanOrEqual(2);
    const corner = dashSegments(
      [
        { x: 0, y: 0 },
        { x: 0.1, y: 0 },
        { x: 0.1, y: 1 },
      ],
      0.2,
      0.2,
    );
    expect(corner[0]).toEqual([
      { x: 0, y: 0 },
      { x: 0.1, y: 0 },
      { x: 0.1, y: 0.1 },
    ]);
  });

  it('ne dessine rien pour un itinéraire plus court que la flèche', () => {
    expect(
      dashSegments(
        [
          { x: 0, y: 0 },
          { x: 0.2, y: 0 },
        ],
        0.18,
        0.2,
        0.38,
      ),
    ).toEqual([]);
  });
});
