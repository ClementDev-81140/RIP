/**
 * Les trois cartes (jalon M10-bis) : centre et lieu clé tirés d'OpenStreetMap, sources, lieux
 * nommés, emplacements de départ possibles.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gameConfig, prepareZoneMap, validateGameMap, type GameMap } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { centerFromResponse, featuresQuery } from './fetch.ts';
import { MAP_DEFINITIONS, MAP_IDS, mapFileOf, rawDirOf, type MapId } from './maps.ts';
import { polygonAreaSquareMeters, polygonCentroid, type LatLon } from './projection.ts';
import { RAW_FILES, type RawMetadata } from './raw.ts';
import { startCapacity } from './report.ts';

const readJson = (file: string): unknown => JSON.parse(readFileSync(file, 'utf8'));
const mapOf = (id: MapId) => readJson(mapFileOf(id)) as GameMap;
const metadataOf = (id: MapId) => readJson(join(rawDirOf(id), RAW_FILES.metadata)) as RawMetadata;
const keyPlaceOf = (map: GameMap) => map.places.find((place) => place.type === 'vaour');

/** Lieux nommés au moins (nombre relevé à la génération). */
const MIN_NAMED_PLACES: Record<MapId, number> = { vaour: 16, 'saint-antonin': 17, gresigne: 1 };
/** Positions de départ garanties par le damier (GDD v2 : 2 joueurs minimum jouables sur chaque
 * carte). Le placement est indépendant des lieux nommés (un seul lieu sur la Grésigne ne limite
 * pas le nombre de positions). */
const SAFE_STARTS: Record<MapId, number> = { vaour: 4, 'saint-antonin': 4, gresigne: 4 };

describe('les trois cartes', () => {
  for (const id of MAP_IDS) {
    const map = mapOf(id);

    it(`${id} : carte valide, sources OSM (ODbL) et IGN (Etalab 2.0)`, () => {
      expect(validateGameMap(map)).toEqual([]);
      expect(map.meta.sources.map((s) => [s.name.split(' ')[0], s.license])).toEqual([
        ['OpenStreetMap', 'Open Database License (ODbL) 1.0'],
        ['IGN', 'Licence Ouverte Etalab 2.0'],
      ]);
      expect(map.meta.center).toEqual(metadataOf(id).center);
    });

    it(`${id} : au moins ${String(MIN_NAMED_PLACES[id])} lieux nommés, un seul lieu clé`, () => {
      expect(map.places.length).toBeGreaterThanOrEqual(MIN_NAMED_PLACES[id]);
      expect(map.places.every((place) => place.name.trim() !== '')).toBe(true);
      expect(map.places.filter((place) => place.type === 'vaour')).toHaveLength(1);
    });

    it(`${id} : le damier pose ${String(SAFE_STARTS[id])} position(s) de départ garanties`, () => {
      const sim = prepareZoneMap(map);
      expect(sim.startPositions.length).toBeGreaterThanOrEqual(SAFE_STARTS[id]);
      // Les positions sont reliées par des zones franchissables (GDD v2 « Garanties »).
      for (let i = 0; i < sim.startPositions.length; i++) {
        for (let j = i + 1; j < sim.startPositions.length; j++) {
          expect(sim.startDistances[i]?.[j]).not.toBeNull();
        }
      }
    });
  }

  it('capacité : la carte de 2 km a ses positions de départ garanties', () => {
    for (const id of ['saint-antonin', 'gresigne'] as const) {
      const capacity = startCapacity(prepareZoneMap(mapOf(id)));
      expect(capacity.starts).toBeGreaterThanOrEqual(SAFE_STARTS[id]);
      expect(capacity.starts).toBeLessThanOrEqual(gameConfig.players.max + 2);
    }
  });
});

describe('Saint-Antonin-Noble-Val', () => {
  const map = mapOf('saint-antonin');

  it('est centrée sur le nœud place 395833581 (Tarn-et-Garonne), qui est le lieu clé', () => {
    expect(map.meta.center).toEqual({ lat: 44.1527778, lon: 1.7558333, osmId: 395833581 });
    expect(keyPlaceOf(map)).toEqual({
      name: 'Saint-Antonin-Noble-Val',
      type: 'vaour',
      cell: { x: 40, y: 40 },
      osmId: 395833581,
    });
    expect(metadataOf('saint-antonin').overpass.placeQuery).toContain('"ISO3166-2"="FR-82"');
  });

  it('a ses ponts réels sur l’Aveyron et la Bonnette', () => {
    expect(map.bridges.length).toBe(19);
  });
});

describe('Forêt de la Grésigne', () => {
  const map = mapOf('gresigne');
  const placeResponse = readJson(join(rawDirOf('gresigne'), RAW_FILES.place)) as {
    elements: { type: string; id: number; tags: Record<string, string>; geometry: LatLon[] }[];
  };

  it('est centrée sur le centroïde du chemin 355261764, forêt domaniale de la Grésigne (Tarn)', () => {
    const [forest] = placeResponse.elements;
    expect(placeResponse.elements).toHaveLength(1);
    expect(forest?.id).toBe(355261764);
    expect(forest?.tags.name).toBe('Forêt domaniale de la Grésigne');
    const ring = forest?.geometry ?? [];
    // Environ 35,9 km², recalculé à partir de la géométrie commitée.
    expect(polygonAreaSquareMeters(ring) / 1e6).toBeCloseTo(35.94, 1);
    expect(map.meta.center).toEqual({ ...polygonCentroid(ring), osmId: 355261764, osmType: 'way' });
    expect(map.meta.center).toEqual({
      lat: 44.0273368,
      lon: 1.7528357,
      osmId: 355261764,
      osmType: 'way',
    });
    expect(metadataOf('gresigne').overpass.placeQuery).toContain('"ISO3166-2"="FR-81"');
  });

  it('a pour lieu clé Pont du Renard, le lieu nommé le plus proche du centroïde (DÉFAUT Q89)', () => {
    expect(keyPlaceOf(map)).toEqual({
      name: 'Pont du Renard',
      type: 'vaour',
      cell: { x: 2, y: 38 },
      osmId: 13539112276,
    });
  });

  it('est couverte de forêt, polygone englobant compris', () => {
    const forest = map.terrain.join('').split('f').length - 1;
    expect(forest / (map.width * map.height)).toBeGreaterThan(0.85);
  });
});

describe('téléchargement', () => {
  const definition = MAP_DEFINITIONS.gresigne;
  const closed = [
    { lat: 0, lon: 0 },
    { lat: 0, lon: 0.01 },
    { lat: 0.01, lon: 0.01 },
    { lat: 0, lon: 0 },
  ];

  it('prend le centroïde d’un chemin fermé, et refuse zéro, deux éléments ou un chemin ouvert', () => {
    const way = { type: 'way', id: 7, geometry: closed };
    expect(centerFromResponse(definition, { elements: [way] })).toEqual({
      ...polygonCentroid(closed),
      osmId: 7,
      osmType: 'way',
    });
    expect(() => centerFromResponse(definition, { elements: [] })).toThrow();
    expect(() => centerFromResponse(definition, { elements: [way, way] })).toThrow();
    expect(() =>
      centerFromResponse(definition, { elements: [{ ...way, geometry: closed.slice(0, 3) }] }),
    ).toThrow();
  });

  it('prend le nœud place tel quel pour une carte centrée sur un lieu', () => {
    const node = { type: 'node', id: 9, lat: 44.1, lon: 1.7 };
    expect(centerFromResponse(MAP_DEFINITIONS.vaour, { elements: [node] })).toEqual({
      lat: 44.1,
      lon: 1.7,
      osmId: 9,
    });
  });

  it('demande aussi les forêts qui contiennent le centre, sans emprise globale', () => {
    const query = featuresQuery(
      { south: 44, west: 1.7, north: 44.1, east: 1.8 },
      { lat: 44.05, lon: 1.75 },
    );
    expect(query).not.toContain('[bbox:');
    expect(query).toContain('is_in(44.0500000,1.7500000)->.containing;');
    expect(query).toContain('way(pivot.containing)["natural"="wood"];');
    expect(query).toContain('way["highway"](44.000000,1.700000,44.100000,1.800000);');
  });
});
