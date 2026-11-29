/**
 * Sérialisation stable et lisible d'une carte : une ligne de grille par ligne de
 * fichier, un lieu ou un pont par ligne. Même carte, même texte au caractère près.
 */
import type { GameMap } from '@rip/shared';

const json = (value: unknown) => JSON.stringify(value);

function block(items: readonly string[]): string {
  return items.length === 0 ? '[]' : `[\n    ${items.join(',\n    ')}\n  ]`;
}

export function serializeMap(map: GameMap): string {
  const altitudeRows = Array.from({ length: map.height }, (_, y) =>
    map.altitude.slice(y * map.width, (y + 1) * map.width).join(','),
  );
  const meta = JSON.stringify(map.meta, null, 2).replaceAll('\n', '\n  ');
  const fields = [
    `"schemaVersion": ${json(map.schemaVersion)}`,
    `"width": ${json(map.width)}`,
    `"height": ${json(map.height)}`,
    `"cellSizeMeters": ${json(map.cellSizeMeters)}`,
    `"meta": ${meta}`,
    `"places": ${block(map.places.map(json))}`,
    `"bridges": ${block(map.bridges.map(json))}`,
    `"terrain": ${block(map.terrain.map(json))}`,
    `"roads": ${block(map.roads.map(json))}`,
    `"water": ${block(map.water.map(json))}`,
    `"altitude": [\n    ${altitudeRows.join(',\n    ')}\n  ]`,
  ];
  return `{\n  ${fields.join(',\n  ')}\n}\n`;
}
