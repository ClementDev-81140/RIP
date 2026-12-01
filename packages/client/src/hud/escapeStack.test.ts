import { describe, expect, it } from 'vitest';
import { EscapeStack } from './escapeStack.ts';

describe('Échap : le plus récent d’abord', () => {
  it('ferme dans l’ordre inverse des ouvertures, un panneau par appui', () => {
    const stack = new EscapeStack();
    const closed: string[] = [];
    stack.push(() => closed.push('bâtir'));
    stack.push(() => closed.push('diplomatie'));
    stack.push(() => closed.push('placement'));
    expect(stack.closeTop()).toBe(true);
    expect(closed).toEqual(['placement']);
    expect(stack.closeTop()).toBe(true);
    expect(stack.closeTop()).toBe(true);
    expect(closed).toEqual(['placement', 'diplomatie', 'bâtir']);
    expect(stack.closeTop()).toBe(false);
  });

  it('un panneau fermé à la souris quitte la pile', () => {
    const stack = new EscapeStack();
    const closed: string[] = [];
    stack.push(() => closed.push('messages'));
    const fiche = stack.push(() => closed.push('fiche'));
    stack.remove(fiche);
    expect(stack.size).toBe(1);
    stack.closeTop();
    expect(closed).toEqual(['messages']);
  });
});
