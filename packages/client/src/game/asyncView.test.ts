import { BOT_PERSONALITIES, type PendingOrderView } from '@rip/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { forgetGame, loadGames, rememberGame, type SavedGame } from '../net/session.ts';
import {
  ASYNC_REPLAY_SECONDS,
  DEFAULT_BOTS,
  MAX_BOTS,
  botLabel,
  clockText,
  durationText,
  nextBot,
  pendingLines,
  replayLengthMs,
  turnClock,
  turnNotice,
  whenText,
} from './asyncView.ts';

/** Instant UTC d'une heure de Paris en décembre (UTC+1). */
const paris = (day: number, hour: number, minute = 0) => Date.UTC(2026, 11, day, hour - 1, minute);

describe('heures et durées du mode asynchrone', () => {
  it('heure de Paris à la française, quel que soit le fuseau de la machine', () => {
    expect(clockText(paris(1, 15))).toBe('15 h 00');
    expect(clockText(paris(1, 9, 5))).toBe('9 h 05');
    // L'été, Paris est à UTC+2 : 7 h UTC = 9 h.
    expect(clockText(Date.UTC(2027, 5, 1, 7, 0))).toBe('9 h 00');
  });

  it('dit « demain » ou le jour de la semaine après la nuit', () => {
    expect(whenText(paris(1, 15), paris(1, 14, 20))).toBe('à 15 h 00');
    expect(whenText(paris(2, 9), paris(1, 22, 10))).toBe('demain à 9 h 00');
    expect(whenText(paris(4, 9), paris(1, 22, 10))).toBe('vendredi à 9 h 00');
    // 23 h 30 → 9 h : le lendemain à Paris, même si UTC change de date plus tôt.
    expect(whenText(paris(2, 9), paris(1, 23, 30))).toBe('demain à 9 h 00');
  });

  it('durée restante : secondes, minutes, heures', () => {
    expect(durationText(12)).toBe('12 s');
    expect(durationText(59.2)).toBe('1 min');
    expect(durationText(42 * 60)).toBe('42 min');
    expect(durationText(10 * 3600 + 5 * 60)).toBe('10 h 05');
  });

  it('minuteur : secondes en temps réel, heure du tour et reste en asynchrone', () => {
    expect(turnClock('realtime', 12, null, null)).toBe('12 s');
    expect(turnClock('async', 40 * 60, paris(1, 11), paris(1, 10, 20))).toBe(
      'Prochain tour à 11 h 00 · dans 40 min',
    );
    expect(turnClock('async', 11 * 3600, paris(2, 9), paris(1, 22))).toBe(
      'Prochain tour demain à 9 h 00 · dans 11 h 00',
    );
    expect(turnClock('async', null, paris(1, 11), paris(1, 10))).toBeNull();
  });
});

describe('rejeu du tour', () => {
  it('temps réel : tout le tour ; asynchrone : 20 s au plus', () => {
    expect(replayLengthMs('realtime', 27_000)).toBe(27_000);
    expect(replayLengthMs('async', 3_600_000)).toBe(ASYNC_REPLAY_SECONDS * 1000);
    // Horloge accélérée : le tour suivant arrive avant la fin des 20 s.
    expect(replayLengthMs('async', 900)).toBe(900);
    expect(replayLengthMs('realtime', null)).toBe(ASYNC_REPLAY_SECONDS * 1000);
  });
});

describe('ordres durables en attente', () => {
  it('une ligne par ordre', () => {
    const pending: PendingOrderView[] = [
      { type: 'expand', target: { x: 3, y: 4 }, share: 0.25 },
      {
        type: 'recruit',
        men: { infantry: 30, cavalry: 10, scouts: 0, engineers: 0, artillery: 0 },
        at: null,
      },
      { type: 'move', battalion: 2, path: [5, 6, 45], arrivalPosture: 'hold' },
      { type: 'build', building: 'market', at: { x: 1, y: 1 } },
      { type: 'merge', battalion: 3, into: 2 },
    ];
    const lines = pendingLines(pending, (cell) => (cell === 45 ? 'Vaour' : String(cell)));
    expect(lines).toEqual([
      'Poussée vers (3, 4), 25\u00a0% de la réserve',
      'Recrutement de 40 hommes',
      'Déplacement du bataillon 2 vers Vaour, tenir à l’arrivée',
      'Marché en (1, 1)',
      'Fusion du bataillon 3 dans le bataillon 2',
    ]);
  });
});

describe('bots dans l’interface', () => {
  it('étiquette, liste par défaut, bot ajouté', () => {
    expect(botLabel({ personality: 'warmonger', difficulty: 'hard' })).toBe(
      'Bot · Belliqueux, difficile',
    );
    expect(DEFAULT_BOTS).toHaveLength(3);
    expect(MAX_BOTS).toBe(7);
    expect(nextBot([{ personality: 'strategist', difficulty: 'hard' }])).toEqual({
      personality: BOT_PERSONALITIES[0],
      difficulty: 'hard',
    });
    expect(nextBot([])).toEqual({ personality: 'pacifist', difficulty: 'normal' });
  });

  it('notification de tour : alertes puis prochain tour', () => {
    expect(turnNotice(12, 'à 15 h 00', ['Bo trahit Ana (PNA) !'])).toEqual({
      title: 'RIP · tour 12 résolu',
      body: 'Bo trahit Ana (PNA) ! Prochain tour à 15 h 00.',
    });
    expect(turnNotice(36, null, []).body).toBe('Partie terminée.');
  });
});

describe('mes parties (localStorage)', () => {
  const store = new Map<string, string>();
  beforeEach(() => {
    store.clear();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const game = (roomId: string, savedAt: number): SavedGame => ({
    roomId,
    token: 't'.repeat(43),
    name: 'Ana',
    mode: 'async',
    solo: true,
    savedAt,
  });
  const A = 'A'.repeat(22);
  const B = 'B'.repeat(22);

  it('garde, met à jour, trie et oublie', () => {
    rememberGame(game(A, 1));
    rememberGame(game(B, 2));
    rememberGame({ ...game(A, 3), mode: 'realtime' });
    expect(loadGames().map((g) => [g.roomId, g.mode])).toEqual([
      [A, 'realtime'],
      [B, 'async'],
    ]);
    forgetGame(A);
    expect(loadGames().map((g) => g.roomId)).toEqual([B]);
  });

  it('ignore un contenu abîmé', () => {
    store.set('rip.games', '{pas du json');
    expect(loadGames()).toEqual([]);
    store.set('rip.games', JSON.stringify([{ roomId: 'court', token: 1 }, game(A, 1)]));
    expect(loadGames().map((g) => g.roomId)).toEqual([A]);
  });
});
