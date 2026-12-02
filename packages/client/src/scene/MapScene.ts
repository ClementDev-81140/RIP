/**
 * Scène de la carte : application Pixi, couches dans l'ordre du GDD, caméra (molette, pincement,
 * glisser) et bascule du niveau de détail. Tout est construit une fois au chargement ; une image
 * ne fait que déplacer le conteneur du monde.
 */
import type { BuildingLayer, GameMap } from '@rip/shared';
import { Application, Container } from 'pixi.js';
import { demoBattalions, demoOwners } from '../fixtures/demo.ts';
import { theme, type Lod } from '../theme.ts';
import {
  buildBackground,
  buildBattalions,
  buildBridges,
  buildBuildings,
  buildForests,
  buildOrders,
  buildPlaceLabels,
  buildRelief,
  buildRoads,
  buildTerritories,
  buildWater,
  type PerLod,
  type PlaceLabel,
} from './buildLayers.ts';
import {
  clampCamera,
  gameScale,
  lodFor,
  panBy,
  scaleY,
  squashFor,
  wheelFactor,
  zoomAt,
  type Camera,
  type Viewport,
  type WorldSize,
} from './camera.ts';
import type { BattalionBlock, RouteLine } from '../game/battalionScene.ts';
import type { CombatMarker } from '../game/combatView.ts';
import { buildBattalionBlocks, buildCombatMarkers, buildRoutes, FogVeil } from './battalions.ts';
import type { HeavySprite, LightSprite } from '../game/buildingView.ts';
import { createLayers, type LayerId } from './layers.ts';
import {
  buildBrokenBridges,
  buildCellHighlight,
  buildPlacementGhost,
  buildHeavyWorks,
  buildLightWorks,
  buildTargetRings,
} from './works.ts';
import { buildHqMarkers, buildPushes, NO_MARKERS, type SceneMarkers } from './markers.ts';
import type { Point } from './polylines.ts';
import { buildPings, type PingMarker } from './pings.ts';

/** Au-delà de ce déplacement (pixels d'écran), un appui est un glisser et non un clic. */
const CLICK_TOLERANCE_PX = 6;

export interface MapSceneOptions {
  readonly map: GameMap;
  readonly buildings: BuildingLayer;
  /** Vue initiale : vue de jeu centrée sur le lieu clé (défaut ; Vaour sur Vaour) ou carte entière. */
  readonly initialView?: 'game' | 'strategic';
  /** Données de démonstration du jalon M3 (territoires, bataillons, ordres) : captures. */
  readonly demo?: boolean;
}

/** Hameaux et lieux-dits disparaissent en vue lointaine ; le lieu clé (Vaour sur Vaour) reste. */
const visibleInLod = (label: PlaceLabel, lod: Lod) =>
  lod === 'game' || label.place.type === 'vaour';

export class MapScene {
  private readonly app = new Application();
  private readonly world = new Container({ label: 'world' });
  private camera: Camera = { centerX: 0, centerY: 0, scale: 1 };
  private lod: Lod | null = null;
  private labels: PlaceLabel[] = [];
  private perLod: PerLod<Container>[] = [];
  private paths: Container | null = null;
  private worldSize: WorldSize = { width: 0, height: 0 };
  private readonly pointers = new Map<number, { x: number; y: number }>();
  private readonly cleanups: (() => void)[] = [];
  private destroyed = false;
  private initialized = false;
  private layers: Record<LayerId, Container> | null = null;
  private map: GameMap | null = null;
  private territoryNodes: { fill: Container; outline: PerLod<Container> } | null = null;
  private markerNodes: Container[] = [];
  private battalionNode: Container | null = null;
  private routeNode: Container | null = null;
  private combatNode: Container | null = null;
  private fog: FogVeil | null = null;
  private workNodes: Container[] = [];
  private brokenNode: Container | null = null;
  private targetNodes: Container[] = [];
  private pingNode: Container | null = null;
  /** Réglages d'affichage (jalon M10) et ce qu'il faut pour redessiner quand ils changent. */
  private patterns = false;
  private tilted = false;
  private textScale = 1;
  private owners: Uint8Array | null = null;
  private blocks: readonly BattalionBlock[] = [];
  private buildingLayer: BuildingLayer | null = null;
  private buildingNode: Container | null = null;
  /** Appelé au clic (sans glisser) sur une cellule de la carte. */
  /** Clic sur une cellule ; `shift` : touche Maj enfoncée (point de passage). */
  onCellClick:
    ((cell: Point, modifiers: { readonly shift: boolean; readonly alt: boolean }) => void) | null =
    null;
  /**
   * Cellule sous la souris (sans bouton enfoncé), `null` quand elle quitte la carte ; `screen` :
   * position du pointeur dans le canevas. Appelé seulement quand la cellule change.
   */
  onCellHover: ((cell: Point | null, screen: { x: number; y: number }) => void) | null = null;
  /** Clic droit sans glisser (annuler un mode). */
  onCancel: (() => void) | null = null;
  private ghostNode: Container | null = null;

  /** Monte la scène dans `host`. Résout quand la première image est prête. */
  async mount(host: HTMLElement, options: MapSceneOptions): Promise<void> {
    await this.app.init({
      resizeTo: host,
      background: theme.background.outside,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio),
      preference: 'webgl',
    });
    this.initialized = true;
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    host.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.build(options.map, options.buildings, options.demo ?? false);
    this.resetView(options.initialView ?? 'game', options.map);
    this.listen(this.app.canvas);
    const onResize = () => {
      this.setCamera(this.camera);
    };
    this.app.renderer.on('resize', onResize);
    this.cleanups.push(() => this.app.renderer.off('resize', onResize));
  }

  destroy(): void {
    this.destroyed = true;
    for (const cleanup of this.cleanups) cleanup();
    this.cleanups.length = 0;
    if (this.initialized) {
      this.app.destroy(true, { children: true, texture: true });
    }
  }

  private build(map: GameMap, buildingLayer: BuildingLayer, demo: boolean): void {
    const U = theme.worldPxPerCell;
    this.worldSize = { width: map.width * U, height: map.height * U };
    this.map = map;
    const layers = createLayers(this.world);
    this.layers = layers;
    layers.background.addChild(buildBackground(map));
    layers.relief.addChild(buildRelief(map));
    const forests = buildForests(map);
    layers.forests.addChild(forests.game, forests.strategic);
    const { container: roads, paths } = buildRoads(map);
    this.paths = paths;
    // Ponts dans la couche « Rivières et ponts » (GDD), assez grands pour dépasser de la route.
    layers.water.addChild(buildWater(map), buildBridges(map));
    layers.roads.addChild(roads);
    this.buildingLayer = buildingLayer;
    this.buildingNode = buildBuildings(buildingLayer);
    layers.places.addChild(this.buildingNode);
    this.labels = buildPlaceLabels(map);
    for (const label of this.labels) layers.places.addChild(label.node);
    this.perLod = [forests];
    if (demo) {
      this.setOwners(demoOwners(map.width, map.height));
      layers.battalions.addChild(buildBattalions(demoBattalions));
      layers.orders.addChild(buildOrders(demoBattalions));
    }
  }

  /**
   * Remplace les territoires : `owners[i]` est le joueur (1 à 8, couleur du GDD) qui tient la
   * cellule i, 0 si personne. Environ 15 ms pour toute la carte.
   */
  setOwners(owners: ArrayLike<number> | null): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    if (this.territoryNodes) {
      const old = this.territoryNodes;
      this.perLod = this.perLod.filter((pair) => pair !== old.outline);
      for (const node of [old.fill, old.outline.game, old.outline.strategic]) {
        node.destroy({ children: true });
      }
      this.territoryNodes = null;
    }
    this.owners = owners === null ? null : Uint8Array.from(owners);
    if (this.owners === null) return;
    const territories = buildTerritories(map, this.owners, this.patterns);
    layers.territories.addChild(
      territories.fill,
      territories.outline.game,
      territories.outline.strategic,
    );
    this.territoryNodes = territories;
    this.perLod.push(territories.outline);
    territories.outline.game.visible = this.lod !== 'strategic';
    territories.outline.strategic.visible = this.lod === 'strategic';
  }

  /** Remplace les QG, le QG proposé et les poussées en cours. */
  setMarkers(markers: SceneMarkers = NO_MARKERS): void {
    const { layers } = this;
    if (!layers) return;
    for (const node of this.markerNodes) node.destroy();
    const hqs = buildHqMarkers(markers);
    const pushes = buildPushes(markers);
    layers.places.addChild(hqs);
    layers.orders.addChild(pushes);
    this.markerNodes = [hqs, pushes];
  }

  /** Remplace les blocs de bataillons (siens, ennemis vus, fantômes). */
  setBattalions(blocks: readonly BattalionBlock[]): void {
    const { layers } = this;
    if (!layers) return;
    this.blocks = blocks;
    this.battalionNode?.destroy();
    this.battalionNode = buildBattalionBlocks(blocks, this.patterns);
    layers.battalions.addChild(this.battalionNode);
  }

  /** Remplace les itinéraires de ses bataillons. */
  setRoutes(routes: readonly RouteLine[]): void {
    const { layers } = this;
    if (!layers) return;
    this.routeNode?.destroy();
    this.routeNode = buildRoutes(routes);
    layers.orders.addChild(this.routeNode);
  }

  /** Remplace les repères de combat du dernier tour (mêlées, sièges). */
  setCombatMarkers(markers: readonly CombatMarker[]): void {
    const { layers } = this;
    if (!layers) return;
    this.combatNode?.destroy();
    this.combatNode = buildCombatMarkers(markers);
    layers.orders.addChild(this.combatNode);
  }

  /** Remplace les bâtiments lourds et les structures légères (chantiers et ordres en attente). */
  setWorks(works: {
    readonly heavy: readonly HeavySprite[];
    readonly light: readonly LightSprite[];
    readonly pendingHeavy: readonly number[];
    readonly pendingLight: readonly number[];
  }): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    for (const node of this.workNodes) node.destroy();
    const heavy = buildHeavyWorks(works.heavy, works.pendingHeavy, map.width);
    const light = buildLightWorks(works.light, works.pendingLight, map.width);
    layers.places.addChild(heavy);
    layers.structures.addChild(light);
    this.workNodes = [heavy, light];
  }

  /** Ponts réels détruits, redessinés en rivière par-dessus la route. */
  setBrokenBridges(cells: readonly number[], horizontalRiver: (cell: number) => boolean): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    this.brokenNode?.destroy();
    this.brokenNode = null;
    if (cells.length === 0) return;
    this.brokenNode = buildBrokenBridges(cells, map.width, horizontalRiver);
    layers.roads.addChild(this.brokenNode);
  }

  /** Cellules où l'on peut bâtir (surbrillance) et cibles ponctuelles ; `null` pour les ôter. */
  setBuildTargets(cells: ArrayLike<number> | null, rings: readonly number[] = []): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    for (const node of this.targetNodes) node.destroy();
    this.targetNodes = [];
    if (cells) this.targetNodes.push(buildCellHighlight(cells, map.width));
    if (rings.length > 0) this.targetNodes.push(buildTargetRings(rings, map.width));
    for (const node of this.targetNodes) layers.orders.addChild(node);
  }

  /** Silhouette du placement sur ces cellules (verte ou rouge) ; `null` pour l'ôter. */
  setGhost(
    ghost: {
      readonly cells: readonly number[];
      readonly valid: boolean;
      /** Écart minimal à tracer autour (bâtiment lourd), en cellules. */
      readonly spacing: number | null;
    } | null,
  ): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    this.ghostNode?.destroy();
    this.ghostNode = null;
    if (!ghost || ghost.cells.length === 0) return;
    this.ghostNode = buildPlacementGhost(ghost.cells, ghost.valid, map.width, ghost.spacing);
    layers.orders.addChild(this.ghostNode);
  }

  /** Remplace les pings affichés (jalon M8). */
  setPings(pings: readonly PingMarker[]): void {
    const { layers } = this;
    if (!layers) return;
    this.pingNode?.destroy();
    this.pingNode = null;
    if (pings.length === 0) return;
    this.pingNode = buildPings(pings);
    layers.orders.addChild(this.pingNode);
  }

  /** Voile du brouillard : `visible[i]` = 1 si la cellule est vue, `null` pour l'ôter. */
  setFog(visible: ArrayLike<number> | null): void {
    const { layers, map } = this;
    if (!layers || !map) return;
    if (!this.fog) {
      if (visible === null) return;
      this.fog = new FogVeil(map.width, map.height);
      layers.fog.addChild(this.fog.sprite);
    }
    this.fog.update(visible);
  }

  /** Motifs daltoniens sur les territoires et les bataillons (jalon M10, Q83). */
  setPatterns(on: boolean): void {
    if (on === this.patterns) return;
    this.patterns = on;
    if (this.owners) this.setOwners(this.owners);
    this.setBattalions(this.blocks);
  }

  /** Caméra légèrement inclinée (jalon M10, Q84) : sol tassé, bâtiments plus hauts. */
  setTilt(on: boolean): void {
    if (on === this.tilted) return;
    this.tilted = on;
    const { layers, buildingLayer } = this;
    if (layers && buildingLayer) {
      const index = this.buildingNode ? layers.places.getChildIndex(this.buildingNode) : 0;
      this.buildingNode?.destroy({ children: true });
      this.buildingNode = buildBuildings(buildingLayer, on ? theme.tilt.buildingLift : 1);
      layers.places.addChildAt(this.buildingNode, index);
    }
    this.setCamera({ ...this.camera, squash: on ? squashFor(theme.tilt.degrees) : 1 });
  }

  /** Taille du texte des noms de lieux (réglage d'accessibilité). */
  setTextScale(scale: number): void {
    this.textScale = scale;
    this.setCamera(this.camera);
  }

  /** Centre la vue sur une cellule, en vue de jeu. */
  centerOn(cell: Point): void {
    const U = theme.worldPxPerCell;
    this.setCamera({
      ...this.camera,
      centerX: (cell.x + 0.5) * U,
      centerY: (cell.y + 0.5) * U,
      scale: Math.max(this.camera.scale, gameScale(this.viewport())),
    });
  }

  /** Cellule sous un point de l'écran (pixels du canevas), ou `null` hors de la carte. */
  cellAt(x: number, y: number): Point | null {
    const { map } = this;
    if (!map) return null;
    const U = theme.worldPxPerCell;
    const { scale } = this.camera;
    const cell = {
      x: Math.floor((x - this.world.position.x) / scale / U),
      y: Math.floor((y - this.world.position.y) / scaleY(this.camera) / U),
    };
    return cell.x >= 0 && cell.y >= 0 && cell.x < map.width && cell.y < map.height ? cell : null;
  }

  private viewport(): Viewport {
    return { width: this.app.screen.width, height: this.app.screen.height };
  }

  /** Vue de jeu centrée sur le lieu clé de la carte (type `vaour`), ou carte entière. */
  resetView(view: 'game' | 'strategic', map: GameMap): void {
    const U = theme.worldPxPerCell;
    const vaour = map.places.find((place) => place.type === 'vaour');
    const center = vaour
      ? { x: (vaour.cell.x + 0.5) * U, y: (vaour.cell.y + 0.5) * U }
      : { x: this.worldSize.width / 2, y: this.worldSize.height / 2 };
    const scale = view === 'game' ? gameScale(this.viewport()) : 0;
    this.setCamera({ ...this.camera, centerX: center.x, centerY: center.y, scale });
  }

  private setCamera(camera: Camera): void {
    const viewport = this.viewport();
    this.camera = clampCamera(camera, viewport, this.worldSize);
    const { centerX, centerY, scale } = this.camera;
    const vertical = scaleY(this.camera);
    this.world.scale.set(scale, vertical);
    this.world.position.set(
      viewport.width / 2 - centerX * scale,
      viewport.height / 2 - centerY * vertical,
    );
    // Noms de lieux droits et à taille constante, même en vue inclinée.
    for (const label of this.labels) {
      label.node.scale.set(this.textScale / scale, this.textScale / vertical);
    }
    const lod = lodFor(this.camera, viewport);
    if (lod !== this.lod) {
      this.lod = lod;
      for (const pair of this.perLod) {
        pair.game.visible = lod === 'game';
        pair.strategic.visible = lod === 'strategic';
      }
      if (this.paths) this.paths.visible = lod === 'game';
      for (const label of this.labels) label.node.visible = visibleInLod(label, lod);
    }
  }

  /** État courant, pour le HUD et les captures automatiques. */
  get state(): { camera: Camera; lod: Lod | null } {
    return { camera: this.camera, lod: this.lod };
  }

  private listen(canvas: HTMLCanvasElement): void {
    canvas.style.touchAction = 'none';
    const local = (event: PointerEvent | WheelEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { x, y } = local(event);
      const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
      this.setCamera(
        zoomAt(this.camera, this.viewport(), this.worldSize, wheelFactor(delta), x, y),
      );
    };
    // Clic : un seul doigt ou bouton, relâché sans avoir glissé.
    let press: { x: number; y: number; moved: boolean; button: number } | null = null;
    let hovered: string | null = null;
    const hover = (event: PointerEvent | WheelEvent | null) => {
      const point = event ? local(event) : { x: -1, y: -1 };
      const cell = event ? this.cellAt(point.x, point.y) : null;
      const key = cell ? `${String(cell.x)},${String(cell.y)}` : null;
      if (key === hovered) return;
      hovered = key;
      this.onCellHover?.(cell, point);
    };
    const onDown = (event: PointerEvent) => {
      canvas.setPointerCapture(event.pointerId);
      const point = local(event);
      this.pointers.set(event.pointerId, point);
      press =
        this.pointers.size === 1 && (event.button === 0 || event.button === 2)
          ? { ...point, moved: false, button: event.button }
          : null;
    };
    const onMove = (event: PointerEvent) => {
      const previous = this.pointers.get(event.pointerId);
      if (previous === undefined) {
        // Survol sans bouton : la silhouette du placement suit le curseur.
        if (event.pointerType !== 'touch') hover(event);
        return;
      }
      const current = local(event);
      if (press && Math.hypot(current.x - press.x, current.y - press.y) > CLICK_TOLERANCE_PX) {
        press.moved = true;
      }
      if (this.pointers.size === 1) {
        this.setCamera(
          panBy(
            this.camera,
            this.viewport(),
            this.worldSize,
            current.x - previous.x,
            current.y - previous.y,
          ),
        );
      } else {
        // Pincement : zoom du rapport des écarts autour du milieu, plus le déplacement du milieu.
        const other = [...this.pointers].find(([id]) => id !== event.pointerId)?.[1];
        if (other !== undefined) {
          const before = Math.hypot(previous.x - other.x, previous.y - other.y);
          const after = Math.hypot(current.x - other.x, current.y - other.y);
          const midBefore = { x: (previous.x + other.x) / 2, y: (previous.y + other.y) / 2 };
          const midAfter = { x: (current.x + other.x) / 2, y: (current.y + other.y) / 2 };
          const zoomed =
            before > 0
              ? zoomAt(
                  this.camera,
                  this.viewport(),
                  this.worldSize,
                  after / before,
                  midBefore.x,
                  midBefore.y,
                )
              : this.camera;
          this.setCamera(
            panBy(
              zoomed,
              this.viewport(),
              this.worldSize,
              midAfter.x - midBefore.x,
              midAfter.y - midBefore.y,
            ),
          );
        }
      }
      this.pointers.set(event.pointerId, current);
    };
    const onUp = (event: PointerEvent) => {
      this.pointers.delete(event.pointerId);
      if (press && !press.moved && event.type === 'pointerup' && this.pointers.size === 0) {
        const { x, y } = local(event);
        const cell = this.cellAt(x, y);
        if (press.button === 2) this.onCancel?.();
        else if (cell) this.onCellClick?.(cell, { shift: event.shiftKey, alt: event.altKey });
      }
      press = null;
      if (event.pointerType !== 'touch' && event.type === 'pointerup') hover(event);
    };
    const onLeave = () => {
      hover(null);
    };
    // Le clic droit annule un mode : pas de menu du navigateur sur la carte.
    const onContext = (event: MouseEvent) => {
      event.preventDefault();
    };
    // La caméra bouge sous un curseur immobile : la cellule survolée change aussi.
    const onWheelHover = (event: WheelEvent) => {
      hover(event);
    };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onDown);
    canvas.addEventListener('pointermove', onMove);
    canvas.addEventListener('pointerup', onUp);
    canvas.addEventListener('pointercancel', onUp);
    canvas.addEventListener('pointerleave', onLeave);
    canvas.addEventListener('contextmenu', onContext);
    canvas.addEventListener('wheel', onWheelHover, { passive: true });
    this.cleanups.push(() => {
      canvas.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('contextmenu', onContext);
      canvas.removeEventListener('wheel', onWheelHover);
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointermove', onMove);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('pointercancel', onUp);
    });
  }
}
