/**
 * Outils communs des tests de bout en bout solo (jalons M9 et M10) : un serveur de jeu et son
 * client Vite par partie, pages Chromium, attentes sur la phase et le tour, placement du QG.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer as createNetServer, type AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import type { Browser, Page } from 'playwright';
import { createServer, preview, type ViteDevServer } from 'vite';

const clientDir = fileURLToPath(new URL('..', import.meta.url));
const serverEntry = fileURLToPath(new URL('../../server/src/index.ts', import.meta.url));

export const VIEWPORT = { width: 1280, height: 900 };
export const TIMEOUT = 60_000;
const started = performance.now();
export const elapsed = () => `${((performance.now() - started) / 1000).toFixed(1)} s`;

export function check(condition: unknown, message: string): asserts condition {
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

export interface Stack {
  readonly base: string;
  readonly server: ChildProcess;
  readonly vite: ViteDevServer;
}

/** Un serveur de jeu et son client Vite (qui relaie `/socket.io` vers lui). */
export async function startStack(env: Record<string, string>): Promise<Stack> {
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

/** Le client Vite seul, sans serveur de jeu (solo hors ligne) : `/socket.io` ne répond pas. */
export async function startClientOnly(): Promise<{
  base: string;
  vite: { close(): Promise<void> };
}> {
  const vitePort = await freePort();
  if (process.env.E2E_BUILD) {
    // Le client construit (`pnpm build`), servi tel quel : vérifie le chargement à la demande.
    const server = await preview({
      root: clientDir,
      logLevel: 'silent',
      preview: { port: vitePort, strictPort: true, host: '127.0.0.1' },
    });
    const base = server.resolvedUrls?.local[0];
    if (base === undefined) throw new Error('Adresse du serveur Vite introuvable.');
    return { base, vite: server };
  }
  // Port fermé : le relais `/socket.io` échoue, comme sans serveur (erreurs du relais tues).
  process.env.RIP_SERVER_URL = `http://127.0.0.1:${String(await freePort())}`;
  const vite = await createServer({
    root: clientDir,
    logLevel: 'silent',
    server: { port: vitePort, strictPort: true, host: '127.0.0.1' },
  });
  await vite.listen();
  const base = vite.resolvedUrls?.local[0];
  if (base === undefined) throw new Error('Adresse du serveur Vite introuvable.');
  return { base, vite };
}

export async function stopStack(stack: Stack | null) {
  if (!stack) return;
  await stack.vite.close();
  stack.server.kill();
}

export async function newPage(browser: Browser): Promise<Page> {
  const page = await (await browser.newContext({ viewport: VIEWPORT })).newPage();
  page.on('pageerror', (error) => {
    console.error(`Erreur de la page : ${error.message}`);
  });
  return page;
}

/** Trames Socket.io reçues par une page. */
export function recordFrames(page: Page): string[] {
  const frames: string[] = [];
  page.on('websocket', (socket) => {
    socket.on('framereceived', ({ payload }) => {
      frames.push(typeof payload === 'string' ? payload : payload.toString());
    });
  });
  return frames;
}

export async function open(page: Page, url: string) {
  await page.goto(url);
  await page.waitForSelector('[data-testid="map"][data-ready="true"]', { timeout: TIMEOUT });
}

export const phase = (page: Page, value: string, timeout = TIMEOUT) =>
  page.waitForSelector(`main[data-phase="${value}"]`, { timeout });

export const turnOf = async (page: Page) => {
  const text = await page.getByLabel('Tour', { exact: true }).textContent();
  return Number(/Tour\s+(\d+)/i.exec(text ?? '')?.[1] ?? NaN);
};

export async function untilTurn(page: Page, turn: number, timeout = TIMEOUT) {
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
export async function placeHq(page: Page, around: { x: number; y: number }): Promise<string> {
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
export async function expand(page: Page, frames: readonly string[]): Promise<boolean> {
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
export async function shares(page: Page): Promise<Map<string, number>> {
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

/** Lance Chromium avec le rendu WebGL logiciel (SwiftShader). */
export const CHROMIUM_ARGS = [
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--ignore-gpu-blocklist',
];
