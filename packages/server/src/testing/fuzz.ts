/**
 * Banc de fuzzing (relecture de M10) : des parties complètes où des joueurs envoient au hasard des
 * messages plausibles, faux ou absurdes, passés par `parseClientMessage` comme sur le réseau, avec
 * des bots, des absences, des reprises et un redémarrage du serveur. Après chaque tour, les
 * invariants de l’état et de chaque vue sont vérifiés ; toute exception est une erreur. Chaque
 * graine est jouée deux fois, sans puis avec redémarrage à l’étape 12 : les fins doivent être
 * identiques (déterminisme de la reprise depuis le stockage).
 *
 *   pnpm --filter @rip/server fuzz [parties] [graine]   (FUZZ_DEBUG=1 : détail d’un écart)
 */
import {
  BATTALION_TYPES,
  EMOJIS,
  gameConfig,
  HEAVY_BUILDING_TYPES,
  LIGHT_STRUCTURE_TYPES,
  parseClientMessage,
  PHRASE_IDS,
  POSTURES,
  type GameState,
  type GameView,
} from '@rip/shared';
import { MemoryGameStore, type StoredTurn } from '../store.ts';
import { Harness, HQ_A, map, TURN_MS, validHq } from './harness.ts';

const games = Number(process.argv[2] ?? 20);
const baseSeed = Number(process.argv[3] ?? 1);

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Rand = () => number;
const pick = <T>(r: Rand, list: readonly T[]): T => list[Math.floor(r() * list.length)] as T;
const int = (r: Rand, lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));

const WEIRD: readonly unknown[] = [
  null,
  undefined,
  -1,
  0,
  1e12,
  -1e12,
  Number.NaN,
  Infinity,
  0.5,
  '',
  'x'.repeat(5000),
  [],
  {},
  { x: 1 },
  true,
  '__proto__',
  { x: 1e9, y: -5 },
  { x: 1.5, y: 2.5 },
];

const failures: string[] = [];
const stats = new Map<string, number>();
const fail = (where: string, message: string) => {
  failures.push(`${where} : ${message}`);
};

/** Cellule plausible : près d'une de ses cellules, d'un bataillon vu, ou au hasard. */
function cellNear(r: Rand, view: GameView | null) {
  const anchors: number[] = [];
  if (view) {
    for (const b of view.battalions) anchors.push(b.cell);
    for (const b of view.seen) {
      const last = b.track.at(-1);
      if (last !== undefined) anchors.push(last);
    }
    const own = view.own ? view.players[view.own.index]?.hqCell : undefined;
    if (own !== undefined && own >= 0) anchors.push(own);
  }
  if (anchors.length === 0 || r() < 0.15) {
    return { x: int(r, -2, map.width + 1), y: int(r, -2, map.height + 1) };
  }
  const base = pick(r, anchors);
  const d = r() < 0.5 ? 3 : 15;
  return {
    x: (base % map.width) + int(r, -d, d),
    y: Math.floor(base / map.width) + int(r, -d, d),
  };
}

function composition(r: Rand) {
  const men: Record<string, unknown> = {};
  for (const type of BATTALION_TYPES) {
    const locked = type === 'engineers' || type === 'artillery';
    men[type] = r() < (locked ? 0.1 : 0.6) ? int(r, 0, 60) : 0;
  }
  if (Object.values(men).every((v) => v === 0)) men.infantry = int(r, 10, 80);
  if (r() < 0.05) men[pick(r, BATTALION_TYPES)] = pick(r, WEIRD);
  return men;
}

/** Message au hasard, sous sa forme brute (comme reçu du réseau). */
function randomMessage(r: Rand, view: GameView | null): unknown {
  const battalions = view?.battalions.map((b) => b.id) ?? [];
  const battalion = () =>
    battalions.length > 0 && r() < 0.9 ? pick(r, battalions) : int(r, -1, 400);
  const others = view?.players.map((p) => p.id) ?? [];
  const player = () =>
    others.length > 0 && r() < 0.9 ? pick(r, others) : `p${String(int(r, 0, 99))}`;
  const withdraw = () =>
    r() < 0.5
      ? { kind: 'losses', remainingShare: pick(r, [0.25, 0.5, 0.75, 0, 1, 2, -1]) }
      : { kind: 'ratio', ratio: pick(r, [1, 1.5, 2, 3, 0, -1, 1e9]) };
  const messages: (() => unknown)[] = [
    () => ({
      type: 'expand',
      target: cellNear(r, view),
      share: pick(r, [0.1, 0.25, 0.5, 1, 0, 0.3, -1, 2]),
    }),
    () => ({ type: 'recruit', men: composition(r), at: r() < 0.3 ? cellNear(r, view) : undefined }),
    () => ({ type: 'build', building: pick(r, HEAVY_BUILDING_TYPES), at: cellNear(r, view) }),
    () => ({
      type: 'buildLight',
      battalion: battalion(),
      structure: pick(r, LIGHT_STRUCTURE_TYPES),
      at: cellNear(r, view),
    }),
    () => ({
      type: 'demolish',
      at: cellNear(r, view),
      battalion: r() < 0.5 ? battalion() : undefined,
    }),
    () => ({
      type: 'cancel',
      at: cellNear(r, view),
      battalion: r() < 0.5 ? battalion() : undefined,
    }),
    () => ({
      type: 'move',
      battalion: battalion(),
      destination: cellNear(r, view),
      waypoints: Array.from({ length: int(r, 0, r() < 0.05 ? 40 : 3) }, () => cellNear(r, view)),
      arrivalPosture: r() < 0.5 ? pick(r, POSTURES) : undefined,
      withdraw: r() < 0.3 ? withdraw() : undefined,
      retreatTo: r() < 0.3 ? cellNear(r, view) : r() < 0.5 ? null : undefined,
    }),
    () => ({
      type: 'setWithdraw',
      battalion: battalion(),
      withdraw: withdraw(),
      retreatTo: r() < 0.5 ? cellNear(r, view) : null,
    }),
    () => ({
      type: 'split',
      battalion: battalion(),
      share: pick(r, [0.25, 0.5, 0.75, 0, 1, 0.33, -0.5, 2]),
      types: r() < 0.5 ? [] : [pick(r, BATTALION_TYPES)],
    }),
    () => ({ type: 'merge', battalion: battalion(), into: battalion() }),
    () => ({ type: 'setPosture', battalion: battalion(), posture: pick(r, POSTURES) }),
    () => ({
      type: 'proposePact',
      to: player(),
      pact: pick(r, ['nonAggression', 'alliance', 'war']),
    }),
    () => ({ type: 'answerPact', from: player(), accept: r() < 0.6 }),
    () => ({
      type: 'breakPact',
      with: player(),
      mode: pick(r, ['downgrade', 'notice', 'betray', 'abandon', 'x']),
    }),
    () => ({
      type: 'trade',
      to: player(),
      money: pick(r, [0, 10, 100, 1e6, -5, 0.5]),
      troops: pick(r, [0, 10, 100, 1e6, -5, 0.5]),
    }),
    () => ({ type: 'say', phrase: pick(r, PHRASE_IDS), to: r() < 0.5 ? player() : null }),
    () => ({ type: 'emoji', emoji: pick(r, EMOJIS), to: r() < 0.5 ? player() : null }),
    () => ({
      type: 'ping',
      cell: cellNear(r, view),
      phrase: r() < 0.5 ? pick(r, PHRASE_IDS) : null,
    }),
    () => ({ type: 'setReady', ready: r() < 0.5 }),
    () => ({ type: 'placeHq', cell: cellNear(r, view) }),
    () => ({ type: 'launch' }),
  ];
  // Les ordres qui font avancer la partie reviennent plus souvent.
  const weighted = [0, 0, 0, 1, 1, 1, 6, 6, 6, 6, ...messages.map((_, i) => i)];
  const message = (messages[pick(r, weighted)] ?? messages[0])?.() as Record<string, unknown>;
  // Une fois sur dix, un champ remplacé par une valeur absurde.
  if (r() < 0.1) {
    const keys = Object.keys(message).filter((k) => k !== 'type');
    if (keys.length > 0) message[pick(r, keys)] = pick(r, WEIRD);
  }
  if (r() < 0.02) return pick(r, WEIRD);
  return message;
}

function finite(value: unknown, path: string, where: string, depth = 0): void {
  if (depth > 8) return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) fail(where, `${path} = ${String(value)}`);
  } else if (Array.isArray(value)) {
    value.forEach((v, i) => {
      finite(v, `${path}[${String(i)}]`, where, depth + 1);
    });
  } else if (value !== null && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) finite(v, `${path}.${k}`, where, depth + 1);
  }
}

function checkState(state: GameState, where: string, previousTurn: number) {
  finite(state, 'state', where);
  const n = state.players.length;
  if (state.turn < previousTurn)
    fail(where, `tour en arrière ${String(previousTurn)} → ${String(state.turn)}`);
  if (state.turn > gameConfig.clock.turnsPerGame)
    fail(where, `tour ${String(state.turn)} au-delà de la fin`);
  state.players.forEach((p, i) => {
    if (p.reserve < 0) fail(where, `J${String(i + 1)} réserve négative ${String(p.reserve)}`);
    if (p.money < 0) fail(where, `J${String(i + 1)} argent négatif ${String(p.money)}`);
    for (const push of p.pushes) {
      finite(push, `J${String(i + 1)}.push`, where);
    }
  });
  for (let c = 0; c < state.owner.length; c++) {
    const o = state.owner[c] ?? -1;
    if (!Number.isInteger(o) || o < 0 || o > n) {
      fail(where, `cellule ${String(c)} propriétaire ${String(o)}`);
      break;
    }
  }
  const ids = new Set<number>();
  for (const b of state.battalions) {
    if (ids.has(b.id)) fail(where, `bataillon ${String(b.id)} en double`);
    ids.add(b.id);
    if (b.owner < 0 || b.owner >= n)
      fail(where, `bataillon ${String(b.id)} propriétaire ${String(b.owner)}`);
    const men = Object.values(b.men).reduce((s, v) => s + v, 0);
    if (men <= 0) fail(where, `bataillon ${String(b.id)} vide (${JSON.stringify(b.men)})`);
    for (const v of Object.values(b.men))
      if (v < 0) fail(where, `bataillon ${String(b.id)} effectif négatif`);
    if (b.cell < 0 || b.cell >= map.size)
      fail(where, `bataillon ${String(b.id)} hors carte (${String(b.cell)})`);
    for (const c of b.path)
      if (c < 0 || c >= map.size) fail(where, `bataillon ${String(b.id)} itinéraire hors carte`);
    if (b.progress < 0 || b.progress > 1)
      fail(where, `bataillon ${String(b.id)} progression ${String(b.progress)}`);
    if (b.path.length === 0 && b.progress !== 0)
      fail(where, `bataillon ${String(b.id)} progression sans itinéraire`);
  }
  if (state.nextBattalionId <= Math.max(-1, ...ids)) fail(where, 'nextBattalionId déjà utilisé');
}

function checkView(view: GameView, where: string) {
  finite(view, 'view', where);
  let total = 0;
  for (const p of view.players) {
    if (p.territoryShare < 0 || p.territoryShare > 1)
      fail(where, `part ${String(p.territoryShare)}`);
    total += p.territoryShare;
  }
  if (total > 1 + 1e-9) fail(where, `parts cumulées ${String(total)}`);
  if (view.own) {
    if (view.own.reserve < 0) fail(where, 'réserve vue négative');
    if (view.own.reserve > view.own.reserveCap + 1e-6 && view.own.reserveCap > 0) {
      // Le plafond peut baisser (territoire perdu) : signalé seulement s'il est très dépassé.
      if (view.own.reserve > view.own.reserveCap * 3)
        fail(where, `réserve ${String(view.own.reserve)} > plafond ${String(view.own.reserveCap)}`);
    }
  }
  const sum = view.ownerRuns.reduce((s, v, i) => (i % 2 === 1 ? s + v : s), 0);
  if (sum !== map.size)
    fail(where, `ownerRuns couvre ${String(sum)} cellules sur ${String(map.size)}`);
}

interface Internal {
  rooms: Map<string, { state: GameState | null }>;
}

function stateOf(h: Harness): GameState | null {
  const rooms = (h.rooms as unknown as Internal).rooms;
  const [room] = [...rooms.values()];
  return room?.state ?? null;
}

async function playGame(
  seed: number,
  restartAt: number | null,
): Promise<{ state: GameState | null; turns: StoredTurn[] }> {
  // Tirages de mise en place uniquement ; ensuite, un générateur par tour (voir plus bas).
  const r = mulberry(seed);
  const store = new MemoryGameStore();
  let h = new Harness(seed, { store, mode: r() < 0.25 ? 'async' : 'realtime' });
  const humans = int(r, 1, 4);
  const solo = r() < 0.5;
  const connections: string[] = [];
  let roomId = '';
  const where = (turn: number) =>
    `partie ${String(seed)} (${solo ? 'solo' : 'salon'}, ${h.mode}, ${String(humans)} humains) tour ${String(turn)}`;
  const guard = (label: string, task: () => void) => {
    try {
      task();
    } catch (error) {
      fail(
        where(stateOf(h)?.turn ?? -1),
        `${label} lève ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
      );
    }
  };
  const tokens = new Map<string, string>();
  /** Connexions coupées et pas reprises : elles restent absentes après un redémarrage. */
  const gone = new Set<string>();

  guard('création', () => {
    const a = h.connect();
    connections.push(a);
    if (solo) {
      const bots = Array.from({ length: int(r, 1, 7) }, () => ({
        personality: pick(r, ['pacifist', 'warmonger', 'opportunist', 'strategist']),
        difficulty: pick(r, ['easy', 'normal', 'hard']),
      }));
      h.send(
        a,
        parseClientMessage({
          type: 'createSolo',
          name: 'Ana',
          mode: h.mode,
          bots,
          map: 'vaour',
          turnSeconds: gameConfig.clock.realtime.turnSeconds,
          color: 0,
        }) ?? {
          type: 'leaveRoom',
        },
      );
    } else {
      h.send(a, {
        type: 'createRoom',
        name: 'Ana',
        mode: h.mode,
        color: 0,
        map: 'vaour',
        maxPlayers: 8,
        turnSeconds: gameConfig.clock.realtime.turnSeconds,
      });
      roomId = h.room(a).id;
      for (let i = 1; i < Math.max(2, humans); i++) {
        const c = h.connect();
        connections.push(c);
        h.send(c, { type: 'joinRoom', roomId, name: `J${String(i + 1)}` });
      }
      h.send(a, { type: 'launch' });
    }
    roomId = h.room(a).id;
    const hqs: number[] = [];
    connections.forEach((c, i) => {
      const hq = validHq({ x: 20 + ((i * 37) % 100), y: 20 + ((i * 53) % 100) }, hqs);
      hqs.push(hq.y * map.width + hq.x);
      h.send(c, { type: 'placeHq', cell: i === 0 ? HQ_A : hq });
      h.send(c, { type: 'setReady', ready: true });
    });
    for (const c of connections) {
      const session = h.last(c, 'session');
      if (session) tokens.set(c, session.token);
    }
  });

  let previousTurn = 0;
  let restarted = false;
  for (let step = 0; step < gameConfig.clock.turnsPerGame + 4; step++) {
    const state = stateOf(h);
    if (!state) {
      // Placement non fini : on laisse l'horloge le clore.
      guard('placement', () => {
        h.clock.advance(
          h.mode === 'async'
            ? gameConfig.clock.async.placementMinutes * 60_000 + 10
            : gameConfig.server.placementSeconds * 1000 + 10,
        );
      });
      continue;
    }
    if (state.outcome) break;
    for (const [slot, c] of [...connections].entries()) {
      if (gone.has(c)) continue;
      // Un générateur par joueur et par tour : un tirage de plus ici ne décale pas la suite.
      const rm = mulberry((seed * 7919 + step * 104_729 + slot * 1_299_709) >>> 0);
      const view = h.last(c, 'game')?.view ?? null;
      const count = int(rm, 0, 8);
      for (let k = 0; k < count; k++) {
        const raw = randomMessage(rm, view);
        const parsed: { message: ReturnType<typeof parseClientMessage> } = { message: null };
        guard('parseClientMessage', () => {
          parsed.message = parseClientMessage(raw);
        });
        const message = parsed.message;
        if (message) {
          guard(`handle ${JSON.stringify(message).slice(0, 200)}`, () => {
            h.send(c, message);
          });
        }
      }
    }
    // Absences et reprises : un humain se déconnecte parfois, puis revient avec son jeton.
    const rs = mulberry((seed * 15_485_863 + step * 32_452_843) >>> 0);
    if (connections.length > 1 && rs() < 0.1) {
      const i = int(rs, 1, connections.length - 1);
      const c = connections[i] ?? '';
      const token = tokens.get(c);
      guard('déconnexion', () => {
        h.rooms.disconnect(c);
      });
      gone.add(c);
      const comesBack = rs() < 0.7;
      if (token && comesBack) {
        guard('reprise', () => {
          const back = h.connect();
          h.send(back, { type: 'resume', roomId, token });
          tokens.set(back, token);
          connections[i] = back;
          gone.delete(c);
        });
      }
    }
    // Un redémarrage du serveur en milieu de partie : tout reprend depuis le stockage.
    if (!restarted && step === restartAt) {
      restarted = true;
      stats.set('redémarrages', (stats.get('redémarrages') ?? 0) + 1);
      guard('redémarrage', () => {
        h.rooms.dispose();
      });
      await h.rooms.flush();
      const stored = await store.loadRooms();
      const clock = h.clock;
      h = new Harness(seed, { store, mode: h.mode, clock });
      guard('restore', () => {
        h.rooms.restore(stored);
      });
      const fresh: string[] = [];
      for (const c of connections) {
        const token = tokens.get(c);
        if (!token || gone.has(c)) {
          // Le nouveau serveur renumérote ses connexions : un nom qui ne peut pas revenir.
          fresh.push(`parti-${c}`);
          gone.add(`parti-${c}`);
          if (token) tokens.set(`parti-${c}`, token);
          continue;
        }
        guard('reprise après redémarrage', () => {
          const back = h.connect();
          h.send(back, { type: 'resume', roomId, token });
          tokens.set(back, token);
          fresh.push(back);
        });
      }
      connections.splice(0, connections.length, ...fresh);
      // Les anciens noms de connexion peuvent revenir sur le nouveau serveur : seuls les « parti- » restent.
      for (const name of [...gone]) if (!name.startsWith('parti-')) gone.delete(name);
    }
    guard('tour', () => {
      if (h.mode === 'realtime') {
        h.clock.advance(TURN_MS);
        return;
      }
      // Asynchrone : d'heure en heure jusqu'à la prochaine résolution (la nuit est gelée).
      const before = stateOf(h)?.turn ?? 0;
      for (let hour = 0; hour < 30 && (stateOf(h)?.turn ?? 0) === before; hour++) {
        h.clock.advance(3_600_000);
      }
    });
    const after = stateOf(h);
    if (after) {
      checkState(after, where(after.turn), previousTurn);
      previousTurn = after.turn;
    }
    for (const c of connections) {
      const view = h.last(c, 'game')?.view;
      if (view) checkView(view, `${where(after?.turn ?? -1)} vue de ${c}`);
    }
  }
  for (const messages of h.inbox.values()) {
    for (const m of messages) {
      if (m.type === 'error')
        stats.set(`erreur ${m.code}`, (stats.get(`erreur ${m.code}`) ?? 0) + 1);
      if (m.type === 'order') {
        const key = m.result === 'accepted' ? 'accepté' : `refus ${m.code}`;
        stats.set(key, (stats.get(key) ?? 0) + 1);
      }
    }
  }
  const final = stateOf(h);
  if (final) {
    stats.set('bataillons en fin', (stats.get('bataillons en fin') ?? 0) + final.battalions.length);
    stats.set('bâtiments en fin', (stats.get('bâtiments en fin') ?? 0) + final.buildings.length);
    stats.set('pactes en fin', (stats.get('pactes en fin') ?? 0) + final.diplomacy.pacts.length);
  }
  if (final && !final.outcome && h.mode === 'realtime') {
    fail(where(final.turn), 'partie en temps réel non finie après 40 tours');
  }
  guard('fin', () => {
    h.rooms.dispose();
  });
  await h.rooms.flush();
  const [stored] = await store.loadRooms();
  return { state: final, turns: stored ? await store.loadTurns(stored.id) : [] };
}

/** État comparable d'une partie à l'autre : identifiants de joueurs remplacés par leur rang. */
function normalized(state: GameState | null): string {
  if (!state) return 'null';
  let text = JSON.stringify(state);
  state.players.forEach((p, i) => {
    text = text.split(JSON.stringify(p.id)).join(`"J${String(i + 1)}"`);
  });
  return text;
}

const started = performance.now();
for (let g = 0; g < games; g++) {
  const seed = baseSeed + g;
  const plainRun = await playGame(seed, null);
  const restartedRun = await playGame(seed, 12);
  const plain = plainRun.state;
  const restarted = restartedRun.state;
  if (normalized(plain) !== normalized(restarted)) {
    // Premier tour qui diffère, et ses ordres de part et d'autre.
    const ids = (t: StoredTurn) => t.state.players.map((p) => p.id);
    const norm = (text: string, t: StoredTurn) =>
      ids(t).reduce(
        (acc, id, i) => acc.split(JSON.stringify(id)).join(`"J${String(i + 1)}"`),
        text,
      );
    const first = plainRun.turns.findIndex((t, i) => {
      const other = restartedRun.turns[i];
      return (
        !other || norm(JSON.stringify(t.state), t) !== norm(JSON.stringify(other.state), other)
      );
    });
    const a1 = plainRun.turns[first];
    const b1 = restartedRun.turns[first];
    // FUZZ_DEBUG=1 : premier tour enregistré qui diffère et ses ordres, pour trouver la cause.
    if (process.env['FUZZ_DEBUG']) {
      console.log(
        `  tours enregistrés : ${String(plainRun.turns.length)} / ${String(restartedRun.turns.length)}, premier écart à l'indice ${String(first)}`,
      );
    }
    if (a1 && b1 && process.env['FUZZ_DEBUG']) {
      console.log(`  premier tour différent : ${String(a1.turn)}`);
      console.log(`  ordres témoin   : ${norm(JSON.stringify(a1.orders), a1).slice(0, 3000)}`);
      console.log(`  ordres redémarré: ${norm(JSON.stringify(b1.orders), b1).slice(0, 3000)}`);
    }
    const a = normalized(plain);
    const b = normalized(restarted);
    let at = 0;
    while (at < a.length && a[at] === b[at]) at++;
    fail(
      `partie ${String(seed)}`,
      `le redémarrage change la fin de partie (tour ${String(plain?.turn)} contre ${String(restarted?.turn)}) ; écart : …${a.slice(Math.max(0, at - 120), at + 80)}… / …${b.slice(Math.max(0, at - 120), at + 80)}…`,
    );
  }
  const errors = new Set(failures).size;
  console.log(
    `partie ${String(seed)} : ${String(plain?.turn ?? 0)} tours, ${String(errors)} anomalies cumulées`,
  );
  if (failures.length > 200) break;
}
const unique = [
  ...new Set(failures.map((f) => f.replace(/partie \d+ \([^)]*\) tour \d+( vue de c\d+)?/, '…'))),
];
console.log(
  `\n${String(games)} parties en ${((performance.now() - started) / 1000).toFixed(0)} s, ${String(failures.length)} anomalies, ${String(unique.length)} distinctes`,
);
for (const f of unique.slice(0, 40)) console.log(`- ${f.slice(0, 1500)}`);
console.log('\nStatistiques :');
for (const [k, v] of [...stats].sort((a, b) => b[1] - a[1]).slice(0, 25))
  console.log(`  ${k} : ${String(v)}`);
process.exit(failures.length > 0 ? 1 : 0);
