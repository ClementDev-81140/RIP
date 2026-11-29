import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { gameConfig } from '@rip/shared';
import { generateBuildingsText, generateMapText } from './generate.ts';
import { RAW_FILES } from './raw.ts';

const packageDir = fileURLToPath(new URL('..', import.meta.url));
const rawDir = join(packageDir, 'data/raw');
const mapFile = join(packageDir, 'maps/vaour.json');
const buildingsFile = join(packageDir, 'maps/vaour-buildings.json');

describe('génération de vaour.json à partir des données brutes commitées', () => {
  it('produit une carte valide de 140 × 140 cellules de 25 m', async () => {
    const { map } = await generateMapText(rawDir);
    expect(map.width).toBe(gameConfig.map.widthCells);
    expect(map.height).toBe(gameConfig.map.heightCells);
    expect(map.cellSizeMeters).toBe(gameConfig.map.cellSizeMeters);
  });

  it('produit deux fois le même texte, identique au fichier commité', async () => {
    const first = await generateMapText(rawDir);
    const second = await generateMapText(rawDir);
    expect(second.text).toBe(first.text);
    expect(await readFile(mapFile, 'utf8')).toBe(first.text);
  });

  it('reste compacte (moins de 500 Ko) et sous 5 Mo de données brutes', async () => {
    expect((await stat(mapFile)).size).toBeLessThan(500 * 1024);
    const sizes = await Promise.all(
      Object.values(RAW_FILES).map(async (file) => (await stat(join(rawDir, file))).size),
    );
    expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(5 * 1024 * 1024);
  });

  it('produit deux fois la même couche de bâtiments, identique au fichier commité', async () => {
    const first = await generateBuildingsText(rawDir);
    expect(await generateBuildingsText(rawDir)).toBe(first);
    expect(await readFile(buildingsFile, 'utf8')).toBe(first);
    const layer = JSON.parse(first) as { buildings: number[][] };
    // 713 empreintes téléchargées ; après fusion des blocs qui se chevauchent, 469 dans la grille.
    expect(layer.buildings).toHaveLength(469);
    expect(
      layer.buildings.every(([, x = -1, y = -1]) => x >= 0 && x < 140 && y >= 0 && y < 140),
    ).toBe(true);
  });
});
