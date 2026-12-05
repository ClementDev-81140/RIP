/**
 * Non-régression de l'étape A (mission V2) : un ordre ne doit être appliqué qu'une seule fois,
 * au moment de la résolution du tour (`advanceTurn`). `order()` et la boucle des bots valident
 * l'ordre sur un état prévisionnel (ordres déjà en attente du joueur appliqués) sans jamais
 * écrire `room.state` ; seul `advanceTurn` modifie l'état. Avant la correction, `order()` et la
 * boucle des bots écrivaient `room.state = applyOrder(...)` puis stockaient l'ordre dans
 * `pending`, si bien que `advanceTurn` ré-appliquait chaque ordre → coût et recrue doublés.
 */
import { describe, expect, it } from 'vitest';
import { type BattalionType, gameConfig } from '@rip/shared';
import { DEFAULT_ROOM, Harness, TURN_MS } from './testing/harness.ts';

type Comp = Record<BattalionType, number>;

function startGame(h: Harness): { a: string; b: string } {
  const a = h.connect();
  h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM });
  const roomId = h.last(a, 'session')?.roomId ?? '';
  const b = h.connect();
  h.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
  h.send(a, { type: 'launch' });
  h.send(a, { type: 'chooseStart', startIndex: 0 });
  h.send(a, { type: 'setReady', ready: true });
  h.send(b, { type: 'chooseStart', startIndex: 1 });
  h.send(b, { type: 'setReady', ready: true });
  return { a, b };
}

function costOf(men: Comp): number {
  let cost = 0;
  for (const type of Object.keys(men) as BattalionType[]) {
    cost += men[type] * gameConfig.v2.battalions.types[type].moneyCost;
  }
  return cost;
}

describe(`étapes A — un ordre n'est appliqué qu'une fois (à la résolution)`, () => {
  it('un recrutement coûte son prix une seule fois et la recrue apparaît à la résolution', () => {
    // Témoin : partie identique sans aucun ordre.
    const control = new Harness();
    const { a: ca } = startGame(control);
    const controlBefore = control.game(ca).battalions.length;
    const controlOwnBefore = control.game(ca).own;
    if (controlOwnBefore === null) throw new Error('vue propre absente');
    const controlMoneyBefore = controlOwnBefore.money;
    control.advance(TURN_MS);
    const controlAfter = control.game(ca).battalions.length;
    const controlOwnAfter = control.game(ca).own;
    if (controlOwnAfter === null) throw new Error('vue propre absente');
    const controlMoneyAfter = controlOwnAfter.money;

    // Partie testée : un seul recrutement.
    const h = new Harness();
    const { a } = startGame(h);
    const game0 = h.game(a);
    const own0 = game0.own;
    if (own0 === null) throw new Error('vue propre absente');
    const before = game0.battalions.length;
    const moneyBefore = own0.money;
    const self0 = game0.players[own0.index];
    if (self0 === undefined) throw new Error('joueur absent de la vue');
    const hq = self0.hqZone;
    const men: Comp = { infantry: 100, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 };
    h.send(a, { type: 'recruit', men, at: hq });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.advance(TURN_MS);
    const game1 = h.game(a);
    const own1 = game1.own;
    if (own1 === null) throw new Error('vue propre absente');
    const after = game1.battalions.length;
    const moneyAfter = own1.money;

    // La recrue apparaît une seule fois (pas de double application).
    expect(after).toBe(before + 1);
    expect(controlAfter).toBe(controlBefore);

    // Le coût n'est prélevé qu'une fois : l'écart de trésorerie par rapport au témoin vaut
    // exactement le coût d'un recrutement (les revenus de territoire sont identiques).
    expect(moneyBefore).toBe(controlMoneyBefore);
    expect(controlMoneyAfter - moneyAfter).toBeCloseTo(costOf(men), 6);
  });

  it('deux recrutements dépassant l’argent voient le second refusé', () => {
    const h = new Harness();
    const { a } = startGame(h);
    const game0 = h.game(a);
    const own0 = game0.own;
    if (own0 === null) throw new Error('vue propre absente');
    const self0 = game0.players[own0.index];
    if (self0 === undefined) throw new Error('joueur absent de la vue');
    const hq = self0.hqZone;
    // 30 cavaliers = 120 (moneyCost 4 en v2) ; l'argent de départ est de 200 : un seul passe, pas deux.
    const men: Comp = { infantry: 0, cavalry: 30, scouts: 0, engineers: 0, artillery: 0 };
    expect(costOf(men)).toBeLessThanOrEqual(own0.money);
    expect(2 * costOf(men)).toBeGreaterThan(own0.money);

    h.send(a, { type: 'recruit', men, at: hq });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.send(a, { type: 'recruit', men, at: hq });
    const second = h.last(a, 'order');
    expect(second?.result).toBe('rejected');
    if (second === undefined || second.result !== 'rejected')
      throw new Error('second not rejected');
    expect(second.code).toBe('noMoney');

    // Résolution : un seul recrutement a été retenu → une seule recrue.
    h.advance(TURN_MS);
    expect(h.game(a).battalions.length).toBe(game0.battalions.length + 1);
  });

  it('un déplacement n’est appliqué qu’une fois (pas de bataillon dupliqué)', () => {
    const h = new Harness();
    const { a } = startGame(h);
    const game0 = h.game(a);
    const battalion = game0.battalions[0];
    if (battalion === undefined) throw new Error('aucun bataillon de départ');
    const target = battalion.zone + 1;
    h.send(a, {
      type: 'move',
      battalion: battalion.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'hold',
      fleeThreshold: 0.4,
    });
    expect(h.last(a, 'order')?.result).toBe('accepted');

    h.advance(TURN_MS);
    const game1 = h.game(a);
    const moved = game1.battalions.find((b) => b.id === battalion.id);
    // Le bataillon existe toujours (aucune duplication) et a bien été déplacé : il a changé de zone
    // (arrivée) ou conserve un itinéraire (toujours en route). Pas de double application.
    expect(moved).toBeDefined();
    if (moved === undefined) throw new Error('bataillon déplacé introuvable');
    expect(moved.zone !== battalion.zone || moved.path.length > 0).toBe(true);
    expect(game1.battalions.length).toBe(game0.battalions.length);
  });
});
