import { describe, expect, it } from 'vitest';
import { gameConfig } from '../gameConfig.ts';
import { createGame } from '../sim/createGame.ts';
import { applyOrder } from '../sim/orders.ts';
import { uniformMap } from '../sim/testing/fabricatedMap.ts';
import type { PlayerId } from '../types.ts';
import { cleanPlayerName, parseClientMessage } from './validate.ts';
import { decodeRuns, encodeRuns, viewFor } from './view.ts';

const ROOM = 'A'.repeat(22);
const TOKEN = 'b'.repeat(43);

describe('validation des messages du client', () => {
  it('accepte chaque type de message bien formé et retire les champs inconnus', () => {
    expect(parseClientMessage({ type: 'createRoom', name: ' Ana ', extra: 1 })).toEqual({
      type: 'createRoom',
      name: 'Ana',
    });
    expect(parseClientMessage({ type: 'joinRoom', roomId: ROOM, name: 'Bo' })).toEqual({
      type: 'joinRoom',
      roomId: ROOM,
      name: 'Bo',
    });
    expect(parseClientMessage({ type: 'resume', roomId: ROOM, token: TOKEN })).toEqual({
      type: 'resume',
      roomId: ROOM,
      token: TOKEN,
    });
    expect(parseClientMessage({ type: 'leaveRoom' })).toEqual({ type: 'leaveRoom' });
    expect(parseClientMessage({ type: 'launch' })).toEqual({ type: 'launch' });
    expect(parseClientMessage({ type: 'placeHq', cell: { x: 3, y: 4 } })).toEqual({
      type: 'placeHq',
      cell: { x: 3, y: 4 },
    });
    expect(parseClientMessage({ type: 'setReady', ready: true })).toEqual({
      type: 'setReady',
      ready: true,
    });
    expect(parseClientMessage({ type: 'expand', target: { x: 1, y: 2 }, share: 0.25 })).toEqual({
      type: 'expand',
      target: { x: 1, y: 2 },
      share: 0.25,
    });
  });

  it.each([
    null,
    42,
    'createRoom',
    [],
    {},
    { type: 'inconnu' },
    { type: '__proto__' },
    { type: 'createRoom' },
    { type: 'createRoom', name: '' },
    { type: 'createRoom', name: '   ' },
    { type: 'createRoom', name: 'x'.repeat(gameConfig.server.playerNameMaxLength + 1) },
    { type: 'joinRoom', roomId: 'court', name: 'Bo' },
    { type: 'joinRoom', roomId: `${'A'.repeat(21)}!`, name: 'Bo' },
    { type: 'resume', roomId: ROOM, token: 'abc' },
    { type: 'resume', roomId: ROOM },
    { type: 'placeHq', cell: { x: 1.5, y: 2 } },
    { type: 'placeHq', cell: { x: '1', y: 2 } },
    { type: 'placeHq', cell: [1, 2] },
    { type: 'placeHq', cell: { x: 1e9, y: 2 } },
    { type: 'setReady', ready: 'oui' },
    { type: 'expand', target: { x: 1, y: 2 } },
    { type: 'expand', target: { x: 1, y: 2 }, share: Number.NaN },
    { type: 'expand', target: { x: 1, y: 2 }, share: '0.5' },
  ])('refuse un message mal formé : %j', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it('nettoie les noms : caractères de contrôle retirés, espaces réduits', () => {
    expect(cleanPlayerName('a\u0000b\n  c')).toBe('ab c');
    expect(cleanPlayerName('Élodie')).toBe('Élodie');
    expect(cleanPlayerName(12)).toBeNull();
  });
});

describe('vue d’un joueur (viewFor)', () => {
  const map = uniformMap(80, '.');
  const P1 = 'p1' as PlayerId;
  const P2 = 'p2' as PlayerId;
  const created = createGame(
    map,
    [
      { id: P1, hq: { x: 10, y: 10 } },
      { id: P2, hq: { x: 60, y: 60 } },
    ],
    5,
  );
  if (!created.ok) throw new Error(created.error.message);
  const ordered = applyOrder(map, created.state, {
    type: 'expand',
    player: P1,
    target: { x: 20, y: 10 },
    share: 0.5,
  });
  if (!ordered.ok) throw new Error(ordered.error.message);
  const state = ordered.state;

  it('code les propriétaires par plages, sans perte', () => {
    const runs = encodeRuns(state.owner);
    expect(runs.length).toBeLessThan(state.owner.length / 10);
    expect([...(decodeRuns(runs, state.owner.length) ?? [])]).toEqual(state.owner);
    expect(decodeRuns([1, 3], 4)).toBeNull();
    expect(decodeRuns([1, 5], 4)).toBeNull();
  });

  it('donne ses ressources au joueur et cache celles des autres', () => {
    const own = viewFor(state, P1);
    expect(own.own).toMatchObject({ index: 0, reserve: 75, money: 200 });
    expect(own.players[0]?.pushes[0]?.troops).toBe(75);
    const other = viewFor(state, P2);
    expect(other.own?.index).toBe(1);
    expect(other.players[0]?.pushes[0]).toEqual({
      id: 1,
      targetCell: 10 * 80 + 20,
      troops: null,
    });
    expect(JSON.stringify(other)).not.toContain('"reserve":75');
    expect(viewFor(state, null).own).toBeNull();
  });

  it('donne le classement seulement à la fin', () => {
    expect(viewFor(state, P1).ranking).toBeNull();
    const ended = { ...state, turn: gameConfig.clock.turnsPerGame };
    const view = viewFor(ended, P1);
    expect(view.over).toBe(true);
    expect(view.ranking?.map((entry) => entry.playerId)).toHaveLength(2);
  });
});
