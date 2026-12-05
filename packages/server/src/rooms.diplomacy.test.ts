import { describe, expect, it } from 'vitest';
import { gameConfig, type GameMode } from '@rip/shared';
import { DEFAULT_ROOM, Harness, TURN_MS } from './testing/harness.ts';

function start(mode: GameMode = 'realtime') {
  const h = new Harness();
  const a = h.connect();
  h.send(a, { type: 'createRoom', name: 'Anne', mode, ...DEFAULT_ROOM });
  const roomId = h.last(a, 'session')?.roomId ?? '';
  const b = h.connect();
  const c = h.connect();
  h.send(b, { type: 'joinRoom', roomId, name: 'Bruno' });
  h.send(c, { type: 'joinRoom', roomId, name: 'Chloé' });
  h.send(a, { type: 'launch' });
  for (const [connection, position] of [
    [a, 0],
    [b, 1],
    [c, 2],
  ] as const) {
    h.send(connection, { type: 'chooseStart', startIndex: position });
    h.send(connection, { type: 'setReady', ready: true });
  }
  const aId = h.last(a, 'session')?.playerId;
  const bId = h.last(b, 'session')?.playerId;
  if (!aId || !bId) throw new Error('Session absente');
  return { h, a, b, c, aId, bId };
}

function chats(h: Harness, connection: string) {
  return h.messages(connection).filter((message) => message.type === 'chat');
}

describe('Diplomatie et communication V2', () => {
  it('S1 : propositions et réponses sont routées puis résolues, la proposition reste privée', () => {
    const { h, a, b, c, aId, bId } = start();
    h.send(a, { type: 'proposePact', to: bId, pact: 'alliance' });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    expect(h.game(a).diplomacy.pacts).toHaveLength(0);
    h.advance(TURN_MS);
    expect(h.game(a).diplomacy.proposals).toHaveLength(1);
    expect(h.game(b).diplomacy.proposals).toHaveLength(1);
    expect(h.game(c).diplomacy.proposals).toHaveLength(0);
    expect(h.room(a).phase).toBe('playing');
    h.send(b, { type: 'answerPact', from: aId, accept: true });
    expect(h.last(b, 'order')?.result).toBe('accepted');
    expect(h.game(b).diplomacy.pacts).toHaveLength(0);
    h.advance(TURN_MS);
    expect(h.last(b, 'game')?.rejected).toEqual([]);
    expect(h.game(c).turn).toBe(2);
    expect(h.game(c).diplomacy.pacts[0]?.kind).toBe('alliance');
    h.send(a, { type: 'breakPact', with: bId });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.advance(TURN_MS);
    expect(h.game(c).diplomacy.pacts).toHaveLength(0);
    expect(h.game(c).diplomacy.betrayals[0]).toBe(1);
  });

  it('S5 : préavis envoyé au serveur, public et résolu sans trahison', () => {
    const { h, a, b, c, aId, bId } = start();
    h.send(a, { type: 'proposePact', to: bId, pact: 'nonAggression' });
    h.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: aId, accept: true });
    h.advance(TURN_MS);
    h.send(a, { type: 'breakPact', with: bId, mode: 'notice' });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.advance(TURN_MS);
    expect(h.game(c).diplomacy.pacts[0]?.noticeEndsAt).toBeDefined();
    h.advance(TURN_MS);
    expect(h.game(c).diplomacy.pacts).toHaveLength(1);
    h.advance(TURN_MS);
    expect(h.game(c).diplomacy.pacts).toHaveLength(0);
    expect(h.game(c).diplomacy.betrayals[0]).toBe(0);
  });

  it('S6 : quitter une alliance en PNA sans trahison, par le protocole', () => {
    const { h, a, b, c, aId, bId } = start();
    h.send(a, { type: 'proposePact', to: bId, pact: 'alliance' });
    h.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: aId, accept: true });
    h.advance(TURN_MS);
    h.send(a, { type: 'breakPact', with: bId, mode: 'downgrade' });
    expect(h.last(a, 'order')?.result).toBe('accepted');
    h.advance(TURN_MS);
    expect(h.game(c).diplomacy.pacts[0]?.kind).toBe('nonAggression');
    expect(h.game(c).diplomacy.betrayals[0]).toBe(0);
  });

  it('S2 : messages et réactions sont immédiats, privés si destinataire, et limités par joueur', () => {
    const { h, a, b, c, bId } = start();
    h.send(a, { type: 'say', phrase: 'thanks', to: bId });
    expect(chats(h, b)).toHaveLength(1);
    expect(chats(h, c)).toHaveLength(0);
    expect(h.game(b).turn).toBe(0);
    h.send(a, { type: 'emoji', emoji: 'thumbsUp', to: null });
    expect(h.errors(a)).toContain('messageCooldown');
    h.send(b, { type: 'emoji', emoji: 'thumbsUp', to: null });
    expect(chats(h, c)).toHaveLength(1);
    h.advance(gameConfig.communication.realtimeMessageCooldownSeconds * 1000);
    h.send(a, { type: 'emoji', emoji: 'handshake', to: null });
    expect(chats(h, c)).toHaveLength(2);
  });

  it('S3 : ping immédiat limité aux alliés, à raison d’un délai par joueur', () => {
    const { h, a, b, c, aId, bId } = start();
    h.send(a, { type: 'proposePact', to: bId, pact: 'alliance' });
    h.advance(TURN_MS);
    h.send(b, { type: 'answerPact', from: aId, accept: true });
    h.advance(TURN_MS);
    h.send(a, { type: 'ping', zone: 1, phrase: null });
    expect(chats(h, b)).toHaveLength(1);
    expect(chats(h, c)).toHaveLength(0);
    h.send(a, { type: 'ping', zone: 2, phrase: null });
    expect(h.errors(a)).toContain('pingCooldown');
    h.send(b, { type: 'ping', zone: 3, phrase: null });
    expect(chats(h, a)).toHaveLength(2);
  });

  it('S4 : en asynchrone, le quota de pings est par joueur et par tour', () => {
    const { h, a, b } = start('async');
    for (let i = 0; i < gameConfig.communication.asyncPingsPerTurn; i++)
      h.send(a, { type: 'ping', zone: i, phrase: null });
    expect(chats(h, a)).toHaveLength(gameConfig.communication.asyncPingsPerTurn);
    h.send(a, { type: 'ping', zone: 4, phrase: null });
    expect(h.errors(a)).toContain('pingCooldown');
    h.send(b, { type: 'ping', zone: 4, phrase: null });
    expect(chats(h, b)).toHaveLength(1);
  });
});
