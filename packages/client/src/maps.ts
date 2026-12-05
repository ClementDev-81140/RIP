/**
 * Cartes V2 (damier de zones) côté client : chargement des données de carte JSON et conversion en
 * `SimZoneMap` via `prepareZoneMap`. Les cartes sont les mêmes que celles du serveur.
 */
import { prepareZoneMap, type MapId, type SimZoneMap } from '@rip/shared';
import vaourRaw from '../../mapgen/maps/vaour.json';
import gresigneRaw from '../../mapgen/maps/gresigne.json';
import saintAntoninRaw from '../../mapgen/maps/saint-antonin.json';

/** Données brutes des cartes, par identifiant. */
const RAW: Record<MapId, unknown> = {
  vaour: vaourRaw,
  gresigne: gresigneRaw,
  'saint-antonin': saintAntoninRaw,
};

/** Cartes V2 préparées (damier de zones), chargées une fois. */
const CACHE = new Map<MapId, SimZoneMap>();

/** Charge (et met en cache) la carte V2 demandée. */
export function loadMap(id: MapId): SimZoneMap {
  const cached = CACHE.get(id);
  if (cached !== undefined) return cached;
  const raw = RAW[id];
  const map = prepareZoneMap(raw as Parameters<typeof prepareZoneMap>[0]);
  CACHE.set(id, map);
  return map;
}

export const MAP_IDS: readonly MapId[] = ['vaour', 'gresigne', 'saint-antonin'];

/** Résout l'identifiant de simulation envoyé par le serveur vers la carte du catalogue. */
export function mapIdForGame(id: string): MapId | null {
  return MAP_IDS.find((candidate) => loadMap(candidate).id === id) ?? null;
}

export { DEFAULT_MAP_ID, isMapId } from '@rip/shared';
