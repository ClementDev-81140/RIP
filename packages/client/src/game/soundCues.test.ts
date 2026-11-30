import type { GameView } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { turnSound } from './soundCues.ts';

/** Vue réduite aux champs que lit `turnSound` (joueur 0). */
const view = (turn: number, extra: Partial<Record<'combats' | 'outcome', unknown>> = {}) =>
  ({ turn, own: { index: 0 }, combats: [], outcome: null, ...extra }) as unknown as GameView;

const battle = (owner: number, enemies: number[]) => ({ kind: 'battalion', owner, enemies });
const siege = (defender: number, attackers: number[]) => ({ kind: 'siege', defender, attackers });
const outcome = (winner: number) => ({ winner, reason: 'threshold', turn: 20, ranking: [] });

describe('sons de tour (jalon M10)', () => {
  it('ne joue rien à la première vue ni pour une vue du même tour', () => {
    expect(turnSound(null, view(3))).toBeNull();
    expect(turnSound(view(3), view(3))).toBeNull();
  });

  it('joue le début de tour, ou le contact quand un de ses bataillons ou lieux se bat', () => {
    expect(turnSound(view(3), view(4))).toBe('turn');
    expect(turnSound(view(3), view(4, { combats: [battle(0, [2])] }))).toBe('contact');
    expect(turnSound(view(3), view(4, { combats: [battle(2, [0])] }))).toBe('contact');
    expect(turnSound(view(3), view(4, { combats: [siege(0, [1])] }))).toBe('contact');
    expect(turnSound(view(3), view(4, { combats: [siege(1, [0, 2])] }))).toBe('contact');
    // Combat entre deux autres joueurs, vu de loin : pas de contact.
    expect(turnSound(view(3), view(4, { combats: [battle(1, [2])] }))).toBe('turn');
  });

  it('joue la victoire au joueur qui gagne, le début de tour aux autres', () => {
    expect(turnSound(view(19), view(20, { outcome: outcome(0) }))).toBe('victory');
    expect(turnSound(view(19), view(20, { outcome: outcome(1) }))).toBe('turn');
    // La victoire passe avant le contact du même tour.
    expect(turnSound(view(19), view(20, { outcome: outcome(0), combats: [battle(0, [1])] }))).toBe(
      'victory',
    );
  });
});
