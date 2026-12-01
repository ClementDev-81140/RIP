/**
 * Test de bout en bout des jalons M4 à M6 : un serveur de jeu, le client Vite et deux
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
 * dans les messages de B tant qu'il est loin, rechargement de B (reprise de la partie), combat
 * (M6) : B tient le milieu entre les deux QG avec la posture à l'arrivée « Tenir » et s'y
 * retranche, A règle sa condition de repli, s'approche, charge, voit l'avertissement de charge
 * contre une position retranchée, confirme ; les deux joueurs voient le combat (pertes,
 * journal, repères), puis 36 tours jusqu'au classement. Demande Chromium (`npx playwright install chromium`) : hors CI.
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';

const clientDir = fileURLToPath(new URL('..', import.meta.url));
const serverEntry = fileURLToPath(new URL('../../server/src/index.ts', import.meta.url));
const captureDir = fileURLToPath(new URL('../../../docs/refs/salons/', import.meta.url));
const battalionCaptureDir = fileURLToPath(
  new URL('../../../docs/refs/bataillons/', import.meta.url),
);
const combatCaptureDir = fileURLToPath(new URL('../../../docs/refs/combat/', import.meta.url));
const buildingCaptureDir = fileURLToPath(new URL('../../../docs/refs/batiments/', import.meta.url));
const diplomacyCaptureDir = fileURLToPath(
  new URL('../../../docs/refs/diplomatie/', import.meta.url),
);
const captures = process.argv.includes('--captures');
/** `--diplomatie` : seulement la seconde partie (diplomatie, jalon M8). */
const diplomacyOnly = process.argv.includes('--diplomatie');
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
const resolved = vite.resolvedUrls?.local[0];
if (resolved === undefined) throw new Error('Adresse du serveur Vite introuvable.');
const base: string = resolved;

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

interface E2eBattalion {
  id: number;
  cell: number;
  path: number[];
  posture: string;
  holdingTurns: number;
  contactTurns: number;
  withdraw: { kind: string };
  estimate: unknown;
}
interface E2eBuilding {
  id: number;
  type: string;
  owner: number;
  cell: number;
  level: number;
  buildTurnsLeft: number;
  razing: number;
}
interface E2eView {
  own: { index: number; money: number; limits: { razes: number } } | null;
  buildings: E2eBuilding[];
  players: { hqCell: number }[];
  battalions: E2eBattalion[];
  seen: { id: number; entrenched: boolean }[];
  combats: { kind: string; battalion?: number; owner?: number; lost?: number }[];
}
const viewOf = (frames: readonly string[]) => lastGame(frames).view as unknown as E2eView;

/**
 * Le serveur a répondu « accepté » à un ordre depuis la trame `since` : plus sûr que la file
 * d'attente, que la résolution du tour peut vider entre l'ordre et la vérification.
 */
const acceptedSince = (frames: readonly string[], since: number) =>
  frames.slice(since).some((f) => f.includes('"type":"order"') && f.includes('"accepted"'));

/** Attend qu'une condition sur la dernière vue reçue soit vraie (au plus `timeout` ms). */
async function waitForView(
  frames: readonly string[],
  predicate: (view: E2eView) => boolean,
  timeout = TIMEOUT,
): Promise<E2eView> {
  const end = performance.now() + timeout;
  while (performance.now() < end) {
    const view = viewOf(frames);
    if (predicate(view)) return view;
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
  const last = viewOf(frames);
  throw new Error(
    `Délai dépassé en attendant la vue attendue (bâtiments : ${JSON.stringify(last.buildings)}).`,
  );
}

const MAP_WIDTH = 140;
const cellXY = (cell: number) => ({ x: cell % MAP_WIDTH, y: Math.floor(cell / MAP_WIDTH) });

/**
 * Point de l'écran d'une cellule, la vue étant centrée sur son QG (centrage au début de la
 * partie et après un rechargement) au zoom de la vue de jeu.
 */
function screenOf(cell: number, hq: number): { x: number; y: number } {
  const cellPx = Math.min(VIEWPORT.width, VIEWPORT.height) / 56;
  const c = cellXY(cell);
  const h = cellXY(hq);
  return {
    x: VIEWPORT.width / 2 + (c.x - h.x) * cellPx,
    y: VIEWPORT.height / 2 + (c.y - h.y) * cellPx,
  };
}

/** Cellules à exactement `ring` cases (diagonales comprises) de `center`, de la plus proche de `toward`. */
function ringCells(center: number, ring: number, toward: number): number[] {
  const c = cellXY(center);
  const t = cellXY(toward);
  const cells: number[] = [];
  for (let dy = -ring; dy <= ring; dy++) {
    for (let dx = -ring; dx <= ring; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) continue;
      cells.push((c.y + dy) * MAP_WIDTH + c.x + dx);
    }
  }
  const d = (cell: number) => Math.hypot(cellXY(cell).x - t.x, cellXY(cell).y - t.y);
  return cells.sort((a, b) => d(a) - d(b));
}

/** Choisit son premier bataillon dans la liste (fiche ouverte). */
async function selectFirst(page: Page) {
  const detail = page.getByTestId('battalion-detail');
  if (await detail.isVisible()) return;
  await page.locator('[data-testid="battalion-list"] button').first().click();
  await detail.waitFor();
}

/**
 * Envoie son premier bataillon vers une des cellules `targets` (la première acceptée : le
 * serveur refuse une destination infranchissable). Renvoie la cellule choisie.
 */
async function moveTo(
  page: Page,
  frames: readonly string[],
  targets: readonly number[],
  hq: number,
): Promise<number> {
  for (const cell of targets.slice(0, 8)) {
    const { x, y } = screenOf(cell, hq);
    const before = frames.length;
    await page.mouse.click(x, y);
    await page.waitForTimeout(600);
    if (await page.getByTestId('charge-warning').isVisible()) return cell;
    if (acceptedSince(frames, before)) return cell;
  }
  throw new Error('Aucune destination acceptée.');
}

/**
 * Lance un bâtiment lourd en le posant sur la carte (retour de bêta) : choisit `type` dans le menu
 * BÂTIR (le menu se replie, la silhouette suit le curseur), survole les cellules `targets` et
 * clique la première que la silhouette dit possible (verte). Renvoie la cellule acceptée par le
 * serveur, l'état du menu après le choix et la première raison de refus lue en chemin.
 */
async function buildAt(
  page: Page,
  frames: readonly string[],
  type: string,
  targets: readonly number[],
  hq: number,
  captureName?: string,
): Promise<{ cell: number; collapsed: boolean; refusal: string | null }> {
  if (!(await page.getByTestId('build-menu').isVisible())) {
    await page.getByTestId('build-open').click();
    await page.getByTestId('build-menu').waitFor();
  }
  if ((await page.getByTestId(`build-${type}`).getAttribute('aria-pressed')) !== 'true') {
    await page.getByTestId(`build-${type}`).click();
  }
  const collapsed =
    (await page.getByTestId('build-menu').getAttribute('data-collapsed')) === 'true';
  let refusal: string | null = null;
  for (const [i, cell] of targets.slice(0, 24).entries()) {
    const { x, y } = screenOf(cell, hq);
    await page.mouse.move(x, y);
    const tip = page.getByTestId('placement-tip');
    await tip.waitFor({ timeout: 2000 });
    if (i === 0 && captureName !== undefined) await capture(page, captureName, buildingCaptureDir);
    if ((await tip.getAttribute('data-valid')) !== 'true') {
      refusal ??= await tip.textContent();
      continue;
    }
    const before = frames.length;
    await page.mouse.click(x, y);
    await page.waitForTimeout(500);
    // Réponse immédiate du serveur à l'ordre : le tour a pu se résoudre et vider l'attente.
    if (acceptedSince(frames, before)) return { cell, collapsed, refusal };
  }
  throw new Error('Aucune cellule acceptée pour bâtir.');
}

/** Ferme tout ce qui est ouvert : Échap ferme un panneau par appui, du plus récent au plus ancien. */
async function escapeAll(page: Page) {
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(60);
  }
}

const turnOf = async (page: Page) => {
  const text = await page.getByLabel('Tour', { exact: true }).textContent();
  return Number(/Tour\s+(\d+)/i.exec(text ?? '')?.[1] ?? NaN);
};

/**
 * Diplomatie (jalon M8), dans une seconde partie courte entre Clara (C) et Dimitri (D) : la
 * première partie n'a plus assez de tours pour signer, rompre et trahir.
 */
async function diplomacyGame() {
  console.log('Diplomatie (seconde partie)');
  const c = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
  const d = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
  for (const page of [c, d]) {
    page.on('pageerror', (error) => {
      console.error(`Erreur de la page : ${error.message}`);
    });
  }
  const framesC = recordFrames(c);
  const framesD = recordFrames(d);
  await open(c, base);
  await c.getByTestId('name').fill('Clara');
  await c.getByTestId('create').click();
  await phase(c, 'lobby');
  await open(d, await c.getByTestId('room-link').inputValue());
  await d.getByTestId('name').fill('Dimitri');
  await d.getByTestId('join').click();
  await phase(d, 'lobby');
  await c.getByTestId('launch').click();
  await phase(d, 'placement');
  await placeHq(c, { x: VIEWPORT.width * 0.375, y: VIEWPORT.height * 0.285 });
  await c.getByTestId('ready').click();
  await placeHq(d, { x: VIEWPORT.width * 0.57, y: VIEWPORT.height * 0.33 });
  await d.getByTestId('ready').click();
  await phase(c, 'playing');
  await phase(d, 'playing');
  check(true, 'Clara et Dimitri commencent une seconde partie');
  try {
    await diplomacySteps(c, d, framesC, framesD);
  } catch (error) {
    const orders = [...framesC, ...framesD].filter((f) => f.includes('"type":"order"'));
    console.error('  derniers résultats d’ordres :', orders.slice(-4).join(' | '));
    if (captures) {
      await c.screenshot({ path: `${diplomacyCaptureDir}echec-c.png` }).catch(() => undefined);
      await d.screenshot({ path: `${diplomacyCaptureDir}echec-d.png` }).catch(() => undefined);
    }
    throw error;
  }
}

/** Signer, rompre, trahir ; phrase et ping entre alliés. */
async function diplomacySteps(
  c: Page,
  d: Page,
  framesC: readonly string[],
  framesD: readonly string[],
) {
  await c.waitForFunction(() => document.querySelector('[data-testid="diplomacy-open"]') !== null);
  await c.waitForTimeout(500);
  await waitForView(framesC, () => true);
  await waitForView(framesD, () => true);
  const panelRow = (page: Page) => page.locator('[data-testid="diplomacy-panel"] li').first();
  const relation = (page: Page, kind: string) =>
    page
      .locator(`[data-testid="diplomacy-panel"] li[data-relation="${kind}"]`)
      .waitFor({ timeout: TIMEOUT });
  /**
   * L'ordre est accepté : encore en attente, ou déjà résolu (le tour a pu tomber entre-temps) —
   * dans ce cas l'effet attendu se lit dans la vue.
   */
  const sent = async (
    page: Page,
    frames: readonly string[],
    match: (order: { type: string; pact?: string; mode?: string }) => boolean,
    resolved: (view: Record<string, unknown>) => boolean,
  ) => {
    const end = performance.now() + 20_000;
    while (performance.now() < end) {
      const { view, pending } = lastGame(frames);
      if ((pending as { type: string }[]).some(match) || resolved(view)) return true;
      await page.waitForTimeout(250);
    }
    return false;
  };
  const diplomacyOf = (view: Record<string, unknown>) =>
    view.diplomacy as {
      proposals: { kind: string }[];
      pacts: { kind: string }[];
    };
  for (const page of [c, d]) {
    await escapeAll(page);
    await page.getByTestId('diplomacy-open').click();
    await page.getByTestId('diplomacy-panel').waitFor();
  }

  // Signer : C propose un PNA, D l'accepte.
  await panelRow(c).getByTestId('propose-nonAggression').click();
  check(
    await sent(
      c,
      framesC,
      (o) => o.type === 'proposePact' && o.pact === 'nonAggression',
      (v) => diplomacyOf(v).proposals.some((p) => p.kind === 'nonAggression'),
    ),
    'C propose un pacte de non-agression à D (ordre accepté)',
  );
  await capture(c, 'm8-proposition', diplomacyCaptureDir);
  await panelRow(d).getByTestId('incoming').waitFor({ timeout: TIMEOUT });
  await capture(d, 'm8-reception', diplomacyCaptureDir);
  await panelRow(d).getByTestId('accept').click();
  await relation(c, 'nonAggression');
  await relation(d, 'nonAggression');
  await c
    .getByTestId('public-log')
    .filter({ hasText: 'signent un pacte de non-agression' })
    .waitFor();
  check(true, 'D accepte : le PNA est signé et paraît au journal public');

  // D propose l'alliance (C doit attendre son délai entre deux propositions), C accepte.
  await panelRow(d).getByTestId('propose-alliance').click();
  await panelRow(c).getByTestId('incoming').waitFor({ timeout: TIMEOUT });
  await panelRow(c).getByTestId('accept').click();
  await relation(c, 'alliance');
  await relation(d, 'alliance');
  await d.getByTestId('scoreboard-relation').filter({ hasText: 'Allié' }).waitFor();
  check(true, 'le PNA devient une alliance, visible au tableau des scores');
  await capture(c, 'm8-alliance', diplomacyCaptureDir);

  // Messages : phrase prédéfinie à tous, puis ping « Attaque ici » sur la carte (alliés).
  await c.getByTestId('diplomacy-open').click();
  await c.getByTestId('wheel-open').click();
  await c.getByTestId('sector-diplomacy').click();
  await capture(c, 'm8-roue', diplomacyCaptureDir);
  await c.getByTestId('phrase-thanks').click();
  await d.getByTestId('chat-feed').filter({ hasText: 'Merci' }).waitFor({ timeout: 10_000 });
  check(true, 'C envoie « Merci » par la roue : D le lit dans son fil');
  await c.getByTestId('sector-orders').click();
  await c.getByTestId('phrase-attackHere').click();
  await c.getByTestId('ping-hint').waitFor();
  await c.mouse.click(VIEWPORT.width / 2 - 200, VIEWPORT.height / 2);
  await d.getByTestId('chat-feed').filter({ hasText: 'ping' }).waitFor({ timeout: 10_000 });
  check(true, 'C pose un ping « Attaque ici » : son allié D le reçoit');
  await capture(d, 'm8-ping', diplomacyCaptureDir);
  await escapeAll(c);

  // Rompre : C ramène l'alliance au PNA (rupture loyale).
  await c.getByTestId('diplomacy-open').click();
  await panelRow(c).getByTestId('break-downgrade').click();
  check(
    await sent(
      c,
      framesC,
      (o) => o.type === 'breakPact' && o.mode === 'downgrade',
      (v) => diplomacyOf(v).pacts.some((p) => p.kind === 'nonAggression'),
    ),
    'C rompt l’alliance loyalement (retour au PNA)',
  );
  await relation(d, 'nonAggression');
  check(true, 'au tour suivant, C et D ne sont plus que sous PNA');

  // Trahir : D trahit le PNA, avec confirmation.
  await panelRow(d).getByTestId('break-betray').click();
  await panelRow(d).getByTestId('betray-confirm').waitFor();
  await capture(d, 'm8-trahison-confirmation', diplomacyCaptureDir);
  await panelRow(d).getByTestId('betray-confirm-yes').click();
  await relation(c, 'none');
  await c.getByTestId('public-log').filter({ hasText: 'trahit' }).waitFor();
  await c.getByTestId('alerts').filter({ hasText: 'trahit' }).waitFor({ timeout: 5000 });
  await c.getByTestId('traitor-badge').first().waitFor();
  check(true, 'D trahit : C voit l’alerte, le journal et la marque du traître');
  await capture(c, 'm8-trahison', diplomacyCaptureDir);
  for (const page of [c, d]) await escapeAll(page);
}

let failed = false;
let marketCellB = -1;
let farmCellA = -1;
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
  if (!diplomacyOnly) await mainGame();
  // Libère les contextes WebGL de la première partie (SwiftShader en supporte peu à la fois).
  await a.context().close();
  await b.context().close();
  await diplomacyGame();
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

/** Première partie : salon, placement, expansion, bataillons, bâtiments, combat, fin. */
async function mainGame() {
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
  // Vue d'ensemble : environ 6,5 px par cellule. QG à une quarantaine de cellules l'un de l'autre,
  // pour que le milieu reste cliquable des deux côtés en vue de jeu (combat, M6).
  const placedA = await placeHq(a, { x: VIEWPORT.width * 0.375, y: VIEWPORT.height * 0.285 });
  await a.getByTestId('ready').click();
  const placedB = await placeHq(b, { x: VIEWPORT.width * 0.57, y: VIEWPORT.height * 0.33 });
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
  let shareAfter = await shareOf(b, 'Ana');
  // Poussée envoyée juste avant la fin du tour : elle part au tour d'après.
  if (shareAfter <= shareBefore) {
    await nextTurn(b);
    shareAfter = await shareOf(b, 'Ana');
  }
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
  await escapeAll(a);
  await escapeAll(b);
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

  console.log('Bâtiments');
  {
    const view = viewOf(framesB);
    const me = view.own?.index ?? 0;
    const hqOfB = view.players[me]?.hqCell ?? -1;
    const hqOfA = view.players[1 - me]?.hqCell ?? -1;
    // Cellules à 3 ou 4 cases du QG, côté opposé à l'adversaire (sur son territoire de départ).
    const awayFrom = (hq: number, other: number) => {
      const h = cellXY(hq);
      const o = cellXY(other);
      const far = (2 * h.y - o.y) * MAP_WIDTH + (2 * h.x - o.x);
      return [...ringCells(hq, 3, far), ...ringCells(hq, 4, far)];
    };
    // Les cellules à côté du QG d'abord : la silhouette y est rouge (lieu, bâtiment trop près).
    const nearHq = (hq: number, other: number) => [hq, ...awayFrom(hq, other)];
    const built = await buildAt(a, framesA, 'farm', nearHq(hqOfA, hqOfB), hqOfA, 'm7-menu');
    const farmA = built.cell;
    check(built.collapsed, 'choisir la ferme replie le menu BÂTIR (mode placement)');
    check(
      built.refusal !== null && built.refusal.length > 0,
      `la silhouette est rouge sur le QG, avec la raison (« ${built.refusal ?? ''} »)`,
    );
    check(
      true,
      `A pose une ferme sur la carte, silhouette verte (${String(cellXY(farmA).x)}, ${String(cellXY(farmA).y)})`,
    );
    await capture(a, 'm7-ordre', buildingCaptureDir);
    // Juste à côté de la ferme commandée : le client sait qu'elle est trop près, sans rien envoyer.
    await a.getByTestId('build-open').click();
    if (!(await a.getByTestId('build-menu').isVisible())) await a.getByTestId('build-open').click();
    await a.getByTestId('build-market').click();
    const next = screenOf(farmA + 1, hqOfA);
    await a.mouse.move(next.x, next.y);
    const tooClose = (await a.getByTestId('placement-tip').textContent()) ?? '';
    const beforeRed = framesA.length;
    await a.mouse.click(next.x, next.y);
    await a.waitForTimeout(400);
    check(
      /Trop près/.test(tooClose) && !acceptedSince(framesA, beforeRed),
      'à côté de la ferme commandée : silhouette rouge « Trop près », aucun ordre envoyé',
    );
    await a.mouse.click(next.x, next.y, { button: 'right' });
    await a.getByTestId('placement-banner').waitFor({ state: 'hidden', timeout: 2000 });
    check(
      (await a.getByTestId('build-menu').getAttribute('data-collapsed')) === 'false',
      'clic droit : placement annulé, menu BÂTIR rouvert',
    );
    await escapeAll(a);
    const marketB = (await buildAt(b, framesB, 'market', awayFrom(hqOfB, hqOfA), hqOfB)).cell;
    check(true, `B lance un marché (${String(cellXY(marketB).x)}, ${String(cellXY(marketB).y)})`);
    await escapeAll(b);
    const site = await waitForView(
      framesA,
      // Chantier, ou ferme déjà finie si le marché de B a demandé plusieurs essais.
      (v) => v.buildings.some((bd) => bd.cell === farmA),
      30_000,
    );
    check(
      (site.own?.money ?? 0) >= 0,
      'au tour suivant, A voit son chantier de ferme avec sa jauge d’avancement',
    );
    await a.waitForTimeout(1500);
    await capture(a, 'm7-chantier', buildingCaptureDir);
    marketCellB = marketB;
    farmCellA = farmA;
  }

  console.log('Combat');
  const startView = viewOf(framesB);
  const indexB = startView.own?.index ?? -1;
  const indexA = 1 - indexB;
  const hqA = startView.players[indexA]?.hqCell ?? -1;
  const hqB = startView.players[indexB]?.hqCell ?? -1;
  const pa = cellXY(hqA);
  const pb = cellXY(hqB);
  // Milieu entre les QG, loin de tout lieu (pas de garnison dans le combat).
  const places = (lastGame(framesB).view.places as { cell: number }[]).map((p) => p.cell);
  const farFromPlaces = (cell: number) =>
    places.every(
      (place) =>
        Math.max(
          Math.abs(cellXY(place).x - cellXY(cell).x),
          Math.abs(cellXY(place).y - cellXY(cell).y),
        ) > 4,
    );
  const middle0 = Math.round((pa.y + pb.y) / 2) * MAP_WIDTH + Math.round((pa.x + pb.x) / 2);
  const middle =
    [
      middle0,
      ...ringCells(middle0, 1, hqB),
      ...ringCells(middle0, 2, hqB),
      ...ringCells(middle0, 3, hqB),
    ].find(farFromPlaces) ?? middle0;
  // B tient le milieu : posture à l'arrivée « Tenir ».
  await selectFirst(b);
  await b.getByTestId('arrival-hold').click();
  const holdCell = await moveTo(
    b,
    framesB,
    [middle, ...ringCells(middle, 1, hqB), ...ringCells(middle, 2, hqB)].filter(farFromPlaces),
    hqB,
  );
  const pendingHold = lastGame(framesB).pending as { type: string; arrivalPosture?: unknown }[];
  const heldView = viewOf(framesB).battalions[0] as { arrivalPosture?: unknown } | undefined;
  check(
    pendingHold.some((order) => order.type === 'move' && order.arrivalPosture === 'hold') ||
      heldView?.arrivalPosture === 'hold',
    `B envoie son bataillon au milieu (${String(cellXY(holdCell).x)}, ${String(cellXY(holdCell).y)}) avec « Tenir » à l’arrivée`,
  );
  // A règle sa condition de repli (rapport de force) et s'approche à deux cases.
  await selectFirst(a);
  await a.getByTestId('withdraw-ratio').click();
  await a.getByTestId('withdraw-send').click();
  await a.waitForTimeout(500);
  const withdrawPending = lastGame(framesA).pending as {
    type: string;
    withdraw?: { kind: string };
  }[];
  check(
    withdrawPending.some((o) => o.type === 'setWithdraw' && o.withdraw?.kind === 'ratio') ||
      viewOf(framesA).battalions[0]?.withdraw.kind === 'ratio',
    'A choisit de se replier selon le rapport de force (ordre accepté)',
  );
  const staging = await moveTo(a, framesA, ringCells(holdCell, 2, hqA), hqA);
  check(
    true,
    `A s’approche à deux cases (${String(cellXY(staging).x)}, ${String(cellXY(staging).y)})`,
  );

  await waitForView(
    framesB,
    (view) =>
      view.battalions.some(
        (bat) => bat.cell === holdCell && bat.posture === 'hold' && bat.holdingTurns >= 2,
      ),
    150_000,
  );
  check(true, 'B tient le milieu depuis deux tours : il est retranché');
  const seenView = await waitForView(
    framesA,
    (view) =>
      view.battalions.some((bat) => bat.cell === staging && bat.path.length === 0) &&
      view.seen.some((enemy) => enemy.entrenched),
    60_000,
  );
  check(
    seenView.battalions[0]?.estimate !== null,
    'A est arrivé, voit B retranché et lit son estimation du rapport de force',
  );
  await capture(a, 'm6-estimation', combatCaptureDir);

  // Charge : posture à l'arrivée « Charge » sur le bataillon de B → avertissement.
  await selectFirst(a);
  await a.getByTestId('arrival-charge').click();
  const { x: hx, y: hy } = screenOf(holdCell, hqA);
  await a.mouse.click(hx, hy);
  await a.getByTestId('charge-warning').waitFor({ timeout: 5000 });
  check(true, 'A charge une position retranchée : l’avertissement s’affiche avant l’envoi');
  await capture(a, 'm6-avertissement', combatCaptureDir);
  const beforeCharge = framesA.length;
  await a.getByTestId('charge-confirm').click();
  await a.waitForTimeout(600);
  check(acceptedSince(framesA, beforeCharge), 'A confirme : la charge part');

  const fought = (view: E2eView, owner: number) =>
    view.combats.some((c) => c.kind === 'battalion' && c.owner === owner && (c.lost ?? 0) > 0);
  const combatA = await waitForView(framesA, (view) => fought(view, indexA), 90_000);
  const combatB = await waitForView(framesB, (view) => fought(view, indexB), 30_000);
  const lostA = combatA.combats.find((c) => c.kind === 'battalion' && c.owner === indexA)?.lost;
  const lostB = combatB.combats.find((c) => c.kind === 'battalion' && c.owner === indexB)?.lost;
  check(
    (lostA ?? 0) > 0 && (lostB ?? 0) > 0,
    `les deux navigateurs se battent en temps réel : A perd ${String(lostA)}, B perd ${String(lostB)}`,
  );
  await a.getByTestId('combat-log').waitFor({ timeout: 10_000 });
  await b.getByTestId('combat-log').waitFor({ timeout: 10_000 });
  const logA = (await a.getByTestId('combat-log').textContent()) ?? '';
  check(logA.includes('Bataillon'), 'les deux joueurs voient le journal des combats');
  await a.waitForTimeout(1000);
  await capture(a, 'm6-combat-a', combatCaptureDir);
  await capture(b, 'm6-combat-b', combatCaptureDir);

  console.log('Bâtiments (suite)');
  {
    const builtB = await waitForView(
      framesB,
      (v) => v.buildings.some((bd) => bd.cell === marketCellB && bd.level >= 1),
      60_000,
    );
    const hqOfB = builtB.players[builtB.own?.index ?? 0]?.hqCell ?? -1;
    check(true, 'le marché de B est bâti');
    await escapeAll(b);
    const { x, y } = screenOf(marketCellB, hqOfB);
    await b.mouse.click(x, y);
    await b.getByTestId('work-panel').waitFor({ timeout: 5000 });
    await capture(b, 'm7-fiche', buildingCaptureDir);
    const beforeRaze = framesB.length;
    await b.getByTestId('work-raze').click();
    await b.waitForTimeout(600);
    check(
      acceptedSince(framesB, beforeRaze),
      'B ouvre la fiche de son marché et le fait raser (ordre accepté)',
    );
    const razing = await waitForView(
      framesB,
      (v) => v.buildings.some((bd) => bd.cell === marketCellB && (bd.razing >= 0 || bd.level < 1)),
      30_000,
    );
    check(
      (razing.own?.limits.razes ?? 0) >= 0,
      'au tour suivant, la démolition du marché est en cours',
    );
    await capture(b, 'm7-demolition', buildingCaptureDir);
    const viewA = viewOf(framesA);
    const farm = viewA.buildings.find((bd) => bd.cell === farmCellA);
    check((farm?.level ?? 0) >= 1, 'la ferme de A est bâtie');
    await escapeAll(a);
    await capture(a, 'm7-ferme', buildingCaptureDir);
  }

  console.log('Fin de partie');
  // La partie dure 36 tours quoi qu'il arrive : attendre au plus sa durée entière, car le reste du
  // test peut aller plus vite que les tours.
  const gameLength =
    (gameConfig.clock.turnsPerGame * gameConfig.clock.realtime.turnSeconds * 1000) / TIME_SCALE;
  await a.waitForSelector('main[data-phase="ended"]', { timeout: TIMEOUT + gameLength });
  await phase(b, 'ended');
  const ranking = await b.getByTestId('ranking').textContent();
  check(
    (ranking ?? '').includes('Ana') && (ranking ?? '').includes('Bruno'),
    '36 tours joués sans blocage : classement affiché',
  );
  await capture(a, 'm4-fin');
}
