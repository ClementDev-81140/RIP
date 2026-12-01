/**
 * Échap ferme le dernier panneau ouvert, puis le précédent (pile LIFO). Chaque panneau ouvert par
 * le joueur (et le mode de placement) s'inscrit à l'ouverture et se retire à la fermeture ; le
 * tableau de gauche et les journaux, toujours affichés, n'y sont pas.
 */
import { useEffect, useRef } from 'react';

export class EscapeStack {
  private entries: { readonly id: number; readonly close: () => void }[] = [];
  private next = 1;

  /** Inscrit un panneau ouvert ; renvoie de quoi le retirer. */
  push(close: () => void): number {
    const id = this.next++;
    this.entries.push({ id, close });
    return id;
  }

  remove(id: number): void {
    this.entries = this.entries.filter((entry) => entry.id !== id);
  }

  /** Ferme le plus récent ; `false` s'il n'y a rien à fermer. */
  closeTop(): boolean {
    const top = this.entries.pop();
    if (!top) return false;
    top.close();
    return true;
  }

  get size(): number {
    return this.entries.length;
  }
}

/** Pile de l'interface du jeu. */
export const escapeStack = new EscapeStack();

/** Inscrit `close` dans la pile tant que `open` est vrai (l'ordre d'ouverture fait l'ordre). */
export function useEscape(
  open: boolean,
  close: () => void,
  stack: EscapeStack = escapeStack,
): void {
  const latest = useRef(close);
  latest.current = close;
  useEffect(() => {
    if (!open) return;
    const id = stack.push(() => {
      latest.current();
    });
    return () => {
      stack.remove(id);
    };
  }, [open, stack]);
}
