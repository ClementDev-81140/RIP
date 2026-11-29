/**
 * Couches de la scène, de bas en haut : une par ligne du tableau « Couches, de bas en haut »
 * du GDD (§ Rendu visuel et interface), dans le même ordre.
 */
import { Container } from 'pixi.js';

export const LAYERS = [
  { id: 'background', gddName: 'Fond' },
  { id: 'relief', gddName: 'Relief' },
  { id: 'forests', gddName: 'Forêts' },
  { id: 'water', gddName: 'Rivières et ponts' },
  { id: 'roads', gddName: 'Routes' },
  { id: 'territories', gddName: 'Territoires' },
  { id: 'places', gddName: 'Lieux et bâtiments' },
  { id: 'structures', gddName: 'Structures légères' },
  { id: 'battalions', gddName: 'Bataillons' },
  { id: 'orders', gddName: 'Ordres' },
  { id: 'fog', gddName: 'Brouillard' },
] as const;

export type LayerId = (typeof LAYERS)[number]['id'];

/** Crée les conteneurs des couches dans `parent`, dans l'ordre du GDD. */
export function createLayers(parent: Container): Record<LayerId, Container> {
  const entries = LAYERS.map(({ id }) => {
    const layer = new Container({ label: id });
    parent.addChild(layer);
    return [id, layer] as const;
  });
  return Object.fromEntries(entries) as Record<LayerId, Container>;
}
