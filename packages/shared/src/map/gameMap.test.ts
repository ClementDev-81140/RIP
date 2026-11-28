import { describe, expect, it } from 'vitest';
import { getAltitude, getTerrain, type GameMap } from './gameMap.ts';
import { validateGameMap } from './validateGameMap.ts';

/**
 * Petite carte de test 11 × 11 : une rivière nord-sud en colonne 7 franchie par
 * une route est-ouest en ligne 5 (pont en (7, 5)), un ruisseau, une forêt et Vaour
 * au centre.
 */
function fixture(): GameMap {
  const width = 11;
  const height = 11;
  const terrain: string[] = [];
  const roads: string[] = [];
  const water: string[] = [];
  for (let y = 0; y < height; y++) {
    let t = '';
    let r = '';
    let w = '';
    for (let x = 0; x < width; x++) {
      if (x === 7) {
        t += y === 5 ? 'b' : '~';
        w += 'R';
        r += y === 5 ? 'M' : '.';
      } else if (y === 5) {
        t += '=';
        w += x === 2 ? 's' : '.';
        r += 'M';
      } else {
        t += x < 3 && y < 3 ? 'f' : '.';
        w += x === 2 ? 's' : '.';
        r += '.';
      }
    }
    terrain.push(t);
    roads.push(r);
    water.push(w);
  }
  return {
    schemaVersion: 1,
    width,
    height,
    cellSizeMeters: 25,
    terrain,
    roads,
    water,
    altitude: Array.from({ length: width * height }, (_, i) => 300 + (i % width)),
    places: [
      { name: 'Vaour', type: 'vaour', cell: { x: 5, y: 5 }, osmId: 1 },
      { name: 'Le Mas', type: 'locality', cell: { x: 1, y: 9 }, osmId: 2 },
    ],
    bridges: [
      { x: 7, y: 5 },
      { x: 2, y: 5 },
    ],
    meta: {
      name: 'Test',
      center: { lat: 44, lon: 1.8, osmId: 1 },
      bbox: { south: 43.99, west: 1.79, north: 44.01, east: 1.81 },
      projection: 'test',
      sources: [],
    },
  };
}

const replaceAt = (row: string, x: number, code: string) =>
  row.slice(0, x) + code + row.slice(x + 1);

function withCell(
  map: GameMap,
  layer: 'terrain' | 'roads' | 'water',
  x: number,
  y: number,
  code: string,
): GameMap {
  return { ...map, [layer]: map[layer].map((row, i) => (i === y ? replaceAt(row, x, code) : row)) };
}

describe('validateGameMap', () => {
  it('accepte une carte cohérente', () => {
    expect(validateGameMap(fixture())).toEqual([]);
  });

  it('rejette une version de schéma inconnue', () => {
    expect(validateGameMap({ ...fixture(), schemaVersion: 2 })).not.toEqual([]);
  });

  it('rejette des dimensions incohérentes', () => {
    const map = fixture();
    expect(validateGameMap({ ...map, width: 12 })).not.toEqual([]);
    expect(validateGameMap({ ...map, terrain: map.terrain.slice(1) })).not.toEqual([]);
    expect(validateGameMap({ ...map, altitude: map.altitude.slice(1) })).not.toEqual([]);
    expect(validateGameMap({ ...map, width: 0 })).toEqual(['Dimensions invalides.']);
  });

  it('rejette un code hors énumération', () => {
    expect(validateGameMap(withCell(fixture(), 'terrain', 0, 0, 'X'))).toEqual([
      'Couche terrain : codes inconnus X.',
    ]);
    expect(validateGameMap(withCell(fixture(), 'water', 0, 0, 'X'))).not.toEqual([]);
  });

  it('rejette un lieu hors de l’emprise, sans nom ou de type inconnu', () => {
    const map = fixture();
    const [vaour, mas] = map.places;
    if (!vaour || !mas) throw new Error('fixture');
    expect(validateGameMap({ ...map, places: [vaour, { ...mas, cell: { x: 11, y: 0 } }] })).toEqual(
      ["Lieu « Le Mas » hors de l'emprise (11, 0)."],
    );
    expect(validateGameMap({ ...map, places: [vaour, { ...mas, name: ' ' }] })).not.toEqual([]);
    expect(
      validateGameMap({ ...map, places: [vaour, { ...mas, type: 'castle' as never }] }),
    ).not.toEqual([]);
  });

  it('exige un seul Vaour, à moins de 5 cellules du centre', () => {
    const map = fixture();
    const [vaour, mas] = map.places;
    if (!vaour || !mas) throw new Error('fixture');
    expect(validateGameMap({ ...map, places: [mas] })).not.toEqual([]);
    expect(validateGameMap({ ...map, places: [vaour, { ...mas, type: 'vaour' }] })).not.toEqual([]);
    const offCenter = { ...map, places: [{ ...vaour, cell: { x: 0, y: 0 } }, mas] };
    expect(validateGameMap(offCenter)).toEqual(['Vaour est à 7.1 cellules du centre de la carte.']);
  });

  it('exige que chaque pont soit sur un cours d’eau et dans l’emprise', () => {
    const map = fixture();
    expect(validateGameMap({ ...map, bridges: [...map.bridges, { x: 4, y: 5 }] })).toEqual([
      "Pont (4, 5) sans cours d'eau.",
    ]);
    expect(validateGameMap({ ...map, bridges: [...map.bridges, { x: -1, y: 5 }] })).not.toEqual([]);
    expect(validateGameMap({ ...map, bridges: [{ x: 2, y: 5 }] })).toEqual([
      'Cellule de pont (7, 5) absente de la liste des ponts.',
    ]);
  });

  it('rejette une rivière recouverte ou une cellule de rivière sans eau', () => {
    expect(validateGameMap(withCell(fixture(), 'terrain', 7, 0, '.'))).toEqual([
      'Rivière (7, 0) recouverte par un autre terrain.',
    ]);
    expect(validateGameMap(withCell(fixture(), 'terrain', 0, 9, '~'))).toEqual([
      "Cellule de rivière (0, 9) sans cours d'eau de type rivière.",
    ]);
  });

  it('rejette une route sans classe, sur un terrain incompatible ou isolée', () => {
    expect(validateGameMap(withCell(fixture(), 'roads', 4, 5, '.'))).toEqual([
      'Cellule de route (4, 5) sans classe de route.',
    ]);
    const isolated = withCell(withCell(fixture(), 'terrain', 1, 8, '='), 'roads', 1, 8, 'S');
    expect(validateGameMap(isolated)).toEqual(['Cellule de route isolée (1, 8).']);
    expect(validateGameMap(withCell(fixture(), 'roads', 0, 4, 'S'))).toEqual([
      'Route (0, 4) posée sur un terrain incompatible.',
    ]);
  });

  it('rejette des altitudes non entières ou invraisemblables', () => {
    const map = fixture();
    expect(validateGameMap({ ...map, altitude: map.altitude.map((z) => z + 0.5) })).not.toEqual([]);
    expect(validateGameMap({ ...map, altitude: map.altitude.map(() => 9000) })).not.toEqual([]);
  });
});

describe('accesseurs', () => {
  it('lisent le terrain et l’altitude d’une cellule', () => {
    const map = fixture();
    expect(getTerrain(map, { x: 7, y: 5 })).toBe('bridge');
    expect(getTerrain(map, { x: 7, y: 0 })).toBe('river');
    expect(getTerrain(map, { x: 0, y: 0 })).toBe('forest');
    expect(getTerrain(map, { x: 4, y: 5 })).toBe('road');
    expect(getTerrain(map, { x: 10, y: 10 })).toBe('plain');
    expect(getAltitude(map, { x: 3, y: 2 })).toBe(303);
  });

  it('refusent une cellule hors de la carte ou un code inconnu', () => {
    const map = fixture();
    expect(() => getTerrain(map, { x: 11, y: 0 })).toThrow(RangeError);
    expect(() => getAltitude(map, { x: 0, y: -1 })).toThrow(RangeError);
    expect(() => getTerrain(withCell(map, 'terrain', 0, 0, 'X'), { x: 0, y: 0 })).toThrow(
      RangeError,
    );
  });
});
