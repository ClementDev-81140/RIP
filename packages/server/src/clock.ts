/**
 * Horloge injectée : le serveur ne lit jamais l'heure ni ne programme de minuterie sans elle,
 * pour que les tests fassent avancer le temps à la main (`ManualClock`).
 */
export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  /** Instant présent, en millisecondes depuis l'époque Unix (calendrier du mode asynchrone). */
  now(): number;
  setTimeout(callback: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
  /** Le temps passe `scale` fois plus vite que le temps réel (horloge accélérée ; défaut 1). */
  readonly scale?: number | undefined;
}

/** Horloge réelle du processus. */
export function systemClock(): Clock {
  const timers = new Map<number, ReturnType<typeof setTimeout>>();
  let nextId = 1;
  return {
    now: () => Date.now(),
    setTimeout(callback, ms) {
      const id = nextId++;
      timers.set(
        id,
        setTimeout(() => {
          timers.delete(id);
          callback();
        }, ms),
      );
      return { id };
    },
    clearTimeout(handle) {
      clearTimeout(timers.get(handle.id));
      timers.delete(handle.id);
    },
  };
}

/**
 * Horloge accélérée (développement, tests de bout en bout du mode asynchrone) : le temps passe
 * `scale` fois plus vite depuis l'instant réel `origin` (défaut : maintenant) ; les minuteries
 * sont raccourcies d'autant. Garder la même origine d'un démarrage à l'autre garde un temps
 * virtuel continu : l'arrêt compte aussi, accéléré, et les tours manqués sont rattrapés.
 */
export function scaledClock(base: Clock, scale: number, origin = base.now()): Clock {
  return {
    now: () => origin + (base.now() - origin) * scale,
    scale: scale * (base.scale ?? 1),
    setTimeout: (callback, ms) => base.setTimeout(callback, ms / scale),
    clearTimeout: (handle) => {
      base.clearTimeout(handle);
    },
  };
}

/** Horloge des tests : le temps n'avance que par `advance` (départ : `start`, ms depuis l'époque). */
export class ManualClock implements Clock {
  private time: number;
  private nextId = 1;
  private readonly timers = new Map<number, { at: number; callback: () => void }>();

  constructor(start = 0) {
    this.time = start;
  }

  now(): number {
    return this.time;
  }

  setTimeout(callback: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.set(id, { at: this.time + Math.max(0, ms), callback });
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers.delete(handle.id);
  }

  /** Nombre de minuteries en attente. */
  get pending(): number {
    return this.timers.size;
  }

  /** Avance de `ms` millisecondes en déclenchant les minuteries échues, dans l'ordre. */
  advance(ms: number): void {
    const end = this.time + ms;
    for (;;) {
      let nextId = -1;
      let nextAt = Infinity;
      for (const [id, timer] of this.timers) {
        if (timer.at < nextAt || (timer.at === nextAt && id < nextId)) {
          nextId = id;
          nextAt = timer.at;
        }
      }
      if (nextId < 0 || nextAt > end) break;
      const timer = this.timers.get(nextId);
      this.timers.delete(nextId);
      this.time = nextAt;
      timer?.callback();
    }
    this.time = end;
  }
}
