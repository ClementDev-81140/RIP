/**
 * Test de bout en bout du jalon M10 : une partie à 8 joueurs (un humain et 7 bots) jouée jusqu'au
 * classement dans un vrai navigateur, avec le vrai serveur, et les réglages d'accessibilité.
 *
 *   pnpm --filter @rip/client e2e:huit              → test (environ 3 minutes)
 *   pnpm --filter @rip/client e2e:huit --captures   → écrit aussi docs/refs/m10/*.png
 *
 * Réglages ouverts depuis l'accueil (taille du texte) et en partie (motifs daltoniens : une
 * pastille à motif distinct par joueur ; animations réduites) ; partie de 36 tours de 3 s ; à la
 * fin, « Voir la carte » replie le classement. Captures : carte entière et vue de jeu, avec et
 * sans motifs ; vue de dessus et vue inclinée ; versions simulées en protanopie, deutéranopie et
 * tritanopie (matrices de Machado, `src/a11y/colorVision.ts`). Demande Chromium : hors CI.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gameConfig } from '@rip/shared';
import { chromium, type Page } from 'playwright';
import { DEFICIENCIES, MACHADO, type Deficiency } from '../src/a11y/colorVision.ts';
import {
  CHROMIUM_ARGS,
  TIMEOUT,
  VIEWPORT,
  check,
  elapsed,
  expand,
  newPage,
  open,
  phase,
  placeHq,
  recordFrames,
  startStack,
  stopStack,
} from './e2eKit.ts';

const captureDir = fileURLToPath(new URL('../../../docs/refs/m10/', import.meta.url));
const captures = process.argv.includes('--captures');
const TIME_SCALE = 10;
const BOTS = 7;

async function capture(page: Page, name: string): Promise<Buffer | null> {
  if (!captures) return null;
  mkdirSync(captureDir, { recursive: true });
  await page.waitForTimeout(600);
  const png = await page.screenshot({ path: `${captureDir}${name}.png` });
  console.log(`  capture : docs/refs/m10/${name}.png`);
  return png;
}

/** Version d'une capture vue avec un daltonisme : la matrice est appliquée dans le navigateur. */
async function simulated(page: Page, png: Buffer | null, name: string, deficiency: Deficiency) {
  if (!png) return;
  const matrix = MACHADO[deficiency];
  const base64 = await page.evaluate(
    async ({ source, m }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${source}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d');
      if (!context) return '';
      context.drawImage(image, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const lin = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const v = i / 255;
        lin[i] = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      }
      const srgb = (v: number) => {
        const c = Math.min(1, Math.max(0, v));
        return Math.round((c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055) * 255);
      };
      const d = pixels.data;
      for (let i = 0; i < d.length; i += 4) {
        const r = lin[d[i] ?? 0] ?? 0;
        const g = lin[d[i + 1] ?? 0] ?? 0;
        const b = lin[d[i + 2] ?? 0] ?? 0;
        const row = (k: number) => {
          const line = m[k] ?? [0, 0, 0];
          return line[0] * r + line[1] * g + line[2] * b;
        };
        d[i] = srgb(row(0));
        d[i + 1] = srgb(row(1));
        d[i + 2] = srgb(row(2));
      }
      context.putImageData(pixels, 0, 0);
      return canvas.toDataURL('image/png').split(',')[1] ?? '';
    },
    { source: png.toString('base64'), m: matrix },
  );
  const file = `${name}-${deficiency}.png`;
  writeFileSync(`${captureDir}${file}`, Buffer.from(base64, 'base64'));
  console.log(`  capture : docs/refs/m10/${file}`);
}

/** Ouvre les réglages par le menu de la partie. */
async function openSettings(page: Page) {
  if (!(await page.getByTestId('settings').isVisible())) {
    await page.getByTestId('menu').click();
    await page.getByTestId('settings-open').click();
  }
  await page.getByTestId('settings').waitFor();
}

async function setting(page: Page, name: string, value: string) {
  await openSettings(page);
  await page.getByTestId(`settings-${name}-${value}`).click();
  await page.getByTestId('settings-close').click();
  await page.waitForTimeout(300);
}

/** Molette au centre de l'écran : négatif pour zoomer, positif pour reculer. */
async function wheel(page: Page, steps: number) {
  await page.mouse.move(VIEWPORT.width / 2, VIEWPORT.height / 2);
  for (let i = 0; i < Math.abs(steps); i++) {
    await page.mouse.wheel(0, Math.sign(steps) * 100);
    await page.waitForTimeout(60);
  }
}

async function eightPlayers() {
  console.log('Partie à 8 joueurs (un humain, 7 bots)');
  const stack = await startStack({
    RIP_TIME_SCALE: String(TIME_SCALE),
    RIP_PLACEMENT_TIME_SCALE: '1',
  });
  try {
    const page = await newPage(browser);
    const frames = recordFrames(page);
    await open(page, stack.base);

    // Réglages depuis l'accueil : la taille du texte agrandit l'interface, pas la carte.
    await page.getByTestId('settings-open').click();
    await page.getByTestId('settings-text-2').click();
    const zoom = await page.locator('.hud-layer').evaluate((el) => (el as HTMLElement).style.zoom);
    await page.getByTestId('settings-text-0').click();
    await page.getByTestId('settings-close').click();
    check(zoom === '1.3', `réglages depuis l’accueil : texte très grand (zoom ${zoom})`);

    await page.getByTestId('name').fill('Ana');
    await page.getByTestId('solo-open').click();
    await page.getByTestId('solo-bots').waitFor();
    while ((await page.locator('[data-testid="solo-bots"] > li').count()) < BOTS) {
      await page.getByTestId('solo-add').click();
    }
    check(
      await page.getByTestId('solo-add').isDisabled(),
      `écran solo : ${String(BOTS)} bots, le plus possible (8 joueurs)`,
    );
    await page.getByTestId('solo-start').click();
    await phase(page, 'placement');
    await placeHq(page, { x: VIEWPORT.width * 0.45, y: VIEWPORT.height * 0.45 });
    await page.getByTestId('ready').click();
    await phase(page, 'playing');
    await page
      .waitForFunction(
        (n) => document.querySelectorAll('[data-testid="scoreboard-bot"]').length === n,
        BOTS,
        { timeout: 10_000 },
      )
      .catch(() => undefined);
    check(
      (await page.getByTestId('scoreboard-bot').count()) === BOTS,
      'en partie : 8 joueurs au tableau, dont 7 bots signalés',
    );
    check(await expand(page, frames), 'Ana lance une poussée');

    // Motifs daltoniens : chaque joueur a une pastille à motif distinct dans le tableau.
    await setting(page, 'patterns', 'on');
    const kinds = await page
      .getByTestId('scoreboard')
      .locator('svg[data-pattern]')
      .evaluateAll((items) => items.map((svg) => svg.getAttribute('data-pattern')));
    check(
      new Set(kinds).size === 8,
      `motifs daltoniens : 8 pastilles à motifs distincts (${kinds.join(', ')})`,
    );
    await capture(page, 'huit-partie-motifs');
    await setting(page, 'patterns', 'off');

    await setting(page, 'motion', 'on');
    const reduced = await page.locator('main').getAttribute('data-reduced-motion');
    await setting(page, 'motion', 'off');
    check(reduced === 'true', 'animations réduites : réglage appliqué à l’interface');

    const gameLength =
      (gameConfig.clock.turnsPerGame * gameConfig.clock.realtime.turnSeconds * 1000) / TIME_SCALE;
    await phase(page, 'ended', TIMEOUT + gameLength);
    const ranked = await page.getByTestId('ranking').locator('li').count();
    check(ranked === 8, '36 tours joués à 8 : classement des 8 joueurs');
    await page.getByTestId('end-hide').click();
    check(await page.getByTestId('end-show').isVisible(), '« Voir la carte » replie le classement');

    // Captures comparatives sur la carte finale (rien ne bouge plus).
    await wheel(page, 12);
    const map = await capture(page, 'huit-carte');
    await setting(page, 'patterns', 'on');
    const mapPatterns = await capture(page, 'huit-carte-motifs');
    await setting(page, 'patterns', 'off');
    await wheel(page, -6);
    await capture(page, 'huit-jeu');
    await setting(page, 'patterns', 'on');
    const gamePatterns = await capture(page, 'huit-jeu-motifs');
    await setting(page, 'tilt', 'on');
    await capture(page, 'huit-jeu-motifs-incline');
    await setting(page, 'patterns', 'off');
    await capture(page, 'huit-jeu-incline');
    await setting(page, 'tilt', 'off');
    for (const deficiency of DEFICIENCIES) {
      await simulated(page, map, 'huit-carte', deficiency);
      await simulated(page, mapPatterns, 'huit-carte-motifs', deficiency);
    }
    await simulated(page, gamePatterns, 'huit-jeu-motifs', 'deuteranopia');
    await page.context().close();
  } finally {
    await stopStack(stack);
  }
}

const browser = await chromium.launch({ args: CHROMIUM_ARGS });
let failed = false;
try {
  await eightPlayers();
} catch (error) {
  failed = true;
  console.error(`Après ${elapsed()} :`, error);
} finally {
  await browser.close();
}
if (failed) process.exit(1);
console.log('Test de bout en bout réussi.');
process.exit(0);
