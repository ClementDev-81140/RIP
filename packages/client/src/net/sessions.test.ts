import { describe, expect, it } from 'vitest';
import { forgetGame, loadGames, rememberGame, type SavedGame } from './sessions.ts';

describe('Mes parties', () => {
  it('MP1 : mémorise, trie, reprend et oublie les sessions sans toucher aux sauvegardes V1', () => {
    const values = new Map<string, string>([['rip.games', 'ancienne sauvegarde']]);
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => {
        values.set(key, value);
      },
    };
    const game: SavedGame = {
      roomId: 'A'.repeat(22),
      token: 'jeton-local',
      name: 'Anne',
      map: 'vaour',
      mode: 'realtime',
      savedAt: 1,
    };
    expect(rememberGame(storage, game)).toEqual([game]);
    expect(loadGames(storage)).toEqual([game]);
    const newer = { ...game, name: 'Anna', savedAt: 2 };
    expect(rememberGame(storage, newer)).toEqual([newer]);
    expect(forgetGame(storage, game.roomId)).toEqual([]);
    expect(values.get('rip.games')).toBe('ancienne sauvegarde');
  });
});
