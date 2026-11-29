/**
 * Passage de la vue envoyée par le serveur aux données de la scène : propriétaires recodés en
 * couleurs de joueur, QG et poussées. Aucune règle de jeu : de la mise en forme.
 */
import {
  decodeRuns,
  type CellCoord,
  type GameView,
  type PendingOrderView,
  type RoomView,
} from '@rip/shared';
import type { PushMarker, SceneMarkers } from '../scene/markers.ts';
import { pushOrigin } from '../scene/markers.ts';

/** Couleur (1 à 8) de chaque joueur de la partie, dans l'ordre de `view.players`. */
export function playerColors(view: GameView, room: RoomView): number[] {
  return view.players.map((player) => {
    const color = room.players.find((p) => p.id === player.id)?.color ?? 0;
    return color + 1;
  });
}

/**
 * Propriétaires pour la scène : `owner[i]` (indice de joueur + 1) devient la couleur du joueur
 * (1 à 8). `null` si la vue est incohérente avec la taille de la carte.
 */
export function sceneOwners(view: GameView, colors: readonly number[], size: number) {
  const owners = decodeRuns(view.ownerRuns, size);
  if (owners === null) return null;
  for (let i = 0; i < owners.length; i++) {
    const owner = owners[i] ?? 0;
    if (owner > 0) owners[i] = colors[owner - 1] ?? 0;
  }
  return owners;
}

const coord = (cell: number, width: number): CellCoord => ({
  x: cell % width,
  y: Math.floor(cell / width),
});

/** QG de tous les joueurs, poussées en cours de tous, et ses propres ordres en attente. */
export function sceneMarkers(
  view: GameView,
  colors: readonly number[],
  owners: Uint8Array,
  width: number,
  pending: readonly PendingOrderView[],
): SceneMarkers {
  const pushes: PushMarker[] = [];
  const addPush = (player: number, to: CellCoord, isPending: boolean) => {
    const from = pushOrigin(owners, width, player, to);
    if (from) pushes.push({ from, to, player, pending: isPending });
  };
  view.players.forEach((player, i) => {
    const color = colors[i] ?? 0;
    for (const push of player.pushes) addPush(color, coord(push.targetCell, width), false);
  });
  const ownColor = view.own ? (colors[view.own.index] ?? 0) : 0;
  for (const order of pending) {
    if (order.type === 'expand') addPush(ownColor, order.target, true);
  }
  return {
    hqs: view.players.map((player, i) => ({
      cell: coord(player.hqCell, width),
      player: colors[i] ?? 0,
    })),
    pushes,
    candidate: null,
  };
}
