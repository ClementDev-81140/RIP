import { createGame, viewFor, type PlayerId } from '@rip/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { loadMap } from '../maps.ts';
import type { RoomClient } from '../net/useRoomClient.ts';
import { Communications } from './Communications.tsx';

describe('communication et diplomatie', () => {
  it('C1 : une proposition reçue offre accepter et refuser sans exposer de texte libre', () => {
    const map = loadMap('vaour');
    const a = 'a' as PlayerId;
    const b = 'b' as PlayerId;
    const result = createGame(
      map,
      [
        { id: a, startIndex: 0 },
        { id: b, startIndex: 1 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    const state = {
      ...result.state,
      diplomacy: {
        ...result.state.diplomacy,
        proposals: [{ from: 0, to: 1, kind: 'alliance' as const, lastTurn: 3 }],
      },
    };
    const view = viewFor(map, state, b);
    const client = {
      status: 'online',
      playerId: b,
      room: null,
      chats: [],
      game: { view, pending: [] },
    } as unknown as RoomClient;
    const html = renderToStaticMarkup(createElement(Communications, { client, zone: null }));
    expect(html).toContain('Proposition reçue');
    expect(html).toContain('Accepter');
    expect(html).toContain('Refuser');
    expect(html).toContain('Journal public et messages');
    expect(html).toContain('Roue de messages');
    expect(html).not.toContain('<textarea');
  });
});
