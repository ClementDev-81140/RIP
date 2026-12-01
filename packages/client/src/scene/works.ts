/**
 * Dessin des bâtiments et des structures (jalon M7, GDD § Lieux et bâtiments, § Structures
 * légères) : bâtiments lourds en blocs gris extrudés avec ombre portée, une silhouette par type et
 * un liseré de la couleur du joueur au pied ; structures légères en traits fins (mur : trait épais
 * formant enceinte ; barrage : barré ; poste fortifié : petit bloc entouré ; pont : trait léger).
 * Chantiers en pointillé avec jauge d'avancement ; ponts réels détruits redessinés en rivière.
 * Pur dessin, à partir de `game/buildingView.ts`.
 */
import type { HeavyBuildingType } from '@rip/shared';
import { Container, Graphics } from 'pixi.js';
import type { HeavySprite, LightSprite } from '../game/buildingView.ts';
import { theme } from '../theme.ts';
import type { Point } from './polylines.ts';

const U = theme.worldPxPerCell;
const style = theme.works;
const playerColor = (player: number) => theme.players[player - 1] ?? style.neutral;

/** Un bloc de la silhouette : rectangle (cellules, depuis le centre) et hauteur (cellules). */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly z: number;
}

/** Silhouettes (GDD : « silhouette par type ») : assemblages de blocs, emprise d'environ 1,2 cellule. */
export const SILHOUETTES: Record<HeavyBuildingType, readonly Box[]> = {
  // Halle basse et large, deux étals devant.
  market: [
    { x: 0, y: -0.12, w: 1.2, h: 0.62, z: 0.22 },
    { x: -0.34, y: 0.36, w: 0.34, h: 0.26, z: 0.1 },
    { x: 0.34, y: 0.36, w: 0.34, h: 0.26, z: 0.1 },
  ],
  // Corps de ferme en L.
  farm: [
    { x: -0.18, y: -0.22, w: 0.96, h: 0.46, z: 0.26 },
    { x: 0.42, y: 0.18, w: 0.4, h: 0.82, z: 0.2 },
  ],
  // Long entrepôt.
  depot: [{ x: 0, y: 0, w: 1.4, h: 0.6, z: 0.3 }],
  // Trois baraquements parallèles.
  troopCamp: [
    { x: -0.42, y: 0, w: 0.28, h: 1.1, z: 0.18 },
    { x: 0, y: 0, w: 0.28, h: 1.1, z: 0.18 },
    { x: 0.42, y: 0, w: 0.28, h: 1.1, z: 0.18 },
  ],
  // Atelier et sa haute cheminée.
  workshop: [
    { x: 0, y: 0.08, w: 1.1, h: 0.8, z: 0.32 },
    { x: 0.38, y: -0.2, w: 0.18, h: 0.18, z: 0.85 },
  ],
  // Tour carrée, haute.
  commandPost: [
    { x: 0, y: 0.12, w: 0.9, h: 0.66, z: 0.22 },
    { x: 0, y: -0.06, w: 0.44, h: 0.44, z: 0.75 },
  ],
};

/** Emprise d'une silhouette (demi-largeur, demi-hauteur), en cellules. */
export function footprint(type: HeavyBuildingType): { halfW: number; halfH: number } {
  let halfW = 0;
  let halfH = 0;
  for (const box of SILHOUETTES[type]) {
    halfW = Math.max(halfW, Math.abs(box.x) + box.w / 2);
    halfH = Math.max(halfH, Math.abs(box.y) + box.h / 2);
  }
  return { halfW, halfH };
}

const flat = (points: readonly Point[]) => points.flatMap((p) => [p.x, p.y]);

function rect(cx: number, cy: number, w: number, h: number): Point[] {
  return [
    { x: cx - w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy - h / 2 },
    { x: cx + w / 2, y: cy + h / 2 },
    { x: cx - w / 2, y: cy + h / 2 },
  ];
}

/** Enveloppe convexe d'un rectangle et de son décalage (côtés et ombre d'un bloc). */
function sweep(base: readonly Point[], dx: number, dy: number): Point[] {
  const points = [...base, ...base.map((p) => ({ x: p.x + dx, y: p.y + dy }))].sort(
    (a, b) => a.x - b.x || a.y - b.y,
  );
  const cross = (o: Point, a: Point, b: Point) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: readonly Point[]): Point[] => {
    const out: Point[] = [];
    for (const p of list) {
      for (;;) {
        const a = out[out.length - 2];
        const b = out[out.length - 1];
        if (a === undefined || b === undefined || cross(a, b, p) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(points), ...half([...points].reverse())];
}

/** Pointillé le long d'un contour fermé. */
function dashedLoop(g: Graphics, loop: readonly Point[], dash: number, gap: number): void {
  loop.forEach((a, i) => {
    const b = loop[(i + 1) % loop.length] ?? a;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return;
    const steps = Math.max(1, Math.floor(length / (dash + gap)));
    for (let k = 0; k < steps; k++) {
      const t0 = (k * (dash + gap)) / length;
      const t1 = Math.min(1, (k * (dash + gap) + dash) / length);
      g.moveTo(a.x + (b.x - a.x) * t0, a.y + (b.y - a.y) * t0).lineTo(
        a.x + (b.x - a.x) * t1,
        a.y + (b.y - a.y) * t1,
      );
    }
  });
}

/** Jauge sous l'objet : piste sombre, remplissage clair (ou rouge pour une démolition). */
function gauge(g: Graphics, cx: number, top: number, share: number, color: number): void {
  const w = style.gaugeWidthCells * U;
  const h = style.gaugeHeightCells * U;
  g.rect(cx - w / 2, top, w, h).fill({ color: style.gaugeTrack, alpha: 0.9 });
  g.rect(cx - w / 2, top, w * Math.max(0, Math.min(1, share)), h).fill(color);
}

const centerOf = (cell: number, width: number): Point => ({
  x: ((cell % width) + 0.5) * U,
  y: (Math.floor(cell / width) + 0.5) * U,
});

/** Bâtiments lourds : ombres, puis blocs, puis liserés et jauges. */
export function buildHeavyWorks(
  sprites: readonly HeavySprite[],
  pending: readonly number[],
  width: number,
): Container {
  const shadows = new Graphics();
  const blocks = new Graphics();
  const marks = new Graphics();
  const sorted = [...sprites].sort((a, b) => a.cell - b.cell);
  for (const sprite of sorted) {
    const center = centerOf(sprite.cell, width);
    const { halfW, halfH } = footprint(sprite.type);
    const rimColor = playerColor(sprite.player);
    const base = rect(
      center.x,
      center.y,
      (2 * halfW + style.rimPaddingCells) * U,
      (2 * halfH + style.rimPaddingCells) * U,
    );
    const standing = !sprite.ruined && sprite.level > 0;
    if (standing) {
      // Liseré de la couleur du joueur au pied du bâtiment.
      blocks
        .poly(flat(base))
        .fill({ color: rimColor, alpha: style.rimFillAlpha })
        .stroke({ width: style.rimWidthCells * U, color: rimColor });
      for (const box of SILHOUETTES[sprite.type]) {
        const foot = rect(center.x + box.x * U, center.y + box.y * U, box.w * U, box.h * U);
        const height = box.z * U * (1 + style.heightPerLevel * (sprite.level - 1));
        const steps: number = style.shadowSteps;
        for (let k = 0; k < steps; k++) {
          const reach = (height * (steps - k)) / steps;
          shadows
            .poly(flat(sweep(foot, reach * style.shadowOffset.x, reach * style.shadowOffset.y)))
            .fill({ color: style.shadow, alpha: style.shadowAlpha / steps });
        }
        const roof = foot.map((p) => ({ x: p.x, y: p.y - height }));
        blocks.poly(flat(sweep(foot, 0, -height))).fill(style.wall);
        blocks.poly(flat(roof)).fill(style.roof);
      }
      // Un trait clair par niveau, sous le bâtiment.
      for (let level = 0; level < sprite.level; level++) {
        const size = style.levelPipCells * U;
        const x = center.x + (level - (sprite.level - 1) / 2) * size * 2;
        marks.rect(x - size / 2, center.y + (halfH + 0.32) * U, size, size).fill(style.pip);
      }
    } else if (sprite.ruined) {
      // Ruine : emprise éteinte et blocs effondrés, sans hauteur.
      blocks.poly(flat(base)).stroke({ width: style.rimWidthCells * U, color: style.ruin });
      for (const box of SILHOUETTES[sprite.type]) {
        blocks
          .poly(flat(rect(center.x + box.x * U, center.y + box.y * U, box.w * U, box.h * U * 0.5)))
          .fill({ color: style.ruin, alpha: 0.7 });
      }
    }
    if (sprite.progress !== null) {
      // Chantier : emprise en pointillé de la couleur du joueur, jauge d'avancement.
      if (!standing) {
        dashedLoop(marks, base, style.dashCells * U, style.dashCells * U * 0.8);
        marks.stroke({ width: style.siteWidthCells * U, color: rimColor });
      }
      gauge(marks, center.x, center.y + (halfH + 0.55) * U, sprite.progress, style.gaugeFill);
    } else if (sprite.razing || (standing && sprite.integrity < 1)) {
      gauge(marks, center.x, center.y + (halfH + 0.55) * U, sprite.integrity, style.damage);
    }
  }
  for (const cell of pending) {
    const center = centerOf(cell, width);
    const base = rect(center.x, center.y, 1.3 * U, 1.0 * U);
    dashedLoop(marks, base, style.dashCells * U, style.dashCells * U * 0.8);
    marks.stroke({ width: style.siteWidthCells * U, color: style.pending, alpha: 0.8 });
  }
  const container = new Container({ label: 'heavy-works' });
  container.addChild(shadows, blocks, marks);
  return container;
}

/** Structures légères, en traits fins de la couleur du joueur. */
export function buildLightWorks(
  sprites: readonly LightSprite[],
  pending: readonly number[],
  width: number,
): Graphics {
  const g = new Graphics();
  const wallCells = new Map<number, number>();
  for (const s of sprites) {
    if (s.type === 'woodenWall') for (const c of s.cells) wallCells.set(c, s.player);
  }
  for (const sprite of sprites) {
    const color = playerColor(sprite.player);
    const built = sprite.progress >= 1;
    const alpha = built ? 1 : style.siteAlpha;
    const first = sprite.cells[0] ?? 0;
    const center = centerOf(first, width);
    let gaugeTop = center.y + 0.6 * U;
    switch (sprite.type) {
      case 'woodenWall': {
        // Enceinte : seuls les côtés qui ne touchent pas un autre mur du même joueur.
        const h = 0.5 * U;
        const sides: [number, Point, Point][] = [
          [first - width, { x: -h, y: -h }, { x: h, y: -h }],
          [first + width, { x: -h, y: h }, { x: h, y: h }],
          [first - 1, { x: -h, y: -h }, { x: -h, y: h }],
          [first + 1, { x: h, y: -h }, { x: h, y: h }],
        ];
        for (const [neighbour, a, b] of sides) {
          if (wallCells.get(neighbour) === sprite.player) continue;
          g.moveTo(center.x + a.x * 0.86, center.y + a.y * 0.86).lineTo(
            center.x + b.x * 0.86,
            center.y + b.y * 0.86,
          );
        }
        g.stroke({ width: style.wallWidthCells * U, color, alpha, cap: 'square' });
        break;
      }
      case 'roadblock': {
        // Barre en travers, hachurée.
        const w = 0.8 * U;
        const h = 0.26 * U;
        g.rect(center.x - w / 2, center.y - h / 2, w, h)
          .fill({ color: style.dark, alpha: 0.85 * alpha })
          .stroke({ width: style.lineCells * U, color, alpha });
        for (let k = 0; k < 4; k++) {
          const x = center.x - w / 2 + (k + 0.5) * (w / 4);
          g.moveTo(x - h / 2, center.y + h / 2).lineTo(x + h / 2, center.y - h / 2);
        }
        g.stroke({ width: style.lineCells * U, color: style.light, alpha });
        gaugeTop = center.y + 0.4 * U;
        break;
      }
      case 'fortifiedPost': {
        // Petit bloc gris entouré.
        const s = 0.36 * U;
        g.circle(center.x, center.y, 0.48 * U).stroke({
          width: style.lineCells * 1.4 * U,
          color,
          alpha,
        });
        g.rect(center.x - s / 2 + 0.05 * U, center.y - s / 2 + 0.06 * U, s, s).fill({
          color: style.shadow,
          alpha: 0.4 * alpha,
        });
        g.rect(center.x - s / 2, center.y - s / 2, s, s).fill({ color: style.roof, alpha });
        break;
      }
      case 'bridge': {
        // Trait léger : deux longerons sur toute la travée, débordant d'une demi-cellule.
        const last = centerOf(sprite.cells[sprite.cells.length - 1] ?? first, width);
        const ext = 0.55 * U;
        const off = 0.2 * U;
        const [ax, ay, bx, by] = sprite.horizontal
          ? [center.x - ext, center.y, last.x + ext, last.y]
          : [center.x, center.y - ext, last.x, last.y + ext];
        const [ox, oy] = sprite.horizontal ? [0, off] : [off, 0];
        if (sprite.player > 0 || built) {
          g.moveTo(ax - ox, ay - oy).lineTo(bx - ox, by - oy);
          g.moveTo(ax + ox, ay + oy).lineTo(bx + ox, by + oy);
          g.stroke({
            width: style.lineCells * 1.3 * U,
            color: sprite.player > 0 ? style.light : style.neutral,
            alpha,
          });
        }
        if (sprite.player > 0) {
          g.moveTo(ax, ay)
            .lineTo(bx, by)
            .stroke({ width: style.lineCells * U, color, alpha });
        }
        gaugeTop = Math.max(ay, by) + 0.3 * U;
        break;
      }
    }
    if (!built) {
      gauge(g, center.x, gaugeTop, sprite.progress, style.gaugeFill);
    } else if (sprite.razing || sprite.integrity < 1) {
      gauge(g, center.x, gaugeTop, sprite.integrity, style.damage);
    }
  }
  for (const cell of pending) {
    const c = centerOf(cell, width);
    dashedLoop(g, rect(c.x, c.y, 0.8 * U, 0.8 * U), style.dashCells * U, style.dashCells * U * 0.8);
    g.stroke({ width: style.siteWidthCells * U, color: style.pending, alpha: 0.8 });
  }
  return g;
}

/**
 * Ponts réels détruits : la cellule est rendue au fond et la rivière la traverse, par-dessus la
 * route (la couche est posée au-dessus des routes).
 */
export function buildBrokenBridges(
  cells: readonly number[],
  width: number,
  horizontalRiver: (cell: number) => boolean,
): Graphics {
  const g = new Graphics();
  for (const cell of cells) {
    const c = centerOf(cell, width);
    g.rect(c.x - 0.5 * U, c.y - 0.5 * U, U, U).fill(theme.background.map);
    const h = 0.5 * U;
    if (horizontalRiver(cell)) g.moveTo(c.x - h, c.y).lineTo(c.x + h, c.y);
    else g.moveTo(c.x, c.y - h).lineTo(c.x, c.y + h);
    g.stroke({ width: theme.water.widthCells.river * U, color: theme.water.colors.river });
    // Moignons du pont, de part et d'autre.
    const s = 0.12 * U;
    const [ax, ay, bx, by] = horizontalRiver(cell)
      ? [c.x, c.y - 0.38 * U, c.x, c.y + 0.38 * U]
      : [c.x - 0.38 * U, c.y, c.x + 0.38 * U, c.y];
    g.rect(ax - s / 2, ay - s / 2, s, s)
      .rect(bx - s / 2, by - s / 2, s, s)
      .fill(style.ruin);
  }
  return g;
}

/** Cellules en surbrillance (où bâtir), par plages horizontales. */
export function buildCellHighlight(cells: ArrayLike<number>, width: number): Graphics {
  const g = new Graphics();
  const h = theme.works.highlight;
  for (let i = 0; i < cells.length;) {
    if (!cells[i]) {
      i++;
      continue;
    }
    const y = Math.floor(i / width);
    const start = i;
    while (i < cells.length && cells[i] && Math.floor(i / width) === y) i++;
    g.rect((start % width) * U, y * U, (i - start) * U, U);
  }
  g.fill({ color: h.color, alpha: h.alpha });
  // Bord de la zone : on la voit même sur un territoire clair.
  for (let i = 0; i < cells.length; i++) {
    if (!cells[i]) continue;
    const x = (i % width) * U;
    const y = Math.floor(i / width) * U;
    const lit = (j: number, same: boolean) => same && cells[j] === 1;
    if (!lit(i - width, i >= width)) g.moveTo(x, y).lineTo(x + U, y);
    if (!lit(i + width, i + width < cells.length)) g.moveTo(x, y + U).lineTo(x + U, y + U);
    if (!lit(i - 1, i % width > 0)) g.moveTo(x, y).lineTo(x, y + U);
    if (!lit(i + 1, (i + 1) % width > 0)) g.moveTo(x + U, y).lineTo(x + U, y + U);
  }
  g.stroke({ width: style.lineCells * U, color: h.edge, alpha: h.edgeAlpha });
  return g;
}

/**
 * Silhouette du placement : les cellules couvertes, un bloc extrudé (comme les bâtiments) et un
 * halo pour la voir à tous les zooms ; verte si la cellule est possible, rouge sinon. Pour un
 * bâtiment lourd, `spacingCells` trace en plus l'écart minimal avec les autres bâtiments.
 */
export function buildPlacementGhost(
  cells: readonly number[],
  valid: boolean,
  width: number,
  spacingCells: number | null,
): Graphics {
  const g = new Graphics();
  const ghost = theme.works.ghost;
  const color = valid ? ghost.valid : ghost.invalid;
  const first = cells[0];
  if (first === undefined) return g;
  const c = centerOf(first, width);
  if (spacingCells !== null) {
    g.circle(c.x, c.y, spacingCells * U).stroke({
      width: style.lineCells * U,
      color,
      alpha: ghost.spacingAlpha,
    });
  }
  g.circle(c.x, c.y, ghost.haloCells * U).stroke({ width: ghost.edgeCells * 1.6 * U, color });
  for (const cell of cells) {
    g.rect((cell % width) * U, Math.floor(cell / width) * U, U, U);
  }
  g.fill({ color, alpha: ghost.fillAlpha });
  g.stroke({ width: ghost.edgeCells * U, color });
  const s = ghost.blockCells * U;
  const lift = 0.22 * U;
  g.rect(c.x - s / 2 + lift, c.y - s / 2 + lift, s, s).fill({ color: style.dark, alpha: 0.4 });
  g.rect(c.x - s / 2, c.y - s / 2, s, s)
    .fill({ color, alpha: ghost.blockAlpha })
    .stroke({ width: style.lineCells * U, color: style.light });
  return g;
}

/** Cibles ponctuelles (rive d'un pont, cible de démolition) : anneau clair. */
export function buildTargetRings(cells: readonly number[], width: number): Graphics {
  const g = new Graphics();
  for (const cell of cells) {
    const c = centerOf(cell, width);
    g.circle(c.x, c.y, 0.45 * U);
  }
  g.stroke({ width: style.lineCells * 1.5 * U, color: theme.works.highlight.ring });
  return g;
}
