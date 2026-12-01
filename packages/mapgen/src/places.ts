/**
 * Lieux de la carte tirés des nœuds `place=*` d'OpenStreetMap (Q37, tranchée) :
 * - le nœud du lieu clé donne `vaour` (Vaour, ou le lieu clé d'une autre carte, DÉFAUT Q89) ; `town`, `village` et `hamlet` gardent leur type ;
 * - les fermes, habitations isolées, lieux-dits (`locality`) et quartiers
 *   (`neighbourhood`) nommés sont des lieux-dits (`locality`, +1 Argent) ;
 * - un lieu-dit entouré d'un groupe d'au moins `hamletMinBuildings` bâtiments
 *   devient un hameau, sauf si ce groupe est celui du lieu clé.
 */
import { gameConfig, type CellCoord, type MapPlace, type MapPlaceType } from '@rip/shared';
import { metersToGrid, type Grid, type Meters } from './projection.ts';
import type { OsmElement } from './raw.ts';

const PLACE_TYPE_BY_OSM_PLACE: Readonly<Record<string, MapPlaceType>> = {
  town: 'town',
  village: 'village',
  hamlet: 'hamlet',
  farm: 'locality',
  isolated_dwelling: 'locality',
  locality: 'locality',
  neighbourhood: 'locality',
};

/** Ordre des lieux dans le fichier : du plus important au plus petit. */
const PLACE_ORDER: readonly MapPlaceType[] = ['vaour', 'town', 'village', 'hamlet', 'locality'];

export interface ClassifiedPlace extends MapPlace {
  /** Valeur `place=*` d'origine dans OpenStreetMap. */
  readonly osmPlace: string;
  /** Nombre de bâtiments du groupe rattaché au lieu. */
  readonly buildings: number;
}

/**
 * Indices des bâtiments atteignables depuis `seed` par sauts d'au plus
 * `linkMeters` (de bâtiment en bâtiment, en partant du nœud du lieu).
 */
export function buildingGroup(
  seed: Meters,
  buildings: readonly Meters[],
  linkMeters: number,
): Set<number> {
  const group = new Set<number>();
  const queue: Meters[] = [seed];
  for (let point = queue.pop(); point; point = queue.pop()) {
    for (const [index, building] of buildings.entries()) {
      if (
        !group.has(index) &&
        Math.hypot(building.x - point.x, building.y - point.y) <= linkMeters
      ) {
        group.add(index);
        queue.push(building);
      }
    }
  }
  return group;
}

export function classifyPlaces(
  elements: readonly OsmElement[],
  buildings: readonly Meters[],
  vaourId: number,
  grid: Grid,
  toMeters: (point: { lat: number; lon: number }) => Meters,
): ClassifiedPlace[] {
  const { hamletMinBuildings, hamletBuildingLinkMeters } = gameConfig.map;
  const vaourNode = elements.find((element) => element.type === 'node' && element.id === vaourId);
  const vaourGroup =
    vaourNode?.lat === undefined || vaourNode.lon === undefined
      ? new Set<number>()
      : buildingGroup(
          toMeters({ lat: vaourNode.lat, lon: vaourNode.lon }),
          buildings,
          hamletBuildingLinkMeters,
        );

  const places: ClassifiedPlace[] = [];
  for (const element of elements) {
    const name = element.tags?.name?.trim() ?? '';
    const osmPlace = element.tags?.place ?? '';
    const baseType = element.id === vaourId ? 'vaour' : PLACE_TYPE_BY_OSM_PLACE[osmPlace];
    if (element.type !== 'node' || !baseType || name === '') {
      continue;
    }
    if (element.lat === undefined || element.lon === undefined) {
      continue;
    }
    const meters = toMeters({ lat: element.lat, lon: element.lon });
    const point = metersToGrid(grid, meters);
    const cell: CellCoord = { x: Math.floor(point.gx), y: Math.floor(point.gy) };
    if (cell.x < 0 || cell.y < 0 || cell.x >= grid.width || cell.y >= grid.height) {
      continue;
    }
    const group = buildingGroup(meters, buildings, hamletBuildingLinkMeters);
    const partOfVaour = baseType !== 'vaour' && [...group].some((index) => vaourGroup.has(index));
    const type =
      baseType === 'locality' && group.size >= hamletMinBuildings && !partOfVaour
        ? 'hamlet'
        : baseType;
    places.push({ name, type, cell, osmId: element.id, osmPlace, buildings: group.size });
  }

  const order = (type: MapPlaceType) => PLACE_ORDER.indexOf(type);
  return places.sort(
    (a, b) =>
      order(a.type) - order(b.type) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0) ||
      a.osmId - b.osmId,
  );
}

/**
 * Lieu clé d'une carte qui n'est pas centrée sur un lieu (DÉFAUT Q89) : le nœud `place` nommé,
 * d'un type retenu comme lieu et situé dans la grille, le plus proche du centre de la carte
 * (à égalité, le plus petit identifiant OpenStreetMap).
 */
export function nearestNamedPlace(
  elements: readonly OsmElement[],
  grid: Grid,
  toMeters: (point: { lat: number; lon: number }) => Meters,
): { readonly osmId: number; readonly name: string; readonly distanceMeters: number } {
  let best: { osmId: number; name: string; distanceMeters: number } | null = null;
  for (const element of elements) {
    const name = element.tags?.name?.trim() ?? '';
    const known = PLACE_TYPE_BY_OSM_PLACE[element.tags?.place ?? ''] !== undefined;
    if (element.type !== 'node' || !known || name === '') continue;
    if (element.lat === undefined || element.lon === undefined) continue;
    const meters = toMeters({ lat: element.lat, lon: element.lon });
    const { gx, gy } = metersToGrid(grid, meters);
    if (gx < 0 || gy < 0 || gx >= grid.width || gy >= grid.height) continue;
    const distanceMeters = Math.hypot(meters.x, meters.y);
    if (
      best === null ||
      distanceMeters < best.distanceMeters ||
      (distanceMeters === best.distanceMeters && element.id < best.osmId)
    ) {
      best = { osmId: element.id, name, distanceMeters };
    }
  }
  if (best === null) {
    throw new Error('Aucun lieu nommé dans la grille pour servir de lieu clé.');
  }
  return best;
}

/** Centre de chaque bâtiment OpenStreetMap (nœud, ou centre d'un chemin ou d'une relation). */
export function buildingCenters(
  elements: readonly OsmElement[],
): { readonly lat: number; readonly lon: number }[] {
  return elements.flatMap((element) => {
    if (element.center) {
      return [element.center];
    }
    return element.lat === undefined || element.lon === undefined
      ? []
      : [{ lat: element.lat, lon: element.lon }];
  });
}
