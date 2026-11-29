import { describe, expect, it } from 'vitest';
import { chaikin, extractChains, simplify, smoothNetwork, type Point } from './polylines.ts';

/** Réseau dessiné en texte : chiffre = rang de la cellule, autre caractère = vide. */
const network = (rows: string[]) => ({
  width: rows[0]?.length ?? 0,
  height: rows.length,
  rankAt: (x: number, y: number) => {
    const c = rows[y]?.[x] ?? '.';
    return c >= '0' && c <= '9' ? Number(c) : -1;
  },
});

const distanceToLine = (p: Point, a: Point, b: Point) =>
  Math.abs((b.x - a.x) * (a.y - p.y) - (a.x - p.x) * (b.y - a.y)) /
  Math.hypot(b.x - a.x, b.y - a.y);

describe('reconstruction des tracés', () => {
  it('donne une seule chaîne pour une ligne droite, réduite à ses deux extrémités', () => {
    const { width, height, rankAt } = network(['.....', '00000', '.....']);
    const chains = extractChains(width, height, rankAt);
    expect(chains).toHaveLength(1);
    expect(chains[0]?.cells).toHaveLength(5);
    const [line] = smoothNetwork(width, height, rankAt, 0.75, 3);
    expect(line?.points).toEqual([
      { x: 0.5, y: 1.5 },
      { x: 4.5, y: 1.5 },
    ]);
  });

  it('efface l’escalier d’une route en diagonale', () => {
    const { width, height, rankAt } = network(['00...', '.00..', '..00.', '...00']);
    const [line] = smoothNetwork(width, height, rankAt, 0.75, 3);
    const points = line?.points ?? [];
    expect(points[0]).toEqual({ x: 0.5, y: 0.5 });
    expect(points.at(-1)).toEqual({ x: 4.5, y: 3.5 });
    // L'escalier brut s'écarte de 0,35 cellule de la diagonale ; le tracé lissé la suit.
    const a = { x: 0.5, y: 0.5 };
    const b = { x: 4.5, y: 3.5 };
    expect(Math.max(...points.map((p) => distanceToLine(p, a, b)))).toBeLessThan(0.01);
  });

  it('coupe en trois chaînes à un carrefour en T, qui partagent le carrefour', () => {
    const { width, height, rankAt } = network(['00000', '..0..', '..0..']);
    const chains = extractChains(width, height, rankAt);
    expect(chains).toHaveLength(3);
    for (const chain of chains) expect([chain.cells[0], chain.cells.at(-1)]).toContain(2);
    expect(chains.map((c) => c.cells.length).sort()).toEqual([3, 3, 3]);
  });

  it('reconnaît une boucle fermée', () => {
    const { width, height, rankAt } = network(['0000', '0..0', '0..0', '0000']);
    const chains = extractChains(width, height, rankAt);
    expect(chains).toHaveLength(1);
    expect(chains[0]?.closed).toBe(true);
    expect(chains[0]?.cells).toHaveLength(13);
  });

  it('supprime les petites boucles de la grille (bloc de 2 × 2, lasso)', () => {
    const block = network(['....', '.00.', '.00.', '....']);
    expect(extractChains(block.width, block.height, block.rankAt)).toHaveLength(0);
    // Une route droite avec un bloc de 2 × 2 accroché : seule la route reste.
    const lasso = network(['0000000', '...00..', '...00..']);
    const chains = extractChains(lasso.width, lasso.height, lasso.rankAt);
    expect(chains.flatMap((c) => c.cells)).not.toContain(7 + 4);
    expect(new Set(chains.flatMap((c) => c.cells))).toEqual(new Set([0, 1, 2, 3, 4, 5, 6]));
  });

  it('sépare les classes : la branche secondaire part de la route principale', () => {
    const { width, height, rankAt } = network(['22222', '..1..', '..1..']);
    const chains = extractChains(width, height, rankAt);
    const main = chains.filter((c) => c.rank === 2);
    const branch = chains.filter((c) => c.rank === 1);
    expect(main).toHaveLength(1);
    expect(main[0]?.cells).toHaveLength(5);
    expect(branch).toHaveLength(1);
    expect(branch[0]?.cells).toEqual([2, 7, 12]);
  });

  it('simplifie sans perdre les points qui comptent', () => {
    const corner = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ];
    expect(simplify(corner, 0.5)).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 2 },
    ]);
  });

  it('lisse avec Chaikin en gardant les extrémités d’une ligne ouverte', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 4, y: 0 },
      { x: 4, y: 4 },
    ];
    const smooth = chaikin(points, 2);
    expect(smooth[0]).toEqual(points[0]);
    expect(smooth.at(-1)).toEqual(points[2]);
    // Ligne ouverte de n points : 2 + 2 × (n − 1) points par passe (3, puis 6, puis 12).
    expect(smooth).toHaveLength(12);
    expect(chaikin(points, 1, true)).toHaveLength(6);
  });

  it('fusionne un bloc de 2 × 2 en un seul carrefour, sans petit carré', () => {
    const { width, height, rankAt } = network([
      '..0...',
      '..0...',
      '..0000',
      '0000..',
      '...0..',
      '...0..',
    ]);
    const chains = extractChains(width, height, rankAt);
    // Quatre branches qui se rejoignent au centre du bloc ; ses arêtes internes ne sont pas tracées.
    expect(chains).toHaveLength(4);
    for (const chain of chains) {
      expect(chain.cells).toHaveLength(3);
      expect(chain.startJunction ?? chain.endJunction).toEqual({ x: 3, y: 3 });
    }
    // Les tracés lissés se rejoignent bien au centre du carrefour.
    const lines = smoothNetwork(width, height, rankAt, 0.75, 3);
    for (const line of lines) {
      expect([line.points[0], line.points.at(-1)]).toContainEqual({ x: 3, y: 3 });
    }
  });

  it('supprime un moignon d’une cellule en cul-de-sac, pas une vraie branche', () => {
    const { width, height, rankAt } = network(['00000', '..0..', '.....']);
    const chains = extractChains(width, height, rankAt);
    expect(chains).toHaveLength(2);
    expect(chains.flatMap((c) => c.cells)).not.toContain(7);
    const long = network(['00000', '..0..', '..0..', '..0..']);
    expect(extractChains(long.width, long.height, long.rankAt)).toHaveLength(3);
  });
});
