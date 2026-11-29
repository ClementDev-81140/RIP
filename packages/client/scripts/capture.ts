/**
 * Captures automatiques du client (jalon M3) et mesure d'images par seconde.
 *
 *   pnpm --filter @rip/client capture          → docs/refs/rendu/client-zoom.png et client-complete.png
 *   pnpm --filter @rip/client capture --fps    → mesure en déplacement continu, sans capture
 *   pnpm --filter @rip/client capture --fps --gpu   → idem avec le GPU de la machine (fenêtre visible)
 *
 * Démarre le serveur de développement Vite, ouvre Chromium sans fenêtre (Playwright) dans une
 * fenêtre de 1400 × 1400 comme les maquettes, attend la première image de la scène puis capture.
 * Par défaut, WebGL passe par SwiftShader (rendu logiciel, sans GPU) : les images par seconde
 * mesurées ainsi sont un plancher, pas celles d'un portable. `--gpu` ouvre une vraie fenêtre de
 * Chromium sur le GPU de la machine.
 */
import { fileURLToPath } from 'node:url';
import { chromium, type Page } from 'playwright';
import { createServer } from 'vite';

const clientDir = fileURLToPath(new URL('..', import.meta.url));
const outputDir = fileURLToPath(new URL('../../../docs/refs/rendu/', import.meta.url));
const SIZE = 1400;
const measureFps = process.argv.includes('--fps');
const useGpu = process.argv.includes('--gpu');

async function openView(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await page.waitForSelector('[data-testid="map"][data-ready="true"]', { timeout: 120_000 });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  // Deux images de plus pour que les textes et les textures soient à l'écran.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve();
          });
        });
      }),
  );
}

/** Glisse la carte en continu pendant `seconds` et mesure l'intervalle entre deux images. */
async function measurePanning(page: Page, seconds: number) {
  return page.evaluate(async (duration) => {
    const canvas = document.querySelector('canvas');
    if (canvas === null) throw new Error('Canevas introuvable.');
    const rect = canvas.getBoundingClientRect();
    const event = (type: string, x: number, y: number) =>
      new PointerEvent(type, {
        pointerId: 1,
        bubbles: true,
        clientX: rect.left + x,
        clientY: rect.top + y,
        pointerType: 'mouse',
        isPrimary: true,
      });
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    canvas.dispatchEvent(event('pointerdown', cx, cy));
    const intervals: number[] = [];
    await new Promise<void>((resolve) => {
      let start = 0;
      let previous = 0;
      const frame = (now: number) => {
        if (start === 0) start = now;
        else intervals.push(now - previous);
        previous = now;
        const t = (now - start) / 1000;
        // Cercle de 150 px de rayon : la vue reste autour de Vaour, sans buter sur les bords.
        canvas.dispatchEvent(
          event('pointermove', cx + 150 * Math.cos(t * 2), cy + 150 * Math.sin(t * 2)),
        );
        if (t < duration) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    canvas.dispatchEvent(event('pointerup', cx, cy));
    const sorted = [...intervals].sort((a, b) => a - b);
    const mean = intervals.reduce((a, b) => a + b, 0) / intervals.length;
    return {
      frames: intervals.length,
      meanFps: 1000 / mean,
      medianMs: sorted[Math.floor(sorted.length / 2)] ?? 0,
      p95Ms: sorted[Math.floor(sorted.length * 0.95)] ?? 0,
    };
  }, seconds);
}

const server = await createServer({
  root: clientDir,
  logLevel: 'warn',
  server: { port: 0, host: '127.0.0.1' },
});
await server.listen();
const base = server.resolvedUrls?.local[0];
if (base === undefined) throw new Error('Adresse du serveur Vite introuvable.');

const browser = await chromium.launch(
  useGpu
    ? { headless: false }
    : {
        args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
      },
);
try {
  const page = await browser.newPage({
    viewport: { width: SIZE, height: SIZE },
    deviceScaleFactor: 1,
  });
  page.on('pageerror', (error) => {
    console.error(`Erreur de la page : ${error.message}`);
  });
  const renderer = await page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl === null) return 'WebGL 2 indisponible';
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  });
  console.log(`Rendu WebGL : ${renderer}`);
  if (measureFps) {
    for (const [label, query] of [
      ['vue de jeu', ''],
      ['vue complète', '?vue=complete'],
    ] as const) {
      await openView(page, `${base}${query}`);
      const result = await measurePanning(page, 6);
      console.log(
        `${label} : ${result.meanFps.toFixed(1)} images/s en moyenne sur ${String(result.frames)} images ` +
          `(médiane ${result.medianMs.toFixed(1)} ms, 95e centile ${result.p95Ms.toFixed(1)} ms)`,
      );
    }
  } else {
    await openView(page, base);
    await page.screenshot({ path: `${outputDir}client-zoom.png` });
    await openView(page, `${base}?vue=complete`);
    await page.screenshot({ path: `${outputDir}client-complete.png` });
    console.log(`Captures écrites dans ${outputDir} (client-zoom.png, client-complete.png).`);
  }
} finally {
  await browser.close();
  await server.close();
}
