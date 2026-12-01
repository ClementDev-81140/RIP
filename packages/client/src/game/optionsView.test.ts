import { gameConfig, type RoomView } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import {
  COLOR_NAMES,
  PLAYER_COLORS,
  TURN_SECONDS,
  gameLengthText,
  mapBlocked,
  maxBots,
  playerCounts,
  realtimeHint,
  takenColors,
  turnLabel,
} from './optionsView.ts';

describe('options de partie (jalon M10-bis)', () => {
  it('propose les 8 couleurs du GDD, nommées dans son ordre', () => {
    expect(PLAYER_COLORS).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(COLOR_NAMES).toHaveLength(gameConfig.players.colors);
    expect(COLOR_NAMES[0]).toBe('Rouge');
    expect(COLOR_NAMES[6]).toBe('Menthe');
  });

  it('dit chaque durée de tour et la durée de la partie qui en découle', () => {
    expect(TURN_SECONDS.map(turnLabel)).toEqual(['15 s', '30 s', '1 min', '2 min']);
    expect(TURN_SECONDS.map(gameLengthText)).toEqual([
      '9 minutes',
      '18 minutes',
      '36 minutes',
      '1 h 12',
    ]);
    expect(realtimeHint(30)).toBe(
      'Un tour toutes les 30 secondes : une partie en 18 minutes, tout le monde connecté.',
    );
    expect(realtimeHint(60)).toContain('Un tour chaque minute');
    expect(realtimeHint(120)).toContain('Un tour toutes les 2 minutes');
  });

  it('borne joueurs et bots par la capacité de la carte', () => {
    expect(playerCounts('vaour')).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(playerCounts('saint-antonin')).toEqual([2, 3, 4]);
    expect(playerCounts('gresigne')).toEqual([2, 3, 4]);
    expect(maxBots('vaour')).toBe(7);
    expect(maxBots('gresigne')).toBe(3);
    expect(mapBlocked('gresigne', 4)).toBeNull();
    expect(mapBlocked('gresigne', 5)).toBe('4 joueurs au plus');
  });

  it('donne les couleurs prises par les autres, avec leur nom', () => {
    const player = (id: string, name: string, color: number) => ({
      id: id as RoomView['you'],
      name,
      color,
      connected: true,
      ready: false,
      left: false,
      bot: null,
    });
    const room = {
      you: 'p2',
      players: [player('p1', 'Ana', 5), player('p2', 'Bruno', 0), player('p3', 'Chloé', 3)],
    } as unknown as RoomView;
    expect([...takenColors(room)]).toEqual([
      [5, 'Ana'],
      [3, 'Chloé'],
    ]);
  });
});
