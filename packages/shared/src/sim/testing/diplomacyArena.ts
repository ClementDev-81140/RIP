/**
 * Terrain de test de la diplomatie (jalon M8) : plaine de 60 × 41, Vaour neutre au centre, trois
 * joueurs. Le joueur 0 tient x < 20, le joueur 1 x ≥ 40, le joueur 2 le bas du milieu
 * (20 ≤ x < 40, y ≥ 26) ; le haut du milieu est neutre. Exclu du build.
 */
import { emptyComposition } from '../battalions.ts';
import { freshCombatFields } from '../battalionOrders.ts';
import { createGame } from '../createGame.ts';
import { cellIndex, type SimMap } from '../simMap.ts';
import type {
  BattalionState,
  Composition,
  GameState,
  Order,
  Pact,
  PactKind,
  TurnResult,
} from '../state.ts';
import { advanceTurn } from '../turn.ts';
import type { CellCoord, PlayerId } from '../../types.ts';
import { fabricatedMap, type FabricatedPlace } from './fabricatedMap.ts';

export const PLAYERS = ['p1', 'p2', 'p3'] as PlayerId[];
export const [A, B, C] = PLAYERS as [PlayerId, PlayerId, PlayerId];
export const WIDTH = 60;
export const HEIGHT = 41;
const HQS: CellCoord[] = [
  { x: 3, y: 10 },
  { x: 56, y: 10 },
  { x: 30, y: 38 },
];
const VAOUR: FabricatedPlace = { name: 'Vaour', type: 'vaour', cell: { x: 30, y: 20 } };

export const comp = (partial: Partial<Composition>): Composition => ({
  ...emptyComposition(),
  ...partial,
});

/** Zone de chaque joueur (indice + 1), 0 neutre. */
export function zoneOf(x: number, y: number): number {
  if (x < 20) return 1;
  if (x >= 40) return 2;
  return y >= 26 ? 3 : 0;
}

export interface ArenaOptions {
  readonly places?: readonly FabricatedPlace[];
  readonly randomness?: boolean;
  /** Terrain particulier de quelques cellules. */
  readonly cells?: readonly { readonly at: CellCoord; readonly code: string }[];
}

export function arena(options: ArenaOptions = {}): { map: SimMap; state: GameState } {
  const rows = Array.from({ length: HEIGHT }, (_, y) =>
    Array.from(
      { length: WIDTH },
      (_, x) => options.cells?.find((c) => c.at.x === x && c.at.y === y)?.code ?? '.',
    ).join(''),
  );
  const map = fabricatedMap(rows, [VAOUR, ...(options.places ?? [])]);
  const created = createGame(
    map,
    PLAYERS.map((id, i) => ({ id, hq: HQS[i] ?? { x: 0, y: 0 } })),
    7,
    { combatRandomness: options.randomness ?? false },
  );
  if (!created.ok) throw new Error(created.error.message);
  const vaour = cellIndex(map, VAOUR.cell);
  const owner = map.terrain.map((terrain, cell) =>
    terrain === 'river' || cell === vaour ? 0 : zoneOf(cell % WIDTH, Math.floor(cell / WIDTH)),
  );
  return { map, state: { ...created.state, owner } };
}

type Extra = Partial<Omit<BattalionState, 'id' | 'owner' | 'men' | 'cell'>>;

/** Ajoute des bataillons fabriqués, dans l'ordre (identifiants 1, 2, 3…). */
export function withBattalions(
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

/** Pose un pacte directement dans l'état (mise en place d'un test). */
export function withPact(state: GameState, x: number, y: number, kind: PactKind): GameState {
  const [a, b] = x < y ? [x, y] : [y, x];
  const pact: Pact = { a, b, kind, since: state.turn, endsAt: -1 };
  return {
    ...state,
    diplomacy: {
      ...state.diplomacy,
      pacts: [...state.diplomacy.pacts.filter((p) => p.a !== a || p.b !== b), pact].sort(
        (p, q) => p.a - q.a || p.b - q.b,
      ),
    },
  };
}

export function run(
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

export const battalionOf = (state: GameState, id: number) =>
  state.battalions.find((b) => b.id === id);
