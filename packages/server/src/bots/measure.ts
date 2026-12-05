/** Mesure reproductible de parties entre bots V2, sans ajustement des règles ou des constantes. */
import { advanceTurn, createGame, viewFor, type PlayerId, type MapId } from '@rip/shared';
import { loadMap } from '../map.ts';
import { decide } from './brain.ts';

const ids: readonly MapId[] = ['vaour', 'saint-antonin', 'gresigne'];
const seeds = [1, 42, 99];
const maximumTurns = 1000;
const role = { personality: 'warmonger', difficulty: 'normal' } as const;
const players = [
  { id: 'bot-a' as PlayerId, startIndex: 0 },
  { id: 'bot-b' as PlayerId, startIndex: 1 },
];

for (const id of ids) {
  const map = loadMap(id);
  for (const seed of seeds) {
    const setup = createGame(map, players, seed);
    if (!setup.ok) throw new Error(setup.error.message);
    let state = setup.state;
    let rejected = 0;
    const start = performance.now();
    while (!state.outcome && state.turn < maximumTurns) {
      const orders = players.flatMap((player) => decide(map, viewFor(map, state, player.id), role));
      const turn = advanceTurn(map, state, orders);
      rejected += turn.rejected.length;
      state = turn.state;
    }
    console.log(
      JSON.stringify({
        map: id,
        seed,
        turn: state.turn,
        reason: state.outcome?.reason ?? null,
        winner: state.outcome?.winner ?? null,
        rejected,
        elapsedMs: Math.round(performance.now() - start),
      }),
    );
  }
}
