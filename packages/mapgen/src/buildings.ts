/**
 * Couche des bâtiments (`maps/vaour-buildings.json`) : chaque empreinte OpenStreetMap est
 * projetée dans la grille puis simplifiée en rectangle d'aire minimale (rectangle orienté).
 */
import {
  BUILDING_LAYER_SCHEMA_VERSION,
  type BuildingLayer,
  type BuildingRect,
  type MapSource,
} from '@rip/shared';
import { createLocalProjection, metersToGrid, type Grid, type LatLon } from './projection.ts';
import type { OsmElement } from './raw.ts';

export interface Point {
  readonly x: number;
  readonly y: number;
}

export interface OrientedRect {
  readonly centerX: number;
  readonly centerY: number;
  readonly width: number;
  readonly length: number;
  /** Orientation du grand côté, en radians dans ]−π/2, π/2]. */
  readonly angle: number;
}

const cross = (o: Point, a: Point, b: Point) =>
  (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

/** Enveloppe convexe (chaîne monotone d'Andrew), sans points alignés. */
export function convexHull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (sorted.length < 3) {
    return sorted;
  }
  const half = (list: readonly Point[]) => {
    const hull: Point[] = [];
    for (const p of list) {
      while (
        hull.length >= 2 &&
        cross(hull[hull.length - 2] as Point, hull[hull.length - 1] as Point, p) <= 0
      ) {
        hull.pop();
      }
      hull.push(p);
    }
    hull.pop();
    return hull;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Ramène un angle dans ]−π/2, π/2]. */
function normalizeAngle(angle: number): number {
  let a = angle;
  while (a <= -Math.PI / 2) a += Math.PI;
  while (a > Math.PI / 2) a -= Math.PI;
  return a;
}

/**
 * Rectangle d'aire minimale qui contient les points : l'un de ses côtés porte un côté de
 * l'enveloppe convexe, on les essaie tous. Renvoie `null` pour moins de 3 points non alignés.
 */
export function minimumAreaRect(points: readonly Point[]): OrientedRect | null {
  const hull = convexHull(points);
  if (hull.length < 3) {
    return null;
  }
  let best: (OrientedRect & { area: number }) | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i] as Point;
    const b = hull[(i + 1) % hull.length] as Point;
    const edge = Math.atan2(b.y - a.y, b.x - a.x);
    const ux = Math.cos(edge);
    const uy = Math.sin(edge);
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    for (const p of hull) {
      const u = p.x * ux + p.y * uy;
      const v = -p.x * uy + p.y * ux;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const sizeU = maxU - minU;
    const sizeV = maxV - minV;
    const area = sizeU * sizeV;
    if (best === null || area < best.area - 1e-12) {
      const cu = (minU + maxU) / 2;
      const cv = (minV + maxV) / 2;
      const longAlongU = sizeU >= sizeV;
      best = {
        area,
        centerX: cu * ux - cv * uy,
        centerY: cu * uy + cv * ux,
        width: longAlongU ? sizeV : sizeU,
        length: longAlongU ? sizeU : sizeV,
        angle: normalizeAngle(longAlongU ? edge : edge + Math.PI / 2),
      };
    }
  }
  if (best === null) {
    return null;
  }
  return {
    centerX: best.centerX,
    centerY: best.centerY,
    width: best.width,
    length: best.length,
    angle: best.angle,
  };
}

const round = (value: number, digits: number) => {
  const factor = 10 ** digits;
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
};

/** Coins d'un rectangle orienté, dans le sens direct du repère de la grille. */
export function rectCorners(rect: OrientedRect): Point[] {
  const ux = Math.cos(rect.angle);
  const uy = Math.sin(rect.angle);
  const hl = rect.length / 2;
  const hw = rect.width / 2;
  return [
    { x: rect.centerX - ux * hl + uy * hw, y: rect.centerY - uy * hl - ux * hw },
    { x: rect.centerX + ux * hl + uy * hw, y: rect.centerY + uy * hl - ux * hw },
    { x: rect.centerX + ux * hl - uy * hw, y: rect.centerY + uy * hl + ux * hw },
    { x: rect.centerX - ux * hl - uy * hw, y: rect.centerY - uy * hl + ux * hw },
  ];
}

/** Aire d'un polygone simple (valeur absolue, formule du lacet). */
export function polygonArea(points: readonly Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i] as Point;
    const b = points[(i + 1) % points.length] as Point;
    sum += a.x * b.y - b.x * a.y;
  }
  return Math.abs(sum) / 2;
}

/** Aire de l'intersection de deux polygones convexes (découpage de Sutherland-Hodgman). */
export function convexIntersectionArea(
  subject: readonly Point[],
  clipper: readonly Point[],
): number {
  const orientation = Math.sign(
    clipper.reduce((sum, a, i) => {
      const b = clipper[(i + 1) % clipper.length] as Point;
      return sum + a.x * b.y - b.x * a.y;
    }, 0),
  );
  let output = [...subject];
  for (let i = 0; i < clipper.length && output.length > 0; i++) {
    const a = clipper[i] as Point;
    const b = clipper[(i + 1) % clipper.length] as Point;
    const side = (p: Point) => orientation * cross(a, b, p);
    const input = output;
    output = [];
    for (let k = 0; k < input.length; k++) {
      const current = input[k] as Point;
      const previous = input[(k + input.length - 1) % input.length] as Point;
      const crossing = () => {
        const t = side(previous) / (side(previous) - side(current));
        return {
          x: previous.x + t * (current.x - previous.x),
          y: previous.y + t * (current.y - previous.y),
        };
      };
      if (side(current) >= 0) {
        if (side(previous) < 0) output.push(crossing());
        output.push(current);
      } else if (side(previous) >= 0) {
        output.push(crossing());
      }
    }
  }
  return output.length >= 3 ? polygonArea(output) : 0;
}

/** Un bâtiment en cours de construction : ses empreintes (plusieurs après fusion) et leur rectangle. */
export interface BuildingGroup {
  readonly osmId: number;
  readonly points: readonly Point[];
  /** Surface bâtie : somme des aires des empreintes (elles ne se chevauchent pas dans OSM). */
  readonly footprintArea: number;
  readonly rect: OrientedRect;
}

/** Fusion : chevauchement minimal des rectangles, en part du plus petit. */
export const MERGE_MIN_OVERLAP = 0.05;
/** Fusion : part minimale de surface bâtie dans le rectangle fusionné (pas de bloc géant). */
export const MERGE_MIN_FILL = 0.6;

/**
 * Fusionne les bâtiments dont les rectangles se chevauchent : le bloc fusionné est le rectangle
 * d'aire minimale de l'union des empreintes. On fusionne d'abord la paire qui se chevauche le
 * plus (à égalité, les plus petits identifiants), tant que le rectangle obtenu reste rempli à
 * `MERGE_MIN_FILL` ; un bloc fusionné garde le plus petit identifiant OSM de ses bâtiments.
 */
export function mergeOverlapping(groups: readonly BuildingGroup[]): BuildingGroup[] {
  const current = [...groups].sort((a, b) => a.osmId - b.osmId);
  const corners = new Map<BuildingGroup, Point[]>(current.map((g) => [g, rectCorners(g.rect)]));
  const rectArea = (g: BuildingGroup) => g.rect.width * g.rect.length;
  const tryMerge = (
    a: BuildingGroup,
    b: BuildingGroup,
  ): { group: BuildingGroup; overlap: number } | null => {
    const reach = (a.rect.length + b.rect.length) / 2;
    if (
      Math.abs(a.rect.centerX - b.rect.centerX) > reach ||
      Math.abs(a.rect.centerY - b.rect.centerY) > reach
    ) {
      return null;
    }
    const shared = convexIntersectionArea(corners.get(a) ?? [], corners.get(b) ?? []);
    const overlap = shared / Math.min(rectArea(a), rectArea(b));
    if (!(overlap > MERGE_MIN_OVERLAP)) return null;
    const points = [...a.points, ...b.points];
    const rect = minimumAreaRect(points);
    if (rect === null) return null;
    const footprintArea = a.footprintArea + b.footprintArea;
    if (footprintArea / (rect.width * rect.length) < MERGE_MIN_FILL) return null;
    return { group: { osmId: Math.min(a.osmId, b.osmId), points, footprintArea, rect }, overlap };
  };
  for (;;) {
    let best: { i: number; j: number; group: BuildingGroup; overlap: number } | null = null;
    for (let i = 0; i < current.length; i++) {
      for (let j = i + 1; j < current.length; j++) {
        const merged = tryMerge(current[i] as BuildingGroup, current[j] as BuildingGroup);
        if (merged !== null && (best === null || merged.overlap > best.overlap + 1e-12)) {
          best = { i, j, ...merged };
        }
      }
    }
    if (best === null) return current;
    current.splice(best.j, 1);
    current.splice(best.i, 1, best.group);
    corners.set(best.group, rectCorners(best.group.rect));
    current.sort((a, b) => a.osmId - b.osmId);
  }
}

export interface BuildingLayerInputs {
  readonly grid: Grid;
  readonly center: LatLon;
  readonly footprints: readonly OsmElement[];
  readonly osmDataDate: string;
}

/**
 * Construit la couche : empreintes projetées dans la grille, bâtiments qui se chevauchent
 * fusionnés, puis blocs dont le centre tombe dans la grille, triés par identifiant.
 */
export function buildBuildingLayer(inputs: BuildingLayerInputs): BuildingLayer {
  const { grid } = inputs;
  const projection = createLocalProjection(inputs.center);
  const groups: BuildingGroup[] = [];
  for (const element of [...inputs.footprints].sort((a, b) => a.id - b.id)) {
    const points = (element.geometry ?? []).map((point) => {
      const { gx, gy } = metersToGrid(grid, projection.toMeters(point));
      return { x: gx, y: gy };
    });
    const rect = minimumAreaRect(points);
    if (rect !== null) {
      groups.push({ osmId: element.id, points, footprintArea: polygonArea(points), rect });
    }
  }
  const buildings: BuildingRect[] = [];
  for (const { osmId, rect } of mergeOverlapping(groups)) {
    if (
      rect.centerX < 0 ||
      rect.centerY < 0 ||
      rect.centerX >= grid.width ||
      rect.centerY >= grid.height
    ) {
      continue;
    }
    buildings.push([
      osmId,
      round(rect.centerX, 3),
      round(rect.centerY, 3),
      round(rect.width, 3),
      round(rect.length, 3),
      round(rect.angle, 4),
    ]);
  }
  const source: MapSource = {
    name: 'OpenStreetMap',
    license: 'Open Database License (ODbL) 1.0',
    attribution: '© les contributeurs d’OpenStreetMap, https://www.openstreetmap.org/copyright',
    dataDate: inputs.osmDataDate,
  };
  return {
    schemaVersion: BUILDING_LAYER_SCHEMA_VERSION,
    width: grid.width,
    height: grid.height,
    sources: [source],
    buildings,
  };
}

/** Texte du fichier : un bâtiment par ligne, pour des différences lisibles. */
export function serializeBuildingLayer(layer: BuildingLayer): string {
  const sources = JSON.stringify(layer.sources, null, 2).replaceAll('\n', '\n  ');
  const rows = layer.buildings.map((b) => JSON.stringify(b)).join(',\n    ');
  return `{\n  "schemaVersion": ${String(layer.schemaVersion)},\n  "width": ${String(layer.width)},\n  "height": ${String(layer.height)},\n  "sources": ${sources},\n  "buildings": [\n    ${rows}\n  ]\n}\n`;
}
