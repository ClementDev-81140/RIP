import { decodeRuns } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { Harness, TURN_MS, map } from './testing/harness.ts';

describe('Solo V2', () => {
  it('SO1 : démarrage dès la validation du joueur, bots de couleurs distinctes et expansion', () => {
    const h = new Harness();
    const player = h.connect();
    h.send(player, {
      type: 'createSolo',
      name: 'Anne',
      mode: 'realtime',
      map: 'vaour',
      turnSeconds: 30,
      color: 0,
      bots: [
        { personality: 'opportunist', difficulty: 'normal' },
        { personality: 'warmonger', difficulty: 'easy' },
      ],
    });
    const lobby = h.room(player);
    expect(lobby.players).toHaveLength(3);
    expect(new Set(lobby.players.map((p) => p.color)).size).toBe(3);
    h.send(player, { type: 'launch' });
    h.send(player, { type: 'chooseStart', startIndex: 0 });
    h.send(player, { type: 'setReady', ready: true });
    expect(h.room(player).phase).toBe('playing');
    const initial = h.game(player);
    expect(initial.turn).toBe(0);
    const before = decodeRuns(initial.ownerRuns, map.size);
    if (!before) throw new Error('Carte invalide');
    h.advance(TURN_MS);
    const after = decodeRuns(h.game(player).ownerRuns, map.size);
    expect(h.game(player).turn).toBe(1);
    if (!after) throw new Error('Carte invalide');
    expect(Array.from(after).some((owner, zone) => owner > 1 && before[zone] !== owner)).toBe(true);
  });
});
