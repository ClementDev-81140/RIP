/** Géométrie normalisée des huit motifs de joueurs (Q83), indépendante des couleurs. */
export interface PlayerPattern {
  readonly lines: readonly (readonly [number, number, number, number])[];
  readonly dots: readonly (readonly [number, number])[];
}
const PATTERNS: readonly PlayerPattern[] = [
  { lines: [[0.15, 0.85, 0.85, 0.15]], dots: [] },
  { lines: [[0.15, 0.15, 0.85, 0.85]], dots: [] },
  {
    lines: [
      [0.15, 0.85, 0.85, 0.15],
      [0.15, 0.15, 0.85, 0.85],
    ],
    dots: [],
  },
  {
    lines: [
      [0.1, 0.35, 0.9, 0.35],
      [0.1, 0.65, 0.9, 0.65],
    ],
    dots: [],
  },
  {
    lines: [
      [0.35, 0.1, 0.35, 0.9],
      [0.65, 0.1, 0.65, 0.9],
    ],
    dots: [],
  },
  {
    lines: [
      [0.15, 0.5, 0.85, 0.5],
      [0.5, 0.15, 0.5, 0.85],
    ],
    dots: [],
  },
  {
    lines: [],
    dots: [
      [0.3, 0.3],
      [0.7, 0.3],
      [0.3, 0.7],
      [0.7, 0.7],
    ],
  },
  {
    lines: [
      [0.15, 0.25, 0.85, 0.25],
      [0.15, 0.75, 0.85, 0.75],
    ],
    dots: [[0.5, 0.5]],
  },
];
export function playerPattern(color: number): PlayerPattern {
  return (
    PATTERNS[((color % PATTERNS.length) + PATTERNS.length) % PATTERNS.length] ??
    (PATTERNS[0] as PlayerPattern)
  );
}
