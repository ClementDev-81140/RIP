export * from './types.ts';
export { gameConfig } from './gameConfig.ts';
export type { GameConfig, MovementClass } from './gameConfig.ts';
export { createRng } from './rng.ts';
export type { Rng } from './rng.ts';
export { deepFreeze } from './deepFreeze.ts';
export {
  DEFAULT_MAP_ID,
  MAP_IDS,
  isMapId,
  isPlayerColor,
  isTurnSeconds,
  mapCapacity,
  mapSideKm,
} from './maps.ts';
export type { MapId } from './maps.ts';
export {
  EMPTY_CELL_CODE,
  MAP_PLACE_TYPES,
  MAP_SCHEMA_VERSION,
  ROAD_CLASSES,
  ROAD_CODES,
  TERRAIN_CODES,
  WATER_CODES,
  WATER_TYPES,
  getAltitude,
  getTerrain,
} from './map/gameMap.ts';
export type {
  GameMap,
  MapMeta,
  MapPlace,
  MapPlaceType,
  MapSource,
  RoadClass,
  WaterType,
} from './map/gameMap.ts';
export { BUILDING_LAYER_SCHEMA_VERSION } from './map/buildingLayer.ts';
export type { BuildingLayer, BuildingRect } from './map/buildingLayer.ts';
export { validateGameMap } from './map/validateGameMap.ts';

// Simulation V2 (damier de zones, GDD v2).
export * from './sim/index.ts';

// Protocole, vue et validation V2 (damier de zones).
export * from './net/protocol.ts';
export * from './net/roomProtocol.ts';
export * from './net/phrases.ts';
export { parseClientMessage } from './net/validate.ts';
export { approximateStrength, decodeRuns, viewFor, zoneCountOf, zoneShareOf } from './net/view.ts';
