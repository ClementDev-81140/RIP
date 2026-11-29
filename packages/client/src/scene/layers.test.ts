import { Container } from 'pixi.js';
import { describe, expect, it } from 'vitest';
import gdd from '../../../../docs/GDD.md?raw';
import { LAYERS, createLayers } from './layers.ts';

/** Noms de la première colonne du tableau « Couches, de bas en haut » du GDD. */
function gddLayerNames(): string[] {
  const section = gdd.split('### Couches, de bas en haut')[1] ?? '';
  const table = section.split('\n\n').find((block) => block.trimStart().startsWith('|')) ?? '';
  return table
    .split('\n')
    .slice(2)
    .map((row) => row.split('|')[1]?.trim() ?? '')
    .filter((name) => name !== '');
}

describe('couches de la scène', () => {
  it('suivent le tableau « Couches » du GDD, ligne par ligne et dans le même ordre', () => {
    expect(gddLayerNames()).toHaveLength(11);
    expect(LAYERS.map((layer) => layer.gddName)).toEqual(gddLayerNames());
  });

  it('sont empilées dans cet ordre dans la scène', () => {
    const stage = new Container();
    const layers = createLayers(stage);
    expect(stage.children.map((child) => child.label)).toEqual(LAYERS.map((layer) => layer.id));
    expect(stage.getChildIndex(layers.roads)).toBeLessThan(stage.getChildIndex(layers.territories));
    expect(stage.getChildIndex(layers.places)).toBeGreaterThan(
      stage.getChildIndex(layers.territories),
    );
  });
});
