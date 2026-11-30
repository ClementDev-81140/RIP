/**
 * Bots (jalon M9) : chaque comportement attendu sur un état fabriqué (vraie carte de Vaour, quatre
 * joueurs en zones de Voronoï pondérées, voir `testing/botArena.ts`).
 */
import {
  advanceTurn,
  applyOrder,
  cellIndex,
  decodeRuns,
  gameConfig,
  territoryShare,
  type BotProfile,
  type GameState,
  type Order,
  type PlayerId,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import {
  botArena,
  HQS,
  IDS,
  viewOf,
  withBattalion,
  withPact,
  withProposal,
} from '../testing/botArena.ts';
import { map } from '../testing/harness.ts';
import { decide, type BotOrder, type BotRole } from './brain.ts';

const ME = 'p1' as PlayerId;

const bot = (
  personality: BotProfile['personality'],
  difficulty: BotProfile['difficulty'] = 'normal',
): BotProfile => ({ personality, difficulty });

const ordersOf = (state: GameState, player: number, role: BotRole) =>
  decide(map, viewOf(state, player), role);
const ofType = <T extends BotOrder['type']>(orders: readonly BotOrder[], type: T) =>
  orders.filter((o): o is Extract<BotOrder, { type: T }> => o.type === type);
const ownerAt = (state: GameState, cell: { x: number; y: number }) =>
  state.owner[cellIndex(map, cell)] ?? 0;

/** Un bataillon de `owner` posé sur une cellule de `zone`, à `steps` cellules de son QG. */
function cellOf(state: GameState, zone: number, near = HQS[zone] ?? 0, steps = 3): number {
  for (let d = steps; d < 40; d++) {
    for (const cell of [near + d, near - d, near + d * map.width, near - d * map.width]) {
      if (state.owner[cell] === zone + 1 && map.neutralCost[cell] !== null) return cell;
    }
  }
  throw new Error('Aucune cellule dans la zone.');
}

describe('bot gardien', () => {
  it('n’attaque pas, ne signe ni ne rompt rien, et défend le lieu menacé', () => {
    let state = botArena();
    state = withPact(state, 0, 1, 'nonAggression');
    state = withProposal(state, 2, 0, 'alliance');
    // Un bataillon à lui près du QG, et un ennemi qui approche du QG.
    state = withBattalion(state, 0, cellOf(state, 0, HQS[0], 6), { infantry: 50 });
    state = withBattalion(state, 3, cellOf(state, 0, HQS[0], 4), { infantry: 80 });
    state = { ...state, players: state.players.map((p) => ({ ...p, money: 500, reserve: 300 })) };
    const orders = ordersOf(state, 0, 'guardian');
    expect(ofType(orders, 'expand')).toEqual([]);
    expect(ofType(orders, 'proposePact')).toEqual([]);
    expect(ofType(orders, 'answerPact')).toEqual([]);
    expect(ofType(orders, 'breakPact')).toEqual([]);
    const moves = ofType(orders, 'move');
    expect(moves).toHaveLength(1);
    expect(moves[0]?.destination).toEqual(map.width > 0 ? expect.any(Object) : null);
    expect(ownerAt(state, moves[0]?.destination ?? { x: 0, y: 0 })).toBe(1);
    expect(moves[0]?.arrivalPosture).toBe('hold');
    // Menacé, il recrute de quoi tenir.
    expect(ofType(orders, 'recruit')).toHaveLength(1);
  });

  it('sur 20 tours face à trois bellicistes, aucun ordre offensif', () => {
    let state = botArena({ reach: 18 });
    const roles: BotRole[] = [
      'guardian',
      bot('warmonger', 'hard'),
      bot('warmonger'),
      bot('warmonger', 'easy'),
    ];
    for (let turn = 0; turn < 20; turn++) {
      const orders: Order[] = [];
      for (const [i, role] of roles.entries()) {
        const id = IDS[i];
        if (!id) continue;
        const mine = ordersOf(state, i, role);
        if (role === 'guardian') {
          const owned = decodeRuns(viewOf(state, 0).ownerRuns, map.size);
          for (const order of mine) {
            expect(['move', 'setPosture', 'recruit']).toContain(order.type);
            if (order.type === 'move') expect(owned?.[cellIndex(map, order.destination)]).toBe(1);
          }
        }
        // Comme le serveur : seuls les ordres valides partent.
        let preview = state;
        for (const message of mine) {
          const order = { ...message, player: id } as Order;
          const result = applyOrder(map, preview, order);
          if (result.ok) {
            preview = result.state;
            orders.push(order);
          }
        }
      }
      state = advanceTurn(map, state, orders).state;
      if (state.outcome) break;
    }
    expect(state.turn).toBeGreaterThan(5);
  });
});

describe('personnalités', () => {
  it('le pacifiste accepte tout, propose des PNA et ne trahit jamais, même près du seuil', () => {
    let state = botArena({ weights: [3, 1, 1, 1] });
    expect(territoryShare(state, ME)).toBeGreaterThan(0.6);
    state = withPact(state, 0, 1, 'alliance');
    state = withProposal(state, 2, 0, 'alliance');
    const orders = ordersOf(state, 0, bot('pacifist'));
    expect(ofType(orders, 'answerPact')).toEqual([
      { type: 'answerPact', from: 'p3', accept: true },
    ]);
    expect(ofType(orders, 'breakPact')).toEqual([]);
    expect(ofType(orders, 'proposePact')).toEqual([
      { type: 'proposePact', to: 'p4', pact: 'nonAggression' },
    ]);
    // Il ne pousse qu'en terrain neutre.
    for (const push of ofType(orders, 'expand')) expect(ownerAt(state, push.target)).toBe(0);
  });

  it('l’opportuniste trahit son allié près du seuil de victoire, pas avant', () => {
    const near = withPact(botArena({ weights: [3, 1, 1, 1] }), 0, 1, 'alliance');
    const share = territoryShare(near, ME);
    const threshold = gameConfig.victory.thresholds[0].territoryShare;
    expect(share).toBeGreaterThanOrEqual(
      gameConfig.bots.personalities.opportunistBetrayAt * threshold,
    );
    const orders = ordersOf(near, 0, bot('opportunist'));
    expect(ofType(orders, 'breakPact')).toEqual([
      { type: 'breakPact', with: 'p2', mode: 'betray' },
    ]);
    // Puis il pousse chez sa victime.
    expect(ofType(orders, 'expand').map((o) => ownerAt(near, o.target))).toEqual([2, 2]);

    const far = withPact(botArena(), 0, 1, 'alliance');
    expect(ofType(ordersOf(far, 0, bot('opportunist')), 'breakPact')).toEqual([]);
  });

  it('le belliqueux refuse les pactes et attaque le voisin le plus faible', () => {
    let state = botArena({ weights: [1.2, 0.7, 1, 1.1] });
    state = withProposal(state, 1, 0, 'nonAggression');
    state = withBattalion(state, 0, cellOf(state, 0), { infantry: 80 });
    const orders = ordersOf(state, 0, bot('warmonger'));
    expect(ofType(orders, 'answerPact')).toEqual([
      { type: 'answerPact', from: 'p2', accept: false },
    ]);
    expect(ofType(orders, 'proposePact')).toEqual([]);
    expect(ofType(orders, 'expand').map((o) => ownerAt(state, o.target))).toEqual([2, 2]);
    const [move] = ofType(orders, 'move');
    expect(move && ownerAt(state, move.destination)).toBe(2);
  });

  it('le stratège forme une coalition contre le meneur et le quitte loyalement', () => {
    let state = botArena({ weights: [1, 2.5, 1, 1] });
    state = withPact(state, 0, 1, 'alliance');
    state = withProposal(state, 1, 0, 'nonAggression');
    state = withProposal(state, 2, 0, 'nonAggression');
    const orders = ordersOf(state, 0, bot('strategist'));
    // Refuse le meneur (p2), accepte les autres.
    expect(ofType(orders, 'answerPact')).toEqual([
      { type: 'answerPact', from: 'p2', accept: false },
      { type: 'answerPact', from: 'p3', accept: true },
    ]);
    // Alliance proposée à celui qui n'a encore rien proposé, jamais au meneur.
    expect(ofType(orders, 'proposePact')).toEqual([
      { type: 'proposePact', to: 'p4', pact: 'alliance' },
    ]);
    expect(ofType(orders, 'breakPact')).toEqual([
      { type: 'breakPact', with: 'p2', mode: 'downgrade' },
    ]);

    // Sans pacte avec lui, il le prend pour cible.
    const free = botArena({ weights: [1, 2.5, 1, 1] });
    expect(
      ofType(ordersOf(free, 0, bot('strategist')), 'expand').map((o) => ownerAt(free, o.target)),
    ).toEqual([2, 2]);
  });
});

describe('difficulté : qualité militaire seulement', () => {
  const rich = (state: GameState) => ({
    ...state,
    players: state.players.map((p) => ({ ...p, money: 1000, reserve: 400 })),
  });

  it('facile : infanterie seule et charge ; difficile : cavalerie et repli sur le rapport de force', () => {
    const state = rich(withBattalion(botArena(), 0, cellOf(botArena(), 0), { infantry: 30 }));
    const easy = ordersOf(state, 0, bot('warmonger', 'easy'));
    const hard = ordersOf(state, 0, bot('warmonger', 'hard'));
    const [easyRecruit] = ofType(easy, 'recruit');
    const [hardRecruit] = ofType(hard, 'recruit');
    expect(easyRecruit?.men.cavalry).toBe(0);
    expect(easyRecruit?.men.infantry).toBeGreaterThan(0);
    expect(hardRecruit?.men.cavalry).toBeGreaterThan(0);
    // Pas d'atelier : l'artillerie revient à l'infanterie.
    expect(hardRecruit?.men.artillery).toBe(0);
    // 30 hommes : assez pour le facile, trop peu pour le difficile.
    expect(ofType(easy, 'move')[0]?.arrivalPosture).toBe('charge');
    expect(ofType(hard, 'move')).toEqual([]);
  });

  it('difficile : regroupe deux bataillons de la même cellule', () => {
    const cell = cellOf(botArena(), 0);
    let state = withBattalion(botArena(), 0, cell, { infantry: 30 });
    state = withBattalion(state, 0, cell, { infantry: 40 });
    expect(ofType(ordersOf(state, 0, bot('pacifist', 'hard')), 'merge')).toEqual([
      { type: 'merge', battalion: 1, into: 2 },
    ]);
    expect(ofType(ordersOf(state, 0, bot('pacifist', 'easy')), 'merge')).toEqual([]);
  });

  it('même personnalité, difficultés différentes : même diplomatie', () => {
    let state = withPact(botArena({ weights: [3, 1, 1, 1] }), 0, 1, 'alliance');
    state = withProposal(state, 2, 0, 'nonAggression');
    const diplomacy = (o: BotOrder) => ['answerPact', 'proposePact', 'breakPact'].includes(o.type);
    for (const personality of ['pacifist', 'opportunist', 'warmonger', 'strategist'] as const) {
      const easy = ordersOf(state, 0, bot(personality, 'easy')).filter(diplomacy);
      const hard = ordersOf(state, 0, bot(personality, 'hard')).filter(diplomacy);
      expect(hard).toEqual(easy);
    }
  });
});

describe('un bot ne triche pas', () => {
  it('un ennemi hors de sa vue ne change rien à ses ordres', () => {
    const base = botArena();
    // Un bataillon ennemi au fond de la zone du joueur 4, loin de toute troupe du joueur 1.
    const hidden = withBattalion(base, 3, cellOf(base, 3, HQS[3], 8), { infantry: 90 });
    expect(viewOf(hidden, 0).seen).toEqual([]);
    for (const role of ['guardian', bot('warmonger', 'hard'), bot('strategist')] as BotRole[]) {
      expect(ordersOf(hidden, 0, role)).toEqual(ordersOf(base, 0, role));
    }
  });
});
