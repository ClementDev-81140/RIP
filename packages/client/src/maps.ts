/**
 * Cartes du client (jalon M10-bis) : la carte et ses bâtiments pour la scène, la vignette de
 * l'écran de création. Le salon dit sa carte par son identifiant (`RoomView.map`) ; les trois
 * cartes sont livrées avec le client (environ 70 ko compressés à elles trois).
 */
import {
  MAP_IDS,
  mapCapacity,
  mapSideKm,
  type BuildingLayer,
  type GameMap,
  type MapId,
} from '@rip/shared';
import gresigneThumbnail from './assets/maps/gresigne.png';
import saintAntoninThumbnail from './assets/maps/saint-antonin.png';
import vaourThumbnail from './assets/maps/vaour.png';
import gresigneBuildings from '../../mapgen/maps/gresigne-buildings.json';
import gresigneMap from '../../mapgen/maps/gresigne.json';
import saintAntoninBuildings from '../../mapgen/maps/saint-antonin-buildings.json';
import saintAntoninMap from '../../mapgen/maps/saint-antonin.json';
import vaourBuildings from '../../mapgen/maps/vaour-buildings.json';
import vaourMap from '../../mapgen/maps/vaour.json';

export interface MapBundle {
  readonly id: MapId;
  readonly map: GameMap;
  readonly buildings: BuildingLayer;
  /** Vignette : un pixel par cellule (`pnpm preview:png <carte> --miniature`). */
  readonly thumbnail: string;
}

export const MAP_BUNDLES: Readonly<Record<MapId, MapBundle>> = {
  vaour: {
    id: 'vaour',
    map: vaourMap as GameMap,
    buildings: vaourBuildings as unknown as BuildingLayer,
    thumbnail: vaourThumbnail,
  },
  'saint-antonin': {
    id: 'saint-antonin',
    map: saintAntoninMap as GameMap,
    buildings: saintAntoninBuildings as unknown as BuildingLayer,
    thumbnail: saintAntoninThumbnail,
  },
  gresigne: {
    id: 'gresigne',
    map: gresigneMap as GameMap,
    buildings: gresigneBuildings as unknown as BuildingLayer,
    thumbnail: gresigneThumbnail,
  },
};

/** Carte montrée sans salon (accueil) : celle du GDD. */
export const HOME_MAP: MapId = 'vaour';

/** Nom affiché d'une carte : celui du fichier (« Forêt de la Grésigne »). */
export const mapName = (id: MapId): string => MAP_BUNDLES[id].map.meta.name;

/** Lieu clé de la carte (type `vaour` dans le fichier, DÉFAUT Q89) : son nom. */
export const keyPlaceName = (map: GameMap): string =>
  map.places.find((place) => place.type === 'vaour')?.name ?? 'le lieu clé';

const kmFormat = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

/** « 3,5 × 3,5 km ». */
export const mapSizeText = (id: MapId): string => {
  const side = kmFormat.format(mapSideKm(id));
  return `${side} × ${side} km`;
};

/** « 2 à 4 joueurs » : le nombre conseillé (DÉFAUT Q90), qui borne aussi le salon (Q92). */
export const advisedPlayersText = (id: MapId): string => `2 à ${String(mapCapacity(id))} joueurs`;

export { MAP_IDS };
