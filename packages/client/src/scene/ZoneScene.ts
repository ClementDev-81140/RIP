/**
 * Scène V2 du damier de zones : application Pixi qui rend les zones (couleurs de terrain), les
 * frontières entre zones adjacentes, les lieux, les QG et les bataillons, puis le brouillard de
 * guerre. Tout est construit une fois ; une image ne fait que refléter l'état de partie V2.
 */
import { Application, Container, Graphics, type Container as ContainerType } from 'pixi.js';
import { decodeRuns, type GameView, type SimZoneMap, type ZoneType } from '@rip/shared';
import { playerColor } from '../theme.ts';
import { playerPattern } from './playerPatterns.ts';
import {
  cellPixelSize,
  fitDamier,
  isSameTerrain,
  neighborsOf,
  zoneOrigin,
  zoneAtPoint,
  type DamierMetrics,
} from './zoneLayers.ts';

const DAME_GAP = 2;
const DAME_CELL_BASE = 48;

export interface ZoneSceneOptions {
  readonly map: SimZoneMap;
  readonly cellSize?: number;
  readonly gap?: number;
  readonly onSelectZone?: (zone: number) => void;
}

/** Palette d'affichage (plus lisible que les couleurs brutes, fond sombre). */
const LEGEND: Record<ZoneType, string> = {
  builtUp: '#5a5140',
  river: '#2c557a',
  bridge: '#6a8c9a',
  steep: '#75614c',
  forest: '#33623c',
  hill: '#857350',
  road: '#756860',
  plain: '#61704a',
  place: '#a07c44',
};

export class ZoneScene {
  readonly app = new Application();
  private readonly world = new Container({ label: 'world' });
  private readonly zonesLayer = new Container({ label: 'zones' });
  private readonly bordersLayer = new Container({ label: 'borders' });
  private readonly unitsLayer = new Container({ label: 'units' });
  private readonly fogLayer = new Container({ label: 'fog' });
  private readonly ownersLayer = new Container({ label: 'owners' });
  private readonly selectionLayer = new Container({ label: 'selection' });
  private readonly pathLayer = new Container({ label: 'path' });
  private readonly onSelectZone: ((zone: number) => void) | undefined;
  private readonly map: SimZoneMap;
  private readonly metrics: DamierMetrics;
  private readonly cell: number;
  private readonly originOf: (index: number) => { x: number; y: number };
  private mounted = false;
  private disposed = false;
  private cleanups: Array<() => void> = [];

  constructor(options: ZoneSceneOptions) {
    this.map = options.map;
    this.onSelectZone = options.onSelectZone;
    this.metrics = { cellSize: options.cellSize ?? DAME_CELL_BASE, gap: options.gap ?? DAME_GAP };
    this.cell = cellPixelSize(this.map.width * this.metrics.cellSize, this.map.width, this.metrics);
    this.originOf = (index: number) => zoneOrigin(index, this.map.width, this.metrics, this.cell);
    this.world.addChild(
      this.zonesLayer,
      this.bordersLayer,
      this.fogLayer,
      this.ownersLayer,
      this.unitsLayer,
      this.pathLayer,
      this.selectionLayer,
    );
    this.buildStaticLayers();
  }

  /** Monte le rendu sur un conteneur HTML et positionne la carte au centre. */
  async mount(host: HTMLElement): Promise<void> {
    await this.app.init({
      background: '#0e0f12',
      resizeTo: host,
      antialias: true,
      resolution: Math.min(2, host.clientWidth > 800 ? 2 : 1),
      autoDensity: true,
    });
    if (this.disposed) {
      this.app.destroy(true, { children: true });
      return;
    }
    this.app.stage.addChild(this.world);
    host.appendChild(this.app.canvas);
    const canvas = this.app.canvas;
    const onClick = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) return;
      const screen = this.app.renderer.screen;
      const x = ((event.clientX - rect.left) * screen.width) / rect.width;
      const y = ((event.clientY - rect.top) * screen.height) / rect.height;
      const localX = (x - this.world.position.x) / this.world.scale.x;
      const localY = (y - this.world.position.y) / this.world.scale.y;
      const zone = zoneAtPoint(localX, localY, this.map.width, this.metrics, this.cell);
      if (zone !== null) this.onSelectZone?.(zone);
    };
    canvas.addEventListener('click', onClick);
    this.cleanups.push(() => {
      canvas.removeEventListener('click', onClick);
    });
    this.app.renderer.on('resize', () => {
      this.fit();
    });
    this.mounted = true;
    this.fit();
  }

  /** Centre le damier dans la fenêtre. */
  private fit(): void {
    const view = this.app.renderer.screen;
    const total = this.map.width * (this.cell + this.metrics.gap) + this.metrics.gap;
    const fitted = fitDamier(view.width, view.height, total);
    this.world.scale.set(fitted.scale);
    this.world.position.set(fitted.x, fitted.y);
  }

  /** Rendu statique : zones et frontières (reconstruit une fois au chargement). */
  private buildStaticLayers(): void {
    this.zonesLayer.removeChildren();
    this.bordersLayer.removeChildren();
    for (let i = 0; i < this.map.zoneType.length; i++) {
      this.zonesLayer.addChild(this.drawZone(i));
    }
    const borders = new Graphics();
    for (let i = 0; i < this.map.zoneType.length; i++) {
      for (const neighbor of neighborsOf(i, this.map.width)) {
        if (neighbor > i && !isSameTerrain(this.map, i, neighbor)) {
          this.drawBorder(borders, i, neighbor);
        }
      }
    }
    this.bordersLayer.addChild(borders);
  }

  /** Case de la zone `index`, colorée par son type de terrain. */
  private drawZone(index: number): ContainerType {
    const origin = this.originOf(index);
    const graphics = new Graphics();
    graphics.roundRect(origin.x, origin.y, this.cell, this.cell, 3);
    const type = this.map.zoneType[index];
    graphics.fill(type === undefined ? LEGEND.plain : LEGEND[type]);
    return graphics;
  }

  /** Traçage d'une frontière entre deux zones adjacentes d'un même type différent. */
  private drawBorder(graphics: Graphics, a: number, b: number): void {
    const oa = this.originOf(a);
    const ob = this.originOf(b);
    const edge = this.sharedEdge(oa, ob);
    if (edge === null) return;
    graphics.rect(edge.x, edge.y, edge.w, edge.h);
    graphics.stroke({ width: 1, color: '#1b1d22' });
  }

  /** Segment commun entre deux cases adjacentes (horizontal ou vertical). */
  private sharedEdge(
    a: { x: number; y: number },
    b: { x: number; y: number },
  ): { x: number; y: number; w: number; h: number } | null {
    const gap = this.metrics.gap;
    if (b.x === a.x + this.cell + gap) {
      // B est à droite de A : frontière verticale entre les deux.
      return { x: a.x + this.cell, y: a.y, w: gap, h: this.cell };
    }
    if (b.x === a.x - this.cell - gap) {
      return { x: a.x - gap, y: a.y, w: gap, h: this.cell };
    }
    if (b.y === a.y + this.cell + gap) {
      // B est en bas : frontière horizontale.
      return { x: a.x, y: a.y + this.cell, w: this.cell, h: gap };
    }
    if (b.y === a.y - this.cell - gap) {
      return { x: a.x, y: a.y - gap, w: this.cell, h: gap };
    }
    return null;
  }

  /** Met à jour les bataillons et le brouillard d'après une vue de partie V2. */
  setGameView(view: GameView, patterns = false, colors: readonly number[] = []): void {
    for (const child of this.unitsLayer.removeChildren()) child.destroy();
    for (const child of this.ownersLayer.removeChildren()) child.destroy();
    const owners = decodeRuns(view.ownerRuns, this.map.zoneType.length);
    const borders = new Graphics();
    if (owners !== null) {
      owners.forEach((owner, zone) => {
        if (owner === 0) return;
        const origin = this.originOf(zone);
        borders.rect(origin.x + 1, origin.y + 1, this.cell - 2, this.cell - 2);
        const color = colors[owner - 1] ?? owner - 1;
        borders.stroke({ width: 3, color: playerColor(color) });
        if (patterns) this.drawPattern(borders, origin.x + 4, origin.y + 4, this.cell - 8, color);
      });
    }
    this.ownersLayer.addChild(borders);
    const playerIndex = view.own?.index ?? 0;
    const counts = new Map<number, number>();
    const draw = (zone: number, owner: number) => {
      const origin = this.originOf(zone);
      const index = counts.get(zone) ?? 0;
      counts.set(zone, index + 1);
      const graphics = new Graphics();
      graphics.circle(
        origin.x + this.cell * (0.27 + (index % 2) * 0.46),
        origin.y + this.cell * (0.27 + (Math.floor(index / 2) % 2) * 0.46),
        Math.max(4, this.cell / 6),
      );
      const color = colors[owner] ?? owner;
      graphics.fill(playerColor(color));
      graphics.stroke({ width: 2, color: '#ffffff' });
      if (patterns) {
        const x = origin.x + this.cell * (0.27 + (index % 2) * 0.46);
        const y = origin.y + this.cell * (0.27 + (Math.floor(index / 2) % 2) * 0.46);
        const size = Math.max(4, this.cell / 6) * 1.1;
        this.drawPattern(graphics, x - size / 2, y - size / 2, size, color);
      }
      this.unitsLayer.addChild(graphics);
    };
    for (const battalion of view.battalions) draw(battalion.zone, playerIndex);
    for (const ally of view.allies) draw(ally.zone, ally.owner);
    for (const seen of view.seen) if (seen.zone >= 0) draw(seen.zone, seen.owner);
    this.buildFog(view);
  }

  private drawPattern(graphics: Graphics, x: number, y: number, size: number, color: number): void {
    const pattern = playerPattern(color);
    for (const [x1, y1, x2, y2] of pattern.lines) {
      graphics.moveTo(x + x1 * size, y + y1 * size);
      graphics.lineTo(x + x2 * size, y + y2 * size);
      graphics.stroke({ width: 1.5, color: '#ffffff', alpha: 0.85 });
    }
    for (const [px, py] of pattern.dots) {
      graphics.circle(x + px * size, y + py * size, Math.max(1, size * 0.04));
      graphics.fill({ color: '#ffffff', alpha: 0.85 });
    }
  }

  /** Trace l'itinéraire reçu du serveur, sans calculer d'ordre côté client. */
  setPath(start: number | null, path: readonly number[]): void {
    for (const child of this.pathLayer.removeChildren()) child.destroy();
    if (start === null || path.length === 0) return;
    const line = new Graphics();
    const first = this.originOf(start);
    line.moveTo(first.x + this.cell / 2, first.y + this.cell / 2);
    for (const zone of path) {
      const point = this.originOf(zone);
      line.lineTo(point.x + this.cell / 2, point.y + this.cell / 2);
    }
    line.stroke({ width: 3, color: '#ffffff' });
    this.pathLayer.addChild(line);
  }

  /** Entoure la zone choisie, ou efface la sélection. */
  setSelectedZone(zone: number | null): void {
    for (const child of this.selectionLayer.removeChildren()) child.destroy();
    if (zone === null || zone < 0 || zone >= this.map.zoneType.length) return;
    const origin = this.originOf(zone);
    const outline = new Graphics();
    outline.rect(origin.x, origin.y, this.cell, this.cell);
    outline.stroke({ width: 3, color: '#ffffff' });
    this.selectionLayer.addChild(outline);
  }

  /** Brouillard de guerre : les zones non découvertes sont masquées. */
  private buildFog(view: GameView): void {
    for (const child of this.fogLayer.removeChildren()) child.destroy();
    const seen = new Set<number>();
    for (const battalion of view.battalions) seen.add(battalion.zone);
    for (const ally of view.allies) seen.add(ally.zone);
    for (const seenBattalion of view.seen)
      if (seenBattalion.zone >= 0) seen.add(seenBattalion.zone);
    // Vision partagée : zones adjacentes à un bataillon allié sont découvertes.
    const discovered = new Set<number>(seen);
    for (const index of seen) {
      for (const neighbor of neighborsOf(index, this.map.width)) discovered.add(neighbor);
    }
    if (view.spectator) {
      // Spectateur ou éliminé : tout est découvert.
      for (let i = 0; i < this.map.zoneType.length; i++) discovered.add(i);
    }
    const fog = new Graphics();
    for (let i = 0; i < this.map.zoneType.length; i++) {
      if (discovered.has(i)) continue;
      const origin = this.originOf(i);
      fog.roundRect(origin.x, origin.y, this.cell, this.cell, 3);
      fog.fill({ color: '#0b0c0f', alpha: 0.85 });
    }
    this.fogLayer.addChild(fog);
  }

  /** Détruit la scène et libère les ressources. */
  destroy(): void {
    this.disposed = true;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups = [];
    if (this.mounted) {
      this.app.destroy(true, { children: true });
      this.mounted = false;
    } else {
      this.world.destroy({ children: true });
    }
  }
}
