import { describe, expect, it } from 'vitest';
import { loadMap, mapIdForGame, MAP_IDS } from './maps.ts';

describe('identifiants des cartes', () => {
  it('retrouve chaque carte de catalogue depuis son identifiant de simulation', () => {
    for (const id of MAP_IDS) expect(mapIdForGame(loadMap(id).id)).toBe(id);
    expect(mapIdForGame('carte-inconnue')).toBeNull();
  });
});
