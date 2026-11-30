import { encodeRuns, type GameView, type RoomView } from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { pushOrigin } from '../scene/markers.ts';
import { roomIdFromInput } from '../net/session.ts';
import { playerColors, sceneMarkers, sceneOwners } from './sceneData.ts';

const ROOM = 'Abc_def-123456789012AB';

const room = {
  id: ROOM,
  phase: 'playing',
  creator: 'p2',
  you: 'p2',
  players: [
    { id: 'p2', name: 'Ana', color: 0, connected: true, ready: true, left: false },
    { id: 'p5', name: 'Bo', color: 1, connected: true, ready: true, left: false },
  ],
  phaseEndsInMs: null,
  phaseEndsAt: null,
  yourHq: null,
} as unknown as RoomView;

// Carte de 4 × 3 : le joueur d'indice 1 (p2, couleur 1) tient la colonne de gauche.
const owner = [2, 0, 0, 0, 2, 0, 0, 1, 2, 0, 0, 1];
const view = {
  mapId: 'test',
  turn: 3,
  turnsPerGame: 36,
  over: false,
  own: { index: 1, reserve: 10, reserveCap: 300, money: 5 },
  players: [
    { id: 'p5', hqCell: 7, territoryShare: 0.2, pushes: [] },
    {
      id: 'p2',
      hqCell: 4,
      territoryShare: 0.3,
      pushes: [{ id: 1, targetCell: 6, troops: 3 }],
    },
  ],
  ownerRuns: encodeRuns(owner),
  places: [],
  ranking: null,
} as unknown as GameView;

describe('données de la scène', () => {
  it('recode les propriétaires en couleurs du salon', () => {
    const colors = playerColors(view, room);
    expect(colors).toEqual([2, 1]);
    expect([...(sceneOwners(view, colors, 12) ?? [])]).toEqual([
      1, 0, 0, 0, 1, 0, 0, 2, 1, 0, 0, 2,
    ]);
    expect(sceneOwners(view, colors, 13)).toBeNull();
  });

  it('place les QG, les poussées en cours et les ordres en attente', () => {
    const colors = playerColors(view, room);
    const owners = sceneOwners(view, colors, 12) ?? new Uint8Array();
    const markers = sceneMarkers(view, colors, owners, 4, [
      { type: 'expand', target: { x: 3, y: 0 }, share: 0.5 },
    ]);
    expect(markers.hqs).toEqual([
      { cell: { x: 3, y: 1 }, player: 2 },
      { cell: { x: 0, y: 1 }, player: 1 },
    ]);
    expect(markers.pushes).toEqual([
      { from: { x: 0, y: 1 }, to: { x: 2, y: 1 }, player: 1, pending: false },
      { from: { x: 0, y: 0 }, to: { x: 3, y: 0 }, player: 1, pending: true },
    ]);
  });

  it('part de la cellule du joueur la plus proche de la cible', () => {
    expect(pushOrigin([1, 0, 1, 0], 2, 1, { x: 1, y: 1 })).toEqual({ x: 0, y: 1 });
    expect(pushOrigin([0, 0], 2, 1, { x: 0, y: 0 })).toBeNull();
  });

  it('lit un lien de salon collé ou un identifiant seul', () => {
    expect(roomIdFromInput(` https://rip.example/?salle=${ROOM} `)).toBe(ROOM);
    expect(roomIdFromInput(ROOM)).toBe(ROOM);
    expect(roomIdFromInput('https://rip.example/?salle=court')).toBeNull();
    expect(roomIdFromInput('n’importe quoi')).toBeNull();
  });
});
