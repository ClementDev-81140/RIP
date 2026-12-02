import {
  emptyComposition,
  PHRASE_IDS,
  type DiplomacyView,
  type GamePlayerView,
  type GameView,
  type OwnView,
  type PlayerId,
} from '@rip/shared';
import { describe, expect, it } from 'vitest';
import { battalionBlocks, ownViewers } from './battalionScene.ts';
import {
  actionMessage,
  chatText,
  diplomacyRows,
  eventText,
  logLines,
  outcomeTitle,
  personalBanner,
  PHRASE_TEXTS,
  rankingDetail,
  relationMatrix,
  tradeQuote,
  turnAlerts,
  victoryProgress,
  type DiplomacyNames,
} from './diplomacyView.ts';
import { noDiplomacy, playerDefaults } from './testing/viewDefaults.ts';

const W = 20;
/** Espace insécable placée avant « % » par l'ICU courante (fine ou non selon la version). */
const PCT = (new Intl.NumberFormat('fr-FR', { style: 'percent' }).format(0.5).match(/\s/) ?? [
  ' ',
])[0];
const NAMES = ['Ana', 'Bo', 'Cy', 'Di'];
const names: DiplomacyNames = {
  player: (i) => NAMES[i] ?? '?',
  place: (cell) => (cell === 45 ? 'Bellevue' : `cellule ${String(cell)}`),
};

const OWN: OwnView = {
  index: 0,
  reserve: 100,
  reserveCap: 300,
  money: 150,
  engaged: 0,
  upkeep: 0,
  limits: { maxStrength: 100, maxPushes: 2, lockedTypes: [], razes: 0, maxRazes: 2 },
};

const player = (i: number, extra: Partial<GamePlayerView> = {}): GamePlayerView => ({
  id: `p${String(i + 1)}` as PlayerId,
  hqCell: i * 4,
  territoryShare: 0.1 * (i + 1),
  pushes: [],
  ...playerDefaults,
  ...extra,
});

const diplomacy = (extra: Partial<DiplomacyView> = {}): DiplomacyView => ({
  ...noDiplomacy.diplomacy,
  betrayals: [0, 0, 0, 0],
  ...extra,
});

const view = (overrides: Partial<GameView> = {}): GameView => ({
  mapId: 'test',
  turn: 5,
  turnsPerGame: 36,
  over: false,
  own: OWN,
  players: [player(0), player(1), player(2), player(3)],
  ownerRuns: [],
  places: [],
  ranking: null,
  ...noDiplomacy,
  diplomacy: diplomacy(),
  buildings: [],
  structures: [],
  brokenBridges: [],
  structureEvents: [],
  battalions: [],
  seen: [],
  combats: [],
  ...overrides,
});

const row = (v: GameView, index: number, pending: Parameters<typeof diplomacyRows>[1] = []) =>
  diplomacyRows(v, pending, names).find((r) => r.index === index);
const action = (r: ReturnType<typeof row>, id: string) => r?.actions.find((a) => a.id === id);

describe('panneau de diplomatie', () => {
  it('une ligne par autre joueur ; sans pacte : proposer un PNA ou une alliance', () => {
    const rows = diplomacyRows(view(), [], names);
    expect(rows.map((r) => r.index)).toEqual([1, 2, 3]);
    expect(rows[0]?.actions.map((a) => [a.id, a.blocked])).toEqual([
      ['propose-nonAggression', null],
      ['propose-alliance', null],
    ]);
    expect(rows[0]?.canTrade).toBe(false);
  });

  it('PNA : alliance, préavis ou trahison ; alliance : retour au PNA, trahison, échanges', () => {
    const v = view({
      players: [
        player(0),
        player(1, { relation: 'nonAggression' }),
        player(2, { relation: 'alliance' }),
        player(3),
      ],
      diplomacy: diplomacy({
        pacts: [
          { a: 0, b: 1, kind: 'nonAggression', sinceTurn: 2, lastTurn: -1 },
          { a: 0, b: 2, kind: 'alliance', sinceTurn: 3, lastTurn: -1 },
        ],
      }),
    });
    expect(row(v, 1)?.actions.map((a) => a.id)).toEqual([
      'propose-alliance',
      'break-notice',
      'break-betray',
    ]);
    expect(action(row(v, 1), 'break-betray')?.hint).toContain('15');
    expect(row(v, 2)?.actions.map((a) => a.id)).toEqual(['break-downgrade', 'break-betray']);
    expect(action(row(v, 2), 'break-betray')?.hint).toContain('25');
    expect(row(v, 2)?.canTrade).toBe(true);
  });

  it('partenaire absent (bot gardien) : le quitter sans malus, en tête de liste', () => {
    const v = view({
      players: [
        player(0),
        player(1, { relation: 'alliance', inactive: true }),
        player(2, { inactive: true }),
        player(3),
      ],
      diplomacy: diplomacy({
        pacts: [{ a: 0, b: 1, kind: 'alliance', sinceTurn: 2, lastTurn: -1 }],
      }),
    });
    expect(row(v, 1)?.actions.map((a) => a.id)).toEqual([
      'break-abandon',
      'break-downgrade',
      'break-betray',
    ]);
    expect(action(row(v, 1), 'break-abandon')?.danger).toBe(false);
    expect(actionMessage('break-abandon', 'p2' as PlayerId)).toEqual({
      type: 'breakPact',
      with: 'p2',
      mode: 'abandon',
    });
    // Sans pacte, rien à quitter.
    expect(action(row(v, 2), 'break-abandon')).toBeUndefined();
    expect(eventText({ kind: 'pactAbandoned', turn: 6, by: 0, other: 1 }, names)).toBe(
      'Ana quitte son pacte avec Bo, absent.',
    );
  });

  it('grise ce que la vue dit impossible : délais, proposition en attente, ordre déjà parti', () => {
    const v = view({
      diplomacy: diplomacy({
        proposals: [{ from: 0, to: 1, kind: 'alliance', lastTurn: 8 }],
        nextProposalTurns: [{ player: 3, turn: 7 }],
        cooldowns: [{ player: 2, turn: 11 }],
      }),
    });
    expect(action(row(v, 1), 'propose-alliance')?.blocked).toBe('Proposition déjà en attente');
    expect(row(v, 1)?.outgoing).toEqual({ kind: 'alliance', lastTurn: 8 });
    expect(action(row(v, 2), 'propose-alliance')?.blocked).toBe(
      'Pas de pacte avant le tour 11 (trahison)',
    );
    expect(action(row(v, 3), 'propose-nonAggression')?.blocked).toBe(
      'Nouvelle proposition au tour 7',
    );
    // Au tour 7 (6 tours résolus), le délai est passé.
    expect(action(row({ ...v, turn: 6 }, 3), 'propose-nonAggression')?.blocked).toBeNull();
    const queued = row(view(), 3, [
      { type: 'proposePact', to: 'p4' as PlayerId, pact: 'alliance' },
    ]);
    expect(queued?.queued).toBe('Proposition d’alliance envoyée');
    expect(action(queued, 'propose-nonAggression')?.blocked).toBe('Proposition déjà envoyée');
  });

  it('montre une proposition reçue, un préavis, un éliminé ; rien pour un spectateur', () => {
    const v = view({
      players: [
        player(0),
        player(1, { relation: 'nonAggression' }),
        player(2),
        player(3, { eliminatedTurn: 4 }),
      ],
      diplomacy: diplomacy({
        pacts: [{ a: 0, b: 1, kind: 'nonAggression', sinceTurn: 2, lastTurn: 7 }],
        proposals: [{ from: 2, to: 0, kind: 'nonAggression', lastTurn: 8 }],
      }),
    });
    expect(row(v, 1)?.noticeLastTurn).toBe(7);
    expect(action(row(v, 1), 'break-notice')?.blocked).toBe('Préavis déjà donné');
    expect(row(v, 2)?.incoming).toEqual({ kind: 'nonAggression', lastTurn: 8 });
    expect(row(v, 3)?.actions).toEqual([]);
    const spectator = diplomacyRows({ ...v, spectator: true }, [], names);
    expect(spectator.every((r) => r.actions.every((a) => a.blocked !== null) && !r.canTrade)).toBe(
      true,
    );
  });

  it('traduit chaque bouton en ordre', () => {
    const to = 'p2' as PlayerId;
    expect(actionMessage('propose-alliance', to)).toEqual({
      type: 'proposePact',
      to,
      pact: 'alliance',
    });
    expect(actionMessage('break-betray', to)).toEqual({
      type: 'breakPact',
      with: to,
      mode: 'betray',
    });
    expect(actionMessage('break-notice', to)).toEqual({
      type: 'breakPact',
      with: to,
      mode: 'notice',
    });
  });

  it('matrice publique, symétrique, avec le préavis', () => {
    const grid = relationMatrix(
      view({
        diplomacy: diplomacy({
          pacts: [
            { a: 1, b: 2, kind: 'alliance', sinceTurn: 1, lastTurn: -1 },
            { a: 0, b: 3, kind: 'nonAggression', sinceTurn: 1, lastTurn: 6 },
          ],
        }),
      }),
    );
    expect(grid[1]?.[2]).toEqual({ kind: 'alliance', notice: false });
    expect(grid[2]?.[1]).toEqual({ kind: 'alliance', notice: false });
    expect(grid[3]?.[0]).toEqual({ kind: 'nonAggression', notice: true });
    expect(grid[0]?.[1]).toEqual({ kind: 'none', notice: false });
  });

  it('frais des échanges : 10 % sur l’Argent, 20 % sur les troupes', () => {
    expect(tradeQuote(100, 50)).toMatchObject({ receivedMoney: 90, receivedTroops: 40 });
  });
});

describe('journal public et alertes', () => {
  it('met chaque évènement en mots', () => {
    expect(eventText({ kind: 'pactSigned', turn: 3, a: 0, b: 2, pact: 'alliance' }, names)).toBe(
      'Ana et Cy signent une alliance.',
    );
    expect(
      eventText({ kind: 'betrayal', turn: 4, traitor: 1, victim: 0, pact: 'nonAggression' }, names),
    ).toBe('Bo trahit Ana (PNA) !');
    expect(eventText({ kind: 'noticeGiven', turn: 4, by: 0, other: 3, lastTurn: 6 }, names)).toBe(
      'Ana dénonce son PNA avec Di : paix jusqu’au tour 6.',
    );
    expect(
      eventText(
        {
          kind: 'placeCaptured',
          turn: 5,
          cell: 45,
          placeType: 'village',
          by: 2,
          from: -1,
          hqOf: -1,
        },
        names,
      ),
    ).toBe('Cy prend le village Bellevue.');
    expect(
      eventText(
        { kind: 'placeCaptured', turn: 5, cell: 4, placeType: 'hq', by: 2, from: 1, hqOf: 1 },
        names,
      ),
    ).toBe('Cy prend le QG de Bo.');
    // Le lieu clé de la carte, par son nom (Vaour, Saint-Antonin-Noble-Val, Pont du Renard).
    expect(
      eventText(
        {
          kind: 'placeCaptured',
          turn: 5,
          cell: 45,
          placeType: 'vaour',
          by: 2,
          from: 0,
          hqOf: -1,
        },
        names,
      ),
    ).toBe('Cy prend Bellevue à Ana.');
    expect(
      eventText(
        { kind: 'thresholdAlert', turn: 5, player: 3, level: 0.95, threshold: 0.75 },
        names,
      ),
    ).toBe('Di atteint 95 % du seuil de victoire (75 %).'.replace(/ %/g, `${PCT}%`));
    expect(eventText({ kind: 'victory', turn: 9, player: 0, reason: 'allHqs' }, names)).toBe(
      'Ana remporte la partie : tous les qg pris.',
    );
  });

  it('journal du plus récent au plus ancien ; bandeau : ce qui compte, du dernier tour', () => {
    const v = view({
      log: [
        { kind: 'pactSigned', turn: 4, a: 1, b: 2, pact: 'alliance' },
        { kind: 'pactSigned', turn: 5, a: 1, b: 3, pact: 'nonAggression' },
        { kind: 'pactSigned', turn: 5, a: 0, b: 3, pact: 'alliance' },
        { kind: 'betrayal', turn: 5, traitor: 2, victim: 1, pact: 'alliance' },
        {
          kind: 'placeCaptured',
          turn: 5,
          cell: 45,
          placeType: 'village',
          by: 2,
          from: 1,
          hqOf: -1,
        },
        { kind: 'thresholdAlert', turn: 5, player: 2, level: 0.85, threshold: 0.75 },
      ],
    });
    const lines = logLines(v, names);
    expect(lines.map((l) => l.turn)).toEqual([5, 5, 5, 5, 5, 4]);
    expect(lines.find((l) => l.text.startsWith('Ana et Di'))?.mine).toBe(true);
    expect(turnAlerts(v, names).map((l) => l.tone)).toEqual(['alert', 'betrayal', 'pact']);
  });

  it('barre de progression : joueurs en jeu, seuil, alertes, prochain palier', () => {
    const progress = victoryProgress(
      view({
        players: [player(0), player(1), player(2, { eliminatedTurn: 3 }), player(3)],
        victory: {
          threshold: 0.75,
          next: { share: 0.6, fromTurn: 19 },
          turnsLeft: 31,
          alertShares: [0.85, 0.95],
        },
      }),
    );
    expect(progress.players.map((p) => p.index)).toEqual([0, 1, 3]);
    expect(progress.marks[0]).toBeCloseTo(0.6375, 9);
    expect(progress.nextText).toBe(`60${PCT}% dès le tour 19`);
    expect(progress.turnsLeftText).toBe('31 tours restants');
  });

  it('bandeau personnel : spectateur ou dernier souffle', () => {
    expect(personalBanner(view())).toBeNull();
    expect(personalBanner(view({ players: [player(0, { lastStand: 2 }), player(1)] }))).toContain(
      'avant 2 tours',
    );
    expect(
      personalBanner(
        view({ spectator: true, players: [player(0, { eliminatedTurn: 6 }), player(1)] }),
      ),
    ).toContain('Éliminé au tour 6');
  });
});

describe('messages et fin de partie', () => {
  it('chaque phrase enregistrée a son texte français', () => {
    for (const id of PHRASE_IDS) expect(PHRASE_TEXTS[id].length).toBeGreaterThan(0);
    const name = (id: string) => (id === 'p2' ? 'Bo' : id);
    expect(chatText({ kind: 'say', from: 'p2' as PlayerId, phrase: 'truce', to: null }, name)).toBe(
      'Trêve',
    );
    expect(
      chatText({ kind: 'ping', from: 'p2' as PlayerId, cell: { x: 1, y: 1 }, phrase: null }, name),
    ).toBe('Ping de Bo');
    expect(
      chatText({ kind: 'emoji', from: 'p2' as PlayerId, emoji: 'dagger', to: null }, name),
    ).toBe('Poignard');
  });

  it('titre et détail du classement', () => {
    const entry = {
      playerId: 'p3' as PlayerId,
      rank: 2,
      territoryShare: 0.244,
      hqs: 1,
      villages: 2,
      vaour: 1,
      eliminatedTurn: -1,
    };
    const outcome = { winner: 2, reason: 'ranking' as const, turn: 36, ranking: [entry] };
    expect(outcomeTitle(outcome, 2, names)).toBe('Victoire !');
    expect(outcomeTitle(outcome, 0, names)).toBe('Victoire de Cy');
    expect(outcomeTitle({ ...outcome, winner: -1, reason: 'draw' }, 0, names)).toBe('Match nul');
    expect(rankingDetail(entry, 'Vaour')).toBe(`24,4${PCT}% · 1 QG · 2 villages · Vaour`);
    // Sur une autre carte, son lieu clé (Q89) ; sans nom, « lieu clé ».
    expect(rankingDetail(entry, 'Pont du Renard')).toBe(
      `24,4${PCT}% · 1 QG · 2 villages · Pont du Renard`,
    );
    expect(rankingDetail(entry)).toBe(`24,4${PCT}% · 1 QG · 2 villages · lieu clé`);
    expect(rankingDetail({ ...entry, villages: 0, vaour: 0, eliminatedTurn: 9 })).toBe(
      `24,4${PCT}% · 1 QG · 0 village · éliminé au tour 9`,
    );
  });
});

describe('alliés sur la carte', () => {
  const ally = {
    id: 7,
    owner: 2,
    men: { ...emptyComposition(), infantry: 40, scouts: 10 },
    cell: 3 * W + 5,
    posture: 'march' as const,
    routed: false,
    track: [3 * W + 5],
  };

  it('dessine les bataillons alliés dans leur couleur, non sélectionnables', () => {
    const v = view({ allies: [ally] });
    const blocks = battalionBlocks(v, [1, 2, 3, 4], 60, W, null, new Map());
    expect(blocks).toMatchObject([{ key: 'a7', id: 7, player: 3, own: false, ghost: false }]);
  });

  it('les alliés et leurs garnisons prêtent leurs yeux au brouillard', () => {
    const owners = new Array<number>(W * 10).fill(0);
    owners[45] = 3;
    owners[50] = 2;
    const v = view({
      allies: [ally],
      players: [player(0), player(1), player(2, { relation: 'alliance' }), player(3)],
      places: [
        { cell: 45, type: 'village', garrison: 40 },
        { cell: 50, type: 'village', garrison: 40 },
      ],
    });
    expect(ownViewers(v, owners, 60).map((viewer) => viewer.cell)).toEqual([3 * W + 5, 45]);
  });
});
