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
    // Sans mode, un salon se joue en temps réel (clients d'avant le jalon M9) ; sans options, sur
    // Vaour, à 8 joueurs, en tours de 30 s, avec la première couleur (clients d'avant M10-bis).
    const defaults = { map: 'vaour', maxPlayers: 8, turnSeconds: 30, color: 0 };
    expect(parseClientMessage({ type: 'createRoom', name: ' Ana ', extra: 1 })).toEqual({
      type: 'createRoom',
      name: 'Ana',
      mode: 'realtime',
      ...defaults,
    });
    expect(parseClientMessage({ type: 'createRoom', name: 'Ana', mode: 'async' })).toEqual({
      type: 'createRoom',
      name: 'Ana',
      mode: 'async',
      ...defaults,
    });
    expect(parseClientMessage({ type: 'createRoom', name: 'Ana', mode: 'nuit' })).toBeNull();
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

  it('accepte les ordres de bataillon bien formés', () => {
    expect(parseClientMessage({ type: 'recruit', men: { infantry: 20, scouts: 5, x: 1 } })).toEqual(
      {
        type: 'recruit',
        men: { infantry: 20, cavalry: 0, scouts: 5, engineers: 0, artillery: 0 },
      },
    );
    expect(parseClientMessage({ type: 'move', battalion: 3, destination: { x: 4, y: 5 } })).toEqual(
      { type: 'move', battalion: 3, destination: { x: 4, y: 5 }, waypoints: [] },
    );
    expect(
      parseClientMessage({
        type: 'move',
        battalion: 3,
        destination: { x: 4, y: 5 },
        waypoints: [{ x: 1, y: 1 }],
      }),
    ).toEqual({
      type: 'move',
      battalion: 3,
      destination: { x: 4, y: 5 },
      waypoints: [{ x: 1, y: 1 }],
    });
    expect(
      parseClientMessage({ type: 'split', battalion: 2, share: 0.5, types: ['cavalry'] }),
    ).toEqual({ type: 'split', battalion: 2, share: 0.5, types: ['cavalry'] });
    expect(parseClientMessage({ type: 'split', battalion: 2, share: 0.5 })).toEqual({
      type: 'split',
      battalion: 2,
      share: 0.5,
      types: [],
    });
    expect(parseClientMessage({ type: 'merge', battalion: 2, into: 1 })).toEqual({
      type: 'merge',
      battalion: 2,
      into: 1,
    });
    expect(parseClientMessage({ type: 'setPosture', battalion: 1, posture: 'hold' })).toEqual({
      type: 'setPosture',
      battalion: 1,
      posture: 'hold',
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
    { type: 'recruit' },
    { type: 'recruit', men: [20] },
    { type: 'recruit', men: { infantry: 2.5 } },
    { type: 'recruit', men: { infantry: -1 } },
    { type: 'recruit', men: { infantry: '3' } },
    { type: 'move', battalion: 0, destination: { x: 1, y: 1 } },
    { type: 'move', battalion: 1.5, destination: { x: 1, y: 1 } },
    { type: 'move', battalion: 1 },
    { type: 'move', battalion: 1, destination: { x: 1, y: 1 }, waypoints: {} },
    {
      type: 'move',
      battalion: 1,
      destination: { x: 1, y: 1 },
      waypoints: Array.from({ length: 9 }, () => ({ x: 1, y: 1 })),
    },
    { type: 'split', battalion: 1, share: Number.POSITIVE_INFINITY },
    { type: 'split', battalion: 1, share: 0.5, types: ['dragons'] },
    { type: 'split', battalion: 1, share: 0.5, types: ['cavalry', 'cavalry'] },
    { type: 'merge', battalion: 1 },
    { type: 'setPosture', battalion: 1, posture: 'fuite' },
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
    const own = viewFor(map, state, P1);
    expect(own.own).toMatchObject({ index: 0, reserve: 75, money: 200 });
    expect(own.players[0]?.pushes[0]?.troops).toBe(75);
    const other = viewFor(map, state, P2);
    expect(other.own?.index).toBe(1);
    expect(other.players[0]?.pushes[0]).toEqual({
      id: 1,
      targetCell: 10 * 80 + 20,
      troops: null,
    });
    expect(JSON.stringify(other)).not.toContain('"reserve":75');
    expect(viewFor(map, state, null).own).toBeNull();
  });

  it('donne le classement seulement à la fin', () => {
    expect(viewFor(map, state, P1).ranking).toBeNull();
    const ended = { ...state, turn: gameConfig.clock.turnsPerGame };
    const view = viewFor(map, ended, P1);
    expect(view.over).toBe(true);
    expect(view.ranking?.map((entry) => entry.playerId)).toHaveLength(2);
  });
});

describe('validation des messages de diplomatie et de communication (jalon M8)', () => {
  it('accepte les ordres de diplomatie bien formés', () => {
    expect(parseClientMessage({ type: 'proposePact', to: 'p2', pact: 'alliance' })).toEqual({
      type: 'proposePact',
      to: 'p2',
      pact: 'alliance',
    });
    expect(parseClientMessage({ type: 'answerPact', from: 'p3', accept: false })).toEqual({
      type: 'answerPact',
      from: 'p3',
      accept: false,
    });
    expect(parseClientMessage({ type: 'breakPact', with: 'p1', mode: 'betray' })).toEqual({
      type: 'breakPact',
      with: 'p1',
      mode: 'betray',
    });
    expect(parseClientMessage({ type: 'trade', to: 'p2', money: 12.5 })).toEqual({
      type: 'trade',
      to: 'p2',
      money: 12.5,
      troops: 0,
    });
  });

  it('accepte phrases, emojis et pings bien formés', () => {
    expect(parseClientMessage({ type: 'say', phrase: 'alliance', to: null })).toEqual({
      type: 'say',
      phrase: 'alliance',
      to: null,
    });
    expect(parseClientMessage({ type: 'say', phrase: 'thanks', to: 'p4' })).toEqual({
      type: 'say',
      phrase: 'thanks',
      to: 'p4',
    });
    expect(parseClientMessage({ type: 'emoji', emoji: 'dagger', to: null })).toEqual({
      type: 'emoji',
      emoji: 'dagger',
      to: null,
    });
    expect(parseClientMessage({ type: 'ping', cell: { x: 4, y: 5 } })).toEqual({
      type: 'ping',
      cell: { x: 4, y: 5 },
      phrase: null,
    });
    expect(
      parseClientMessage({ type: 'ping', cell: { x: 4, y: 5 }, phrase: 'attackHere' }),
    ).toEqual({ type: 'ping', cell: { x: 4, y: 5 }, phrase: 'attackHere' });
  });

  it.each([
    { type: 'proposePact', to: 'p2', pact: 'mariage' },
    { type: 'proposePact', to: 'admin', pact: 'alliance' },
    { type: 'answerPact', from: 'p2', accept: 'oui' },
    { type: 'breakPact', with: 'p2', mode: 'oublier' },
    { type: 'trade', to: 'p2', money: -1 },
    { type: 'trade', to: 'p2', money: Number.NaN },
    { type: 'trade', to: 'p2', troops: Number.POSITIVE_INFINITY },
    { type: 'say', phrase: 'Bonjour à tous !', to: null },
    { type: 'say', phrase: 'alliance', to: 'tout le monde' },
    { type: 'emoji', emoji: '💩', to: null },
    { type: 'ping', cell: { x: 1.5, y: 2 } },
    // Un ping n'accompagne que les phrases « Ordres ».
    { type: 'ping', cell: { x: 1, y: 2 }, phrase: 'thanks' },
  ])('refuse un message mal formé : %j', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});

describe('validation de la partie solo et des bots (jalon M9)', () => {
  const warmonger = { personality: 'warmonger', difficulty: 'hard' };

  it('accepte 1 à 7 bots, chacun avec sa personnalité et sa difficulté', () => {
    expect(
      parseClientMessage({
        type: 'createSolo',
        name: ' Ana ',
        mode: 'async',
        bots: [warmonger, { personality: 'pacifist', difficulty: 'easy', extra: 1 }],
      }),
    ).toEqual({
      type: 'createSolo',
      name: 'Ana',
      mode: 'async',
      bots: [warmonger, { personality: 'pacifist', difficulty: 'easy' }],
      map: 'vaour',
      turnSeconds: 30,
      color: 0,
    });
    const max = gameConfig.players.max - 1;
    expect(
      parseClientMessage({ type: 'createSolo', name: 'Ana', bots: Array(max).fill(warmonger) }),
    ).toMatchObject({ mode: 'realtime', bots: Array(max).fill(warmonger) });
  });

  it('quitter un partenaire absent', () => {
    expect(parseClientMessage({ type: 'breakPact', with: 'p2', mode: 'abandon' })).toEqual({
      type: 'breakPact',
      with: 'p2',
      mode: 'abandon',
    });
  });

  it.each([
    { type: 'createSolo', name: 'Ana', bots: [] },
    { type: 'createSolo', name: 'Ana', bots: Array(gameConfig.players.max).fill(warmonger) },
    { type: 'createSolo', name: 'Ana', bots: [{ personality: 'traître', difficulty: 'hard' }] },
    { type: 'createSolo', name: 'Ana', bots: [{ personality: 'pacifist', difficulty: 'ultra' }] },
    { type: 'createSolo', name: 'Ana', bots: [null] },
    { type: 'createSolo', name: 'Ana', bots: 'warmonger' },
    { type: 'createSolo', name: '', bots: [warmonger] },
    { type: 'createSolo', name: 'Ana', mode: 'nuit', bots: [warmonger] },
  ])('refuse une partie solo mal formée : %j', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });
});

describe('validation des options de partie (jalon M10-bis)', () => {
  const warmonger = { personality: 'warmonger', difficulty: 'hard' };
  const room = { type: 'createRoom', name: 'Ana', mode: 'realtime' };

  it('accepte chaque carte, chaque durée de la liste et chaque couleur du GDD', () => {
    expect(
      parseClientMessage({
        ...room,
        map: 'saint-antonin',
        maxPlayers: 3,
        turnSeconds: 15,
        color: 7,
      }),
    ).toEqual({ ...room, map: 'saint-antonin', maxPlayers: 3, turnSeconds: 15, color: 7 });
    for (const turnSeconds of gameConfig.clock.realtime.turnSecondsOptions) {
      expect(parseClientMessage({ ...room, turnSeconds })).toMatchObject({ turnSeconds });
    }
    for (let color = 0; color < gameConfig.players.colors; color++) {
      expect(parseClientMessage({ ...room, color })).toMatchObject({ color });
    }
    // Sans nombre de joueurs : la capacité de la carte (4 sur les cartes de 2 km, DÉFAUT Q92).
    expect(parseClientMessage({ ...room, map: 'gresigne' })).toMatchObject({
      map: 'gresigne',
      maxPlayers: gameConfig.maps.gresigne.maxPlayers,
    });
    expect(
      parseClientMessage({
        type: 'setRoomOptions',
        map: 'gresigne',
        maxPlayers: 2,
        turnSeconds: 120,
        extra: 1,
      }),
    ).toEqual({ type: 'setRoomOptions', map: 'gresigne', maxPlayers: 2, turnSeconds: 120 });
    expect(parseClientMessage({ type: 'setColor', color: 3 })).toEqual({
      type: 'setColor',
      color: 3,
    });
  });

  it.each([
    // Carte inconnue.
    { ...room, map: 'albi' },
    { ...room, map: 'Vaour' },
    { ...room, map: '__proto__' },
    // Durée hors liste.
    { ...room, turnSeconds: 45 },
    { ...room, turnSeconds: '30' },
    { ...room, turnSeconds: 0 },
    // Couleur hors des 8 du GDD.
    { ...room, color: 8 },
    { ...room, color: -1 },
    { ...room, color: 1.5 },
    { ...room, color: 'rouge' },
    // Nombre de joueurs hors bornes : 2 au moins, la capacité de la carte au plus.
    { ...room, maxPlayers: 1 },
    { ...room, maxPlayers: 9 },
    { ...room, maxPlayers: 2.5 },
    { ...room, map: 'saint-antonin', maxPlayers: 5 },
    { ...room, map: 'gresigne', maxPlayers: 8 },
    // Partie solo : bots bornés par la capacité de la carte.
    { type: 'createSolo', name: 'Ana', map: 'gresigne', bots: Array(4).fill(warmonger) },
    { type: 'createSolo', name: 'Ana', map: 'atlantide', bots: [warmonger] },
    { type: 'createSolo', name: 'Ana', turnSeconds: 10, bots: [warmonger] },
    { type: 'createSolo', name: 'Ana', color: 12, bots: [warmonger] },
    // Options du salon : les trois, toujours.
    { type: 'setRoomOptions', map: 'vaour', maxPlayers: 4 },
    { type: 'setRoomOptions', map: 'vaour', maxPlayers: 4, turnSeconds: 31 },
    { type: 'setRoomOptions', map: 'saint-antonin', maxPlayers: 8, turnSeconds: 30 },
    { type: 'setColor' },
    { type: 'setColor', color: 8 },
  ])('refuse une option hors liste : %j', (raw) => {
    expect(parseClientMessage(raw)).toBeNull();
  });

  it('accepte 3 bots sur une carte de 2 km, et 7 sur Vaour', () => {
    expect(
      parseClientMessage({
        type: 'createSolo',
        name: 'Ana',
        map: 'saint-antonin',
        bots: Array(3).fill(warmonger),
        turnSeconds: 60,
        color: 4,
      }),
    ).toMatchObject({ map: 'saint-antonin', turnSeconds: 60, color: 4 });
    expect(
      parseClientMessage({ type: 'createSolo', name: 'Ana', bots: Array(7).fill(warmonger) }),
    ).toMatchObject({ map: 'vaour' });
  });
});
