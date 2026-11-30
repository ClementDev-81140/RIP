/**
 * Horloge du solo hors ligne : le temps de la partie ne passe que page ouverte et hors pause. Au
 * rechargement, elle repart de l'heure de jeu sauvegardée : rien n'est rattrapé pendant que la
 * page était fermée. « Finir le tour » saute jusqu'à la prochaine échéance.
 *
 * Elle répond à l'interface `Clock` du serveur : le `RoomManager` exécuté dans le navigateur
 * l'utilise sans savoir qu'il n'est pas sur un serveur.
 */
import type { Clock, TimerHandle } from '../../../server/src/clock.ts';

/** Ce qu'il faut de l'hôte : temps monotone et minuteries (le navigateur, ou un test). */
export interface ClockHost {
  now(): number;
  setTimeout(callback: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const browserHost: ClockHost = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => setTimeout(callback, ms),
  clearTimeout: (handle) => {
    clearTimeout(handle as ReturnType<typeof setTimeout>);
  },
};

interface Timer {
  readonly at: number;
  readonly callback: () => void;
}

export class LocalClock implements Clock {
  private readonly host: ClockHost;
  /** Heure de jeu au dernier ancrage. */
  private base: number;
  /** Heure de l'hôte au dernier ancrage ; `null` en pause. */
  private anchor: number | null;
  private readonly timers = new Map<number, Timer>();
  private nextId = 1;
  private armed: unknown = null;
  private disposed = false;

  constructor(start: number, host: ClockHost = browserHost) {
    this.host = host;
    this.base = start;
    this.anchor = host.now();
  }

  now(): number {
    return this.anchor === null ? this.base : this.base + (this.host.now() - this.anchor);
  }

  get paused(): boolean {
    return this.anchor === null;
  }

  setTimeout(callback: () => void, ms: number): TimerHandle {
    const id = this.nextId++;
    this.timers.set(id, { at: this.now() + Math.max(0, ms), callback });
    this.arm();
    return { id };
  }

  clearTimeout(handle: TimerHandle): void {
    this.timers.delete(handle.id);
    this.arm();
  }

  pause(): void {
    if (this.anchor === null) return;
    this.base = this.now();
    this.anchor = null;
    this.arm();
  }

  resume(): void {
    if (this.anchor !== null || this.disposed) return;
    this.anchor = this.host.now();
    this.arm();
  }

  /**
   * Saute à la prochaine échéance et la déclenche (« Finir le tour »), pause ou non. Renvoie
   * `false` s'il n'y avait rien à attendre.
   */
  skip(): boolean {
    const next = this.earliest();
    if (next === null) return false;
    const now = this.now();
    if (next.at > now) {
      this.base = next.at;
      if (this.anchor !== null) this.anchor = this.host.now();
    }
    this.fire();
    return true;
  }

  /** Arrête tout (fin du solo) : plus aucune minuterie ne part. */
  dispose(): void {
    this.disposed = true;
    this.pause();
    this.timers.clear();
    this.arm();
  }

  private earliest(): (Timer & { id: number }) | null {
    let best: (Timer & { id: number }) | null = null;
    for (const [id, timer] of this.timers) {
      if (best === null || timer.at < best.at || (timer.at === best.at && id < best.id)) {
        best = { ...timer, id };
      }
    }
    return best;
  }

  /** Une seule minuterie de l'hôte, sur la prochaine échéance, hors pause. */
  private arm(): void {
    if (this.armed !== null) this.host.clearTimeout(this.armed);
    this.armed = null;
    const next = this.earliest();
    if (next === null || this.anchor === null || this.disposed) return;
    this.armed = this.host.setTimeout(
      () => {
        this.armed = null;
        this.fire();
      },
      Math.max(0, next.at - this.now()),
    );
  }

  /** Déclenche, dans l'ordre, toutes les minuteries échues. */
  private fire(): void {
    for (;;) {
      const next = this.earliest();
      if (next === null || next.at > this.now() || this.disposed) break;
      this.timers.delete(next.id);
      next.callback();
    }
    this.arm();
  }
}
