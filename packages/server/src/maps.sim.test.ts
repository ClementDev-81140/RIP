/**
 * Parties de bots sur chaque carte (jalon M10-bis) : 36 tours à 2 et à 4 joueurs, QG posés par le
 * placement automatique du serveur, ordres validés comme ceux d'un humain (même chemin que
 * `RoomManager.submit` : chaque ordre est appliqué à l'état du tour plus les ordres déjà acceptés
 * du joueur). Les cartes sont lues dans `packages/mapgen/maps/`.
 */
import {
  advanceTurn,
  applyOrder,
  autoPlaceHqs,
  cellCoord,
  createGame,
  gameConfig,
  isGameOver,
  viewFor,
  type BotProfile,
  type GameState,
  type Order,
  type PlayerId,
  type TurnResult,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { decide } from './bots/brain.ts';
import { loadMap } from './map.ts';

const MAPS = ['vaour', 'saint-antonin', 'gresigne'] as const;

const PROFILES: BotProfile[] = [
  { personality: 'warmonger', difficulty: 'hard' },
  { personality: 'opportunist', difficulty: 'normal' },
  { personality: 'strategist', difficulty: 'normal' },
  { personality: 'pacifist', difficulty: 'easy' },
];

interface BotGame {
  readonly state: GameState;
  readonly turns: number;
  /** Ordres envoyés par les bots et acceptés par la validation. */
  readonly accepted: number;
  readonly rejectedAtResolution: number;
}

function playBots(mapId: (typeof MAPS)[number], players: number, seed: number): BotGame {
  const map = loadMap(new URL(`../../mapgen/maps/${mapId}.json`, import.meta.url));
  const hqs = autoPlaceHqs(
    map,
    Array.from({ length: players }, () => null),
    seed,
  );
  const setups = hqs.map((cell, i) => {
    if (cell === null) throw new Error(`${mapId} : pas de place pour le QG ${String(i + 1)}.`);
    return { id: `p${String(i + 1)}` as PlayerId, hq: cellCoord(map, cell) };
  });
  const created = createGame(map, setups, seed);
  if (!created.ok) throw new Error(created.error.message);
  let state = created.state;
  let last: TurnResult | null = null;
  let accepted = 0;
  let rejectedAtResolution = 0;
  let turns = 0;
  while (!isGameOver(state) && turns < gameConfig.clock.turnsPerGame + 1) {
    const orders: Order[] = [];
    for (const [index, setup] of setups.entries()) {
      const view = viewFor(map, state, setup.id, last?.tracks, last?.combats, last?.structures);
      let preview = state;
      for (const message of decide(map, view, PROFILES[index] ?? 'guardian')) {
        const order: Order = { ...message, player: setup.id };
        const result = applyOrder(map, preview, order);
        if (result.ok) {
          preview = result.state;
          orders.push(order);
          accepted++;
        }
      }
    }
    last = advanceTurn(map, state, orders);
    rejectedAtResolution += last.rejected.length;
    state = last.state;
    turns++;
  }
  return { state, turns, accepted, rejectedAtResolution };
}

const cellsOf = (state: GameState, player: number) =>
  state.owner.filter((owner) => owner === player + 1).length;

describe('parties de bots sur chaque carte', () => {
  for (const mapId of MAPS) {
    for (const players of [2, 4]) {
      it(`${mapId}, ${String(players)} bots : la partie va jusqu’au bout`, () => {
        const game = playBots(mapId, players, 20_261_128 + players);
        expect(isGameOver(game.state)).toBe(true);
        expect(game.turns).toBeLessThanOrEqual(gameConfig.clock.turnsPerGame);
        // Chaque bot a joué et gagné du terrain au-delà de son territoire de départ.
        expect(game.accepted).toBeGreaterThan(players * 10);
        const start = gameConfig.start.territoryCells;
        const cells = game.state.players.map((_, i) => cellsOf(game.state, i));
        expect(Math.max(...cells)).toBeGreaterThan(start * 2);
        expect(['threshold', 'allHqs', 'lastStanding', 'ranking']).toContain(
          game.state.outcome?.reason,
        );
      }, 120_000);
    }
  }

  it('saint-antonin, 4 bots : même graine, même partie', () => {
    const a = playBots('saint-antonin', 4, 7);
    const b = playBots('saint-antonin', 4, 7);
    expect(b.state.owner).toEqual(a.state.owner);
    expect(b.state.outcome).toEqual(a.state.outcome);
  }, 120_000);
});
