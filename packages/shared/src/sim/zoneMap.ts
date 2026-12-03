/**
 * Damier de zones (GDD v2 « Carte et damier », « Type d'une zone »).
 *
 * Une `GameMap` (cellules de 25 m) est découpée en zones carrées de 100 m : 4 × 4 cellules.
 * Chaque zone prend le premier type qui s'applique dans l'ordre du GDD v2, dérivé des seules
 * données réelles (terrain, eau, bâtiments, altitude, routes, ponts, lieux). Aucune donnée n'est
 * inventée. La `SimZoneMap` est dérivée une fois, hors de l'état de partie (comme `SimMap` v1).
 */
import { gameConfig } from '../gameConfig.ts';
import { getTerrain, isInsideMap, type GameMap } from '../map/gameMap.ts';
import type { BuildingLayer } from '../map/buildingLayer.ts';
import type { CellCoord, TerrainType, ZoneMovementClass, ZoneType } from '../types.ts';

/** Nombre de cellules de 25 m sur le côté d'une zone de 100 m. */
export const CELLS_PER_ZONE = Math.round(
  gameConfig.v2.zones.sizeMeters / gameConfig.map.cellSizeMeters,
);

/** Accès sûr à un élément indexé (l'index est garanti valide par construction). */
function at<T>(arr: { [index: number]: T }, index: number): T {
  return arr[index] as T;
}

/** Type et classe de déplacement d'une zone. */
export interface ZoneInfo {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly type: ZoneType;
  /** Classe de déplacement (GDD v2 « Déplacement par type et par terrain »). */
  readonly movementClass: ZoneMovementClass;
  /** Franchissable sans pont ni route construit (GDD v2 « Passage »). */
  readonly passable: boolean;
}

/** Un lieu rattaché à une zone (GDD v2 « Type d'une zone », § Lieux). */
export interface ZonePlace {
  readonly zone: number;
  readonly type: 'hamlet' | 'village' | 'town' | 'vaour' | 'hq';
  readonly name: string;
  /** Cellule de la carte (25 m) où se trouve le lieu. */
  readonly cell: number;
}

/** Position de départ prédéfinie (GDD v2 « Joueurs, départ et placement »). */
export interface StartPosition {
  readonly zone: number;
  readonly x: number;
  readonly y: number;
}

export interface SimZoneMap {
  readonly id: string;
  readonly width: number;
  readonly height: number;
  readonly size: number;
  /** Type de chaque zone, par index. */
  readonly zoneType: readonly ZoneType[];
  /** Classe de déplacement de chaque zone. */
  readonly movementClass: readonly ZoneMovementClass[];
  /** Franchissabilité de chaque zone sans pont ni route. */
  readonly passable: Uint8Array;
  /** Nombre de zones franchissables (base de la domination et du classement). */
  readonly passableZones: number;
  /** Nombre de zones infranchissables. */
  readonly blockedZones: number;
  /** Lieux par zone ; une zone peut avoir plusieurs lieux. */
  readonly places: readonly ZonePlace[];
  /** Places par zone (indices dans `places`). */
  readonly placeIndices: readonly number[][];
  /** Positions de départ prédéfinies, équilibrées (GDD v2 « Positions »). */
  readonly startPositions: readonly StartPosition[];
  /** Distance (en zones) entre chaque paire de positions, `null` si pas de chemin. */
  readonly startDistances: readonly (readonly (number | null)[])[];
}

/** Indice de la zone contenant la cellule (25 m). */
export const zoneOfCell = (map: { width: number }, cell: number, cellsPerZone: number): number => {
  const x = cell % map.width;
  const y = Math.floor(cell / map.width);
  const zoneWidth = map.width / cellsPerZone;
  return Math.floor(y / cellsPerZone) * zoneWidth + Math.floor(x / cellsPerZone);
};

/** Indice de la zone à la coordonnée zone. */
export const zoneIndex = (map: { width: number }, x: number, y: number): number =>
  y * map.width + x;

/** Coordonnée zone à partir d'un index. */
export const zoneCoord = (map: { width: number }, index: number): CellCoord => ({
  x: index % map.width,
  y: Math.floor(index / map.width),
});

/** Voisins à 4 directions d'une zone (GDD v2 V1 : pas de diagonale). */
export function forEachZoneNeighbor(
  map: { width: number; height: number },
  index: number,
  visit: (neighbor: number) => void,
): void {
  const x = index % map.width;
  const y = Math.floor(index / map.width);
  if (x > 0) visit(index - 1);
  if (x < map.width - 1) visit(index + 1);
  if (y > 0) visit(index - map.width);
  if (y < map.height - 1) visit(index + map.width);
}

/** Distance en zones (pas de diagonale) entre deux zones. */
export function zoneDistance(map: { width: number }, a: number, b: number): number {
  const ax = a % map.width;
  const ay = Math.floor(a / map.width);
  const bx = b % map.width;
  const by = Math.floor(b / map.width);
  return Math.abs(ax - bx) + Math.abs(ay - by);
}

/** Distance minimale d'une zone à un lieu du type donné, en zones (`null` si aucun). */
export function distanceToPlaceType(
  map: SimZoneMap,
  zone: number,
  type: ZonePlace['type'],
): number | null {
  let best: number | null = null;
  for (const place of map.places) {
    if (place.type !== type) continue;
    const d = zoneDistance(map, zone, place.zone);
    if (best === null || d < best) best = d;
  }
  return best;
}

/**
 * Dérive la `SimZoneMap` d'une carte et de sa couche bâtiments. Lève une erreur si la carte
 * ne peut pas être découpée (taille non multiple de la zone).
 */
export function prepareZoneMap(map: GameMap, buildings?: BuildingLayer): SimZoneMap {
  const cpz = CELLS_PER_ZONE;
  if (map.width % cpz !== 0 || map.height % cpz !== 0) {
    throw new Error(
      `Carte ${String(map.width)}×${String(map.height)} non découable en zones de ${String(
        gameConfig.v2.zones.sizeMeters,
      )} m (multiple de ${String(cpz)} cellules).`,
    );
  }
  const zoneWidth = map.width / cpz;
  const zoneHeight = map.height / cpz;
  const zoneSize = zoneWidth * zoneHeight;
  const { derivation } = gameConfig.v2.zones;

  const terrain: TerrainType[] = [];
  const isWater: Uint8Array = new Uint8Array(map.width * map.height);
  const isRoadOrBridge: Uint8Array = new Uint8Array(map.width * map.height);
  const isBridgeCell: Uint8Array = new Uint8Array(map.width * map.height);
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const cell = y * map.width + x;
      const t = getTerrain(map, { x, y });
      terrain.push(t);
      const waterRow = map.water[y] ?? '';
      isWater[cell] = waterRow[x] === 'R' ? 1 : 0; // rivière ou canal
      if (t === 'road' || t === 'bridge') isRoadOrBridge[cell] = 1;
      if (t === 'bridge') isBridgeCell[cell] = 1;
    }
  }

  // Dénivelés par zone : max − min de l'altitude sur les cellules de la zone.
  const elevations = map.altitude;
  const zoneElevMin = new Array<number>(zoneSize).fill(Infinity);
  const zoneElevMax = new Array<number>(zoneSize).fill(-Infinity);
  const zoneCells: number[][] = Array.from({ length: zoneSize }, () => []);
  for (let cell = 0; cell < map.width * map.height; cell++) {
    const zone = zoneOfCell(map, cell, cpz);
    const list = at(zoneCells, zone);
    list.push(cell);
    const z = elevations[cell] ?? 0;
    if (z < at(zoneElevMin, zone)) zoneElevMin[zone] = z;
    if (z > at(zoneElevMax, zone)) zoneElevMax[zone] = z;
  }

  // Part de bâtiments par zone : bâtiments dont le centre est dans la zone ÷ cellules.
  const zoneBuildings = new Array<number>(zoneSize).fill(0);
  const cellsPerZoneArea = cpz * cpz;
  if (buildings) {
    for (const b of buildings.buildings) {
      const bx = Math.floor(b[2]);
      const by = Math.floor(b[3]);
      if (isInsideMap(map, { x: bx, y: by })) {
        const cell = by * map.width + bx;
        const zb = zoneBuildings[zoneOfCell(map, cell, cpz)] ?? 0;
        zoneBuildings[zoneOfCell(map, cell, cpz)] = zb + 1;
      }
    }
  }

  // Lieux par zone.
  const places: ZonePlace[] = [];
  const placeIndices: number[][] = Array.from({ length: zoneSize }, () => []);
  for (const place of map.places) {
    if (place.type === 'locality') continue; // ferme / lieu-dit : pas un lieu de garnison
    const cell = place.cell.y * map.width + place.cell.x;
    const zone = zoneOfCell(map, cell, cpz);
    const type = place.type === 'vaour' ? 'vaour' : place.type;
    const idx = places.length;
    places.push({ zone, type, name: place.name, cell });
    at(placeIndices, zone).push(idx);
  }

  const zoneType: ZoneType[] = [];
  const movementClass: ZoneMovementClass[] = [];
  const passable = new Uint8Array(zoneSize);

  for (let z = 0; z < zoneSize; z++) {
    const cells = at(zoneCells, z);
    // 1. Pont : contient une cellule de pont réel.
    let hasBridge = false;
    let waterCount = 0;
    let forestCount = 0;
    let roadCount = 0;
    for (const c of cells) {
      if (isBridgeCell[c]) hasBridge = true;
      if (isWater[c]) waterCount += 1;
      if (terrain[c] === 'forest') forestCount += 1;
      if (isRoadOrBridge[c]) roadCount += 1;
    }
    const area = cells.length;
    const waterShare = waterCount / area;
    const forestShare = forestCount / area;
    const buildingShare = at(zoneBuildings, z) / cellsPerZoneArea;
    const elevation = at(zoneElevMax, z) - at(zoneElevMin, z);
    const hasRoad = roadCount > 0;
    const hasPlace = at(placeIndices, z).length > 0;

    let type: ZoneType;
    let cls: ZoneMovementClass;
    let pass: boolean;
    if (hasBridge) {
      type = 'bridge';
      cls = 'road';
      pass = true;
    } else if (waterShare >= derivation.riverWaterShare) {
      type = 'river';
      cls = 'blocked';
      pass = false;
    } else if (hasPlace) {
      type = 'place';
      cls = 'plain';
      pass = true;
    } else if (buildingShare >= derivation.builtUpBuildingShare) {
      // Bâti dense : garde son type pour la défense ; une route le rend franchissable (GDD v2).
      type = 'builtUp';
      if (hasRoad) {
        cls = 'plain';
        pass = true;
      } else {
        cls = 'blocked';
        pass = false;
      }
    } else if (elevation >= derivation.steepElevationMeters) {
      // Escarpé : garde son type ; une route le rend franchissable (GDD v2).
      type = 'steep';
      if (hasRoad) {
        cls = 'plain';
        pass = true;
      } else {
        cls = 'blocked';
        pass = false;
      }
    } else if (forestShare >= derivation.forestShare) {
      type = 'forest';
      cls = 'forest';
      pass = true;
    } else if (elevation >= derivation.hillMinElevationMeters) {
      type = 'hill';
      cls = 'forest';
      pass = true;
    } else if (hasRoad) {
      type = 'road';
      cls = 'road';
      pass = true;
    } else {
      type = 'plain';
      cls = 'plain';
      pass = true;
    }
    zoneType.push(type);
    movementClass.push(cls);
    passable[z] = pass ? 1 : 0;
  }

  // Positions de départ prédéfinies (GDD v2 « Positions ») : anneau autour du centre,
  // zones franchissables de type plaine ou route, avec un lieu à ≤ 4 zones, équidistantes.
  const startPositions = computeStartPositions({
    zoneWidth,
    zoneHeight,
    zoneType,
    passable,
    places,
    zoneSize,
  });

  const passableZones = Array.from(passable).reduce((sum, v) => sum + v, 0);
  const startDistances = startDistancesMatrix(zoneWidth, startPositions);

  return {
    id: `${map.meta.name}-zones-${String(zoneWidth)}x${String(zoneHeight)}`,
    width: zoneWidth,
    height: zoneHeight,
    size: zoneSize,
    zoneType,
    movementClass,
    passable,
    passableZones,
    blockedZones: zoneSize - passableZones,
    places,
    placeIndices,
    startPositions,
    startDistances,
  };
}

/** Calcule les positions de départ (GDD v2 « Positions »). DÉFAUT Q106 pour les détails.
 *
 * Les positions sont placées en anneau autour du centre de la carte, sur des zones franchissables
 * de type autorisé, à égale distance et avec une séparation minimale entre elles. Elles ne
 * dépendent **pas** des lieux nommés : une carte de forêt dense (un seul lieu) doit tout de même
 * proposer plusieurs positions de départ (GDD v2 « Joueur jouable sur les trois cartes à 2 joueurs
 * au moins »). Si le nombre visé ne peut être atteint, on réduit progressivement le nombre jusqu'au
 * minimum garanti, puis on étale les positions restantes au mieux. */
function computeStartPositions(args: {
  zoneWidth: number;
  zoneHeight: number;
  zoneType: readonly ZoneType[];
  passable: Uint8Array;
  places: readonly ZonePlace[];
  zoneSize: number;
}): StartPosition[] {
  const { zoneWidth, zoneHeight, zoneType, passable, zoneSize } = args;
  const allowed = gameConfig.v2.positions.allowedZoneTypes;
  const ratio = gameConfig.v2.positions.ringRadiusRatio;
  const minSeparation = gameConfig.v2.positions.minPositionSeparationZones;

  const cx = (zoneWidth - 1) / 2;
  const cy = (zoneHeight - 1) / 2;
  const maxR = Math.min(cx, cy);
  const radius = Math.max(1, Math.round(maxR * ratio));

  // Candidats : franchissables, type autorisé. Indépendant des lieux nommés.
  const candidates: number[] = [];
  for (let z = 0; z < zoneSize; z++) {
    if (at(passable, z) !== 1) continue;
    if (!(allowed as readonly string[]).includes(at(zoneType, z))) continue;
    candidates.push(z);
  }
  if (candidates.length === 0) return [];

  const targetCount = gameConfig.v2.positions.startCount;
  const minGuaranteed = gameConfig.v2.positions.minStartCount;

  // Place `targetCount` positions en anneau ; on réduit jusqu'à `minGuaranteed` si nécessaire.
  const counts = Array.from({ length: targetCount - minGuaranteed + 1 }, (_, i) => targetCount - i);
  for (const count of counts) {
    const positions: StartPosition[] = [];
    const taken: number[] = [];
    for (let i = 0; i < count; i++) {
      const angle = (2 * Math.PI * i) / count - Math.PI / 2;
      const targetX = cx + radius * Math.cos(angle);
      const targetY = cy + radius * Math.sin(angle);
      let best: number | null = null;
      let bestScore = Infinity;
      for (const z of candidates) {
        if (taken.includes(z)) continue;
        const zx = z % zoneWidth;
        const zy = Math.floor(z / zoneWidth);
        const score = Math.hypot(zx - targetX, zy - targetY);
        if (score < bestScore) {
          bestScore = score;
          best = z;
        }
      }
      if (best === null) break;
      const tooClose = taken.some(
        (t) =>
          Math.abs((t % zoneWidth) - (best % zoneWidth)) +
            Math.abs(Math.floor(t / zoneWidth) - Math.floor(best / zoneWidth)) <
          minSeparation,
      );
      if (tooClose) continue;
      taken.push(best);
      positions.push({
        zone: best,
        x: best % zoneWidth,
        y: Math.floor(best / zoneWidth),
      });
    }
    if (positions.length >= minGuaranteed) {
      // Équité : on veut au moins `minGuaranteed` positions étalées ; on garde celles trouvées.
      if (positions.length >= Math.min(count, minGuaranteed)) return positions;
    }
  }

  // Dernier recours : étaler les `minGuaranteed` premières candidates par éloignement maximal.
  const taken: number[] = [];
  const positions: StartPosition[] = [];
  const pool = [...candidates];
  for (let i = 0; i < minGuaranteed && pool.length > 0; i++) {
    let bestIdx = 0;
    let bestMin = -1;
    for (let j = 0; j < pool.length; j++) {
      const z = pool[j] ?? 0;
      let minD = Infinity;
      for (const t of taken) {
        const d =
          Math.abs((t % zoneWidth) - (z % zoneWidth)) +
          Math.abs(Math.floor(t / zoneWidth) - Math.floor(z / zoneWidth));
        if (d < minD) minD = d;
      }
      if (minD > bestMin) {
        bestMin = minD;
        bestIdx = j;
      }
    }
    const z = pool.splice(bestIdx, 1)[0] ?? 0;
    taken.push(z);
    positions.push({ zone: z, x: z % zoneWidth, y: Math.floor(z / zoneWidth) });
  }
  return positions;
}

/** Matrice des distances (en zones) entre chaque paire de positions. */
function startDistancesMatrix(
  zoneWidth: number,
  positions: readonly StartPosition[],
): (readonly (number | null)[])[] {
  const n = positions.length;
  const matrix: (number | null)[][] = Array.from({ length: n }, () =>
    new Array<number | null>(n).fill(null),
  );
  for (let i = 0; i < n; i++) {
    const row = matrix[i] as (number | null)[];
    for (let j = 0; j < n; j++) {
      row[j] =
        i === j
          ? 0
          : zoneDistance({ width: zoneWidth }, at(positions, i).zone, at(positions, j).zone);
    }
  }
  return matrix;
}
