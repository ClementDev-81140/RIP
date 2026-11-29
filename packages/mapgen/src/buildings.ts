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

export interface BuildingLayerInputs {
  readonly grid: Grid;
  readonly center: LatLon;
  readonly footprints: readonly OsmElement[];
  readonly osmDataDate: string;
}

/** Construit la couche : bâtiments dont le centre tombe dans la grille, triés par identifiant. */
export function buildBuildingLayer(inputs: BuildingLayerInputs): BuildingLayer {
  const { grid } = inputs;
  const projection = createLocalProjection(inputs.center);
  const buildings: BuildingRect[] = [];
  for (const element of [...inputs.footprints].sort((a, b) => a.id - b.id)) {
    const points = (element.geometry ?? []).map((point) => {
      const { gx, gy } = metersToGrid(grid, projection.toMeters(point));
      return { x: gx, y: gy };
    });
    const rect = minimumAreaRect(points);
    if (
      rect === null ||
      rect.centerX < 0 ||
      rect.centerY < 0 ||
      rect.centerX >= grid.width ||
      rect.centerY >= grid.height
    ) {
      continue;
    }
    buildings.push([
      element.id,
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
