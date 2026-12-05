import { createGame, viewFor, type PlayerId } from '@rip/shared';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { loadMap } from '../maps.ts';
import type { RoomClient } from '../net/useRoomClient.ts';
import { BattlePanel, visibleEnemyRange } from './BattlePanel.tsx';

describe('panneau de bataille V2', () => {
  it('présente les trois choix uniquement lorsque le serveur indique une bataille', () => {
    const map = loadMap('vaour');
    const player = 'joueur' as PlayerId;
    const result = createGame(
      map,
      [
        { id: player, startIndex: 0 },
        { id: 'autre' as PlayerId, startIndex: 1 },
      ],
      42,
    );
    if (!result.ok) throw new Error(result.error.message);
    const first = result.state.battalions[0];
    if (!first) throw new Error('Bataillon absent');
    const state = {
      ...result.state,
      disputed: [{ zone: first.zone, defender: 0, battalions: [first.id], garrison: -1, turns: 1 }],
    };
    const view = viewFor(map, state, player);
    const battalion = view.battalions[0];
    if (!battalion) throw new Error('Bataillon absent');
    expect(battalion.inBattle).toBe(true);
    expect(visibleEnemyRange(view, first.zone)).toBeNull();
    const client = { status: 'online' } as RoomClient;
    const html = renderToStaticMarkup(
      createElement(BattlePanel, { view, battalion, pending: [], client }),
    );
    expect(html).toContain('Attaquer');
    expect(html).toContain('Tenir');
    expect(html).toContain('Fuir');
    expect(html).toContain('inconnues');
    const quietView = viewFor(map, result.state, player);
    expect(quietView.battalions[0]?.inBattle).toBe(false);
  });
});
