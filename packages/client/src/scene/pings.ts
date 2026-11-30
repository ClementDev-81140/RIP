/**
 * Pings sur la carte (jalon M8, GDD § Communication) : deux cercles concentriques et un losange
 * dans la couleur du joueur qui a pingé, cerclés de sombre pour se lire sur tout fond.
 */
import { Graphics } from 'pixi.js';
import { theme } from '../theme.ts';

const U = theme.worldPxPerCell;

export interface PingMarker {
  readonly cell: { readonly x: number; readonly y: number };
  /** Indice de couleur du joueur (0 à 7). */
  readonly player: number;
}

export function buildPings(pings: readonly PingMarker[]): Graphics {
  const g = new Graphics();
  const style = theme.pings;
  for (const ping of pings) {
    const x = (ping.cell.x + 0.5) * U;
    const y = (ping.cell.y + 0.5) * U;
    const color = theme.players[ping.player] ?? 0xffffff;
    const d = style.diamondCells * U;
    for (const [width, stroke] of [
      [style.outlineCells, style.outline],
      [style.widthCells, color],
    ] as const) {
      g.circle(x, y, style.innerRadiusCells * U)
        .circle(x, y, style.outerRadiusCells * U)
        .stroke({ width: width * U, color: stroke });
    }
    g.poly([x, y - d, x + d, y, x, y + d, x - d, y])
      .fill(color)
      .stroke({ width: style.widthCells * U, color: style.outline });
  }
  return g;
}
