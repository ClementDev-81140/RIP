export { applyOrder } from './orders.ts';
export {
  dominantType,
  emptyComposition,
  recruitCost,
  speedOn,
  strength,
  upkeep,
  visionRange,
} from './battalions.ts';
export { areHostile, artilleryLossShare, isFlanked, simplePower } from './combat.ts';
export { freshCombatFields } from './battalionOrders.ts';
export {
  bridgeSpan,
  buildQuote,
  lightQuote,
  type BuildSiteState,
  type EngineerBattalion,
} from './buildingOrders.ts';
export {
  activeOf,
  copiesOf,
  isActive,
  isBuilt,
  liveMap,
  lockedTypesFor,
  maxPushesFor,
  maxStrengthFor,
  naturalBridgeCells,
  newBuildingCost,
  razesOf,
  structureCovers,
} from './buildings.ts';
export { defaultWithdraw, isWithdrawCondition } from './retreat.ts';
export { findPath, pathTurns, stepTurns } from './pathfinding.ts';
export {
  battalionViewers,
  garrisonViewers,
  seenBy,
  sees,
  visibleCells,
  viewerReach,
} from './vision.ts';
export type { Viewer } from './vision.ts';
export { createGame, hqSiteError } from './createGame.ts';
export type { HqSiteError } from './createGame.ts';
export { autoPlaceHqs, canPlaceHq } from './placement.ts';
export { hashState, runGame } from './replay.ts';
export type { GameSetup, OrderScript, ReplayResult } from './replay.ts';
export {
  cellCoord,
  cellDistance,
  cellIndex,
  forEachNeighbor,
  isInside,
  prepareMap,
} from './simMap.ts';
export type { SimMap, SimPlace } from './simMap.ts';
export { GAME_STATE_VERSION } from './state.ts';
export type {
  BattalionOrder,
  BattalionState,
  BattalionCombatReport,
  BattalionTrack,
  BuildingOrder,
  BuildingState,
  BuildLightOrder,
  BuildOrder,
  CancelOrder,
  CombatOutcome,
  DemolishOrder,
  StructureEvent,
  StructureState,
  CombatReport,
  GameOptions,
  SiegeReport,
  WithdrawCondition,
  WithdrawOrder,
  Composition,
  ExpandOrder,
  MergeOrder,
  MoveOrder,
  PostureOrder,
  RecruitOrder,
  SplitOrder,
  GameState,
  Order,
  OrderError,
  OrderErrorCode,
  OrderResult,
  PlaceState,
  PlayerSetup,
  PlayerState,
  PushState,
  RejectedOrder,
  SetupError,
  SetupErrorCode,
  SetupResult,
  TurnResult,
  AnswerPactOrder,
  BreakMode,
  BreakPactOrder,
  DiplomacyOrder,
  DiplomacyState,
  GameOutcome,
  GraceState,
  ModifierState,
  PactKind,
  PactProposal,
  Pact,
  PairTimer,
  ProposePactOrder,
  PublicEvent,
  RankingEntry,
  Relation,
  TradeOrder,
  VictoryReason,
} from './state.ts';
export {
  reserveCap,
  reserveCapFor,
  territoryCells,
  territoryShare,
  trophyHqs,
  trophyRecruitDiscount,
  victoryThreshold,
} from './territory.ts';
export { isGameOver, nextThreshold, ranking } from './victory.ts';
export {
  alliesOf,
  allowancesFor,
  friendlyIn,
  hostileIn,
  modifiersOf,
  pactOf,
  relationOf,
  setInactive,
} from './diplomacy.ts';
export { advanceTurn } from './turn.ts';
