import { describe, expect, it } from 'vitest';
import { demoOwners, demoTerritories } from './demo.ts';

describe('territoires de démonstration', () => {
  it('sont identiques d’un appel à l’autre et couvrent leur centre', () => {
    const owners = demoOwners(140, 140);
    expect(demoOwners(140, 140)).toEqual(owners);
    for (const { player, center } of demoTerritories) {
      expect(owners[Math.floor(center.y) * 140 + Math.floor(center.x)]).toBe(player);
    }
  });

  it('laissent Vaour, au centre, en terrain neutre', () => {
    expect(demoOwners(140, 140)[70 * 140 + 70]).toBe(0);
  });
});
