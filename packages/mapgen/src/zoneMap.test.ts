/**
 * Damier de zones (GDD v2 « Carte et damier », « Type d'une zone », « Garanties »).
 * Tests sur la vraie carte de Vaour (`maps/vaour.json`) : le découpage en zones de 100 m,
 * la dérivation des types, les positions de départ et les garanties du générateur.
 */
import { readFileSync } from 'node:fs';
import {
  CELLS_PER_ZONE,
  distanceToPlaceType,
  forEachZoneNeighbor,
  prepareZoneMap,
  zoneCoord,
  zoneDistance,
  gameConfig,
  type BuildingLayer,
  type GameMap,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';

const map = JSON.parse(
  readFileSync(new URL('../maps/vaour.json', import.meta.url), 'utf8'),
) as GameMap;
const buildings = JSON.parse(
  readFileSync(new URL('../maps/vaour-buildings.json', import.meta.url), 'utf8'),
) as BuildingLayer;
const zones = prepareZoneMap(map, buildings);

describe('damier de zones : découpage', () => {
  it('a 4 cellules de 25 m par côté de zone (100 m)', () => {
    expect(CELLS_PER_ZONE).toBe(4);
    expect(gameConfig.v2.zones.sizeMeters).toBe(100);
    expect(gameConfig.map.cellSizeMeters * CELLS_PER_ZONE).toBe(100);
  });

  it('découpe Vaour en 35 × 35 = 1 225 zones (GDD v2 § Carte)', () => {
    expect(zones.width).toBe(35);
    expect(zones.height).toBe(35);
    expect(zones.size).toBe(1225);
  });

  it('chaque zone correspond à un bloc 4 × 4 de cellules', () => {
    // Une zone couvre exactement CELLS_PER_ZONE × CELLS_PER_ZONE cellules.
    expect(map.width).toBe(zones.width * CELLS_PER_ZONE);
    expect(map.height).toBe(zones.height * CELLS_PER_ZONE);
  });
});

describe(`damier de zones : types dérivés (GDD v2 « Type d'une zone »)`, () => {
  it('ne produit que des types de zone valides', () => {
    const valid = new Set([
      'bridge',
      'river',
      'place',
      'builtUp',
      'steep',
      'forest',
      'hill',
      'road',
      'plain',
    ]);
    for (const t of zones.zoneType) {
      expect(valid.has(t)).toBe(true);
    }
  });

  it('un pont réel donne une zone de type pont, franchissable', () => {
    // La carte de Vaour a des ponts ; au moins un doit produire une zone « bridge ».
    const bridges = zones.zoneType.filter((t) => t === 'bridge');
    expect(bridges.length).toBeGreaterThan(0);
  });

  it(`aucune zone n'est à la fois infranchissable et de type pont ou lieu`, () => {
    for (let z = 0; z < zones.size; z++) {
      if (zones.zoneType[z] === 'bridge' || zones.zoneType[z] === 'place') {
        expect(zones.passable[z]).toBe(1);
      }
    }
  });

  it('une zone traversée par une route est franchissable (même bâti dense ou escarpé)', () => {
    // Aucune zone de type route ne doit être bloquée.
    for (let z = 0; z < zones.size; z++) {
      if (zones.zoneType[z] === 'road') {
        expect(zones.passable[z]).toBe(1);
      }
    }
  });
});

describe('damier de zones : garanties (GDD v2 « Garanties à vérifier »)', () => {
  it('les zones infranchissables ne dépassent pas 25 % de la carte', () => {
    const share = zones.blockedZones / zones.size;
    expect(share).toBeLessThanOrEqual(gameConfig.v2.zones.maxBlockedShare);
  });

  it('calcule le nombre de zones franchissables', () => {
    expect(zones.passableZones).toBe(zones.size - zones.blockedZones);
  });

  it('propose des positions de départ équilibrées', () => {
    // 8 positions au plus (max du jeu sur Vaour, GDD v2).
    expect(zones.startPositions.length).toBeGreaterThanOrEqual(2);
    expect(zones.startPositions.length).toBeLessThanOrEqual(8);
    // Chaque position est sur une zone franchissable de type autorisé.
    const allowed = gameConfig.v2.positions.allowedZoneTypes;
    for (const pos of zones.startPositions) {
      expect(zones.passable[pos.zone]).toBe(1);
      expect(allowed).toContain(zones.zoneType[pos.zone]);
    }
  });

  it('les positions de départ sont éloignées les unes des autres', () => {
    const minSep = Math.max(2, Math.round((Math.min(zones.width, zones.height) / 2) * gameConfig.v2.positions.ringRadiusRatio / 2));
    for (let i = 0; i < zones.startPositions.length; i++) {
      for (let j = i + 1; j < zones.startPositions.length; j++) {
        const row = zones.startDistances[i] as readonly (number | null)[];
        const d = row[j] ?? Infinity;
        expect(d).toBeGreaterThanOrEqual(minSep);
      }
    }
  });

  it(`chaque position de départ est à 4 zones ou moins d'un lieu`, () => {
    for (const pos of zones.startPositions) {
      const d = distanceToPlaceType(zones, pos.zone, 'hamlet') ;
      const d2 = distanceToPlaceType(zones, pos.zone, 'village');
      const d3 = distanceToPlaceType(zones, pos.zone, 'town');
      const d4 = distanceToPlaceType(zones, pos.zone, 'vaour');
      const best = Math.min(...[d, d2, d3, d4].filter((x): x is number => x !== null));
      expect(best).toBeLessThanOrEqual(gameConfig.v2.positions.minPlaceDistanceZones);
    }
  });

  it('les positions de départ sont reliées par des zones franchissables', () => {
    // BFS depuis la première position sur les zones franchissables ; toutes doivent être atteintes.
    const start = zones.startPositions[0]?.zone;
    if (start === undefined) throw new Error('position de départ absente');
    const seen = new Uint8Array(zones.size);
    seen[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const z = queue[head] as number;
      forEachZoneNeighbor(zones, z, (n) => {
        if (seen[n] === 0 && zones.passable[n] === 1) {
          seen[n] = 1;
          queue.push(n);
        }
      });
    }
    for (const pos of zones.startPositions) {
      expect(seen[pos.zone]).toBe(1);
    }
  });
});

describe('damier de zones : utilitaires', () => {
  it('calcule la distance en zones sans diagonale', () => {
    const a = zones.size - 1; // coin sud-est
    const b = 0; // coin nord-ouest
    expect(zoneDistance(zones, a, b)).toBe(zones.width + zones.height - 2);
  });

  it('convertit index ↔ coordonnées', () => {
    const coord = zoneCoord(zones, 5);
    expect(coord.x).toBe(5 % zones.width);
    expect(coord.y).toBe(Math.floor(5 / zones.width));
  });
});
