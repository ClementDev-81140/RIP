/**
 * Horloge injectée : le serveur ne lit jamais l'heure ni ne programme de minuterie sans elle,
 * pour que les tests fassent avancer le temps à la main (`ManualClock`).
 */
export interface TimerHandle {
  readonly id: number;
}

export interface Clock {
  /** Millisecondes écoulées, d'origine quelconque. */
  now(): number;
  setTimeout(callback: () => void, ms: number): TimerHandle;
  clearTimeout(handle: TimerHandle): void;
}

/** Horloge réelle du processus. */
export function systemClock(): Clock {
  const timers = new Map<number, NodeJS.Timeout>();
  let nextId = 1;
  return {
    now: () => performance.now(),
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

/** Horloge des tests : le temps n'avance que par `advance`. */
export class ManualClock implements Clock {
  private time = 0;
  private nextId = 1;
  private readonly timers = new Map<number, { at: number; callback: () => void }>();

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
