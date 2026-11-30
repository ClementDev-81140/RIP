/**
 * Champs de diplomatie et de victoire d'une vue de test (jalon M8) : aucun pacte, aucune issue.
 * Sert aux vues fabriquées des tests du client.
 */
import type { GamePlayerView, GameView } from '@rip/shared';

export const noDiplomacy: Pick<
  GameView,
  'spectator' | 'allies' | 'diplomacy' | 'log' | 'outcome' | 'victory'
> = {
  spectator: false,
  allies: [],
  diplomacy: {
    pacts: [],
    betrayals: [0, 0],
    proposals: [],
    nextProposalTurns: [],
    cooldowns: [],
    modifiers: [],
    graces: [],
    allowance: { money: 0, troops: 0 },
  },
  log: [],
  outcome: null,
  victory: {
    threshold: 0.75,
    next: { share: 0.6, fromTurn: 19 },
    turnsLeft: 30,
    alertShares: [0.85, 0.95],
  },
};

/** Champs M8 d'un joueur de la vue : en jeu, sans trahison ni pacte. */
export const playerDefaults: Pick<
  GamePlayerView,
  'eliminatedTurn' | 'lastStand' | 'betrayals' | 'relation' | 'inactive'
> = { eliminatedTurn: -1, lastStand: -1, betrayals: 0, relation: 'none', inactive: false };
