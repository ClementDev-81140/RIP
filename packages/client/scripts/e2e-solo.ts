/**
 * Test de bout en bout du jalon M9 : parties solo contre des bots et mode asynchrone, dans un vrai
 * navigateur, avec le vrai serveur.
 *
 *   pnpm --filter @rip/client e2e:solo              → test complet (environ 4 minutes)
 *   pnpm --filter @rip/client e2e:solo --captures   → écrit aussi docs/refs/m9/*.png
 *
 * 1. Solo en temps réel (tours de 3 s) : écran solo (4 bots, personnalités et difficultés), bots
 *    signalés au placement et en partie, poussée du joueur, partie jouée jusqu'au classement par
 *    les bots, qui gagnent du terrain.
 * 2. Solo asynchrone, horloge accélérée (une heure de jeu en 20 s, partie commencée vers 10 h,
 *    heure de Paris) : minuteur « Prochain tour à 11 h 00 », ordre durable affiché, onglet fermé
 *    pendant la résolution, partie reprise depuis « Mes parties » avec l'ordre exécuté, rejeu du
 *    tour. Demande Chromium (`npx playwright install chromium`) : hors CI.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Browser, type Page } from 'playwright';
import { createServer, type ViteDevServer } from 'vite';

const clientDir = fileURLToPath(new URL('..', import.meta.url));
const serverEntry = fileURLToPath(new URL('../../server/src/index.ts', import.meta.url));
const captureDir = fileURLToPath(new URL('../../../docs/refs/m9/', import.meta.url));
const captures = process.argv.includes('--captures');
/** Temps réel : 30 s → 3 s par tour. */
const TIME_SCALE = 10;
/** Asynchrone : une heure de jeu en 20 s. */
const CLOCK_SCALE = 180;
const HOUR_MS = 3_600_000 / CLOCK_SCALE;
const VIEWPORT = { width: 1280, height: 900 };
const TIMEOUT = 60_000;
const started = performance.now();
const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(`Échec : ${message}`);
  console.log(`  ✓ ${message} (${elapsed()})`);
}

async function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createNetServer().listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

interface Stack {
  readonly base: string;
  readonly server: ChildProcess;
  readonly vite: ViteDevServer;
}

/** Un serveur de jeu et son client Vite (qui relaie `/socket.io` vers lui). */
async function startStack(env: Record<string, string>): Promise<Stack> {
  const serverPort = await freePort();
  const vitePort = await freePort();
  const server = spawn(process.execPath, ['--conditions=source', serverEntry], {
    env: {
      ...process.env,
      PORT: String(serverPort),
      HOST: '127.0.0.1',
      RIP_ALLOWED_ORIGINS: `http://127.0.0.1:${String(vitePort)}`,
      DATABASE_URL: '',
      ...env,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise<void>((resolve, reject) => {
    server.stdout.on('data', (chunk: Buffer) => {
      if (chunk.toString().includes('Server listening')) resolve();
    });
    server.on('exit', (code) => {
      reject(new Error(`Le serveur de jeu s'est arrêté (code ${String(code)}).`));
    });
  });
  process.env.RIP_SERVER_URL = `http://127.0.0.1:${String(serverPort)}`;
  const vite = await createServer({
    root: clientDir,
    logLevel: 'warn',
    server: { port: vitePort, strictPort: true, host: '127.0.0.1' },
  });
  await vite.listen();
  const base = vite.resolvedUrls?.local[0];
  if (base === undefined) throw new Error('Adresse du serveur Vite introuvable.');
  return { base, server, vite };
}

async function stopStack(stack: Stack | null) {
  if (!stack) return;
  await stack.vite.close();
  stack.server.kill();
}

async function newPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
  page.on('pageerror', (error) => {
    console.error(`Erreur de la page : ${error.message}`);
  });
  return page;
}

/** Trames Socket.io reçues par une page. */
function recordFrames(page: Page): string[] {
  const frames: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      frames.push(typeof payload === 'string' ? payload : payload.toString());
    });
  });
  return frames;
}

async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForSelector('[data-testid="map"][data-ready="true"]', { timeout: TIMEOUT });
}

const phase = (page: Page, value: string, timeout = TIMEOUT) =>
  page.waitForSelector(`main[data-phase="${value}"]`, { timeout });

async function capture(page: Page, name: string) {
  if (!captures) return;
  mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${captureDir}${name}.png` });
  console.log(`  capture : docs/refs/m9/${name}.png`);
}

const turnOf = async (page: Page) => {
  const text = await page.getByLabel('Tour', { exact: true }).textContent();
  return Number(/Tour\s+(\d+)/i.exec(text ?? '')?.[1] ?? NaN);
};

async function untilTurn(page: Page, turn: number, timeout = TIMEOUT) {
  await page.waitForFunction(
    (wanted) => {
      const text = document.querySelector('[aria-label="Tour"]')?.textContent ?? '';
      return Number(/Tour\s+(\d+)/i.exec(text)?.[1] ?? 0) >= wanted;
    },
    turn,
    { timeout },
  );
}

/** Pose le QG par clic autour d'un point de l'écran (vue d'ensemble du placement). */
async function placeHq(page: Page, around: { x: number; y: number }): Promise<string> {
  for (const [dx, dy] of [
    [0, 0],
    [40, 0],
    [0, 40],
    [-40, 0],
    [0, -40],
    [60, 60],
  ] as const) {
    await page.mouse.click(around.x + dx, around.y + dy);
    await page.waitForTimeout(400);
    const text = (await page.getByTestId('placement-status').textContent()) ?? '';
    if (text.startsWith('QG posé')) return text;
  }
  throw new Error('Aucun emplacement de QG accepté.');
}

const acceptedSince = (frames: readonly string[], since: number) =>
  frames.slice(since).some((f) => f.includes('"type":"order"') && f.includes('"accepted"'));

/** Poussée par clic à une douzaine de cellules du centre de l'écran (la vue est sur son QG). */
async function expand(page: Page, frames: readonly string[]): Promise<boolean> {
  const cellPx = Math.min(VIEWPORT.width, VIEWPORT.height) / 56;
  await page.getByTestId('share-50').click();
  for (const [dx, dy] of [
    [12, 0],
    [0, 12],
    [-12, 0],
    [0, -12],
    [9, 9],
  ] as const) {
    const before = frames.length;
    await page.mouse.click(VIEWPORT.width / 2 + dx * cellPx, VIEWPORT.height / 2 + dy * cellPx);
    await page.waitForTimeout(500);
    if (acceptedSince(frames, before)) return true;
  }
  return false;
}

/** Parts de territoire lues dans le tableau des joueurs, par nom. */
async function shares(page: Page): Promise<Map<string, number>> {
  const rows = await page
    .getByTestId('scoreboard')
    .locator('li')
    .evaluateAll((items) =>
      items.map((li) => [
        (li.querySelector('span.flex-1')?.textContent ?? '').replace(' (toi)', ''),
        Number(li.getAttribute('data-share')),
      ]),
    );
  return new Map(rows as [string, number][]);
}

/** Instant de la prochaine journée à `hour` h, heure de Paris (pour l'horloge accélérée). */
function nextParisMorning(hour: number): number {
  const now = Date.now();
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: gameConfig.clock.async.timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    })
      .formatToParts(now)
      .map((p) => [p.type, Number(p.value)]),
  ) as Record<string, number>;
  const wall = Date.UTC(
    parts.year ?? 0,
    (parts.month ?? 1) - 1,
    parts.day ?? 1,
    parts.hour ?? 0,
    parts.minute ?? 0,
  );
  const offset = Math.round((wall - now) / 60_000) * 60_000;
  return Date.UTC(parts.year ?? 0, (parts.month ?? 1) - 1, (parts.day ?? 1) + 1, hour) - offset;
}

async function soloRealtime(browser: Browser) {
  console.log('Solo en temps réel');
  const stack = await startStack({
    RIP_TIME_SCALE: String(TIME_SCALE),
    RIP_PLACEMENT_TIME_SCALE: '1',
  });
  try {
    const page = await newPage(browser);
    const frames = recordFrames(page);
    await open(page, stack.base);
    await page.getByTestId('name').fill('Ana');
    await page.getByTestId('solo-open').click();
    await page.getByTestId('solo-bots').waitFor();
    await page.getByTestId('solo-add').click();
    await page.getByTestId('solo-difficulty-3').selectOption('hard');
    await page.getByTestId('solo-personality-0').selectOption('pacifist');
    const bots = await page.locator('[data-testid="solo-bots"] > li').count();
    check(bots === 4, 'écran solo : 3 bots proposés, un 4ᵉ ajouté, personnalités et difficultés');
    await capture(page, 'solo-ecran');

    await page.getByTestId('solo-start').click();
    await phase(page, 'placement');
    const ready = (await page.getByLabel('Joueurs prêts').textContent()) ?? '';
    check(
      (ready.match(/\(bot\)/g) ?? []).length === 4,
      'placement immédiat ; les 4 bots sont signalés et déjà prêts',
    );
    await placeHq(page, { x: VIEWPORT.width * 0.45, y: VIEWPORT.height * 0.45 });
    await capture(page, 'solo-placement');
    await page.getByTestId('ready').click();
    await phase(page, 'playing');
    await page
      .waitForFunction(
        () => document.querySelectorAll('[data-testid="scoreboard-bot"]').length === 4,
        undefined,
        { timeout: 10_000 },
      )
      .catch(() => undefined);
    check(
      (await page.getByTestId('scoreboard-bot').count()) === 4,
      'en partie, les 4 bots portent l’étiquette « Bot »',
    );

    check(await expand(page, frames), 'Ana lance une poussée');
    await untilTurn(page, 2);
    const early = await shares(page);
    await page.getByTestId('replay').click();
    await page.waitForTimeout(1500);
    await capture(page, 'solo-partie');

    const gameLength =
      (gameConfig.clock.turnsPerGame * gameConfig.clock.realtime.turnSeconds * 1000) / TIME_SCALE;
    await phase(page, 'ended', TIMEOUT + gameLength);
    const ranking = (await page.getByTestId('ranking').textContent()) ?? '';
    const names = [...early.keys()].filter((n) => n !== 'Ana');
    check(
      ranking.includes('Ana') && names.every((n) => ranking.includes(n)),
      `36 tours joués contre les bots (${names.join(', ')}) : classement affiché`,
    );
    const frame = [...frames].reverse().find((f) => f.includes('"type":"game"')) ?? '';
    const view = (JSON.parse(frame.slice(frame.indexOf('['))) as [string, { view: unknown }])[1]
      .view as { players: { territoryShare: number }[]; log: { kind: string }[] };
    const grown = view.players.slice(1).filter((p, i) => {
      const start = early.get(names[i] ?? '') ?? 1;
      return p.territoryShare > start;
    }).length;
    check(grown === 4, 'chaque bot a gagné du terrain pendant la partie');
    await capture(page, 'solo-fin');
    await page.context().close();
  } finally {
    await stopStack(stack);
  }
}

async function soloAsync(browser: Browser) {
  console.log('Solo asynchrone (horloge accélérée)');
  // Le jeu commence vers 10 h, heure de Paris : origine réelle choisie pour y tomber.
  const target = nextParisMorning(10);
  const now = Date.now();
  const origin = Math.round(now - (target - now) / (CLOCK_SCALE - 1));
  const stack = await startStack({
    RIP_CLOCK_SCALE: String(CLOCK_SCALE),
    RIP_CLOCK_ORIGIN: String(origin),
  });
  try {
    const context = await browser.newContext({ viewport: VIEWPORT });
    let page = await context.newPage();
    let frames = recordFrames(page);
    await open(page, stack.base);
    await page.getByTestId('name').fill('Ana');
    await page.getByTestId('solo-open').click();
    await page.getByTestId('solo-mode-async').click();
    await page.getByLabel('Retirer le bot 3').click();
    await page.getByTestId('solo-start').click();
    await phase(page, 'placement');
    const placementClock = (await page.getByTestId('countdown').textContent()) ?? '';
    check(/\d+ (s|min)$/.test(placementClock), `placement asynchrone : ${placementClock}`);
    await placeHq(page, { x: VIEWPORT.width * 0.45, y: VIEWPORT.height * 0.45 });
    await page.getByTestId('ready').click();
    await phase(page, 'playing');
    const clock = (await page.getByTestId('countdown').textContent()) ?? '';
    check(
      /^Prochain tour à 1[012] h 00 · dans \d+ (s|min)$/.test(clock),
      `minuteur à l’heure de Paris : « ${clock} »`,
    );

    // Le premier tour est court (le placement finit en cours d'heure) : partir d'un tour plein.
    const first = await turnOf(page);
    for (let i = 0; i < 60 && (await turnOf(page)) === first; i++) await page.waitForTimeout(500);
    const turn = await turnOf(page);
    check(await expand(page, frames), 'Ana lance une poussée');
    const panel = page.getByTestId('pending-orders');
    await panel.waitFor({ timeout: 5000 });
    const panelText = (await panel.textContent()) ?? '';
    check(
      panelText.includes('Ils partent à') && panelText.includes('Poussée'),
      'l’ordre durable attend le tour, avec son heure',
    );
    await capture(page, 'async-ordres');
    const before = (await shares(page)).get('Ana') ?? 0;

    // Onglet fermé pendant la résolution : l'ordre part quand même.
    await page.close();
    await new Promise((resolve) => setTimeout(resolve, HOUR_MS + 3000));
    page = await context.newPage();
    frames = recordFrames(page);
    await open(page, stack.base);
    await page.getByTestId('my-games').waitFor();
    check(
      (await page.locator('[data-testid="my-games"] li').count()) === 1,
      'l’accueil propose de reprendre la partie (« Mes parties »)',
    );
    await capture(page, 'async-mes-parties');
    await page.getByTestId('resume-game').click();
    await phase(page, 'playing');
    await untilTurn(page, turn + 1, 10_000);
    const after = (await shares(page)).get('Ana') ?? 0;
    check(
      after > before,
      `partie reprise au tour ${String(await turnOf(page))} : la poussée est partie sans Ana`,
    );
    await page.getByTestId('replay').click();
    await page.waitForTimeout(2000);
    check(await page.getByTestId('turn-panel').isVisible(), 'le tour se rejoue à la demande');
    await capture(page, 'async-rejeu');
    await context.close();
  } finally {
    await stopStack(stack);
  }
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});
let failed = false;
try {
  if (!process.argv.includes('--async')) await soloRealtime(browser);
  await soloAsync(browser);
} catch (error) {
  failed = true;
  console.error(`Après ${elapsed()} :`, error);
} finally {
  await browser.close();
}
if (failed) process.exit(1);
console.log('Test de bout en bout réussi.');
process.exit(0);
