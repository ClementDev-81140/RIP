/**
 * Tests chiffrés du combat (GDD « Combat », jalon M6). Chaque cas est numéroté (C1, C2…) et repris
 * dans le tableau de la PR. Les valeurs attendues sont recalculées ici à partir de la formule du GDD
 * (`Pertes_A = 0,20 × Puissance_B ÷ Défense_A`) et de `gameConfig`, hasard désactivé sauf mention.
 */
import { describe, expect, it } from 'vitest';
import { deepFreeze } from '../deepFreeze.ts';
import { gameConfig } from '../gameConfig.ts';
import type { CellCoord, PlayerId } from '../types.ts';
import { freshCombatFields } from './battalionOrders.ts';
import { emptyComposition, strength } from './battalions.ts';
import { artilleryLossShare, isFlanked, pursuitShare, structureDamagePerTurn } from './combat.ts';
import { createGame } from './createGame.ts';
import { applyOrder } from './orders.ts';
import { hashState } from './replay.ts';
import { cellIndex, type SimMap } from './simMap.ts';
import type {
  BattalionCombatReport,
  BattalionState,
  Composition,
  GameState,
  Order,
  SiegeReport,
  TurnResult,
} from './state.ts';
import { fabricatedMap, type FabricatedPlace } from './testing/fabricatedMap.ts';
import { advanceTurn } from './turn.ts';

const P1 = 'p1' as PlayerId;
const P2 = 'p2' as PlayerId;
const WIDTH = 60;
const HEIGHT = 41;
const HQ_1 = { x: 3, y: 10 };
const HQ_2 = { x: 56, y: 10 };
/** Ligne de front : le joueur 1 tient x < 30, le joueur 2 x ≥ 30. */
const FRONT = 30;
/** Vaour, neutre, loin de tout combat (la carte doit en avoir un). */
const VAOUR: FabricatedPlace = { name: 'Vaour', type: 'vaour', cell: { x: 30, y: 20 } };
const { combat } = gameConfig;
const { types } = gameConfig.battalions;

const comp = (partial: Partial<Composition>): Composition => ({
  ...emptyComposition(),
  ...partial,
});

interface ArenaOptions {
  /** Terrain particulier de quelques cellules (`f`, `~`, `b`, `/`, `=`). */
  readonly cells?: readonly { readonly at: CellCoord; readonly code: string }[];
  /** Colonnes entières d'un même terrain. */
  readonly columns?: readonly { readonly x: number; readonly code: string }[];
  readonly places?: readonly FabricatedPlace[];
  readonly randomness?: boolean;
  readonly seed?: number;
}

/**
 * Carte de plaine de 60 × 41 (Vaour neutre au centre, combats en y = 10), QG aux deux bouts ; chaque joueur tient sa moitié, pour que les
 * bataillons restent ravitaillés (aucune désorganisation ne fausse les chiffres).
 */
function arena(options: ArenaOptions = {}): { map: SimMap; state: GameState } {
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from({ length: WIDTH }, (_, x) => {
      const cell = options.cells?.find((c) => c.at.x === x && c.at.y === y);
      if (cell) return cell.code;
      return options.columns?.find((c) => c.x === x)?.code ?? '.';
    }).join(''),
  );
  const map = fabricatedMap(rows, [VAOUR, ...(options.places ?? [])]);
  const created = createGame(
    map,
    [
      { id: P1, hq: HQ_1 },
      { id: P2, hq: HQ_2 },
    ],
    options.seed ?? 7,
    { combatRandomness: options.randomness ?? false },
  );
  if (!created.ok) throw new Error(created.error.message);
  const vaour = cellIndex(map, VAOUR.cell);
  const owner = map.terrain.map((terrain, cell) =>
    terrain === 'river' || cell === vaour ? 0 : cell % WIDTH < FRONT ? 1 : 2,
  );
  return { map, state: { ...created.state, owner } };
}

type Extra = Partial<Omit<BattalionState, 'id' | 'owner' | 'men' | 'cell'>>;

/** Ajoute des bataillons fabriqués, dans l'ordre (identifiants 1, 2, 3…). */
function withBattalions(
  map: SimMap,
  state: GameState,
  list: readonly (readonly [
    owner: number,
    at: CellCoord,
    men: Partial<Composition>,
    extra?: Extra,
  ])[],
): GameState {
  const battalions = list.map(([owner, at, men, extra], i): BattalionState => ({
    id: state.nextBattalionId + i,
    owner,
    men: comp(men),
    cell: cellIndex(map, at),
    path: [],
    progress: 0,
    posture: 'march',
    experience: 0,
    disorganization: 0,
    holdTurns: 0,
    ...freshCombatFields(),
    ...extra,
  }));
  return {
    ...state,
    battalions: [...state.battalions, ...battalions],
    nextBattalionId: state.nextBattalionId + list.length,
  };
}

function run(
  map: SimMap,
  state: GameState,
  turns: number,
  orders: (turn: number, state: GameState) => Order[] = () => [],
): { state: GameState; results: TurnResult[] } {
  let current = state;
  const results: TurnResult[] = [];
  for (let turn = 1; turn <= turns; turn++) {
    const result = advanceTurn(map, current, orders(turn, current));
    results.push(result);
    current = result.state;
  }
  return { state: current, results };
}

const battalion = (state: GameState, id: number) => state.battalions.find((b) => b.id === id);
const men = (state: GameState, id: number) => strength(battalion(state, id)?.men ?? comp({}));
/** Pertes exactes subies depuis `before` hommes : hommes retirés + fraction en attente. */
const exactLoss = (state: GameState, id: number, before: number) =>
  before - men(state, id) + (battalion(state, id)?.pendingLoss ?? 0);
const report = (result: TurnResult | undefined, id: number) =>
  result?.combats.find(
    (r): r is BattalionCombatReport => r.kind === 'battalion' && r.battalion === id,
  );

/** Pertes d'un tour entier de contact, formule du GDD. */
const gddLoss = (power: number, defense: number) => (combat.lossCoefficient * power) / defense;
const march = combat.postures.march;

describe('C1 — 100 contre 100 (GDD § Résolution)', () => {
  // GDD : « 100 contre 100 se détruisent mutuellement (environ 20 % par tour de chaque côté) ».
  // Infanterie en marche, en plaine : 0,20 × (100 × 1 × 0,8) ÷ (1 × 0,8) = 20 hommes.
  it('perd exactement 20 % au premier tour de chaque côté, sans hasard', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    const expected = gddLoss(100 * march.attack, march.defense);
    expect(expected).toBeCloseTo(20, 9);
    expect(exactLoss(after, 1, 100)).toBeCloseTo(expected, 6);
    expect(exactLoss(after, 2, 100)).toBeCloseTo(expected, 6);
    expect(report(results[0], 1)).toMatchObject({ outcome: 'fighting', lost: 20, enemies: [1] });
  });

  // Tolérance du hasard : ±10 % des pertes d'un tour (GDD), soit 18 à 22 hommes.
  it('reste dans 20 ± 10 % avec le hasard, sur 20 graines', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const { map, state } = arena({ randomness: true, seed });
      const start = withBattalions(map, state, [
        [0, { x: 29, y: 10 }, { infantry: 100 }],
        [1, { x: 30, y: 10 }, { infantry: 100 }],
      ]);
      const { state: after } = run(map, start, 1);
      for (const id of [1, 2]) {
        expect(exactLoss(after, id, 100)).toBeGreaterThanOrEqual(18 - 1e-6);
        expect(exactLoss(after, id, 100)).toBeLessThanOrEqual(22 + 1e-6);
      }
    }
  });

  it('continue tant que le contact dure : 16 hommes au 2e tour (sur 80), contactTurns = 2', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const { state: after } = run(map, start, 2);
    expect(men(after, 1)).toBe(64);
    expect(battalion(after, 1)?.contactTurns).toBe(2);
    expect(battalion(after, 1)?.combatStartMen).toBe(100);
  });
});

describe('C2/C3 — 2 contre 1 (GDD § Résolution)', () => {
  // GDD : « 2 contre 1 gagne en 2 tours en perdant environ 15 % ». Deux bataillons de 100 qui
  // attaquent de deux côtés (ouest et nord, 90°) : flanc ×1,3, front de plaine de 120 hommes.
  // Tour 1 : défenseur 0,2 × 160 × 120/200 × 1,3 ÷ 0,8 = 31,2 ; chaque attaquant 0,2 × 40 ÷ 0,8 = 10.
  // Tour 2 : défenseur −31,2 → 38 ≤ 40 % : repli. Attaquants : 0,2 × 69 × 0,8 / 2 ÷ 0,8 = 6,9.
  // Tolérance : 2 tours exactement, pertes des vainqueurs entre 12 et 20 % (« environ 15 % »).
  it('C2 : de deux côtés, le défenseur se replie au 2e tour ; les vainqueurs perdent ~17 %', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 30, y: 9 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const { state: after, results } = run(map, start, 2);
    expect(report(results[0], 3)).toMatchObject({ outcome: 'fighting', flanked: true, lost: 31 });
    expect(report(results[1], 3)?.outcome).toBe('retreated');
    expect(battalion(after, 3)?.posture).toBe('retreat');
    expect(battalion(after, 3)?.path.at(-1)).toBe(cellIndex(map, HQ_2));
    const lost = 200 - men(after, 1) - men(after, 2);
    expect(lost / 200).toBeGreaterThanOrEqual(0.12);
    expect(lost / 200).toBeLessThanOrEqual(0.2);
    expect(report(results[1], 1)?.outcome).toBe('won');
    expect(battalion(after, 1)?.experience).toBeCloseTo(combat.experience.attackBonusPerVictory);
  });

  // Du même côté, la largeur de front (120) bride les 200 attaquants et il n'y a pas de flanc :
  // 24 pertes par tour pour le défenseur, repli au 3e tour.
  it('C3 : du même côté, sans flanc, il faut 3 tours', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      // Seuil de repli fixé à 40 % restants : le cas du GDD ne dépend pas du défaut (Q59).
      [
        1,
        { x: 30, y: 10 },
        { infantry: 100 },
        { withdraw: { kind: 'losses', remainingShare: 0.4 } },
      ],
    ]);
    const { results } = run(map, start, 3);
    expect(report(results[0], 3)).toMatchObject({ flanked: false, lost: 24 });
    expect(report(results[1], 3)?.outcome).toBe('fighting');
    expect(report(results[2], 3)?.outcome).toBe('retreated');
  });
});

describe('C4 — village contre bataillon (GDD § Sièges)', () => {
  const village = { x: 40, y: 10 };
  const places: FabricatedPlace[] = [{ name: 'Village', type: 'village', cell: village }];

  // Garnison 40 (infanterie, lieu bâti ×1,3, front 80). 100 fantassins en marche sur le lieu :
  // garnison −0,2 × (100 × 0,8 × 80/100) ÷ 1,3 = 9,85 par tour ; elle tombe au 5e tour.
  it('la garnison tombe en 5 tours, le lieu change de main avec les cellules à 4 de rayon', () => {
    const { map, state } = arena({ places });
    expect(state.places.find((p) => p.cell === cellIndex(map, village))?.garrison).toBe(40);
    const start = withBattalions(map, state, [[0, village, { infantry: 100 }]]);
    const { state: after, results } = run(map, start, 5);
    const sieges = results.map((r) => r.combats.find((c): c is SiegeReport => c.kind === 'siege'));
    expect(sieges[0]?.garrisonLost).toBeCloseTo(gddLoss(100 * march.attack * 0.8, 1.3), 6);
    expect(sieges[3]?.capturedBy).toBe(-1);
    expect(sieges[4]?.capturedBy).toBe(0);
    expect(after.owner[cellIndex(map, village)]).toBe(1);
    for (let y = 6; y <= 14; y++) {
      for (let x = 36; x <= 44; x++) {
        if (Math.hypot(x - village.x, y - village.y) <= combat.siege.captureRadiusCells) {
          expect(after.owner[cellIndex(map, { x, y })]).toBe(1);
        }
      }
    }
    // Les pertes de l'assaillant restent de l'ordre de 20 % (lieu bâti ×1,3 pour lui aussi).
    expect(men(after, 1)).toBeGreaterThanOrEqual(75);
    expect(men(after, 1)).toBeLessThanOrEqual(85);
  });

  it('en charge, la garnison tombe en 3 tours', () => {
    const { map, state } = arena({ places });
    const start = withBattalions(map, state, [
      [0, village, { infantry: 100 }, { posture: 'charge' }],
    ]);
    const { results } = run(map, start, 3);
    expect(results[2]?.combats.find((c) => c.kind === 'siege')).toMatchObject({ capturedBy: 0 });
  });

  it('la garnison assiégée ne se reconstitue pas', () => {
    const { map, state } = arena({ places });
    const start = withBattalions(map, state, [[0, village, { infantry: 100 }]]);
    const { state: after } = run(map, start, 1);
    expect(after.places.find((p) => p.cell === cellIndex(map, village))?.garrison).toBeCloseTo(
      40 - gddLoss(64, 1.3),
      6,
    );
  });
});

describe('C5 — pont tenu (GDD § Terrain et largeur de front)', () => {
  // Un ruisseau en x = 30, un pont en (30, 10). 100 fantassins tiennent le pont depuis 3 tours
  // (défense 1,3 + 0,3) ; 200 attaquants sur la route de la même rive (front 60 chacun). Seuls
  // 30 hommes par camp combattent. Défenseur : 0,2 × (2 × 100 × 0,8 × 60/100) × 30/120 ÷ 1,6 = 3
  // par tour ; attaquants : 0,2 × (100 × 0,8 × 30/100) / 2 ÷ 0,8 = 3 chacun.
  it('le pont tient : environ 3 % de pertes par tour de chaque côté', () => {
    const { map, state } = arena({
      columns: [{ x: 30, code: '~' }],
      cells: [
        { at: { x: 28, y: 10 }, code: '=' },
        { at: { x: 29, y: 10 }, code: '=' },
        { at: { x: 30, y: 10 }, code: 'b' },
        { at: { x: 31, y: 10 }, code: '=' },
        { at: { x: 32, y: 10 }, code: '=' },
      ],
    });
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }, { posture: 'hold', holdingTurns: 3 }],
    ]);
    const { state: one } = run(map, start, 1);
    expect(exactLoss(one, 3, 100)).toBeCloseTo(3, 6);
    expect(exactLoss(one, 1, 100)).toBeCloseTo(3, 6);
    const { state: after } = run(map, start, 4);
    expect(men(after, 3)).toBeGreaterThanOrEqual(85);
    expect(battalion(after, 3)?.posture).toBe('hold');
  });
});

describe('C6 — forêt retranchée (GDD § Postures, échec de charge)', () => {
  // 100 fantassins tiennent une forêt depuis 2 tours ; 100 cavaliers chargent depuis la plaine.
  // Cavalerie : attaque 0,8 (bonus de charge perdu) × 0,6 en forêt ; échec de charge ×2.
  // Cavaliers : 0,2 × (100 × 0,8 × 70/100) ÷ (0,7 × 0,8) × 2 = 40 par tour → déroute au 2e tour.
  // Fantassins : 0,2 × (100 × 0,8 × 0,6 × 70/100) ÷ (1,5 × 1,4) = 3,2.
  it('la charge échoue : la cavalerie est en déroute au 2e tour, l’infanterie perd < 10 %', () => {
    const { map, state } = arena({ cells: [{ at: { x: 30, y: 10 }, code: 'f' }] });
    const start = withBattalions(map, state, [
      [
        0,
        { x: 29, y: 10 },
        { cavalry: 100 },
        { posture: 'charge', withdraw: { kind: 'losses', remainingShare: 0.4 } },
      ],
      [
        1,
        { x: 30, y: 10 },
        { infantry: 100 },
        { posture: 'hold', holdingTurns: 2, withdraw: { kind: 'losses', remainingShare: 0.4 } },
      ],
    ]);
    const { state: one, results } = run(map, start, 1);
    expect(report(results[0], 1)).toMatchObject({
      failedCharge: true,
      lost: 40,
      dominantType: 'cavalry',
    });
    expect(report(results[0], 2)).toMatchObject({ dominantType: 'infantry' });
    expect(exactLoss(one, 2, 100)).toBeCloseTo(
      gddLoss(100 * 0.8 * 0.6 * 0.7, (1.3 + 0.2) * 1.4),
      6,
    );
    const { state: after, results: two } = run(map, start, 2);
    expect(report(two[1], 1)?.outcome).toBe('routed');
    expect(battalion(after, 1)?.routed).toBe(true);
    expect(men(after, 2)).toBeGreaterThanOrEqual(90);
  });

  it('l’infanterie qui charge une position retranchée subit ×1,5', () => {
    const { map, state } = arena({ cells: [{ at: { x: 30, y: 10 }, code: 'f' }] });
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }, { posture: 'charge' }],
      [1, { x: 30, y: 10 }, { infantry: 100 }, { posture: 'hold', holdingTurns: 2 }],
    ]);
    const { state: after } = run(map, start, 1);
    // Riposte : 100 × 0,8 × 70/100 = 56 ; défense en charge 0,8 ; ×1,5.
    expect(exactLoss(after, 1, 100)).toBeCloseTo(gddLoss(56, 0.8) * 1.5, 6);
  });
});

describe('R1 — contact, hostilité, postures', () => {
  it('le contact se fait à 1 cellule, diagonale comprise, pas à 2', () => {
    const { map, state } = arena();
    const diagonal = withBattalions(map, state, [
      [0, { x: 29, y: 9 }, { infantry: 50 }],
      [1, { x: 30, y: 10 }, { infantry: 50 }],
    ]);
    expect(run(map, diagonal, 1).results[0]?.combats).toHaveLength(2);
    const far = withBattalions(map, state, [
      [0, { x: 28, y: 10 }, { infantry: 50 }],
      [1, { x: 30, y: 10 }, { infantry: 50 }],
    ]);
    expect(run(map, far, 1).results[0]?.combats).toEqual([]);
  });

  it('deux bataillons du même joueur ne se battent pas (areHostile)', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 20, y: 10 }, { infantry: 50 }],
      [0, { x: 21, y: 10 }, { infantry: 50 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    expect(results[0]?.combats).toEqual([]);
    expect(men(after, 1)).toBe(50);
  });

  it('un bataillon qui marche vers l’ennemi s’arrête au contact', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 25, y: 10 }, { infantry: 50 }],
      [1, { x: 30, y: 10 }, { infantry: 50 }],
    ]);
    const { state: after } = run(map, start, 1, (turn) =>
      turn === 1
        ? [{ type: 'move', player: P1, battalion: 1, destination: { x: 35, y: 10 }, waypoints: [] }]
        : [],
    );
    expect(battalion(after, 1)?.cell).toBe(cellIndex(map, { x: 29, y: 10 }));
    expect(battalion(after, 1)?.contactTurns).toBe(1);
  });

  it('charge : ×1,4 au 1er tour de contact, ×1,1 ensuite', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }, { posture: 'charge' }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const { state: one } = run(map, start, 1);
    expect(exactLoss(one, 2, 100)).toBeCloseTo(gddLoss(140, 0.8), 6);
    const { state: two } = run(map, start, 2);
    // Au 2e tour, l'assaillant n'a plus que 80 hommes (il a perdu 0,2 × 80 ÷ 0,8 = 20).
    expect(exactLoss(two, 2, 100)).toBeCloseTo(gddLoss(140, 0.8) + gddLoss(80 * 1.1, 0.8), 6);
  });

  it('tenir : défense ×1,3, +10 % par tour tenu, au plus +30 %', () => {
    const { map, state } = arena();
    for (const [holdingTurns, defense] of [
      [0, 1.3],
      [2, 1.5],
      [7, 1.6],
    ] as const) {
      const start = withBattalions(map, state, [
        [0, { x: 29, y: 10 }, { infantry: 100 }],
        [1, { x: 30, y: 10 }, { infantry: 100 }, { posture: 'hold', holdingTurns }],
      ]);
      const { state: after } = run(map, start, 1);
      expect(exactLoss(after, 2, 100)).toBeCloseTo(gddLoss(80, defense), 6);
      expect(battalion(after, 2)?.holdingTurns).toBe(holdingTurns + 1);
    }
  });

  it('désorganisation : attaque et défense réduites (ici −30 %)', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }, { disorganization: 0.3 }],
    ]);
    const { state: after } = run(map, start, 1);
    expect(exactLoss(after, 2, 100)).toBeCloseTo(gddLoss(80, 0.8 * 0.7), 6);
    expect(exactLoss(after, 1, 100)).toBeCloseTo(gddLoss(80 * 0.7, 0.8), 6);
  });

  it('pente : défense ×1,3', () => {
    const { map, state } = arena({ cells: [{ at: { x: 30, y: 10 }, code: '/' }] });
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 80 }],
      [1, { x: 30, y: 10 }, { infantry: 80 }],
    ]);
    const { state: after } = run(map, start, 1);
    expect(exactLoss(after, 2, 80)).toBeCloseTo(gddLoss(64, 0.8 * 1.3), 6);
  });
});

describe('R2 — situations spéciales', () => {
  it('flanc : deux directions d’au moins 90°', () => {
    const { map } = arena();
    const at = (x: number, y: number) => cellIndex(map, { x, y });
    expect(isFlanked(map, at(30, 10), [at(29, 10), at(31, 10)])).toBe(true);
    expect(isFlanked(map, at(30, 10), [at(29, 10), at(30, 9)])).toBe(true);
    expect(isFlanked(map, at(30, 10), [at(29, 10), at(29, 9)])).toBe(false);
    expect(isFlanked(map, at(30, 10), [at(29, 10), at(29, 10)])).toBe(false);
  });

  it('flanc : ×1,3 de pertes', () => {
    const { map, state } = arena();
    const flank = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 50 }],
      [0, { x: 31, y: 10 }, { infantry: 50 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const front = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 50 }],
      [0, { x: 29, y: 9 }, { infantry: 50 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const flanked = exactLoss(run(map, flank, 1).state, 3, 100);
    const plain = exactLoss(run(map, front, 1).state, 3, 100);
    expect(plain).toBeCloseTo(gddLoss(80, 0.8), 6);
    expect(flanked / plain).toBeCloseTo(combat.flank.lossMultiplier, 6);
  });

  // La cavalerie part de 10 cellules, hors de vue de l'infanterie (4 cellules). Avec un éclaireur
  // du défenseur qui la voit au début du tour, même trajet, même durée de contact : pas d'embuscade.
  it('embuscade : ×1,5 d’attaque si l’attaquant n’était pas vu', () => {
    const { map, state } = arena();
    const scenario = (spotted: boolean) => {
      const start = withBattalions(map, state, [
        [0, { x: 20, y: 10 }, { cavalry: 100 }],
        [1, { x: 30, y: 10 }, { infantry: 100 }],
        ...(spotted ? [[1, { x: 24, y: 4 }, { scouts: 10 }] as const] : []),
      ]);
      return run(map, start, 1, () => [
        { type: 'move', player: P1, battalion: 1, destination: { x: 29, y: 10 }, waypoints: [] },
      ]);
    };
    const ambush = scenario(false);
    const seen = scenario(true);
    expect(report(ambush.results[0], 1)?.ambushed).toBe(true);
    expect(report(seen.results[0], 1)?.ambushed).toBe(false);
    // La cavalerie ne voyait pas non plus l'infanterie : celle-ci frappe aussi en embuscade.
    expect(report(seen.results[0], 2)?.ambushed).toBe(true);
    const ratio = exactLoss(ambush.state, 2, 100) / exactLoss(seen.state, 2, 100);
    expect(ratio).toBeCloseTo(combat.ambushAttackMultiplier, 6);
  });

  it('expérience : +5 % d’attaque par victoire, au plus +20 %', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }, { experience: 0.2 }],
      [1, { x: 30, y: 10 }, { infantry: 40 }, { combatStartMen: 100, contactTurns: 1 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    expect(exactLoss(after, 2, 40) + 0).toBeGreaterThan(0);
    expect(report(results[0], 2)?.outcome).toBe('routed');
    expect(report(results[0], 1)?.outcome).toBe('won');
    expect(battalion(after, 1)?.experience).toBe(combat.experience.maxAttackBonus);
    // Attaque : 100 × 0,8 × 1,2 ; défense 0,8.
    expect(exactLoss(after, 2, 40)).toBeCloseTo(gddLoss(96, 0.8), 6);
  });
});

describe('R3 — repli, déroute, poursuite', () => {
  it('déroute à 25 % : ordres bloqués, repli vers le lieu ami le plus proche, attaque ×0,5', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 30 }, { combatStartMen: 100, contactTurns: 1 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    expect(report(results[0], 2)?.outcome).toBe('routed');
    const routed = battalion(after, 2);
    expect(routed).toMatchObject({ routed: true, posture: 'retreat' });
    expect(routed?.path.at(-1)).toBe(cellIndex(map, HQ_2));
    const refused = applyOrder(map, after, {
      type: 'setPosture',
      player: P2,
      battalion: 2,
      posture: 'hold',
    });
    expect(refused.ok ? null : refused.error.code).toBe('routed');

    const stuck = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 50 }, { routed: true, combatStartMen: 200 }],
    ]);
    expect(exactLoss(run(map, stuck, 1).state, 1, 100)).toBeCloseTo(gddLoss(50 * 0.8 * 0.5, 0.8));
  });

  it('un bataillon en déroute qui a rallié son lieu se reprend', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [1, HQ_2, { infantry: 20 }, { routed: true, posture: 'retreat', combatStartMen: 100 }],
    ]);
    const { state: after } = run(map, start, 1);
    expect(battalion(after, 1)).toMatchObject({
      routed: false,
      posture: 'hold',
      combatStartMen: 0,
    });
  });

  it('condition de repli sur le rapport de force', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 29, y: 11 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }, { withdraw: { kind: 'ratio', ratio: 1.5 } }],
    ]);
    const { results } = run(map, start, 1);
    expect(report(results[0], 3)?.outcome).toBe('retreated');
  });

  it('poursuite : 15 % des pertes, ×2 face à la cavalerie, 0 si plus rapide ou en forêt', () => {
    const { map } = arena({ cells: [{ at: { x: 40, y: 10 }, code: 'f' }] });
    const at = (x: number) => cellIndex(map, { x, y: 10 });
    const retreating = (men: Partial<Composition>, x = 30) => ({
      men: comp(men),
      cell: at(x),
      posture: 'retreat',
      routed: false,
    });
    const infantry = [{ men: comp({ infantry: 100 }), cell: at(29) }];
    const cavalry = [{ men: comp({ cavalry: 100 }), cell: at(29) }];
    expect(pursuitShare(map, retreating({ infantry: 100 }), infantry)).toBeCloseTo(0.15);
    expect(pursuitShare(map, retreating({ infantry: 100 }), cavalry)).toBeCloseTo(0.3);
    expect(pursuitShare(map, retreating({ cavalry: 100 }), infantry)).toBe(0);
    expect(pursuitShare(map, retreating({ infantry: 100 }, 40), cavalry)).toBe(0);
    expect(pursuitShare(map, retreating({ infantry: 50, scouts: 50 }), infantry)).toBeCloseTo(
      0.075,
    );
    expect(pursuitShare(map, { ...retreating({ infantry: 10 }), routed: true }, infantry)).toBe(1);
  });

  it('encerclé, le bataillon ne peut pas se replier : il tient', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 31, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 60 }, { combatStartMen: 100, contactTurns: 1 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    expect(report(results[0], 3)?.outcome).toBe('fighting');
    expect(battalion(after, 3)?.posture).toBe('hold');
  });

  it('ordre de retraite encerclé : il tient, sans garder un pas entamé (relecture M10)', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [0, { x: 31, y: 10 }, { infantry: 100 }],
      [
        1,
        { x: 30, y: 10 },
        { infantry: 100 },
        {
          posture: 'retreat',
          path: [cellIndex(map, { x: 30, y: 11 })],
          progress: 0.4,
          contactTurns: 1,
          combatStartMen: 100,
        },
      ],
    ]);
    const { state: after } = run(map, start, 1);
    expect(battalion(after, 3)).toMatchObject({ posture: 'hold', path: [], progress: 0 });
  });

  it('face à une rivière sans pont, sans lieu accessible, il tient', () => {
    const { map, state } = arena({ columns: [{ x: 40, code: '~' }] });
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 55 }, { combatStartMen: 100, contactTurns: 1 }],
    ]);
    const { state: after, results } = run(map, start, 1);
    expect(report(results[0], 2)?.outcome).toBe('fighting');
    expect(battalion(after, 2)?.posture).toBe('hold');
  });
});

describe('R4 — contres et artillerie (bataillons fabriqués)', () => {
  it('la cavalerie écrase l’artillerie seule et les éclaireurs en un tour de charge', () => {
    for (const target of [{ artillery: 50 }, { scouts: 60 }]) {
      const { map, state } = arena();
      const start = withBattalions(map, state, [
        [0, { x: 29, y: 10 }, { cavalry: 100 }, { posture: 'charge' }],
        [1, { x: 30, y: 10 }, target],
      ]);
      const { state: after, results } = run(map, start, 1);
      expect(report(results[0], 2)?.outcome).toBe('destroyed');
      expect(battalion(after, 2)).toBeUndefined();
      expect(report(results[0], 1)?.outcome).toBe('won');
    }
  });

  const artilleryAt = (x: number) => [0, { x, y: 10 }, { artillery: 30 }] as const;

  it('artillerie : portée 3, aucune riposte, ×1,5 contre une unité qui tient', () => {
    const { map, state } = arena();
    const shot = 30 * types.artillery.attack * march.attack;
    for (const [posture, defense, factor] of [
      ['march', 0.8, 1],
      ['hold', 1.3, 1.5],
    ] as const) {
      const start = withBattalions(map, state, [
        artilleryAt(27),
        [1, { x: 30, y: 10 }, { infantry: 100 }, { posture }],
      ]);
      const { state: after, results } = run(map, start, 1);
      expect(exactLoss(after, 2, 100)).toBeCloseTo(gddLoss(shot * factor, defense), 6);
      expect(men(after, 1)).toBe(30);
      expect(report(results[0], 2)?.shelled).toBe(true);
    }
    const far = withBattalions(map, state, [
      artilleryAt(26),
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    expect(run(map, far, 1).results[0]?.combats).toEqual([]);
  });

  it('artillerie : tir sans cible vue à 30 % (cible cachée en forêt)', () => {
    const { map, state } = arena({ cells: [{ at: { x: 30, y: 10 }, code: 'f' }] });
    const start = withBattalions(map, state, [
      artilleryAt(27),
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    const { state: after } = run(map, start, 1);
    const shot = 30 * types.artillery.attack * march.attack * 0.3;
    expect(exactLoss(after, 2, 100)).toBeCloseTo(gddLoss(shot, 0.8 * 1.4), 6);
  });

  it('artillerie : 40 % de sa part des pertes si escortée (≥ 30 %), sinon 150 %', () => {
    expect(artilleryLossShare(comp({ infantry: 70, artillery: 30 }))).toBe(0.4);
    expect(artilleryLossShare(comp({ infantry: 30, artillery: 70 }))).toBe(0.4);
    expect(artilleryLossShare(comp({ infantry: 20, artillery: 80 }))).toBe(1.5);
    const { map, state } = arena();
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100 }],
      [1, { x: 30, y: 10 }, { infantry: 70, artillery: 30 }],
    ]);
    const { state: after } = run(map, start, 1);
    // Défense moyenne (70 × 1 + 30 × 0,3) / 100 = 0,79 ; pertes × (70 + 30 × 0,4) / 100 = 0,82.
    expect(exactLoss(after, 2, 100)).toBeCloseTo((gddLoss(80, 0.79 * 0.8) * 0.82) / 1, 6);
    const left = battalion(after, 2)?.men;
    expect(left?.artillery).toBeGreaterThanOrEqual(27);
  });

  it('dégâts contre les structures : 100 génie démolissent un pont en 2 tours', () => {
    expect(structureDamagePerTurn(comp({ engineers: 100 }))).toBeCloseTo(100);
    expect(
      gameConfig.buildings.durability.bridge / structureDamagePerTurn(comp({ engineers: 100 })),
    ).toBeCloseTo(2);
    expect(
      structureDamagePerTurn(comp({ artillery: 10, infantry: 10, cavalry: 10, scouts: 20 })),
    ).toBeCloseTo(25 + 3 + 1 + 1);
  });
});

describe('R5 — QG (GDD § Sièges)', () => {
  it('l’infanterie seule ne fait aucune perte à la garnison du QG ; la cavalerie, si', () => {
    const { map, state } = arena();
    const hq = cellIndex(map, HQ_2);
    const infantry = withBattalions(map, state, [[0, HQ_2, { infantry: 100 }]]);
    const { state: afterInfantry } = run(map, infantry, 1);
    expect(afterInfantry.places.find((p) => p.cell === hq)?.garrison).toBe(200);
    const cavalry = withBattalions(map, state, [[0, HQ_2, { cavalry: 100 }]]);
    const { results } = run(map, cavalry, 1);
    const siege = results[0]?.combats.find((c): c is SiegeReport => c.kind === 'siege');
    // 100 × 0,8 × 0,8 (marche) × 80/100 (front bâti) ; défense 1 × 1,5.
    expect(siege?.garrisonLost).toBeCloseTo(gddLoss(64 * 0.8, combat.siege.hqDefenseMultiplier), 6);
    expect(siege).toMatchObject({ defender: 1, attackers: [0], garrisonBefore: 200 });
  });
});

describe('R6 — hasard et reproductibilité', () => {
  const battle = (randomness: boolean, seed: number) => {
    const { map, state } = arena({ randomness, seed });
    const start = withBattalions(map, state, [
      [0, { x: 29, y: 10 }, { infantry: 100, cavalry: 20 }],
      [0, { x: 30, y: 9 }, { infantry: 60 }],
      [1, { x: 30, y: 10 }, { infantry: 100 }],
    ]);
    return run(map, start, 4).state;
  };

  it('même graine, même partie ; graine différente, pertes différentes', () => {
    expect(hashState(battle(true, 11))).toBe(hashState(battle(true, 11)));
    expect(hashState(battle(true, 11))).not.toBe(hashState(battle(true, 12)));
  });

  it('sans hasard : la graine ne change rien et le générateur n’avance pas', () => {
    const a = battle(false, 11);
    const b = battle(false, 12);
    expect(a.battalions).toEqual(b.battalions);
    const { state } = arena({ randomness: false, seed: 11 });
    expect(a.rngState).toBe(state.rngState);
  });

  it('avec hasard : l’état du générateur est sauvé dans l’état de la partie', () => {
    const { state } = arena({ randomness: true, seed: 11 });
    expect(battle(true, 11).rngState).not.toBe(state.rngState);
    expect(battle(true, 11).options.combatRandomness).toBe(true);
  });

  it('un état gelé traverse advanceTurn sans être modifié', () => {
    const { map, state } = arena({ randomness: true });
    const start = deepFreeze(
      withBattalions(map, state, [
        [0, { x: 29, y: 10 }, { infantry: 100 }],
        [0, { x: 27, y: 10 }, { artillery: 20, infantry: 10 }],
        [1, { x: 30, y: 10 }, { infantry: 30 }, { combatStartMen: 100, contactTurns: 2 }],
      ]),
    );
    const copy = JSON.stringify(start);
    const result = advanceTurn(map, start, []);
    expect(JSON.stringify(start)).toBe(copy);
    expect(result.combats.length).toBeGreaterThan(0);
  });
});

describe('R7 — ordres de combat', () => {
  it('posture d’arrivée, condition et lieu de repli', () => {
    const { map, state } = arena({
      places: [{ name: 'Bourg', type: 'town', cell: { x: 10, y: 4 } }],
    });
    const town = { x: 10, y: 4 };
    const owned = {
      ...state,
      owner: state.owner.map((o, c) => (c === cellIndex(map, town) ? 1 : o)),
    };
    const start = withBattalions(map, owned, [[0, { x: 10, y: 10 }, { infantry: 50 }]]);
    const moved = applyOrder(map, start, {
      type: 'move',
      player: P1,
      battalion: 1,
      destination: { x: 14, y: 10 },
      waypoints: [],
      arrivalPosture: 'hold',
      withdraw: { kind: 'ratio', ratio: 2 },
      retreatTo: town,
    });
    if (!moved.ok) throw new Error(moved.error.message);
    expect(battalion(moved.state, 1)).toMatchObject({
      posture: 'march',
      arrivalPosture: 'hold',
      withdraw: { kind: 'ratio', ratio: 2 },
      retreatTo: cellIndex(map, town),
    });
    const after = run(map, moved.state, 1).state;
    expect(battalion(after, 1)).toMatchObject({ posture: 'hold', arrivalPosture: null });

    const bad = (order: Partial<Order>) => {
      const result = applyOrder(map, start, {
        type: 'setWithdraw',
        player: P1,
        battalion: 1,
        withdraw: { kind: 'losses', remainingShare: 0.5 },
        retreatTo: null,
        ...order,
      } as Order);
      return result.ok ? 'ok' : result.error.code;
    };
    expect(bad({})).toBe('ok');
    expect(bad({ withdraw: { kind: 'ratio', ratio: 9 } })).toBe('invalidWithdraw');
    expect(bad({ withdraw: { kind: 'losses', remainingShare: 0.1 } })).toBe('invalidWithdraw');
    expect(bad({ retreatTo: HQ_2 })).toBe('invalidRetreatPlace');
  });

  it('retraite : la posture trace le chemin vers le lieu de repli', () => {
    const { map, state } = arena();
    const start = withBattalions(map, state, [[0, { x: 20, y: 10 }, { infantry: 50 }]]);
    const result = applyOrder(map, start, {
      type: 'setPosture',
      player: P1,
      battalion: 1,
      posture: 'retreat',
    });
    if (!result.ok) throw new Error(result.error.message);
    expect(battalion(result.state, 1)?.path.at(-1)).toBe(cellIndex(map, HQ_1));
  });
});
