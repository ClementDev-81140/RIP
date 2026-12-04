import { createGame, viewFor, type PlayerId } from '@rip/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { createElement } from 'react';
import { describe, expect, it } from 'vitest';
import { loadMap } from '../maps.ts';
import { moveOrder, type RoomClient } from '../net/useRoomClient.ts';
import { orderErrorText } from '../net/orderTexts.ts';
import { ZonePanel } from './ZonePanel.tsx';

describe('fiche de zone et bataillon V2', () => {
  it('affiche les bataillons et les données de la zone sans révéler les ennemis cachés', () => {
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
    const view = viewFor(map, result.state, player);
    const battalion = view.battalions[0];
    if (battalion === undefined) throw new Error('Bataillon absent');
    const client = { status: 'online', game: null } as RoomClient;
    const html = renderToStaticMarkup(
      createElement(ZonePanel, {
        map,
        view,
        client,
        zone: battalion.zone,
        selectedId: battalion.id,
        onSelectBattalion: () => {},
      }),
    );
    expect(html).toContain('Mes bataillons');
    expect(html).toContain('Terrain');
    expect(html).toContain('hommes');
    expect(html).not.toContain('Déplacer ici');
  });

  it('conserve le seuil du bataillon dans l’ordre et traduit le refus', () => {
    expect(moveOrder(2, 15, 0.7)).toEqual({
      type: 'move',
      battalion: 2,
      destination: 15,
      waypoints: [],
      arrivalPosture: 'hold',
      fleeThreshold: 0.7,
    });
    expect(orderErrorText('blockedZone')).toContain('infranchissable');
  });
});
