/**
 * Petites cartes fabriquées pour les tests unitaires de la simulation (exclues du build).
 *
 * Chaque caractère d'une ligne donne le terrain d'une cellule :
 * `.` plaine, `=` route, `f` forêt, `/` pente, `~` ruisseau infranchissable, `b` pont sur un ruisseau.
 */
import type { GameMap, MapPlace, MapPlaceType } from '../../map/gameMap.ts';
import type { CellCoord } from '../../types.ts';
import { prepareMap, type SimMap } from '../simMap.ts';

export interface FabricatedPlace {
  readonly name: string;
  readonly type: MapPlaceType;
  readonly cell: CellCoord;
}

export function fabricatedGameMap(
  rows: readonly string[],
  places: readonly FabricatedPlace[],
  altitude?: (cell: CellCoord) => number,
): GameMap {
  const height = rows.length;
  const width = rows[0]?.length ?? 0;
  const roads: string[] = [];
  const water: string[] = [];
  const bridges: CellCoord[] = [];
  rows.forEach((row, y) => {
    if (row.length !== width) {
      throw new Error(
        `Ligne ${String(y)} de longueur ${String(row.length)} au lieu de ${String(width)}.`,
      );
    }
    roads.push(Array.from(row, (c) => (c === '=' || c === 'b' ? 'M' : '.')).join(''));
    water.push(Array.from(row, (c) => (c === '~' || c === 'b' ? 's' : '.')).join(''));
    Array.from(row).forEach((c, x) => {
      if (c === 'b') bridges.push({ x, y });
    });
  });
  const mapPlaces: MapPlace[] = places.map((place, i) => ({ ...place, osmId: i + 1 }));
  return {
    schemaVersion: 1,
    width,
    height,
    cellSizeMeters: 25,
    terrain: [...rows],
    roads,
    water,
    altitude: Array.from({ length: width * height }, (_, i) =>
      altitude ? altitude({ x: i % width, y: Math.floor(i / width) }) : 300,
    ),
    places: mapPlaces,
    bridges,
    meta: {
      name: 'Test',
      center: { lat: 44, lon: 1.8, osmId: 1 },
      bbox: { south: 44, west: 1.8, north: 44.01, east: 1.81 },
      projection: 'test',
      sources: [],
    },
  };
}

/** Carte uniforme de `size` × `size` cellules du terrain `code`, avec Vaour au centre. */
export function uniformMap(
  size: number,
  code: string,
  extraPlaces: readonly FabricatedPlace[] = [],
) {
  const rows = Array.from({ length: size }, () => code.repeat(size));
  const center = Math.floor(size / 2);
  return fabricatedMap(rows, [
    { name: 'Vaour', type: 'vaour', cell: { x: center, y: center } },
    ...extraPlaces,
  ]);
}

export function fabricatedMap(
  rows: readonly string[],
  places: readonly FabricatedPlace[],
  altitude?: (cell: CellCoord) => number,
): SimMap {
  return prepareMap(fabricatedGameMap(rows, places, altitude));
}
