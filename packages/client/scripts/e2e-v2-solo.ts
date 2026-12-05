// Parcours navigateur V2 : serveur Vite en cours, MAP=vaour|saint-antonin|gresigne.
// Seuls les propriétaires publics et les bataillons du joueur sont lus dans la sauvegarde ;
// chaque déplacement est envoyé par les boutons ordinaires de l'interface.
import { chromium } from 'playwright';
import { isMapId, type GameState, type SimZoneMap } from '@rip/shared';
import type { StoredRoom } from '../../server/src/store.ts';
const browser = await chromium.launch({
  headless: true,
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader'],
});
const mapId = process.env.MAP ?? 'gresigne';
if (!isMapId(mapId)) throw new Error('Carte inconnue');
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
await context.route('**/socket.io/**', (r) => r.abort());
await context.routeWebSocket('**/socket.io/**', (s) => s.close());
const page = await context.newPage();
const errors: string[] = [];
page.on('pageerror', (e) => errors.push(e.message));
try {
  await page.goto(process.env.RIP_E2E_URL ?? 'http://127.0.0.1:5173');
  await page.getByLabel('Carte').selectOption(mapId);
  await page.getByLabel('Partie solo (contre des bots)').check();
  await page.getByLabel('Bots', { exact: true }).fill('1');
  await page.getByLabel('Personnalité').selectOption('warmonger');
  await page.getByRole('button', { name: 'Lancer en solo hors ligne' }).click();
  await page.getByRole('button', { name: 'Lancer la partie', exact: true }).click();
  await page.getByRole('button', { name: /#1/ }).click();
  await page.getByRole('button', { name: 'Valider ma position' }).click();
  await page.locator('canvas').waitFor();
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  const info = await page.evaluate(async (id) => {
    // Vite résout cette URL dans le navigateur, pas dans le projet TypeScript des scripts.
    // @ts-expect-error URL Vite uniquement disponible à l'exécution
    const module = (await import('/src/maps.ts')) as { loadMap: (id: string) => SimZoneMap };
    const m = module.loadMap(id);
    return { width: m.width, passable: Array.from(m.passable) };
  }, mapId);
  const width = info.width,
    cell = Math.floor((width * 48 - 2 * (width + 1)) / width),
    total = width * (cell + 2) + 2,
    scale = Math.min(1280 / total, 900 / total, 1),
    ox = (1280 - total * scale) / 2,
    oy = (900 - total * scale) / 2;
  const passable = info.passable;
  let sent = 0,
    turn = 0;
  for (
    ;
    turn < 600 && !(await page.getByRole('heading', { name: 'Partie terminée' }).count());
    turn++
  ) {
    const state = await page.evaluate(
      () =>
        (
          JSON.parse(localStorage.getItem('rip.v2.solo.turn') ?? 'null') as {
            turn: { state: GameState };
          } | null
        )?.turn.state,
    );
    if (!state) throw Error('Sauvegarde de tour absente');
    const reserved = new Set<number>();
    for (const unit of state.battalions.filter(
      (u) =>
        u.owner === 0 &&
        !u.routed &&
        u.path.length === 0 &&
        !state.disputed.some((d) => d.battalions.includes(u.id)),
    )) {
      const dist = (z: number) =>
        Math.abs((z % width) - (unit.zone % width)) +
        Math.abs(Math.floor(z / width) - Math.floor(unit.zone / width));
      const targets = passable
        .map((_, z) => z)
        .filter((z) => passable[z] === 1 && state.owner[z] === 0 && !reserved.has(z))
        .sort((a, b) => dist(a) - dist(b) || a - b);
      if (!targets.length) continue;
      const button = page.getByRole('button', {
        name: new RegExp(`^Bataillon ${String(unit.id)} ·`),
      });
      if (!(await button.count())) continue;
      await button.evaluate((el) => {
        (el as HTMLElement).click();
      });
      for (const zone of targets.slice(0, 6)) {
        const x = ox + (2 + (zone % width) * (cell + 2) + cell / 2) * scale,
          y = oy + (2 + Math.floor(zone / width) * (cell + 2) + cell / 2) * scale;
        await page.locator('canvas').dispatchEvent('click', { clientX: x, clientY: y });
        const move = page.getByRole('button', { name: 'Déplacer ici' });
        if (!(await move.count())) continue;
        await move.evaluate((el) => {
          (el as HTMLElement).click();
        });
        await page.waitForTimeout(5);
        const pending = await page.evaluate(
          () =>
            (JSON.parse(localStorage.getItem('rip.v2.solo.room') ?? 'null') as StoredRoom | null)
              ?.pending ?? [],
        );
        if (
          pending.some(
            (o) => o.type === 'move' && o.battalion === unit.id && o.destination === zone,
          )
        ) {
          reserved.add(zone);
          sent++;
          break;
        }
      }
    }
    await page.getByRole('button', { name: 'Finir le tour' }).evaluate((el) => {
      (el as HTMLElement).click();
    });
    await page.waitForTimeout(10);
    if ((turn + 1) % 25 === 0) console.log('TOUR', turn + 1, 'ORDRES', sent);
  }
  if (!(await page.getByRole('heading', { name: 'Partie terminée' }).count()))
    throw Error(`Pas de victoire après ${String(turn)} tours et ${String(sent)} ordres`);
  if (sent === 0) throw Error('Aucun ordre de déplacement accepté');
  console.log('RESULTAT', mapId, turn, 'ordres', sent, await page.getByRole('dialog').innerText());
  if (errors.length) throw Error(errors.join('; '));
} catch (e) {
  console.log('PAGE', await page.locator('body').innerText(), 'ERREURS', errors);
  throw e;
} finally {
  await browser.close();
}
