/**
 * Rastérisation sur la grille. Les coordonnées sont continues, en cellules
 * (`gx` vers l'est, `gy` vers le sud, la cellule (x, y) couvre [x, x+1[ × [y, y+1[).
 */

export interface GridPoint {
  readonly gx: number;
  readonly gy: number;
}

/**
 * Parcourt toutes les cellules traversées par le segment, de proche en proche
 * par un côté (4-connexité), même quand le segment passe par un coin. Un tracé
 * 4-connexe n'a pas de trou et ne peut pas être franchi en diagonale.
 */
export function traceSegment(a: GridPoint, b: GridPoint, visit: (x: number, y: number) => void) {
  let x = Math.floor(a.gx);
  let y = Math.floor(a.gy);
  const dx = b.gx - a.gx;
  const dy = b.gy - a.gy;
  const stepX = Math.sign(dx);
  const stepY = Math.sign(dy);
  const tDeltaX = stepX === 0 ? Infinity : 1 / Math.abs(dx);
  const tDeltaY = stepY === 0 ? Infinity : 1 / Math.abs(dy);
  let tMaxX = stepX > 0 ? (x + 1 - a.gx) / dx : stepX < 0 ? (a.gx - x) / -dx : Infinity;
  let tMaxY = stepY > 0 ? (y + 1 - a.gy) / dy : stepY < 0 ? (a.gy - y) / -dy : Infinity;
  let remainingX = Math.abs(Math.floor(b.gx) - x);
  let remainingY = Math.abs(Math.floor(b.gy) - y);

  visit(x, y);
  while (remainingX + remainingY > 0) {
    if (remainingY === 0 || (remainingX > 0 && tMaxX < tMaxY)) {
      x += stepX;
      tMaxX += tDeltaX;
      remainingX--;
    } else {
      y += stepY;
      tMaxY += tDeltaY;
      remainingY--;
    }
    visit(x, y);
  }
}

export function tracePolyline(points: readonly GridPoint[], visit: (x: number, y: number) => void) {
  const [first, ...rest] = points;
  if (!first) {
    return;
  }
  if (rest.length === 0) {
    traceSegment(first, first, visit);
  }
  let previous = first;
  for (const point of rest) {
    traceSegment(previous, point, visit);
    previous = point;
  }
}

/**
 * Remplit les cellules dont le centre est à l'intérieur des anneaux, selon la
 * règle pair-impair : les trous (anneaux intérieurs) sont donc exclus, et les
 * anneaux n'ont pas besoin d'être assemblés. Renvoie un masque ligne par ligne.
 */
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export function fillRings(
  rings: readonly (readonly GridPoint[])[],
  width: number,
  height: number,
): Uint8Array {
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const scanY = y + 0.5;
    const crossings: number[] = [];
    for (const ring of rings) {
      for (let i = 1; i < ring.length; i++) {
        const p = ring[i - 1];
        const q = ring[i];
        if (p && q && p.gy <= scanY !== q.gy <= scanY) {
          crossings.push(p.gx + ((scanY - p.gy) / (q.gy - p.gy)) * (q.gx - p.gx));
        }
      }
    }
    crossings.sort((a, b) => a - b);
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const from = clamp(Math.ceil((crossings[i] ?? 0) - 0.5), 0, width);
      const to = clamp(Math.ceil((crossings[i + 1] ?? 0) - 0.5), from, width);
      mask.fill(1, y * width + from, y * width + to);
    }
  }
  return mask;
}
