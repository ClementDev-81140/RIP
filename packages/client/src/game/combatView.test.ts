import {
  emptyComposition,
  gameConfig,
  type BattalionCombatView,
  type GameView,
  type OwnBattalionView,
  type SeenBattalionView,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { battalionBlocks } from './battalionScene.ts';
import {
  chargeWarningText,
  chebyshev,
  combatLines,
  combatMarkers,
  entrenchedTargets,
  estimateText,
  estimateTone,
  lossReplays,
  ownEntrenched,
  ownPlaces,
  pendingLosses,
  withdrawText,
} from './combatView.ts';
import { noDiplomacy } from './testing/viewDefaults.ts';

const W = 10;
const TICKS = gameConfig.clock.microTicksPerTurn;
const men = (infantry: number, cavalry = 0) => ({ ...emptyComposition(), infantry, cavalry });

const ownBattalion = (overrides: Partial<OwnBattalionView> = {}): OwnBattalionView => ({
  id: 3,
  men: men(80),
  cell: 44,
  path: [],
  posture: 'march',
  experience: 0,
  disorganization: 0,
  track: [44],
  arrivalPosture: null,
  withdraw: { kind: 'losses', remainingShare: 0.4 },
  retreatTo: -1,
  routed: false,
  contactTurns: 1,
  holdingTurns: 0,
  combatStartMen: 100,
  demolishTarget: -1,
  estimate: null,
  ...overrides,
});

const seenEnemy = (overrides: Partial<SeenBattalionView> = {}): SeenBattalionView => ({
  id: 9,
  owner: 1,
  approxStrength: 90,
  dominantType: 'infantry',
  track: [46],
  power: { low: 80, high: 100 },
  entrenched: false,
  routed: false,
  ...overrides,
});

const report = (overrides: Partial<BattalionCombatView> = {}): BattalionCombatView => ({
  kind: 'battalion',
  battalion: 3,
  owner: 0,
  cell: 44,
  menBefore: 100,
  dominantType: 'infantry',
  lost: 20,
  enemies: [1],
  outcome: 'fighting',
  ambushed: false,
  flanked: false,
  failedCharge: false,
  shelled: false,
  ...overrides,
});

const view = (overrides: Partial<GameView> = {}): GameView => ({
  mapId: 'test',
  turn: 7,
  turnsPerGame: 36,
  over: false,
  own: {
    index: 0,
    reserve: 50,
    reserveCap: 300,
    money: 20,
    engaged: 80,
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
  places: [
    { cell: 11, type: 'hq', garrison: 200 },
    { cell: 48, type: 'village', garrison: 40 },
    { cell: 90, type: 'hamlet', garrison: 20 },
  ],
  ranking: null,
  ...noDiplomacy,
  buildings: [],
  structures: [],
  brokenBridges: [],
  structureEvents: [],
  battalions: [ownBattalion()],
  seen: [seenEnemy()],
  combats: [],
  ...overrides,
});

const names = {
  player: (i: number) => ['Ana', 'Bruno', 'Chloé'][i] ?? '?',
  place: (cell: number) => (cell === 48 ? 'Vaour' : `lieu ${String(cell)}`),
};

describe('journal des combats', () => {
  it('décrit ses pertes exactes, celles de l’ennemi arrondies, puis les sièges', () => {
    const lines = combatLines(
      view({
        combats: [
          {
            kind: 'siege',
            placeCell: 48,
            defender: 1,
            attackers: [0],
            garrisonBefore: 40,
            garrisonLost: 12,
            capturedBy: -1,
          },
          report({ owner: 1, battalion: 9, cell: 46, menBefore: 90, lost: 20, enemies: [0] }),
          report({ flanked: true }),
        ],
      }),
      names,
    );
    expect(lines.map((line) => line.tone)).toEqual(['own', 'enemy', 'siege']);
    expect(lines[0]?.text).toBe(
      'Bataillon 3 contre Bruno : −20 hommes (100 → 80), au contact, pris de flanc',
    );
    expect(lines[1]?.text).toBe('Bruno, ~90 fantassins : env. −20, au contact');
    expect(lines[2]?.text).toBe('Siège de Vaour (Bruno) : garnison 40 → 28');
    expect(lines.every((line) => !line.bad)).toBe(true);
  });

  it('signale une déroute, une prise de lieu et un combat contre une garnison', () => {
    const lines = combatLines(
      view({
        combats: [
          report({ outcome: 'routed', lost: 76, enemies: [] }),
          {
            kind: 'siege',
            placeCell: 11,
            defender: 0,
            attackers: [2],
            garrisonBefore: 30,
            garrisonLost: 30,
            capturedBy: 2,
          },
        ],
      }),
      names,
    );
    expect(lines[0]?.text).toBe(
      'Bataillon 3 contre la garnison : −76 hommes (100 → 24), en déroute',
    );
    expect(lines[0]?.bad).toBe(true);
    expect(lines[1]?.text).toBe('Chloé prend lieu 11');
    expect(lines[1]?.bad).toBe(true);
  });

  it('nomme chaque circonstance du combat', () => {
    const [line] = combatLines(
      view({
        combats: [
          report({ lost: 0, outcome: 'won', ambushed: true, failedCharge: true, shelled: true }),
        ],
      }),
      names,
    );
    expect(line?.text).toBe(
      'Bataillon 3 contre Bruno : aucune perte (100 → 100), victoire, embuscade, charge brisée, sous le feu de l’artillerie',
    );
  });
});

describe('repères de combat', () => {
  it('place une mêlée entre deux bataillons au contact, une seule par paire', () => {
    const markers = combatMarkers(
      view({
        combats: [report({ cell: 44 }), report({ owner: 1, battalion: 9, cell: 46, enemies: [0] })],
      }),
      W,
    );
    expect(markers).toEqual([{ key: 'c44-46', kind: 'clash', center: { x: 5.5, y: 4.5 } }]);
  });

  it('marque un siège et ne double pas la mêlée contre la garnison', () => {
    const markers = combatMarkers(
      view({
        combats: [
          report({ cell: 47, enemies: [1] }),
          {
            kind: 'siege',
            placeCell: 48,
            defender: 1,
            attackers: [0],
            garrisonBefore: 40,
            garrisonLost: 5,
            capturedBy: -1,
          },
        ],
      }),
      W,
    );
    expect(markers.map((marker) => marker.kind)).toEqual(['siege']);
  });

  it('n’en laisse pas pour un bataillon qui a quitté le combat ni pour un lieu pris', () => {
    const markers = combatMarkers(
      view({
        combats: [
          report({ outcome: 'retreated' }),
          {
            kind: 'siege',
            placeCell: 48,
            defender: 1,
            attackers: [0],
            garrisonBefore: 4,
            garrisonLost: 4,
            capturedBy: 0,
          },
        ],
      }),
      W,
    );
    expect(markers).toEqual([]);
  });
});

describe('pertes pendant la lecture du tour', () => {
  it('fait tomber les pertes régulièrement du début à la fin du tour', () => {
    expect(pendingLosses(20, 0)).toBe(20);
    expect(pendingLosses(20, TICKS / 2)).toBe(10);
    expect(pendingLosses(20, TICKS)).toBe(0);
    expect(pendingLosses(0, 0)).toBe(0);
  });

  it('ajoute aux blocs les hommes qui tombent, et un bloc qui s’efface pour un anéanti', () => {
    const current = view({
      combats: [
        report({ lost: 20 }),
        report({ owner: 1, battalion: 9, cell: 46, menBefore: 90, lost: 10, enemies: [0] }),
        report({ battalion: 5, cell: 30, menBefore: 12, lost: 12, outcome: 'destroyed' }),
      ],
    });
    const losses = lossReplays(current);
    expect([...losses.keys()]).toEqual(['o3', 'e9', 'o5']);
    const count = (tick: number, key: string) =>
      battalionBlocks(current, [1, 2], tick, W, null, new Map(), losses)
        .filter((block) => block.key === key)
        .flatMap((block) => block.groups)
        .reduce((sum, group) => sum + group.count, 0);
    expect(count(0, 'o3')).toBe(100);
    expect(count(TICKS, 'o3')).toBe(80);
    expect(count(0, 'e9')).toBe(100);
    expect(count(TICKS, 'e9')).toBe(90);
    expect(count(TICKS / 2, 'do5')).toBe(6);
    expect(count(TICKS, 'do5')).toBe(0);
  });

  it('marque les bataillons en déroute et les retranchés', () => {
    const blocks = battalionBlocks(
      view({
        battalions: [ownBattalion({ posture: 'hold', holdingTurns: 2 })],
        seen: [seenEnemy({ routed: true, entrenched: true })],
      }),
      [1, 2],
      TICKS,
      W,
      null,
      new Map(),
    );
    expect(blocks.map((b) => [b.key, b.routed, b.entrenched])).toEqual([
      ['o3', false, true],
      ['e9', true, true],
    ]);
  });
});

describe('charge contre une position retranchée', () => {
  const seen = [seenEnemy({ entrenched: true, track: [46] }), seenEnemy({ id: 10, track: [47] })];

  it('ne retient que les retranchés à portée de contact (plus une case) en charge', () => {
    expect(entrenchedTargets(seen, 44, 'charge', W).map((e) => e.id)).toEqual([9]);
    expect(entrenchedTargets(seen, 43, 'charge', W)).toEqual([]);
    expect(entrenchedTargets(seen, 44, 'march', W)).toEqual([]);
    expect(entrenchedTargets(seen, 44, null, W)).toEqual([]);
  });

  it('prend la dernière position vue d’un ennemi sorti de vue', () => {
    const lost = [seenEnemy({ entrenched: true, track: [46, 46, -1] })];
    expect(entrenchedTargets(lost, 45, 'charge', W)).toHaveLength(1);
  });

  it('avertit avec les multiplicateurs de pertes de la configuration', () => {
    expect(chargeWarningText(1)).toBe(
      'Charge contre une position retranchée : la charge échouera (pertes ×2 pour la cavalerie, ×1,5 pour l’infanterie).',
    );
    expect(chargeWarningText(2)).toContain('2 positions retranchées');
  });
});

describe('fiche du bataillon', () => {
  it('dit l’estimation en mots et en ton', () => {
    expect(estimateText(null)).toBe('Aucun ennemi vu à portée.');
    expect(estimateText({ low: 0.84, high: 1.16 })).toBe(
      'Ennemis vus à portée : 0,8 à 1,2 fois ta force.',
    );
    expect(estimateText({ low: 2, high: 2 })).toBe('Ennemis vus à portée : 2,0 fois ta force.');
    expect(estimateTone({ low: 0.5, high: 0.9 })).toBe('good');
    expect(estimateTone({ low: 0.9, high: 1.1 })).toBe('even');
    expect(estimateTone({ low: 1.2, high: 1.5 })).toBe('bad');
    expect(estimateTone(null)).toBeNull();
  });

  it('dit la condition de repli', () => {
    expect(withdrawText({ kind: 'losses', remainingShare: 0.4 }).replace(/\s/gu, ' ')).toBe(
      'Se replie quand il ne reste que 40 % de l’effectif.',
    );
    expect(withdrawText({ kind: 'ratio', ratio: 2.5 })).toBe(
      'Se replie si l’ennemi est 2,5 fois plus fort.',
    );
  });

  it('propose ses lieux du plus proche au plus loin comme lieux de repli', () => {
    const owners = new Array<number>(100).fill(0);
    owners[11] = 1;
    owners[48] = 1;
    owners[90] = 2;
    expect(ownPlaces(view(), owners, 44, W)).toEqual([11, 48]);
    expect(ownPlaces(view(), owners, 49, W)).toEqual([48, 11]);
    expect(ownPlaces(view(), null, 44, W)).toEqual([]);
  });

  it('se dit retranché après deux tours tenus', () => {
    expect(ownEntrenched(ownBattalion({ posture: 'hold', holdingTurns: 1 }))).toBe(false);
    expect(ownEntrenched(ownBattalion({ posture: 'hold', holdingTurns: 2 }))).toBe(true);
    expect(ownEntrenched(ownBattalion({ posture: 'march', holdingTurns: 3 }))).toBe(false);
  });

  it('mesure les distances comme la règle du contact (diagonales comprises)', () => {
    expect(chebyshev(0, 11, W)).toBe(1);
    expect(chebyshev(0, 22, W)).toBe(2);
    expect(chebyshev(9, 10, W)).toBe(9);
  });
});
