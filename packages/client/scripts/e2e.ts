/**
 * Test de bout en bout des jalons M4 et M5 : un serveur de jeu, le client Vite et deux
 * navigateurs (contextes Playwright séparés) jouent une partie complète en temps accéléré.
 *
 *   pnpm --filter @rip/client e2e              → test complet (environ 2 minutes)
 *   pnpm --filter @rip/client e2e --captures   → écrit aussi docs/refs/salons/*.png et
 *                                                docs/refs/bataillons/*.png
 *
 * Étapes vérifiées : création du salon, arrivée par le lien, lancement, placement secret des
 * deux QG, expansion du joueur A vue par B au tour suivant, aucune trace du QG de A dans les
 * messages reçus par B avant le lancement, recrutement des deux côtés (boutons +/− maintenus,
 * curseur), sélection et déplacement d'un bataillon avec point de passage, aucun bataillon de A
 * dans les messages de B tant qu'il est loin, rechargement de B (reprise de la partie), 36 tours
 * jusqu'au classement. Demande Chromium (`npx playwright install chromium`) : hors CI.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';

const clientDir = fileURLToPath(new URL('..', import.meta.url));
const serverEntry = fileURLToPath(new URL('../../server/src/index.ts', import.meta.url));
const captureDir = fileURLToPath(new URL('../../../docs/refs/salons/', import.meta.url));
const battalionCaptureDir = fileURLToPath(
  new URL('../../../docs/refs/bataillons/', import.meta.url),
);
const captures = process.argv.includes('--captures');
/** Facteur d'accélération des tours : 30 s → 3 s. Le placement garde ses 60 s (il finit dès que
 * les deux joueurs ont validé). */
const TIME_SCALE = Number(process.env.E2E_TIME_SCALE ?? 10);
const VIEWPORT = { width: 1280, height: 900 };
const TIMEOUT = 120_000;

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

const serverPort = await freePort();
const vitePort = await freePort();
const server = spawn(process.execPath, ['--conditions=source', serverEntry], {
  env: {
    ...process.env,
    PORT: String(serverPort),
    HOST: '127.0.0.1',
    RIP_TIME_SCALE: String(TIME_SCALE),
    RIP_PLACEMENT_TIME_SCALE: '1',
    RIP_ALLOWED_ORIGINS: `http://127.0.0.1:${String(vitePort)}`,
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

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
});

/** Messages Socket.io reçus par une page (trames WebSocket brutes). */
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

const phase = (page: Page, value: string) =>
  page.waitForSelector(`main[data-phase="${value}"]`, { timeout: TIMEOUT });

async function capture(page: Page, name: string, dir = captureDir) {
  if (!captures) return;
  mkdirSync(dir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${dir}${name}.png` });
  console.log(`  capture : ${dir.slice(dir.indexOf('docs/'))}${name}.png`);
}

/** Attend le début du tour suivant (bandeau du HUD). */
async function nextTurn(page: Page) {
  const turn = await turnOf(page);
  await page.waitForFunction(
    (current) => {
      const text = document.querySelector('[aria-label="Tour"]')?.textContent ?? '';
      return Number(/Tour\s+(\d+)/i.exec(text)?.[1] ?? 0) > current;
    },
    turn,
    { timeout: TIMEOUT },
  );
  await page.waitForTimeout(200);
}

/** Dernier message `game` reçu, décodé (trame Socket.io `42["s",{...}]`). */
function lastGame(frames: readonly string[]): {
  view: Record<string, unknown>;
  pending: unknown[];
} {
  for (let i = frames.length - 1; i >= 0; i--) {
    const frame = frames[i] ?? '';
    if (!frame.includes('"type":"game"')) continue;
    const payload = JSON.parse(frame.slice(frame.indexOf('['))) as [string, unknown];
    return payload[1] as { view: Record<string, unknown>; pending: unknown[] };
  }
  throw new Error('Aucun message de partie reçu.');
}

/** Recrute par le panneau : infanterie en rafale (appui maintenu), cavalerie au curseur. */
async function recruit(page: Page, cavalry: number, captureName?: string): Promise<number> {
  await page.getByTestId('unit-infantry').click();
  await page.getByTestId('recruit-panel').waitFor();
  const plus = page.getByTestId('recruit-plus-infantry');
  const box = await plus.boundingBox();
  if (!box) throw new Error('Bouton + introuvable.');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(1200);
  await page.mouse.up();
  const infantry = Number(await page.getByTestId('recruit-count-infantry').textContent());
  await page.getByTestId('recruit-slider-cavalry').fill(String(cavalry));
  if (captureName !== undefined) await capture(page, captureName, battalionCaptureDir);
  await page.getByTestId('recruit-send').click();
  return infantry;
}

/** Pose le QG par clic, en essayant plusieurs points de l'écran autour de `around`. */
async function placeHq(page: Page, around: { x: number; y: number }): Promise<string> {
  const offsets = [
    [0, 0],
    [40, 0],
    [0, 40],
    [-40, 0],
    [0, -40],
    [60, 60],
  ] as const;
  for (const [dx, dy] of offsets) {
    await page.mouse.click(around.x + dx, around.y + dy);
    const status = page.getByTestId('placement-status');
    await page.waitForFunction(
      () => document.querySelector('[data-testid="placement-status"]')?.textContent !== '',
    );
    await page.waitForTimeout(300);
    const text = (await status.textContent()) ?? '';
    if (text.startsWith('QG posé')) return text;
  }
  throw new Error('Aucun emplacement de QG accepté.');
}

/** Part du territoire d'un joueur lue dans le tableau des joueurs (en %). */
async function shareOf(page: Page, name: string): Promise<number> {
  const value = await page
    .getByTestId('scoreboard')
    .locator('li', { hasText: name })
    .first()
    .getAttribute('data-share');
  return 100 * Number(value ?? NaN);
}

const turnOf = async (page: Page) => {
  const text = await page.getByLabel('Tour').textContent();
  return Number(/Tour\s+(\d+)/i.exec(text ?? '')?.[1] ?? NaN);
};

let failed = false;
const a = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
const b = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
const started = performance.now();
const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;
try {
  for (const page of [a, b]) {
    page.on('pageerror', (error) => {
      console.error(`Erreur de la page : ${error.message}`);
    });
  }
  const framesB = recordFrames(b);

  console.log('Salon');
  await open(a, base);
  await a.getByTestId('name').fill('Ana');
  await a.getByTestId('create').click();
  await phase(a, 'lobby');
  const link = await a.getByTestId('room-link').inputValue();
  check(/\?salle=[A-Za-z0-9_-]{22}$/.test(link), 'le salon a un lien long et aléatoire');

  await open(b, link);
  await b.getByTestId('name').fill('Bruno');
  await b.getByTestId('join').click();
  await phase(b, 'lobby');
  await a.waitForFunction(
    () => document.querySelectorAll('[data-testid="players"] li').length === 2,
  );
  check(true, 'B rejoint par le lien ; A voit deux joueurs');
  await capture(a, 'm4-salle');

  console.log('Placement');
  await a.getByTestId('launch').click();
  await phase(a, 'placement');
  await phase(b, 'placement');
  const placedA = await placeHq(a, { x: VIEWPORT.width * 0.3, y: VIEWPORT.height * 0.3 });
  await a.getByTestId('ready').click();
  const placedB = await placeHq(b, { x: VIEWPORT.width * 0.7, y: VIEWPORT.height * 0.72 });
  check(true, `A : ${placedA} B : ${placedB}`);
  const framesBeforeLaunch = framesB.length;
  await capture(b, 'm4-placement');
  await b.getByTestId('ready').click();
  await phase(a, 'playing');
  await phase(b, 'playing');
  check(true, 'les deux QG validés : la partie commence');

  // Aucune trace du QG de A dans ce que B a reçu avant le lancement.
  const [, ax = '', ay = ''] = /QG posé en (\d+), (\d+)/.exec(placedA) ?? [];
  const hqIndexA = String(Number(ay) * 140 + Number(ax));
  const before = framesB.slice(0, framesBeforeLaunch).join('\n');
  check(
    !before.includes(`"x":${ax},"y":${ay}`) && !new RegExp(`\\b${hqIndexA}\\b`).test(before),
    'aucun message reçu par B avant le lancement ne contient le QG de A',
  );
  const firstGame = framesB.find((frame) => frame.includes('"type":"game"')) ?? '';
  check(firstGame.includes(`"hqCell":${hqIndexA}`), 'le QG de A est révélé à B au lancement');

  console.log('Partie');
  const startTurn = await turnOf(b);
  const shareBefore = await shareOf(b, 'Ana');
  // Clic hors du territoire de A, à quelques cellules de son QG (au centre de son écran).
  const cellPx = Math.min(VIEWPORT.width, VIEWPORT.height) / 56;
  await a.getByTestId('share-50').click();
  let accepted = false;
  for (const [dx, dy] of [
    [12, 0],
    [0, 12],
    [-12, 0],
    [0, -12],
    [9, 9],
  ] as const) {
    await a.mouse.click(VIEWPORT.width / 2 + dx * cellPx, VIEWPORT.height / 2 + dy * cellPx);
    await a.waitForTimeout(400);
    if (!(await a.getByTestId('notice').isVisible())) {
      accepted = true;
      break;
    }
  }
  check(accepted, 'A lance une poussée d’expansion (50 %)');
  await capture(a, 'm4-partie');
  await b.waitForFunction(
    (turn) => {
      const text = document.querySelector('[aria-label="Tour"]')?.textContent ?? '';
      return Number(/Tour\s+(\d+)/i.exec(text)?.[1] ?? 0) > turn;
    },
    startTurn,
    { timeout: TIMEOUT },
  );
  await b.waitForTimeout(300);
  const shareAfter = await shareOf(b, 'Ana');
  check(
    shareAfter > shareBefore,
    `B voit le territoire de A grandir au tour suivant (${shareBefore.toFixed(2)} % → ${shareAfter.toFixed(2)} %)`,
  );

  console.log('Bataillons');
  const framesA = recordFrames(a);
  // A recharge pour que ses trames soient enregistrées dès la reprise.
  await a.reload();
  await a.waitForSelector('[data-testid="map"][data-ready="true"]', { timeout: TIMEOUT });
  await phase(a, 'playing');
  const infantryA = await recruit(a, 4, 'm5-recrutement');
  check(
    infantryA >= 8,
    `A recrute en maintenant + (rafale : ${String(infantryA)} fantassins) et 4 cavaliers`,
  );
  const infantryB = await recruit(b, 0);
  check(infantryB >= 8, `B recrute aussi (${String(infantryB)} fantassins)`);
  await a.keyboard.press('Escape');
  await b.keyboard.press('Escape');
  await nextTurn(a);
  await a.locator('[data-testid="battalion-list"] button').first().waitFor({ timeout: TIMEOUT });
  await b.locator('[data-testid="battalion-list"] button').first().waitFor({ timeout: TIMEOUT });
  check(true, 'au tour suivant, chacun voit son bataillon dans sa liste');

  await a.locator('[data-testid="battalion-list"] button').first().click();
  await a.getByTestId('battalion-detail').waitFor();
  // Point de passage (Maj + clic) puis destination, à une quinzaine de cellules du QG.
  let moved = false;
  for (const [dx, dy] of [
    [0, 16],
    [16, 0],
    [-16, 0],
    [0, -16],
    [12, 12],
  ] as const) {
    await a.keyboard.down('Shift');
    await a.mouse.click(
      VIEWPORT.width / 2 + (dx / 2 + dy / 4) * cellPx,
      VIEWPORT.height / 2 + (dy / 2 + dx / 4) * cellPx,
    );
    await a.keyboard.up('Shift');
    await a.mouse.click(VIEWPORT.width / 2 + dx * cellPx, VIEWPORT.height / 2 + dy * cellPx);
    await a.waitForTimeout(500);
    const pending = lastGame(framesA).pending as { type: string; path?: number[] }[];
    if (pending.some((order) => order.type === 'move' && (order.path?.length ?? 0) > 0)) {
      moved = true;
      break;
    }
  }
  check(moved, 'A envoie son bataillon par un point de passage : itinéraire reçu du serveur');
  await capture(a, 'm5-ordre', battalionCaptureDir);
  await nextTurn(a);
  await a.waitForTimeout(TIME_SCALE > 1 ? 1500 : 15_000);
  const battalionsA = lastGame(framesA).view.battalions as { track: number[]; cell: number }[];
  const track = battalionsA[0]?.track ?? [];
  check(
    track.length === 61 && track[0] !== track[60],
    `le bataillon de A avance pendant le tour (${String(track[0])} → ${String(track[60])})`,
  );
  await capture(a, 'm5-deplacement', battalionCaptureDir);
  const seenByB = lastGame(framesB).view.seen as unknown[];
  check(seenByB.length === 0, 'B, loin de là, ne reçoit rien du bataillon de A (brouillard)');
  await capture(b, 'm5-brouillard-b', battalionCaptureDir);

  await b.reload();
  await b.waitForSelector('[data-testid="map"][data-ready="true"]', { timeout: TIMEOUT });
  await phase(b, 'playing');
  check((await turnOf(b)) >= startTurn + 1, 'B recharge la page et retrouve la partie');
  await capture(b, 'm4-partie-b');

  console.log('Fin de partie');
  await phase(a, 'ended');
  await phase(b, 'ended');
  const ranking = await b.getByTestId('ranking').textContent();
  check(
    (ranking ?? '').includes('Ana') && (ranking ?? '').includes('Bruno'),
    '36 tours joués sans blocage : classement affiché',
  );
  await capture(a, 'm4-fin');
} catch (error) {
  failed = true;
  console.error(`Après ${elapsed()} :`, error);
  if (captures) {
    await a.screenshot({ path: `${captureDir}echec-a.png` }).catch(() => undefined);
    await b.screenshot({ path: `${captureDir}echec-b.png` }).catch(() => undefined);
  }
} finally {
  await browser.close();
  await vite.close();
  server.kill();
}
if (failed) process.exit(1);
console.log('Test de bout en bout réussi.');
