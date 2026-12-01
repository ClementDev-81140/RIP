import { describe, expect, it } from 'vitest';
import gresigneMap from '../../../mapgen/maps/gresigne.json';
import saintAntoninMap from '../../../mapgen/maps/saint-antonin.json';
import vaourMap from '../../../mapgen/maps/vaour.json';
import { creditParts } from './MapCredits.tsx';

describe('creditParts', () => {
  it('sépare le texte et le lien', () => {
    expect(creditParts('IGN – RGE ALTI®, https://geoservices.ign.fr/rgealti')).toEqual({
      text: 'IGN – RGE ALTI®',
      href: 'https://geoservices.ign.fr/rgealti',
    });
    expect(creditParts('Sans lien')).toEqual({ text: 'Sans lien', href: null });
  });

  // Le client affiche les sources de la carte du salon (jalon M10-bis) : chacune les cite.
  it.each([
    ['Vaour', vaourMap],
    ['Saint-Antonin-Noble-Val', saintAntoninMap],
    ['la Grésigne', gresigneMap],
  ])('la carte de %s cite OpenStreetMap et l’IGN, avec leurs liens', (_, map) => {
    const parts = map.meta.sources.map((s) => creditParts(s.attribution));
    expect(parts.map((p) => p.text)).toEqual([
      '© les contributeurs d’OpenStreetMap',
      'IGN – RGE ALTI®',
    ]);
    expect(parts.every((p) => p.href?.startsWith('https://'))).toBe(true);
  });
});
