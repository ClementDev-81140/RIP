import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gameConfig } from '@rip/shared';
import { generateBuildingsText, generateMapText } from './generate.ts';
import { MAP_DEFINITIONS, MAP_IDS, buildingsFileOf, mapFileOf, rawDirOf } from './maps.ts';
import { RAW_FILES } from './raw.ts';

/** Saint-Antonin compte 1 584 bâtiments à grouper : la génération prend quelques secondes. */
const SLOW = 120_000;

/** Bâtiments de chaque carte après fusion des blocs qui se chevauchent. */
const BUILDINGS: Record<(typeof MAP_IDS)[number], number> = {
  // 713 empreintes téléchargées ; après fusion des blocs qui se chevauchent, 469 dans la grille.
  vaour: 469,
  // 1 581 empreintes ; 938 blocs dans la grille.
  'saint-antonin': 938,
  // 7 empreintes ; 5 blocs dans la grille.
  gresigne: 5,
};

for (const id of MAP_IDS) {
  const definition = MAP_DEFINITIONS[id];
  const rawDir = rawDirOf(id);
  const { widthCells, heightCells } = gameConfig.maps[id];

  describe(`génération de ${id}.json à partir des données brutes commitées`, () => {
    it(
      `produit une carte valide de ${String(widthCells)} × ${String(heightCells)} cellules de 25 m`,
      async () => {
        const { map } = await generateMapText(rawDir, definition);
        expect(map.width).toBe(widthCells);
        expect(map.height).toBe(heightCells);
        expect(map.cellSizeMeters).toBe(gameConfig.map.cellSizeMeters);
        expect(map.meta.name).toBe(definition.name);
      },
      SLOW,
    );

    it(
      'produit deux fois le même texte, identique au fichier commité',
      async () => {
        const first = await generateMapText(rawDir, definition);
        const second = await generateMapText(rawDir, definition);
        expect(second.text).toBe(first.text);
        expect(await readFile(mapFileOf(id), 'utf8')).toBe(first.text);
      },
      SLOW,
    );

    it(
      'reste compacte (moins de 500 Ko) et sous 5 Mo de données brutes',
      async () => {
        expect((await stat(mapFileOf(id))).size).toBeLessThan(500 * 1024);
        const sizes = await Promise.all(
          Object.values(RAW_FILES).map(async (file) => (await stat(join(rawDir, file))).size),
        );
        expect(sizes.reduce((a, b) => a + b, 0)).toBeLessThan(5 * 1024 * 1024);
      },
      SLOW,
    );

    it(
      'produit deux fois la même couche de bâtiments, identique au fichier commité',
      async () => {
        const first = await generateBuildingsText(rawDir);
        expect(await generateBuildingsText(rawDir)).toBe(first);
        expect(await readFile(buildingsFileOf(id), 'utf8')).toBe(first);
        const layer = JSON.parse(first) as { buildings: number[][] };
        expect(layer.buildings).toHaveLength(BUILDINGS[id]);
        expect(
          layer.buildings.every(
            ([, x = -1, y = -1]) => x >= 0 && x < widthCells && y >= 0 && y < heightCells,
          ),
        ).toBe(true);
      },
      SLOW,
    );
  });
}
