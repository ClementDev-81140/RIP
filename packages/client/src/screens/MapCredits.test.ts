import { describe, expect, it } from 'vitest';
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

  it('la carte de Vaour cite OpenStreetMap et l’IGN', () => {
    const texts = vaourMap.meta.sources.map((s) => creditParts(s.attribution).text);
    expect(texts).toEqual(['© les contributeurs d’OpenStreetMap', 'IGN – RGE ALTI®']);
  });
});
