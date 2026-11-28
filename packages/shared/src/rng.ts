/**
 * Générateur pseudo-aléatoire déterministe (mulberry32), seule source de hasard
 * autorisée dans la simulation. Même graine, même suite de nombres.
 */
export interface Rng {
  /** Nombre réel dans [0, 1). */
  nextFloat(): number;
  /** Entier dans [min, max). */
  nextInt(min: number, max: number): number;
  /** État interne, à repasser à `createRng` pour reprendre la suite au même point. */
  getState(): number;
}

export function createRng(seed: number): Rng {
  if (!Number.isInteger(seed)) {
    throw new RangeError(`La graine doit être un entier (reçu : ${String(seed)}).`);
  }
  let state = seed >>> 0;

  const nextFloat = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  return {
    nextFloat,
    nextInt(min, max) {
      if (!Number.isInteger(min) || !Number.isInteger(max) || max <= min) {
        throw new RangeError(`Intervalle invalide : [${String(min)}, ${String(max)}).`);
      }
      return min + Math.floor(nextFloat() * (max - min));
    },
    getState: () => state,
  };
}
