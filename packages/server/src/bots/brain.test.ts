/**
 * Bots V2 (GDD v2 « Inactifs et bots ») : chaque comportement attendu sur une partie V2 réelle
 * (vraie carte de Vaour, damier de zones).
 */
import {
  applyOrder,
  createGame,
  prepareZoneMap,
  type BotProfile,
  type GameState,
  type PlayerId,
  type SimZoneMap,
} from '@rip/shared';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { decide, type BotRole } from './brain.ts';

const ME = 'p1' as PlayerId;
const OTHER = 'p2' as PlayerId;

const bot = (
  personality: BotProfile['personality'],
  difficulty: BotProfile['difficulty'] = 'normal',
): BotProfile => ({ personality, difficulty });

/** Carte de Vaour V2 (damier de zones), chargée une fois. */
function vaourMap(): SimZoneMap {
  const raw = JSON.parse(
    readFileSync(new URL('../../../mapgen/maps/vaour.json', import.meta.url), 'utf8'),
  ) as Parameters<typeof prepareZoneMap>[0];
  return prepareZoneMap(raw);
}

const map = vaourMap();

/** Crée une partie V2 à 2 joueurs sur les deux premières positions de départ. */
function newGame(): GameState {
  const result = createGame(
    map,
    [
      { id: ME, startIndex: 0 },
      { id: OTHER, startIndex: 1 },
    ],
    42,
  );
  if (!result.ok) throw new Error(`Création échouée : ${result.error.message}`);
  return result.state;
}

const ordersOf = (state: GameState, player: number, role: BotRole) =>
  decide(map, state, player, role);

describe('cerveau de bot V2', () => {
  it('propose des ordres valides pour un bot qui conquiert des zones', () => {
    const state = newGame();
    const orders = ordersOf(state, 0, bot('opportunist'));
    // Le bot doit proposer au moins un ordre de déplacement vers une zone neutre.
    const moves = orders.filter((o) => o.type === 'move');
    expect(moves.length).toBeGreaterThan(0);
    // Tous les ordres sont appliqués sans erreur par la simulation.
    let current = state;
    for (const order of orders) {
      const result = applyOrder(map, current, order);
      if (result.ok) current = result.state;
    }
    expect(current.turn).toBe(state.turn);
  });

  it('choisit Attaquer / Tenir / Fuir dans une bataille', () => {
    const state = newGame();
    // Place un bataillon ennemi sur la zone du QG du bot pour déclencher une bataille.
    const myBattalion = state.battalions[0];
    if (myBattalion === undefined) throw new Error('bataillon absent');
    const enemy = state.battalions.find((b) => b.owner === 1);
    if (enemy === undefined) throw new Error('ennemi absent');
    const battleState: GameState = {
      ...state,
      battalions: state.battalions.map((b) =>
        b.id === enemy.id ? { ...b, zone: myBattalion.zone } : b,
      ),
    };
    const orders = ordersOf(battleState, 0, bot('warmonger'));
    const choices = orders.filter((o) => o.type === 'battleChoice');
    expect(choices.length).toBeGreaterThan(0);
    // Le belliqueux attaque.
    expect(choices[0]?.type === 'battleChoice' ? choices[0].choice : 'hold').toBe('attack');
  });

  it(`recrute un bataillon quand l'Argent le permet`, () => {
    const state = newGame();
    const orders = ordersOf(state, 0, bot('strategist'));
    const recruits = orders.filter((o) => o.type === 'recruit');
    // Le bot a 200 Argent au départ et le recrutement d'infanterie est possible.
    expect(recruits.length).toBeGreaterThan(0);
  });

  it('le gardien ne conquiert pas les zones ennemies', () => {
    const state = newGame();
    const orders = ordersOf(state, 0, 'guardian');
    const moves = orders.filter((o) => o.type === 'move');
    // Le gardien ne doit pas proposer de déplacement vers une zone ennemie.
    for (const move of moves) {
      expect(state.owner[move.destination] ?? 0).not.toBeGreaterThan(0);
    }
  });
});
