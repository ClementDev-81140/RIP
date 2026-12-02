import { gameConfig } from '../gameConfig.ts';
import type { CellCoord } from '../types.ts';
import {
  EMPTY_CELL_CODE,
  MAP_PLACE_TYPES,
  MAP_SCHEMA_VERSION,
  ROAD_CODES,
  TERRAIN_CODES,
  WATER_CODES,
  isInsideMap,
  type GameMap,
} from './gameMap.ts';

/**
 * Altitudes plausibles en France métropolitaine (en mètres) : bornes de contrôle
 * du format, pas des valeurs de jeu.
 */
const MIN_PLAUSIBLE_ALTITUDE = -10;
const MAX_PLAUSIBLE_ALTITUDE = 4810;

const NEIGHBOR_OFFSETS: readonly CellCoord[] = [
  { x: 1, y: 0 },
  { x: -1, y: 0 },
  { x: 0, y: 1 },
  { x: 0, y: -1 },
];

const describe = (cell: CellCoord): string => `(${String(cell.x)}, ${String(cell.y)})`;

/**
 * Vérifie la cohérence d'une carte. Renvoie la liste des erreurs, vide si la carte
 * est valide. Fonction pure.
 */
export function validateGameMap(map: GameMap): string[] {
  const errors: string[] = [];

  if (map.schemaVersion !== MAP_SCHEMA_VERSION) {
    errors.push(`Version de schéma non prise en charge : ${String(map.schemaVersion)}.`);
  }
  const dimensionsOk =
    Number.isInteger(map.width) &&
    Number.isInteger(map.height) &&
    map.width > 0 &&
    map.height > 0 &&
    map.cellSizeMeters > 0;
  if (!dimensionsOk) {
    errors.push('Dimensions invalides.');
    return errors;
  }

  const layers = [
    ['terrain', map.terrain, new Set<string>(Object.values(TERRAIN_CODES))],
    ['roads', map.roads, new Set<string>([EMPTY_CELL_CODE, ...Object.values(ROAD_CODES)])],
    ['water', map.water, new Set<string>([EMPTY_CELL_CODE, ...Object.values(WATER_CODES)])],
  ] as const;
  let layersOk = true;
  for (const [name, rows, codes] of layers) {
    if (rows.length !== map.height || rows.some((row) => row.length !== map.width)) {
      errors.push(
        `Couche ${name} : dimensions différentes de ${String(map.width)} × ${String(map.height)}.`,
      );
      layersOk = false;
      continue;
    }
    const unknown = new Set<string>();
    for (const row of rows) {
      for (let i = 0; i < row.length; i++) {
        if (!codes.has(row.charAt(i))) {
          unknown.add(row.charAt(i));
        }
      }
    }
    if (unknown.size > 0) {
      errors.push(`Couche ${name} : codes inconnus ${[...unknown].join(' ')}.`);
      layersOk = false;
    }
  }

  if (map.altitude.length !== map.width * map.height) {
    errors.push('Altitude : nombre de valeurs différent du nombre de cellules.');
  } else if (
    map.altitude.some(
      (z) => !Number.isInteger(z) || z < MIN_PLAUSIBLE_ALTITUDE || z > MAX_PLAUSIBLE_ALTITUDE,
    )
  ) {
    errors.push(
      `Altitude : valeurs non entières ou hors de [${String(MIN_PLAUSIBLE_ALTITUDE)}, ${String(MAX_PLAUSIBLE_ALTITUDE)}] m.`,
    );
  }

  const placeTypes = new Set<string>(MAP_PLACE_TYPES);
  for (const place of map.places) {
    if (place.name.trim() === '') {
      errors.push(`Lieu sans nom en ${describe(place.cell)}.`);
    }
    if (!placeTypes.has(place.type)) {
      errors.push(`Lieu « ${place.name} » : type inconnu ${place.type}.`);
    }
    if (!isInsideMap(map, place.cell)) {
      errors.push(`Lieu « ${place.name} » hors de l'emprise ${describe(place.cell)}.`);
    }
  }

  // Lieu clé (type `vaour`) : Vaour sur la carte de Vaour, le lieu choisi sur les autres cartes.
  const keyPlaces = map.places.filter((place) => place.type === 'vaour');
  const [keyPlace] = keyPlaces;
  if (keyPlaces.length !== 1 || !keyPlace) {
    errors.push(
      `La carte doit contenir exactement un lieu clé (type vaour) (trouvé : ${String(keyPlaces.length)}).`,
    );
  } else if (map.meta.center.osmType === undefined) {
    // Carte centrée sur un nœud place (Vaour, Saint-Antonin-Noble-Val) : ce nœud est le lieu clé,
    // au centre de la carte. Une carte centrée sur le centroïde d'une forêt n'a que l'exigence
    // commune : un lieu clé dans la grille (DÉFAUT Q89).
    const { cell } = keyPlace;
    const distance = Math.hypot(cell.x - (map.width - 1) / 2, cell.y - (map.height - 1) / 2);
    if (keyPlace.osmId !== map.meta.center.osmId) {
      errors.push(`Le lieu clé « ${keyPlace.name} » n'est pas le nœud du centre de la carte.`);
    } else if (distance >= gameConfig.map.vaourMaxCenterDistanceCells) {
      errors.push(`${keyPlace.name} est à ${distance.toFixed(1)} cellules du centre de la carte.`);
    }
  }

  for (const bridge of map.bridges) {
    if (!isInsideMap(map, bridge)) {
      errors.push(`Pont hors de l'emprise ${describe(bridge)}.`);
    }
  }

  if (layersOk) {
    errors.push(...checkCells(map));
  }
  return errors;
}

/** Contrôles croisés entre couches, cellule par cellule. */
function checkCells(map: GameMap): string[] {
  const errors: string[] = [];
  const at = (rows: readonly string[], cell: CellCoord): string | undefined =>
    rows[cell.y]?.[cell.x];
  const isRoad = (cell: CellCoord): boolean =>
    isInsideMap(map, cell) && at(map.roads, cell) !== EMPTY_CELL_CODE;
  const bridgeKeys = new Set(map.bridges.map((cell) => `${String(cell.x)},${String(cell.y)}`));

  for (const bridge of map.bridges) {
    if (isInsideMap(map, bridge) && at(map.terrain, bridge) !== TERRAIN_CODES.bridge) {
      errors.push(`Pont ${describe(bridge)} sur une cellule qui n'est pas du terrain pont.`);
    }
  }

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const cell = { x, y };
      const terrain = at(map.terrain, cell);
      const water = at(map.water, cell);
      const road = at(map.roads, cell);
      const blocking = water === WATER_CODES.river || water === WATER_CODES.stream;

      if (terrain === TERRAIN_CODES.bridge) {
        if (!bridgeKeys.has(`${String(x)},${String(y)}`)) {
          errors.push(`Cellule de pont ${describe(cell)} absente de la liste des ponts.`);
        }
        if (!blocking) {
          errors.push(`Pont ${describe(cell)} sans rivière ni ruisseau à franchir.`);
        }
      }
      if (terrain === TERRAIN_CODES.river && !blocking) {
        errors.push(`Cellule de rivière ${describe(cell)} sans rivière ni ruisseau.`);
      }
      if (
        water === WATER_CODES.river &&
        terrain !== TERRAIN_CODES.river &&
        terrain !== TERRAIN_CODES.bridge
      ) {
        errors.push(`Rivière ${describe(cell)} recouverte par un autre terrain.`);
      }
      if (
        water === WATER_CODES.stream &&
        terrain !== TERRAIN_CODES.river &&
        terrain !== TERRAIN_CODES.bridge &&
        terrain !== TERRAIN_CODES.road
      ) {
        errors.push(`Ruisseau ${describe(cell)} franchissable hors d'un pont ou d'une route.`);
      }
      if (terrain === TERRAIN_CODES.road && road === EMPTY_CELL_CODE) {
        errors.push(`Cellule de route ${describe(cell)} sans classe de route.`);
      }
      if (road !== EMPTY_CELL_CODE) {
        if (
          terrain !== TERRAIN_CODES.road &&
          terrain !== TERRAIN_CODES.bridge &&
          terrain !== TERRAIN_CODES.river
        ) {
          errors.push(`Route ${describe(cell)} posée sur un terrain incompatible.`);
        }
        const connected = NEIGHBOR_OFFSETS.some((offset) =>
          isRoad({ x: x + offset.x, y: y + offset.y }),
        );
        if (!connected) {
          errors.push(`Cellule de route isolée ${describe(cell)}.`);
        }
      }
    }
  }
  return errors;
}
