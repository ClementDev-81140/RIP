import { gameConfig } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import {
  HOME_MAP,
  MAP_BUNDLES,
  MAP_IDS,
  advisedPlayersText,
  keyPlaceName,
  mapName,
  mapSizeText,
} from './maps.ts';

describe('cartes du client', () => {
  it('chaque carte du registre est livrée, avec ses bâtiments et sa vignette', () => {
    expect(Object.keys(MAP_BUNDLES).sort()).toEqual([...MAP_IDS].sort());
    for (const id of MAP_IDS) {
      const bundle = MAP_BUNDLES[id];
      expect(bundle.id).toBe(id);
      expect([bundle.map.width, bundle.map.height]).toEqual([
        gameConfig.maps[id].widthCells,
        gameConfig.maps[id].heightCells,
      ]);
      expect(bundle.thumbnail).toBeTruthy();
    }
    expect(HOME_MAP).toBe('vaour');
  });

  it('nom, taille, joueurs conseillés et lieu clé de chaque carte', () => {
    expect(mapName('gresigne')).toBe('Forêt de la Grésigne');
    expect(mapSizeText('vaour')).toBe('3,5 × 3,5 km');
    expect(mapSizeText('saint-antonin')).toBe('2 × 2 km');
    expect(advisedPlayersText('vaour')).toBe('2 à 8 joueurs');
    expect(advisedPlayersText('gresigne')).toBe('2 à 4 joueurs');
    expect(keyPlaceName(MAP_BUNDLES.vaour.map)).toBe('Vaour');
    expect(keyPlaceName(MAP_BUNDLES['saint-antonin'].map)).toBe('Saint-Antonin-Noble-Val');
    expect(keyPlaceName(MAP_BUNDLES.gresigne.map)).toBe('Pont du Renard');
    expect(keyPlaceName({ ...MAP_BUNDLES.vaour.map, places: [] })).toBe('le lieu clé');
  });
});
