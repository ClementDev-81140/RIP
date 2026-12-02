/**
 * Construction des objets Pixi de chaque couche, une fois au chargement. Les positions sont en
 * unités du monde (`theme.worldPxPerCell` par cellule) ; les tailles du thème « Cells » sont
 * converties ici. Les objets propres à un niveau de détail sont rendus par paires
 * `{ game, strategic }` et la scène bascule leur visibilité.
 */
import {
  BUILDING_LAYER_SCHEMA_VERSION,
  ROAD_CODES,
  TERRAIN_CODES,
  WATER_CODES,
  createRng,
  type BuildingLayer,
  type GameMap,
  type MapPlace,
} from '@rip/shared';
import {
  BufferImageSource,
  Container,
  Graphics,
  Particle,
  ParticleContainer,
  Rectangle,
  Sprite,
  Text,
  Texture,
} from 'pixi.js';
import type { DemoBattalion } from '../fixtures/demo.ts';
import { theme, type Lod } from '../theme.ts';
import { regionOutlines, signedArea } from './contours.ts';
import { forestDots } from './forest.ts';
import { playerFillPattern, strokePlayerOutline } from './patternFill.ts';
import { smoothNetwork, type Point } from './polylines.ts';
import { reliefImage, type RgbaImage } from './relief.ts';

const U = theme.worldPxPerCell;

export type PerLod<T> = Record<Lod, T>;

const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

const playerColor = (player: number) => theme.players[player - 1] ?? 0xffffff;

/** Texture depuis des octets RGBA, sans canevas 2D intermédiaire. */
function textureFromImage(image: RgbaImage): Texture {
  return new Texture({
    source: new BufferImageSource({
      resource: new Uint8Array(image.data.buffer, image.data.byteOffset, image.data.byteLength),
      width: image.width,
      height: image.height,
      alphaMode: 'premultiply-alpha-on-upload',
      scaleMode: 'linear',
    }),
  });
}

/**
 * Fond : masses grises autour de la carte, avec une ombre portée du bord. Seul le cadre est
 * peint : l'intérieur est entièrement couvert par le relief (une passe plein écran de moins).
 */
export function buildBackground(map: GameMap): Container {
  const width = map.width * U;
  const height = map.height * U;
  const margin = Math.max(width, height) * 2;
  const shadow = theme.background.edgeShadowCells * U;
  const g = new Graphics();
  const frame = (inset: number) => [
    [-margin, -margin, width + 2 * margin, margin - inset],
    [-margin, height + inset, width + 2 * margin, margin - inset],
    [-margin, -inset, margin - inset, height + 2 * inset],
    [width + inset, -inset, margin - inset, height + 2 * inset],
  ];
  for (const [x = 0, y = 0, w = 0, h = 0] of frame(shadow / 2)) g.rect(x, y, w, h);
  g.fill(theme.background.outside);
  for (const [x = 0, y = 0, w = 0, h = 0] of [
    [-shadow / 2, -shadow / 2, width + shadow, shadow / 2],
    [-shadow / 2, height, width + shadow, shadow / 2],
    [-shadow / 2, 0, shadow / 2, height],
    [width, 0, shadow / 2, height],
  ]) {
    g.rect(x, y, w, h);
  }
  g.fill(theme.background.outsideEdge);
  return g;
}

/** Relief : texture des terrasses, calculée une fois. */
export function buildRelief(map: GameMap): Sprite {
  const sprite = new Sprite(textureFromImage(reliefImage(map.altitude, map.width, map.height)));
  sprite.width = map.width * U;
  sprite.height = map.height * U;
  return sprite;
}

/** Texture d'un disque blanc antialiasé, teinté ensuite point par point. */
function dotTexture(): Texture {
  const size = 32;
  const data = new Uint8ClampedArray(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const distance = Math.hypot(x + 0.5 - size / 2, y + 0.5 - size / 2);
      const coverage = Math.min(1, Math.max(0, size / 2 - 1 - distance + 0.5));
      data.set([255, 255, 255, Math.round(coverage * 255)], (y * size + x) * 4);
    }
  }
  const texture = textureFromImage({ width: size, height: size, data });
  // Les points font 1 à 4 pixels à l'écran : mipmaps pour qu'ils restent pleins une fois réduits.
  texture.source.autoGenerateMipmaps = true;
  return texture;
}

/** Forêts : deux nuages de points (vue de jeu, vue stratégique), en particules. */
export function buildForests(map: GameMap): PerLod<ParticleContainer> {
  const texture = dotTexture();
  const forestCode = TERRAIN_CODES.forest;
  const isForest = (x: number, y: number) => map.terrain[y]?.[x] === forestCode;
  const build = (lod: Lod) => {
    const options = theme.forest[lod];
    const dots = forestDots(isForest, map.width, map.height, {
      ...options,
      shades: theme.forest.colors.length,
      seed: theme.forest.seed,
    });
    const container = new ParticleContainer({
      boundsArea: new Rectangle(0, 0, map.width * U, map.height * U),
      dynamicProperties: { position: false, vertex: false, rotation: false, color: false },
    });
    for (let i = 0; i < dots.x.length; i++) {
      const scale = ((dots.radius[i] ?? 0) * 2 * U) / texture.width;
      container.addParticle(
        new Particle({
          texture,
          x: (dots.x[i] ?? 0) * U,
          y: (dots.y[i] ?? 0) * U,
          anchorX: 0.5,
          anchorY: 0.5,
          scaleX: scale,
          scaleY: scale,
          tint: theme.forest.colors[dots.shade[i] ?? 0] ?? 0,
          alpha: theme.forest.alpha,
        }),
      );
    }
    return container;
  };
  return { game: build('game'), strategic: build('strategic') };
}

function strokePolyline(g: Graphics, points: readonly Point[], closed: boolean) {
  const [first, ...rest] = points;
  if (first === undefined) return;
  g.moveTo(first.x * U, first.y * U);
  for (const p of rest) g.lineTo(p.x * U, p.y * U);
  if (closed) g.closePath();
}

const WATER_RANKS: Record<string, number> = {
  [WATER_CODES.ditch]: 0,
  [WATER_CODES.stream]: 1,
  [WATER_CODES.river]: 2,
};
const WATER_STYLES = [
  { color: theme.water.colors.ditch, width: theme.water.widthCells.ditch },
  { color: theme.water.colors.stream, width: theme.water.widthCells.stream },
  { color: theme.water.colors.river, width: theme.water.widthCells.river },
];

/** Cours d'eau lissés et ponts (carré cerclé). */
export function buildWater(map: GameMap): Container {
  const container = new Container();
  const lines = smoothNetwork(
    map.width,
    map.height,
    (x, y) => WATER_RANKS[map.water[y]?.[x] ?? ''] ?? -1,
    theme.water.simplifyToleranceCells,
    theme.water.smoothingPasses,
  );
  WATER_STYLES.forEach((style, rank) => {
    const g = new Graphics();
    for (const line of lines.filter((l) => l.rank === rank)) {
      strokePolyline(g, line.points, line.closed);
      g.stroke({ width: style.width * U, color: style.color, cap: 'round', join: 'round' });
    }
    container.addChild(g);
  });
  return container;
}

/** Ponts : petit carré cerclé centré sur la cellule. */
export function buildBridges(map: GameMap): Graphics {
  const g = new Graphics();
  const size = theme.water.bridgeSizeCells * U;
  for (const bridge of map.bridges) {
    g.rect((bridge.x + 0.5) * U - size / 2, (bridge.y + 0.5) * U - size / 2, size, size).stroke({
      width: theme.water.bridgeLineCells * U,
      color: theme.water.bridge,
    });
  }
  return g;
}

const ROAD_RANKS: Record<string, number> = {
  [ROAD_CODES.path]: 0,
  [ROAD_CODES.secondary]: 1,
  [ROAD_CODES.main]: 2,
};
const ROAD_STYLES = [theme.roads.path, theme.roads.secondary, theme.roads.main];

/**
 * Rang d'une cellule de route ; un pont prend le meilleur rang des routes voisines pour que le
 * tracé le franchisse sans coupure.
 */
function roadRank(map: GameMap, x: number, y: number): number {
  const code = map.roads[y]?.[x] ?? '';
  const own = ROAD_RANKS[code];
  if (own !== undefined) return own;
  if (map.terrain[y]?.[x] !== TERRAIN_CODES.bridge) return -1;
  const around = [
    [x + 1, y],
    [x - 1, y],
    [x, y + 1],
    [x, y - 1],
  ].map(([nx = 0, ny = 0]) => ROAD_RANKS[map.roads[ny]?.[nx] ?? ''] ?? -1);
  return Math.max(...around);
}

/** Routes lissées : un objet par classe, du chemin (dessous) à la principale (dessus). */
export function buildRoads(map: GameMap): { container: Container; paths: Graphics } {
  const lines = smoothNetwork(
    map.width,
    map.height,
    (x, y) => roadRank(map, x, y),
    theme.roads.simplifyToleranceCells,
    theme.roads.smoothingPasses,
  );
  const container = new Container();
  const graphics = ROAD_STYLES.map((style, rank) => {
    const g = new Graphics();
    for (const line of lines.filter((l) => l.rank === rank)) {
      strokePolyline(g, line.points, line.closed);
      g.stroke({ width: style.widthCells * U, color: style.color, cap: 'round', join: 'round' });
    }
    container.addChild(g);
    return g;
  });
  return { container, paths: graphics[0] ?? new Graphics() };
}

/** Le point est-il dans la boucle (règle pair-impair) ? */
function insideLoop(p: Point, loop: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, k = loop.length - 1; i < loop.length; k = i++) {
    const a = loop[i] as Point;
    const b = loop[k] as Point;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) {
      inside = !inside;
    }
  }
  return inside;
}

/**
 * Territoires : frontières lisses (courbes de niveau de la carte des propriétaires, au milieu
 * des cellules, simplifiées puis lissées). Le même tracé sert à l'aplat translucide et au
 * contour net ; les enclaves sont découpées dans l'aplat.
 */
export function buildTerritories(
  map: GameMap,
  owners: Uint8Array,
  patterns = false,
): { fill: Graphics; outline: PerLod<Graphics> } {
  const { toleranceCells, smoothingPasses } = theme.territories.contour;
  const players = [...new Set(owners)].filter((p) => p !== 0).sort((a, b) => a - b);
  const fill = new Graphics();
  const outline = { game: new Graphics(), strategic: new Graphics() };
  for (const player of players) {
    const loops = regionOutlines(
      map.width,
      map.height,
      (x, y) => owners[y * map.width + x] === player,
      toleranceCells,
      smoothingPasses,
    ).map((contour) => contour.points.map((p) => ({ x: p.x * U, y: p.y * U })));
    const color = playerColor(player);
    // Sens horaire : bord extérieur ; sens inverse : enclave, rattachée au bord qui la contient.
    const outers = loops.filter((loop) => signedArea(loop) > 0);
    const holes = loops.filter((loop) => signedArea(loop) < 0);
    const area = (style: { fill?: ReturnType<typeof playerFillPattern>; alpha: number }) => {
      for (const outer of outers) {
        fill.poly(flat(outer)).fill({ color, ...style });
        const inner = holes.filter((hole) => insideLoop(hole[0] as Point, outer));
        if (inner.length === 0) continue;
        for (const hole of inner) fill.poly(flat(hole));
        fill.cut();
      }
    };
    area({ alpha: theme.territories.fillAlpha });
    // Motif daltonien (jalon M10, Q83) : par-dessus l'aplat, dans la couleur du joueur.
    if (patterns) area({ fill: playerFillPattern(player), alpha: theme.patterns.alpha });
    for (const lod of ['game', 'strategic'] as const) {
      if (patterns) {
        strokePlayerOutline(
          outline[lod],
          loops,
          player,
          color,
          theme.patterns.outlineCells[lod] * U,
          theme.territories.outlineAlpha,
        );
        continue;
      }
      for (const loop of loops) outline[lod].poly(flat(loop));
      outline[lod].stroke({
        width: theme.territories.outlineCells[lod] * U,
        color,
        alpha: theme.territories.outlineAlpha,
        join: 'round',
      });
    }
  }
  return { fill, outline };
}

/** Coins d'un rectangle orienté, en unités du monde. */
function rectCorners(
  cx: number,
  cy: number,
  width: number,
  length: number,
  angle: number,
): Point[] {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const hl = (length / 2) * U;
  const hw = (width / 2) * U;
  const x = cx * U;
  const y = cy * U;
  return [
    { x: x - ux * hl + uy * hw, y: y - uy * hl - ux * hw },
    { x: x + ux * hl + uy * hw, y: y + uy * hl - ux * hw },
    { x: x + ux * hl - uy * hw, y: y + uy * hl + ux * hw },
    { x: x - ux * hl - uy * hw, y: y - uy * hl + ux * hw },
  ];
}

const shift = (points: readonly Point[], dx: number, dy: number) =>
  points.map((p) => ({ x: p.x + dx, y: p.y + dy }));

/** Enveloppe convexe (chaîne monotone), pour la face visible d'un bloc extrudé. */
function hull(points: readonly Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly Point[]) => {
    const out: Point[] = [];
    for (const p of list) {
      while (
        out.length >= 2 &&
        cross(out[out.length - 2] as Point, out[out.length - 1] as Point, p) <= 0
      )
        out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/** Bâtiments : ombre portée, face sombre puis toit clair, du nord au sud. */
export function buildBuildings(layer: BuildingLayer, lift = 1): Container {
  if (layer.schemaVersion !== BUILDING_LAYER_SCHEMA_VERSION) {
    throw new Error(
      `Version de la couche des bâtiments non prise en charge : ${String(layer.schemaVersion)}.`,
    );
  }
  const style = theme.buildings;
  const shadows = new Graphics();
  const blocks = new Graphics();
  const sorted = [...layer.buildings].sort((a, b) => a[2] - b[2] || a[0] - b[0]);
  for (const [osmId, cx, cy, rawWidth, rawLength, angle] of sorted) {
    const width = Math.max(style.minSideCells, rawWidth - style.gapCells);
    const length = Math.max(style.minSideCells, rawLength - style.gapCells);
    const variation = (createRng(osmId % 2147483647).nextFloat() * 2 - 1) * style.heightVariation;
    const height =
      (style.heightBaseCells + style.heightPerSqrtAreaCells * Math.sqrt(width * length)) *
      (1 + variation) *
      lift *
      U;
    const base = rectCorners(cx, cy, width, length, angle);
    const roof = shift(base, 0, -height);
    // De la plus longue à la plus courte : l'ombre s'assombrit vers le pied du bloc.
    const steps: readonly number[] = Array.from(
      { length: style.shadowSteps },
      (_, i) => style.shadowSteps - i,
    );
    for (const step of steps) {
      // L'ombre au sol ne s'allonge pas avec l'inclinaison : seule la façade monte.
      const reach = (height * step) / style.shadowSteps / lift;
      shadows
        .poly(
          flat(
            hull([
              ...base,
              ...shift(base, reach * style.shadowOffset.x, reach * style.shadowOffset.y),
            ]),
          ),
        )
        .fill({ color: style.shadow, alpha: style.shadowAlpha / style.shadowSteps });
    }
    blocks.poly(flat(hull([...base, ...roof]))).fill(style.wall);
    blocks.poly(flat(roof)).fill(style.roof);
  }
  const container = new Container();
  container.addChild(shadows, blocks);
  return container;
}

/** Nom d'un lieu, à taille constante à l'écran (la scène compense le zoom). */
export interface PlaceLabel {
  readonly place: MapPlace;
  readonly node: Container;
}

/**
 * Noms de lieux : capitales espacées à contour sombre ; le lieu clé (type `vaour` : Vaour,
 * Saint-Antonin-Noble-Val, Pont du Renard) dans une pastille ; lieux-dits en petit cercle.
 */
export function buildPlaceLabels(map: GameMap): PlaceLabel[] {
  const style = theme.labels;
  return map.places.map((place) => {
    const node = new Container({ label: place.name });
    node.position.set((place.cell.x + 0.5) * U, (place.cell.y + 0.5) * U);
    if (place.type === 'locality') {
      node.addChild(
        new Graphics()
          .circle(0, 0, style.localityRadiusPx)
          .stroke({ width: 1.4, color: style.localityRing }),
      );
      return { place, node };
    }
    const isVaour = place.type === 'vaour';
    const text = new Text({
      text: place.name.toLocaleUpperCase('fr'),
      resolution: Math.max(2, window.devicePixelRatio),
      style: {
        fontFamily: style.fontFamily,
        fontSize: isVaour ? style.vaourSizePx : style.hamletSizePx,
        fill: isVaour ? style.vaourText : style.color,
        letterSpacing: isVaour ? style.vaourLetterSpacing : style.letterSpacing,
        ...(isVaour
          ? {}
          : { stroke: { color: style.stroke, width: style.strokeWidth, join: 'round' as const } }),
      },
    });
    text.anchor.set(0.5, 1);
    text.y = -style.offsetPx;
    if (isVaour) {
      const padX = 10;
      const padY = 5;
      node.addChild(
        new Graphics()
          .roundRect(
            -text.width / 2 - padX,
            text.y - text.height - padY,
            text.width + 2 * padX,
            text.height + 2 * padY,
            6,
          )
          .fill({ color: style.vaourPill, alpha: style.vaourPillAlpha }),
      );
    }
    node.addChild(text);
    return { place, node };
  });
}

/** Bataillons de démonstration : un point par homme, en bloc rectangulaire. */
export function buildBattalions(battalions: readonly DemoBattalion[]): Graphics {
  const g = new Graphics();
  const { dotSpacingCells: spacing, dotRadiusCells: radius } = theme.battalions;
  for (const battalion of battalions) {
    const x0 = battalion.center.x - ((battalion.columns - 1) * spacing) / 2;
    const y0 = battalion.center.y - ((battalion.rows - 1) * spacing) / 2;
    for (let i = 0; i < battalion.columns; i++) {
      for (let j = 0; j < battalion.rows; j++) {
        g.circle((x0 + i * spacing) * U, (y0 + j * spacing) * U, radius * U);
      }
    }
    g.fill(playerColor(battalion.player));
  }
  return g;
}

const quadratic = (p0: Point, p1: Point, p2: Point, t: number): Point => ({
  x: (1 - t) ** 2 * p0.x + 2 * (1 - t) * t * p1.x + t * t * p2.x,
  y: (1 - t) ** 2 * p0.y + 2 * (1 - t) * t * p1.y + t * t * p2.y,
});

/** Départ d'un ordre : bord du bloc, du côté du point de passage. */
export function orderStart(battalion: DemoBattalion, via: Point): Point {
  const halfW = ((battalion.columns - 1) * theme.battalions.dotSpacingCells) / 2 + 0.25;
  const halfH = ((battalion.rows - 1) * theme.battalions.dotSpacingCells) / 2 + 0.25;
  const dx = via.x - battalion.center.x;
  const dy = via.y - battalion.center.y;
  const t = Math.min(
    dx === 0 ? Infinity : halfW / Math.abs(dx),
    dy === 0 ? Infinity : halfH / Math.abs(dy),
  );
  return { x: battalion.center.x + dx * t, y: battalion.center.y + dy * t };
}

/** Ordres : courbe en pointillé blanc, cercle au milieu, flèche à l'arrivée. */
export function buildOrders(battalions: readonly DemoBattalion[]): Graphics {
  const g = new Graphics();
  const style = theme.battalions;
  for (const battalion of battalions) {
    if (battalion.order === undefined) continue;
    const { via, target } = battalion.order;
    const start = orderStart(battalion, via);
    const samples = Array.from({ length: 401 }, (_, i) => quadratic(start, via, target, i / 400));
    // Pointillé à pas constant le long de la courbe, flèche exclue.
    const arrow = style.arrowCells;
    let travelled = 0;
    const total = samples.reduce(
      (sum, p, i) =>
        i === 0
          ? 0
          : sum + Math.hypot(p.x - (samples[i - 1]?.x ?? 0), p.y - (samples[i - 1]?.y ?? 0)),
      0,
    );
    const period = style.dashCells + style.gapCells;
    for (let i = 1; i < samples.length; i++) {
      const a = samples[i - 1] as Point;
      const b = samples[i] as Point;
      const step = Math.hypot(b.x - a.x, b.y - a.y);
      if (travelled % period < style.dashCells && travelled < total - arrow) {
        g.moveTo(a.x * U, a.y * U).lineTo(b.x * U, b.y * U);
      }
      travelled += step;
    }
    g.stroke({ width: style.orderWidthCells * U, color: style.order, cap: 'butt' });
    const middle = samples[200] as Point;
    g.circle(middle.x * U, middle.y * U, style.markerRadiusCells * U).stroke({
      width: style.orderWidthCells * U,
      color: style.order,
    });
    g.circle(middle.x * U, middle.y * U, style.markerDotCells * U).fill(style.order);
    const end = samples[400] as Point;
    const before = samples[390] as Point;
    const heading = Math.atan2(end.y - before.y, end.x - before.x);
    g.poly([
      end.x * U,
      end.y * U,
      (end.x - arrow * Math.cos(heading - 0.45)) * U,
      (end.y - arrow * Math.sin(heading - 0.45)) * U,
      (end.x - arrow * Math.cos(heading + 0.45)) * U,
      (end.y - arrow * Math.sin(heading + 0.45)) * U,
    ]).fill(style.order);
  }
  return g;
}
