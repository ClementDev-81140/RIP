/**
 * Test de bout en bout du solo hors ligne (relecture de M10) : le client Vite seul, sans serveur de
 * jeu, dans un vrai navigateur.
 *
 *   pnpm --filter @rip/client e2e:horsligne              → test complet (environ 2 minutes)
 *   pnpm --filter @rip/client e2e:horsligne --captures   → écrit aussi docs/refs/m10/horsligne-*.png
 *   E2E_BUILD=1 pnpm --filter @rip/client e2e:horsligne  → sur le client construit (`pnpm build`)
 *
 * Accueil sans serveur, écran du solo hors ligne, placement, poussée, pause, « Finir le tour »,
 * rechargement de la page (la partie reprend au même tour), retour à l'accueil puis reprise,
 * partie menée jusqu'au classement, sauvegarde effacée en quittant. Aucune requête `/socket.io`
 * pendant la partie. Demande Chromium (`npx playwright install chromium`) : hors CI.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Page } from 'playwright';
import {
  CHROMIUM_ARGS,
  TIMEOUT,
  VIEWPORT,
  check,
  newPage,
  open,
  phase,
  placeHq,
  startClientOnly,
  turnOf,
  untilTurn,
} from './e2eKit.ts';

const captureDir = fileURLToPath(new URL('../../../docs/refs/m10/', import.meta.url));
const captures = process.argv.includes('--captures');

async function capture(page: Page, name: string) {
  if (!captures) return;
  mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${captureDir}${name}.png` });
  console.log(`  capture : docs/refs/m10/${name}.png`);
}

/** Pousse depuis le centre de l'écran (la vue est sur son QG) ; vrai si l'ordre est en attente. */
async function expandLocal(page: Page): Promise<boolean> {
  const cellPx = Math.min(VIEWPORT.width, VIEWPORT.height) / 56;
  await page.getByTestId('share-50').click();
  for (const [dx, dy] of [
    [12, 0],
    [0, 12],
    [-12, 0],
    [0, -12],
    [9, 9],
  ] as const) {
    await page.mouse.click(VIEWPORT.width / 2 + dx * cellPx, VIEWPORT.height / 2 + dy * cellPx);
    await page.waitForTimeout(400);
    if (await page.getByTestId('pending-orders').isVisible()) return true;
  }
  return false;
}

/** « Finir le tour » puis attente du tour suivant. */
async function skip(page: Page) {
  const turn = await turnOf(page);
  await page.getByTestId('offline-skip').click();
  await untilTurn(page, turn + 1, 10_000);
}

const { base, vite } = await startClientOnly();
const browser = await chromium.launch({ args: CHROMIUM_ARGS });
try {
  const page = await newPage(browser);
  const socketRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('/socket.io')) socketRequests.push(request.url());
  });
  // (Le websocket du rechargement à chaud de Vite ne compte pas.)
  page.on('websocket', (socket) => {
    if (socket.url().includes('/socket.io')) socketRequests.push(socket.url());
  });
  await open(page, base);
  await page.getByText('Le solo hors ligne reste jouable').waitFor({ timeout: TIMEOUT });
  await page.getByTestId('name').fill('Ana');
  check(
    (await page.getByTestId('solo-open').isDisabled()) &&
      (await page.getByTestId('offline-open').isEnabled()),
    'accueil sans serveur : le solo en ligne est grisé, le solo hors ligne reste ouvert',
  );
  await page.getByTestId('offline-open').click();
  await page.getByTestId('solo-offline-hint').waitFor();
  check(
    (await page.getByTestId('solo-mode').count()) === 0,
    'écran du solo hors ligne : temps réel seulement, pas de choix du mode',
  );
  await capture(page, 'horsligne-ecran');

  await page.getByTestId('solo-start').click();
  await phase(page, 'placement');
  const sinceStart = socketRequests.length;
  await placeHq(page, { x: VIEWPORT.width * 0.45, y: VIEWPORT.height * 0.45 });
  await page.getByTestId('ready').click();
  await phase(page, 'playing');
  check(
    (await page.getByTestId('scoreboard-bot').count()) === 3,
    'partie lancée dans la page, contre 3 bots signalés',
  );
  check(await expandLocal(page), 'poussée acceptée et affichée dans les ordres du prochain tour');

  await page.getByTestId('offline-pause').click();
  const pausedTurn = await turnOf(page);
  await page.waitForTimeout(3000);
  check(
    (await turnOf(page)) === pausedTurn &&
      ((await page.getByTestId('countdown').textContent()) ?? '').toLowerCase() === 'pause',
    'pause : le tour ne bouge plus, le compte à rebours affiche « pause »',
  );
  await capture(page, 'horsligne-pause');
  await page.getByTestId('offline-pause').click();

  for (let i = 0; i < 3; i++) await skip(page);
  const turn = await turnOf(page);
  check(turn === pausedTurn + 3, `« Finir le tour » trois fois : tour ${String(turn)}`);
  const territory = await page
    .getByTestId('scoreboard')
    .locator('li')
    .first()
    .getAttribute('data-share');

  await page.reload();
  await phase(page, 'playing');
  check(
    (await turnOf(page)) === turn &&
      (await page.getByTestId('scoreboard').locator('li').first().getAttribute('data-share')) ===
        territory,
    'rechargement de la page : la partie reprend au même tour, territoire identique',
  );

  check(
    socketRequests.length === sinceStart,
    'aucune requête /socket.io pendant la partie hors ligne, rechargement compris',
  );
  await page.getByTestId('menu').click();
  await page.getByTestId('offline-suspend').click();
  await page.getByTestId('offline-resume').waitFor();
  await capture(page, 'horsligne-accueil');
  await page.getByTestId('offline-resume').click();
  await phase(page, 'playing');
  const sinceResume = socketRequests.length;
  check((await turnOf(page)) === turn, 'retour à l’accueil puis « Reprendre » : même tour');

  for (let t = turn; t <= gameConfig.clock.turnsPerGame; t++) {
    if ((await page.locator('main[data-phase="ended"]').count()) > 0) break;
    await page.getByTestId('offline-skip').click();
    await page.waitForTimeout(150);
  }
  await phase(page, 'ended', 30_000);
  const ranking = (await page.getByTestId('ranking').textContent()) ?? '';
  check(ranking.includes('Ana'), 'partie menée jusqu’au classement par « Finir le tour »');
  await capture(page, 'horsligne-fin');
  check(
    socketRequests.length === sinceResume,
    'toujours aucune requête /socket.io après la reprise',
  );

  await page.getByText('Retour à l’accueil').click();
  await page.getByTestId('name').waitFor();
  check(
    (await page.getByTestId('offline-resume').count()) === 0 &&
      (await page.evaluate(() => localStorage.getItem('rip.solo.room'))) === null,
    'retour à l’accueil : la sauvegarde hors ligne est effacée',
  );
  console.log('Solo hors ligne : tout est vert.');
} finally {
  await browser.close();
  await vite.close();
}
