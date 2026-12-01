/**
 * Quel son jouer quand une nouvelle vue arrive (jalon M10) : pur, testé. Un seul son par tour,
 * le plus important : victoire, puis contact (un de ses bataillons ou de ses lieux s'est battu),
 * puis début de tour. Rien pour une vue du même tour (ordres, reconnexion).
 */
import type { GameView } from '@rip/shared';
import type { SoundName } from '../audio/sounds.ts';

export function turnSound(previous: GameView | null, next: GameView): SoundName | null {
  if (previous === null || next.turn <= previous.turn) return null;
  const me = next.own?.index ?? -1;
  if (next.outcome && previous.outcome === null) {
    return me >= 0 && next.outcome.winner === me ? 'victory' : 'turn';
  }
  const contact =
    me >= 0 &&
    next.combats.some((report) =>
      report.kind === 'siege'
        ? report.defender === me || report.attackers.includes(me)
        : report.owner === me || report.enemies.includes(me),
    );
  return contact ? 'contact' : 'turn';
}
