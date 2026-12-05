/** Après installation du client construit, rouvre et reprend le solo sans aucun réseau.
 * Lancer un serveur de production, puis E2E_URL=http://localhost:4173 pnpm --filter @rip/client e2e:cache.
 * Nécessite Chromium Playwright ; CHROMIUM_PATH permet de choisir un binaire existant.
 */
import { chromium } from 'playwright';

const url = process.env.E2E_URL ?? 'http://localhost:4173/';
const executablePath = process.env.CHROMIUM_PATH;
const browser = await chromium.launch({
  ...(executablePath ? { executablePath } : {}),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
});
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const errors: string[] = [];
try {
  let page = await context.newPage();
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  await page.goto(url);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.close();
  await context.setOffline(true);
  page = await context.newPage();
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  await page.goto(url);
  await page.getByLabel('Partie solo (contre des bots)').check();
  await page.getByRole('button', { name: 'Lancer en solo hors ligne' }).click();
  await page.getByRole('button', { name: 'Lancer la partie', exact: true }).click();
  await page.getByRole('button', { name: /#1/ }).click();
  await page.getByRole('button', { name: 'Valider ma position' }).click();
  await page.locator('canvas').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.getByRole('button', { name: 'Finir le tour' }).click();
  await page.getByText('Tour 1', { exact: true }).waitFor();
  await page.close();
  page = await context.newPage();
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  await page.goto(url);
  await page.getByRole('button', { name: 'Reprendre le solo hors ligne' }).click();
  await page.getByText('Tour 1', { exact: true }).waitFor();
  await page.locator('canvas').waitFor({ timeout: 30000 });
  await page.getByRole('button', { name: 'Finir le tour' }).click();
  await page.getByText('Tour 2', { exact: true }).waitFor();
  if (errors.length > 0) throw new Error(errors.join('\n'));
  console.log('HL2 : client rouvert, partie créée et reprise sans réseau, deux tours validés.');
} finally {
  await browser.close();
}
