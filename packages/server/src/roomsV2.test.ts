/**
 * Cycle de vie d'un salon V2 (GDD v2 « Modes et options », « Résolution d'un tour »).
 * Tests sans réseau : connexions fictives, horloge manuelle.
 */
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_ROOM_V2,
  HarnessV2,
  PLACEMENT_MS_V2,
  TURN_MS_V2,
} from './testing/harnessV2.ts';

describe(`cycle de vie d'un salon V2`, () => {
  it('crée un salon V2 avec un lien et un jeton de session', () => {
    const h = new HarnessV2();
    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    const session = h.last(a, 'session');
    expect(session).toBeDefined();
    expect(session?.roomId).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(session?.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const room = h.room(a);
    expect(room.phase).toBe('lobby');
    expect(room.creator).toBe(session?.playerId);
    expect(room.players).toHaveLength(1);
    expect(room.yourStart).toBe(-1);
  });

  it('refuse un salon inconnu et une double entrée', () => {
    const h = new HarnessV2();
    const lost = h.connect();
    h.send(lost, { type: 'joinRoom', roomId: 'Z'.repeat(22), name: 'X' });
    expect(h.errors(lost)).toEqual(['roomNotFound']);

    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    h.send(a, { type: 'createRoom', name: 'Encore', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    expect(h.errors(a)).toEqual(['alreadyInRoom']);
  });

  it('lance la partie : placement par positions prédéfinies, départ au tour 0', () => {
    const h = new HarnessV2();
    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    const roomId = h.last(a, 'session')?.roomId;
    expect(roomId).toBeDefined();

    const b = h.connect();
    h.send(b, { type: 'joinRoom', roomId: roomId ?? '', name: 'Bruno' });
    expect(h.room(b).players).toHaveLength(2);

    // Lancement → placement.
    h.send(a, { type: 'launch' });
    expect(h.room(a).phase).toBe('placement');

    // Chaque joueur choisit une position de départ et se dit prêt.
    h.send(a, { type: 'chooseStart', startIndex: 0 });
    expect(h.last(a, 'placement')?.result).toBe('accepted');
    h.send(a, { type: 'setReady', ready: true });

    h.send(b, { type: 'chooseStart', startIndex: 1 });
    h.send(b, { type: 'setReady', ready: true });

    // Départ de la partie : vue de jeu au tour 0.
    const game = h.game(a);
    expect(game.turn).toBe(0);
    expect(game.over).toBe(false);
    // Chaque joueur a 4 bataillons de départ sur sa zone de QG.
    expect(game.battalions).toHaveLength(4);
    expect(game.starts.length).toBeGreaterThanOrEqual(2);
  });

  it('applique un ordre de déplacement et résout un tour', () => {
    const h = new HarnessV2();
    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    const roomId = h.last(a, 'session')?.roomId ?? '';
    const b = h.connect();
    h.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
    h.send(a, { type: 'launch' });
    h.send(a, { type: 'chooseStart', startIndex: 0 });
    h.send(a, { type: 'setReady', ready: true });
    h.send(b, { type: 'chooseStart', startIndex: 1 });
    h.send(b, { type: 'setReady', ready: true });

    // Ordre de déplacement : le premier bataillon de A se déplace vers une zone voisine.
    const game0 = h.game(a);
    const battalion = game0.battalions[0];
    expect(battalion).toBeDefined();
    if (battalion === undefined) return;
    const target = battalion.zone + 1;
    h.send(a, {
      type: 'move',
      battalion: battalion.id,
      destination: target,
      waypoints: [],
      arrivalPosture: 'hold',
      fleeThreshold: 0.4,
    });
    expect(h.errors(a)).not.toContain('wrongPhase');

    // Résolution du tour : l'horloge avance, le tour passe à 1.
    h.advance(TURN_MS_V2);
    const game1 = h.game(a);
    expect(game1.turn).toBe(1);
  });

  it('le placement automatique achève le placement au bout du temps', () => {
    const h = new HarnessV2();
    const a = h.connect();
    h.send(a, { type: 'createRoom', name: 'Ana', mode: 'realtime', ...DEFAULT_ROOM_V2 });
    const roomId = h.last(a, 'session')?.roomId ?? '';
    const b = h.connect();
    h.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
    h.send(a, { type: 'launch' });
    expect(h.room(a).phase).toBe('placement');

    // Délai écoulé : positions attribuées au hasard, partie lancée.
    h.advance(PLACEMENT_MS_V2);
    expect(h.room(a).phase).toBe('playing');
    expect(h.game(a).turn).toBe(0);
  });
});
