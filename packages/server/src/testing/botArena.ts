/**
 * États fabriqués pour les tests des bots, sur la vraie carte de Vaour : quatre joueurs, chacun
 * maître d'une zone de Voronoï pondérée autour de son QG (un poids plus fort, une plus grande
 * part). Au-delà de `reach` cellules d'un QG, le terrain reste neutre.
 */
import {
  cellCoord,
  cellDistance,
  cellIndex,
  createGame,
  emptyComposition,
  freshCombatFields,
  viewFor,
  type BattalionState,
  type Composition,
  type GameState,
  type GameView,
  type PactKind,
  type PlayerId,
} from '@rip/shared';
import { map, validHq } from './harness.ts';

export const IDS = ['p1', 'p2', 'p3', 'p4'] as PlayerId[];

/** QG des quatre joueurs, aux quatre coins du centre de la carte. */
export const HQS: number[] = (() => {
  const cells: number[] = [];
  for (const from of [
    { x: 40, y: 40 },
    { x: 95, y: 40 },
    { x: 40, y: 95 },
    { x: 95, y: 95 },
  ]) {
    cells.push(cellIndex(map, validHq(from, cells)));
  }
  return cells;
})();

export interface ArenaOptions {
  /** Poids de chaque joueur dans le partage du territoire (1 par défaut). */
  readonly weights?: readonly number[];
  /** Cellules au-delà desquelles le terrain reste neutre (distance pondérée). */
  readonly reach?: number;
  readonly turn?: number;
}

export function botArena(options: ArenaOptions = {}): GameState {
  const created = createGame(
    map,
    HQS.map((hq, i) => ({ id: IDS[i] ?? ('' as PlayerId), hq: cellCoord(map, hq) })),
    11,
  );
  if (!created.ok) throw new Error(created.error.message);
  const weights = options.weights ?? [1, 1, 1, 1];
  const reach = options.reach ?? Infinity;
  const owner = map.terrain.map((terrain, cell) => {
    if (terrain === 'river') return 0;
    let best = 0;
    let bestScore = Infinity;
    for (const [i, hq] of HQS.entries()) {
      const score = cellDistance(map, cell, hq) / (weights[i] ?? 1);
      if (score < bestScore) {
        bestScore = score;
        best = i + 1;
      }
    }
    return bestScore > reach ? 0 : best;
  });
  return { ...created.state, owner, turn: options.turn ?? created.state.turn };
}

export function withPact(state: GameState, a: number, b: number, kind: PactKind): GameState {
  const [x, y] = a < b ? [a, b] : [b, a];
  return {
    ...state,
    diplomacy: {
      ...state.diplomacy,
      pacts: [
        ...state.diplomacy.pacts.filter((p) => !(p.a === x && p.b === y)),
        { a: x, b: y, kind, since: 0, endsAt: -1 },
      ],
    },
  };
}

export function withProposal(
  state: GameState,
  from: number,
  to: number,
  kind: PactKind,
): GameState {
  return {
    ...state,
    diplomacy: {
      ...state.diplomacy,
      proposals: [...state.diplomacy.proposals, { from, to, kind, turn: state.turn }],
    },
  };
}

export const comp = (partial: Partial<Composition>): Composition => ({
  ...emptyComposition(),
  ...partial,
});

/** Ajoute un bataillon fabriqué (immobile, en marche) au joueur `owner`. */
export function withBattalion(
  state: GameState,
  owner: number,
  cell: number,
  men: Partial<Composition>,
  extra: Partial<BattalionState> = {},
): GameState {
  const id = state.nextBattalionId;
  const battalion: BattalionState = {
    id,
    owner,
    men: comp(men),
    cell,
    path: [],
    progress: 0,
    posture: 'march',
    experience: 0,
    disorganization: 0,
    holdTurns: 0,
    ...freshCombatFields(),
    ...extra,
  };
  return { ...state, battalions: [...state.battalions, battalion], nextBattalionId: id + 1 };
}

export const viewOf = (state: GameState, player: number): GameView =>
  viewFor(map, state, IDS[player] ?? null);
