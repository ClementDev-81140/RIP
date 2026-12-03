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
export * from './sim/index.ts';
export * from './net/protocol.ts';
export * from './net/phrases.ts';
export { cleanPlayerName, isRoomId, parseClientMessage } from './net/validate.ts';
export { decodeRuns, encodeRuns, viewFor } from './net/view.ts';
// Protocole, vue et validation V2 (damier de zones) — exports sélectifs pour éviter les collisions
// avec les types v1 conservés (GameMode, BotProfile, RoomOptions, RoomPhase, RoomView).
export {
  CLIENT_EVENT_V2,
  PROTOCOL_VERSION_V2,
  SERVER_EVENT_V2,
} from './net/protocolV2.ts';
export type {
  AllyBattalionViewV2,
  BuildingViewV2,
  ChatViewV2,
  ClientMessageV2,
  ClientMessageV2Type,
  DiplomacyViewV2,
  GamePlayerViewV2,
  GameViewV2,
  OwnBattalionViewV2,
  OwnLimitsViewV2,
  OwnViewV2,
  PendingOrderViewV2,
  PlaceViewV2,
  RoomView as RoomViewV2,
  ServerErrorCode as ServerErrorCodeV2,
  ServerMessageV2,
  SeenBattalionViewV2,
  StartView,
  StructureViewV2,
} from './net/protocolV2.ts';
export { approximateStrength, viewForV2, zoneCountOf, zoneShareOf } from './net/viewV2.ts';
export { parseClientMessageV2 } from './net/validateV2.ts';
