/**
 * Rendu de débogage d'une carte en pixels RGBA (un aplat par cellule), sans DOM :
 * utilisé par la page d'aperçu (Canvas 2D) et par le script d'aperçu PNG.
 * Couleurs d'après le GDD, § Couches, de bas en haut.
 */
import {
  EMPTY_CELL_CODE,
  ROAD_CODES,
  TERRAIN_CODES,
  WATER_CODES,
  type GameMap,
  type MapPlaceType,
} from '@rip/shared';

type Rgb = readonly [number, number, number];

const hex = (value: string): Rgb => [
  parseInt(value.slice(1, 3), 16),
  parseInt(value.slice(3, 5), 16),
  parseInt(value.slice(5, 7), 16),
];

/** Palette de l'aperçu : fond anthracite, forêts ternes, routes claires. */
export const PREVIEW_COLORS = {
  background: '#232120',
  plain: '#34312e',
  slope: '#4a4239',
  forest: '#465446',
  /** Fossés et drains (franchissables). */
  ditch: '#4a5c66',
  /** Rivières et ruisseaux infranchissables : bleu-gris sobre (GDD § Couches). */
  river: '#7393a8',
  /** Ponts : trait clair, teinté pour se distinguer des routes principales. */
  bridge: '#f2d9a0',
  roadMain: '#ece7dd',
  roadSecondary: '#bdb6aa',
  roadPath: '#837c71',
  places: {
    vaour: '#ffffff',
    town: '#f0e6d2',
    village: '#e6dcc8',
    hamlet: '#dcb985',
    locality: '#a8967a',
  } satisfies Record<MapPlaceType, string>,
} as const;

/** Taille du carré d'un lieu, en cellules. */
const PLACE_SIZE_CELLS: Record<MapPlaceType, number> = {
  vaour: 3,
  town: 3,
  village: 2,
  hamlet: 2,
  locality: 1,
};

/** Exagération verticale de l'ombrage, pour que le relief se lise. */
const HILLSHADE_EXAGGERATION = 2.5;
/** Lumière venant du nord-ouest, à 45° au-dessus de l'horizon. */
const LIGHT = { x: -0.5, y: 0.5, z: Math.SQRT1_2 };

function cellColor(map: GameMap, x: number, y: number): Rgb {
  const terrain = map.terrain[y]?.[x];
  const road = map.roads[y]?.[x];
  const water = map.water[y]?.[x];
  switch (terrain) {
    case TERRAIN_CODES.bridge:
      return hex(PREVIEW_COLORS.bridge);
    case TERRAIN_CODES.river:
      return hex(PREVIEW_COLORS.river);
    case TERRAIN_CODES.road:
      return hex(
        road === ROAD_CODES.main
          ? PREVIEW_COLORS.roadMain
          : road === ROAD_CODES.secondary
            ? PREVIEW_COLORS.roadSecondary
            : PREVIEW_COLORS.roadPath,
      );
    default:
      break;
  }
  if (water === WATER_CODES.ditch) {
    return hex(PREVIEW_COLORS.ditch);
  }
  if (terrain === TERRAIN_CODES.forest) {
    return hex(PREVIEW_COLORS.forest);
  }
  return hex(terrain === TERRAIN_CODES.slope ? PREVIEW_COLORS.slope : PREVIEW_COLORS.plain);
}

/** Facteur d'éclairement d'une cellule (1 sur terrain plat). */
export function hillshadeFactor(map: GameMap, x: number, y: number): number {
  const z = (cx: number, cy: number) =>
    map.altitude[
      Math.min(map.height - 1, Math.max(0, cy)) * map.width +
        Math.min(map.width - 1, Math.max(0, cx))
    ] ?? 0;
  const span = 2 * map.cellSizeMeters;
  const east = ((z(x + 1, y) - z(x - 1, y)) / span) * HILLSHADE_EXAGGERATION;
  const north = ((z(x, y - 1) - z(x, y + 1)) / span) * HILLSHADE_EXAGGERATION;
  const shade = (-east * LIGHT.x - north * LIGHT.y + LIGHT.z) / Math.hypot(east, north, 1);
  return Math.min(1.3, Math.max(0.55, shade / LIGHT.z));
}

export interface MapImage {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

export function renderMap(map: GameMap, scale: number, hillshade: boolean): MapImage {
  const width = map.width * scale;
  const height = map.height * scale;
  const data = new Uint8ClampedArray(width * height * 4);
  const paint = (cellX: number, cellY: number, color: Rgb, factor = 1) => {
    for (let py = cellY * scale; py < (cellY + 1) * scale; py++) {
      for (let px = cellX * scale; px < (cellX + 1) * scale; px++) {
        if (px < 0 || py < 0 || px >= width || py >= height) {
          continue;
        }
        const offset = (py * width + px) * 4;
        data[offset] = color[0] * factor;
        data[offset + 1] = color[1] * factor;
        data[offset + 2] = color[2] * factor;
        data[offset + 3] = 255;
      }
    }
  };

  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      // Les routes, l'eau et les ponts restent nets : seul le terrain est ombré.
      const shaded =
        hillshade && map.roads[y]?.[x] === EMPTY_CELL_CODE && map.water[y]?.[x] === EMPTY_CELL_CODE;
      paint(x, y, cellColor(map, x, y), shaded ? hillshadeFactor(map, x, y) : 1);
    }
  }
  // Lieux : carré plein cerclé d'une cellule de fond, pour se détacher des routes.
  for (const place of map.places) {
    const size = PLACE_SIZE_CELLS[place.type];
    const start = -Math.floor(size / 2);
    for (let dy = start - 1; dy < start + size + 1; dy++) {
      for (let dx = start - 1; dx < start + size + 1; dx++) {
        paint(place.cell.x + dx, place.cell.y + dy, hex(PREVIEW_COLORS.background));
      }
    }
    for (let dy = start; dy < start + size; dy++) {
      for (let dx = start; dx < start + size; dx++) {
        paint(place.cell.x + dx, place.cell.y + dy, hex(PREVIEW_COLORS.places[place.type]));
      }
    }
  }
  return { width, height, data };
}
