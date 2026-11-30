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
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Browser, type Page } from 'playwright';
import {
  CHROMIUM_ARGS,
  VIEWPORT,
  check,
  elapsed,
  expand,
  newPage,
  open,
  phase,
  placeHq,
  recordFrames,
  shares,
  startStack,
  stopStack,
  turnOf,
  untilTurn,
  TIMEOUT,
} from './e2eKit.ts';

const captureDir = fileURLToPath(new URL('../../../docs/refs/m9/', import.meta.url));
const captures = process.argv.includes('--captures');
/** Temps réel : 30 s → 3 s par tour. */
const TIME_SCALE = 10;
/** Asynchrone : une heure de jeu en 20 s. */
const CLOCK_SCALE = 180;
const HOUR_MS = 3_600_000 / CLOCK_SCALE;

async function capture(page: Page, name: string) {
  if (!captures) return;
  mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${captureDir}${name}.png` });
  console.log(`  capture : docs/refs/m9/${name}.png`);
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
    const detail = names
      .map(
        (n, i) => `${n} ${String(early.get(n))} → ${String(view.players[i + 1]?.territoryShare)}`,
      )
      .join(', ');
    // Un bot peut finir grignoté par ses voisins (hasard du serveur) : 3 sur 4 au moins grandissent,
    // et les bots ensemble finissent au-dessus de leur départ.
    const before = names.reduce((sum, n) => sum + (early.get(n) ?? 0), 0);
    const after = view.players.slice(1).reduce((sum, p) => sum + p.territoryShare, 0);
    check(
      grown >= 3 && after > before,
      `les bots gagnent du terrain : ${String(grown)} sur 4, ensemble ×${(after / before).toFixed(1)} (${detail})`,
    );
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

const browser = await chromium.launch({ args: CHROMIUM_ARGS });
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
