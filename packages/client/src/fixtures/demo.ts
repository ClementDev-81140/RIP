/**
 * Données de démonstration du jalon M3 (fixtures) : trois territoires, trois bataillons, des
 * ordres et les chiffres du HUD. Rien ici n'est une règle de jeu ni le résultat d'une
 * simulation ; positions reprises de la maquette `docs/refs/rendu/render_mock.py`.
 */
import { createRng } from '@rip/shared';

export interface DemoPoint {
  readonly x: number;
  readonly y: number;
}

export interface DemoTerritory {
  /** Joueur de 1 à 8 (couleur : `theme.players[player - 1]`). */
  readonly player: number;
  /** Centre de la zone (le QG fictif), en cellules. */
  readonly center: DemoPoint;
  readonly radiusCells: number;
}

export interface DemoBattalion {
  readonly player: number;
  /** Centre du bloc, en cellules. */
  readonly center: DemoPoint;
  /** Bloc rectangulaire d'un point par homme : colonnes × rangs. */
  readonly columns: number;
  readonly rows: number;
  /** Ordre de déplacement : courbe du bord du bloc vers la cible, par un point de passage. */
  readonly order?: { readonly via: DemoPoint; readonly target: DemoPoint };
}

export const demoTerritories: readonly DemoTerritory[] = [
  { player: 2, center: { x: 28, y: 56 }, radiusCells: 34 },
  { player: 1, center: { x: 112, y: 88 }, radiusCells: 36 },
  { player: 3, center: { x: 96, y: 20 }, radiusCells: 26 },
];

export const demoBattalions: readonly DemoBattalion[] = [
  {
    player: 2,
    center: { x: 52.5, y: 66.5 },
    columns: 20,
    rows: 5,
    order: { via: { x: 60.5, y: 52.5 }, target: { x: 66.5, y: 63.5 } },
  },
  {
    player: 1,
    center: { x: 88.5, y: 80.5 },
    columns: 20,
    rows: 5,
    order: { via: { x: 82.5, y: 93.5 }, target: { x: 76.5, y: 77.5 } },
  },
  { player: 3, center: { x: 98.5, y: 38.5 }, columns: 8, rows: 3 },
];

/** Chiffres affichés par le HUD de démonstration. */
export const demoHud = {
  turn: 12,
  victoryThreshold: 0.75,
  territoryShare: 0.31,
  troops: 118,
  troopCapacity: 420,
} as const;

/**
 * Propriétaire de chaque cellule (0 = personne) : disques au bord irrégulier, déformés par
 * quelques harmoniques tirées avec une graine fixe. Une cellule disputée revient à la zone dont
 * elle est relativement la plus proche du centre.
 */
export function demoOwners(width: number, height: number, seed = 7): Uint8Array {
  const shapes = demoTerritories.map((territory, index) => {
    const rng = createRng(seed * 31 + index);
    const harmonics = [2, 3, 4, 5, 7].map((k) => ({
      k,
      amplitude: (0.025 + rng.nextFloat() * 0.05) * (k <= 3 ? 1.6 : 1),
      phase: rng.nextFloat() * Math.PI * 2,
    }));
    return { territory, harmonics };
  });
  const owners = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let best = 1;
      for (const { territory, harmonics } of shapes) {
        const dx = x + 0.5 - territory.center.x;
        const dy = y + 0.5 - territory.center.y;
        const angle = Math.atan2(dy, dx);
        const wobble = harmonics.reduce(
          (sum, h) => sum + h.amplitude * Math.sin(h.k * angle + h.phase),
          0,
        );
        const relative = Math.hypot(dx, dy) / (territory.radiusCells * (1 + wobble));
        if (relative < best) {
          best = relative;
          owners[y * width + x] = territory.player;
        }
      }
    }
  }
  return owners;
}
