/**
 * Test de bout en bout du jalon M10-bis : options de partie, dans un vrai navigateur, avec le vrai
 * serveur (tours à leur vraie durée : `RIP_TIME_SCALE` reste à 1).
 *
 *   pnpm --filter @rip/client e2e:options              → test complet (environ 3 minutes)
 *   pnpm --filter @rip/client e2e:options --captures   → écrit aussi docs/refs/m10bis/*.png
 *
 * Une partie par carte, chacune avec une couleur et une durée de tour choisies, vérifiées en
 * partie (vue de partie du serveur, tableau des joueurs, minuteur) :
 * 1. Vaour, salon à deux, tours de 15 s : Ana prend le violet ; Bruno, qui rejoint, reçoit le
 *    rouge, prend le citron, puis perd un conflit de couleur (le serveur départage, le client le
 *    dit). Le tour suivant tombe 15 s après le précédent.
 * 2. Saint-Antonin-Noble-Val, partie solo, tours de 60 s, couleur cyan, 3 bots au plus (la carte
 *    accueille 4 joueurs) : les bots prennent les couleurs libres.
 * 3. Forêt de la Grésigne, salon créé sur Vaour puis changé dans la salle d'attente (vu des deux
 *    joueurs), 4 joueurs au plus, tours de 120 s, couleur menthe.
 * Demande Chromium (`npx playwright install chromium`) : hors CI.
 */
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Browser, type Page, type WebSocketRoute } from 'playwright';
import {
  CHROMIUM_ARGS,
  VIEWPORT,
  check,
  elapsed,
  newPage,
  open,
  phase,
  placeHq,
  recordFrames,
  startStack,
  stopStack,
  turnOf,
  untilTurn,
  type Stack,
} from './e2eKit.ts';

const captureDir = fileURLToPath(new URL('../../../docs/refs/m10bis/', import.meta.url));
const captures = process.argv.includes('--captures');

async function capture(page: Page, name: string) {
  if (!captures) return;
  mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${captureDir}${name}.png` });
  console.log(`  capture : docs/refs/m10bis/${name}.png`);
}

/** Dernière vue de partie reçue par une page (trames Socket.io). */
function lastGameView(frames: readonly string[]): { mapId: string } | null {
  const frame = [...frames].reverse().find((f) => f.includes('"type":"game"'));
  if (frame === undefined) return null;
  const message = (JSON.parse(frame.slice(frame.indexOf('['))) as [string, { view: unknown }])[1];
  return message.view as { mapId: string };
}

/** Couleur de chaque joueur au tableau, par nom. */
async function scoreboardColors(page: Page): Promise<Map<string, number>> {
  const rows = await page
    .getByTestId('scoreboard')
    .locator('li')
    .evaluateAll((items) =>
      items.map((li) => [
        (li.querySelector('span.flex-1')?.textContent ?? '').replace(' (toi)', ''),
        Number(li.getAttribute('data-color')),
      ]),
    );
  return new Map(rows as [string, number][]);
}

const countdown = async (page: Page) =>
  Number(/(\d+) s/.exec((await page.getByTestId('countdown').textContent()) ?? '')?.[1] ?? NaN);

/** Couleurs des joueurs de la salle d'attente, dans l'ordre. */
const lobbyColors = (page: Page) =>
  page
    .getByTestId('player-color')
    .evaluateAll((items) => items.map((item) => Number(item.getAttribute('data-color'))));

/**
 * Trames du serveur vers la page retenues à la demande : la page ne voit pas encore ce qu'un autre
 * joueur vient de faire (conflit de couleur reproductible).
 */
async function holdableSocket(page: Page) {
  const state = {
    hold: false,
    held: [] as (string | Buffer)[],
    route: null as WebSocketRoute | null,
  };
  await page.routeWebSocket(/\/socket\.io\//, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((message) => {
      server.send(message);
    });
    server.onMessage((message) => {
      if (state.hold) state.held.push(message);
      else ws.send(message);
    });
    state.route = ws;
  });
  return {
    hold() {
      state.hold = true;
    },
    release() {
      state.hold = false;
      for (const message of state.held.splice(0)) state.route?.send(message);
    },
  };
}

async function joinFrom(creator: Page, joiner: Page, name: string) {
  await open(joiner, await creator.getByTestId('room-link').inputValue());
  await joiner.getByTestId('name').fill(name);
  await joiner.getByTestId('join').click();
  await phase(joiner, 'lobby');
}

async function placeBoth(a: Page, b: Page) {
  await placeHq(a, { x: VIEWPORT.width * 0.36, y: VIEWPORT.height * 0.3 });
  await placeHq(b, { x: VIEWPORT.width * 0.64, y: VIEWPORT.height * 0.7 });
  await a.getByTestId('ready').click();
  await b.getByTestId('ready').click();
  await phase(a, 'playing');
  await phase(b, 'playing');
}

/** 1. Vaour, tours de 15 s, couleurs choisies et conflit. */
async function vaour(browser: Browser, stack: Stack) {
  console.log('Vaour : salon à deux, tours de 15 s, violet et citron');
  const a = await newPage(browser);
  const framesA = recordFrames(a);
  await open(a, stack.base);
  await a.getByTestId('name').fill('Ana');
  check(
    (await a.getByTestId('map-vaour').getAttribute('aria-pressed')) === 'true' &&
      (await a.getByTestId('turn-30').getAttribute('aria-pressed')) === 'true',
    'écran de création : Vaour et 30 s (GDD) choisis par défaut',
  );
  const cards = (await a.getByRole('group', { name: 'Carte' }).textContent()) ?? '';
  check(
    cards.includes('3,5 × 3,5 km') && cards.includes('2 à 8 joueurs') && cards.includes('2 à 4'),
    'chaque carte montre sa taille et son nombre de joueurs conseillé',
  );
  check(
    (await a.locator('[data-testid^="color-"] svg[data-pattern]').count()) ===
      gameConfig.players.colors,
    'les 8 couleurs du GDD, chacune avec son motif',
  );
  await a.getByTestId('turn-15').click();
  await a.getByTestId('color-4').click();
  await capture(a, 'creation-salon');
  await a.getByTestId('create').click();
  await phase(a, 'lobby');

  const b = await newPage(browser);
  const socketB = await holdableSocket(b);
  await joinFrom(a, b, 'Bruno');
  check(
    JSON.stringify(await lobbyColors(b)) === '[4,0]',
    'Bruno reçoit la première couleur libre (rouge) ; Ana garde le violet',
  );
  const options = b.getByTestId('room-options');
  check(
    (await options.getAttribute('data-map')) === 'vaour' &&
      (await options.getAttribute('data-turn-seconds')) === '15',
    'Bruno voit les options du salon : Vaour, tours de 15 s',
  );
  await b.getByTestId('lobby-color-7').click();
  await a.waitForFunction(
    () =>
      [...document.querySelectorAll('[data-testid="player-color"]')]
        .map((e) => e.getAttribute('data-color'))
        .join() === '4,7',
  );
  check(
    (await a.getByTestId('lobby-color-7').isDisabled()) &&
      ((await a.getByTestId('lobby-color-7').getAttribute('aria-label')) ?? '').includes('Bruno'),
    'Bruno prend le citron : Ana le voit pris, par Bruno',
  );

  // Conflit : Bruno ne voit pas encore qu'Ana vient de prendre le jaune, et le demande aussi.
  socketB.hold();
  await a.getByTestId('lobby-color-2').click();
  await a.waitForFunction(() =>
    document.querySelector('[data-testid="lobby-color-2"][aria-pressed="true"]'),
  );
  await b.getByTestId('lobby-color-2').click();
  await b.waitForTimeout(500);
  socketB.release();
  const notice = b.getByTestId('notice');
  await notice.waitFor({ timeout: 5000 });
  const noticeText = (await notice.textContent()) ?? '';
  await b.waitForTimeout(300);
  check(
    noticeText.includes('prise par un autre joueur') &&
      JSON.stringify(await lobbyColors(b)) === '[2,7]',
    `conflit de couleur : le serveur laisse le jaune au premier (Ana), Bruno garde le citron et lit « ${noticeText} »`,
  );
  await capture(b, 'conflit-couleur');
  await capture(a, 'salle-attente');

  await a.getByTestId('launch').click();
  await phase(a, 'placement');
  await placeBoth(a, b);
  const view = lastGameView(framesA);
  check(view?.mapId.startsWith('Vaour-140x140-'), `partie sur Vaour (${view?.mapId ?? '?'})`);
  const colors = await scoreboardColors(a);
  check(
    colors.get('Ana') === 2 && colors.get('Bruno') === 7,
    `couleurs appliquées en partie : Ana jaune, Bruno citron (${JSON.stringify([...colors])})`,
  );
  const first = await countdown(a);
  check(first <= 15, `minuteur du premier tour : ${String(first)} s (tours de 15 s)`);
  // Du début du tour 2 au début du tour 3 : un tour entier.
  await untilTurn(a, 2, 30_000);
  const t2 = performance.now();
  await untilTurn(a, 3, 30_000);
  const interval = (performance.now() - t2) / 1000;
  check(
    interval > 13 && interval < 17.5,
    `le tour suivant tombe ${interval.toFixed(1)} s après (15 s choisies, 30 s par défaut)`,
  );
  await a.context().close();
  await b.context().close();
}

/** 2. Saint-Antonin-Noble-Val en solo, tours de 60 s, cyan. */
async function saintAntonin(browser: Browser, stack: Stack) {
  console.log('Saint-Antonin-Noble-Val : solo, tours de 60 s, cyan');
  const page = await newPage(browser);
  const frames = recordFrames(page);
  await open(page, stack.base);
  await page.getByTestId('name').fill('Ana');
  await page.getByTestId('solo-open').click();
  await page.getByTestId('solo-add').click();
  await page.getByTestId('solo-add').click();
  check(
    (await page.locator('[data-testid="solo-bots"] > li').count()) === 5,
    'Vaour : 5 bots possibles et plus',
  );
  await page.getByTestId('solo-map-saint-antonin').click();
  const bots = await page.locator('[data-testid="solo-bots"] > li').count();
  check(
    bots === 3 && (await page.getByTestId('solo-add').isDisabled()),
    'Saint-Antonin-Noble-Val : 3 bots au plus (la carte accueille 4 joueurs)',
  );
  await page.getByTestId('solo-turn-60').click();
  await page.getByTestId('solo-color-5').click();
  await capture(page, 'creation-solo');
  await page.getByTestId('solo-start').click();
  await phase(page, 'placement');
  check(
    (await page.getByTestId('map').getAttribute('data-map')) === 'Saint-Antonin-Noble-Val',
    'placement sur la carte de Saint-Antonin-Noble-Val',
  );
  await placeHq(page, { x: VIEWPORT.width * 0.4, y: VIEWPORT.height * 0.35 });
  await page.getByTestId('ready').click();
  await phase(page, 'playing');
  const view = lastGameView(frames);
  check(
    view?.mapId.startsWith('Saint-Antonin-Noble-Val-80x80-'),
    `partie sur Saint-Antonin-Noble-Val (${view?.mapId ?? '?'})`,
  );
  const colors = await scoreboardColors(page);
  const botColors = [...colors].filter(([name]) => name !== 'Ana').map(([, c]) => c);
  check(
    colors.get('Ana') === 5 && JSON.stringify(botColors) === '[0,1,2]',
    `Ana en cyan ; les bots prennent les couleurs libres (${JSON.stringify([...colors])})`,
  );
  const first = await countdown(page);
  check(first > 30 && first <= 60, `minuteur du premier tour : ${String(first)} s (tours de 60 s)`);
  const credits = (await page.getByTestId('map-credits').textContent()) ?? '';
  check(
    credits.includes('OpenStreetMap') && credits.includes('IGN'),
    'sources de la carte affichées',
  );
  await capture(page, 'partie-saint-antonin');
  await page.context().close();
}

/** 3. Grésigne choisie dans la salle d'attente, tours de 120 s, menthe. */
async function gresigne(browser: Browser, stack: Stack) {
  console.log('Grésigne : options changées dans la salle d’attente, tours de 120 s, menthe');
  const a = await newPage(browser);
  const frames = recordFrames(a);
  await open(a, stack.base);
  await a.getByTestId('name').fill('Ana');
  await a.getByTestId('color-6').click();
  await a.getByTestId('create').click();
  await phase(a, 'lobby');
  const b = await newPage(browser);
  await joinFrom(a, b, 'Bruno');
  await a.getByTestId('room-options-edit').locator('summary').click();
  await a.getByTestId('lobby-map-gresigne').click();
  await a.getByTestId('lobby-turn-120').click();
  await b.waitForSelector(
    '[data-testid="room-options"][data-map="gresigne"][data-turn-seconds="120"]',
  );
  const summary = (await b.getByTestId('room-options').textContent()) ?? '';
  check(
    summary.includes('Forêt de la Grésigne') &&
      summary.includes('2 × 2 km') &&
      (await b.getByTestId('room-options').getAttribute('data-max-players')) === '4',
    'le créateur passe à la Grésigne (2 × 2 km, 4 joueurs au plus), tours de 120 s : Bruno le voit',
  );
  await capture(a, 'salle-attente-options');
  await a.getByTestId('launch').click();
  await phase(a, 'placement');
  check(
    (await a.getByTestId('room-options-edit').count()) === 0,
    'au lancement, les options sont figées (plus de choix)',
  );
  await placeBoth(a, b);
  const view = lastGameView(frames);
  check(
    view?.mapId.startsWith('Forêt de la Grésigne-80x80-'),
    `partie sur la Grésigne (${view?.mapId ?? '?'})`,
  );
  const colors = await scoreboardColors(a);
  check(
    colors.get('Ana') === 6 && colors.get('Bruno') === 0,
    `couleurs appliquées : Ana menthe, Bruno rouge (${JSON.stringify([...colors])})`,
  );
  const first = await countdown(a);
  check(
    first > 60 && first <= 120,
    `minuteur du premier tour : ${String(first)} s (tours de 120 s)`,
  );
  check((await turnOf(a)) === 1, 'premier tour en cours');
  await capture(a, 'partie-gresigne');
  await a.context().close();
  await b.context().close();
}

const browser = await chromium.launch({ args: CHROMIUM_ARGS });
let stack: Stack | null = null;
let failed = false;
try {
  // Placement accéléré seulement : les tours gardent leur vraie durée.
  stack = await startStack({ RIP_PLACEMENT_TIME_SCALE: '1' });
  await vaour(browser, stack);
  await saintAntonin(browser, stack);
  await gresigne(browser, stack);
} catch (error) {
  failed = true;
  console.error(`Après ${elapsed()} :`, error);
} finally {
  await browser.close();
  await stopStack(stack);
}
if (failed) process.exit(1);
console.log('Test de bout en bout réussi.');
process.exit(0);
