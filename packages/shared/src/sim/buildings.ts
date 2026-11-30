/**
 * Bâtiments lourds, structures légères du génie, destruction et terre brûlée (GDD « Bâtiments et
 * structures légères », « Destruction et terre brûlée », « Solidité des structures », jalon M7).
 *
 * - Requêtes sur les bâtiments d'un joueur (effets : recrutement, effectif maximal, poussées,
 *   ferme, marché, dépôt) ;
 * - carte « vivante » (`liveMap`) : la carte de Vaour avec les ponts bâtis (franchissables), les
 *   ponts réels détruits (redevenus rivière) et les barrages routiers (vitesse réduite) ;
 * - étape du tour (`advanceStructures`) : prise des ponts sans garde, démolition par les
 *   bataillons et par le propriétaire, avancement des chantiers ;
 * - passage des bâtiments au nouveau propriétaire d'une cellule (`transferBuildings`).
 */
import { gameConfig } from '../gameConfig.ts';
import type { BattalionType, HeavyBuildingType, TerrainType } from '../types.ts';
import { forEachNeighbor, type SimMap } from './simMap.ts';
import type { BuildingState, GameState, StructureEvent, StructureState } from './state.ts';

export type { StructureEvent };
import type { WorkBuilding, WorkStructure, World } from './world.ts';

const config = gameConfig.buildings;
const EPSILON = 1e-9;

type AnyBuilding = Pick<BuildingState, 'type' | 'owner' | 'level' | 'ruined' | 'cell'>;
type AnyStructure = Pick<StructureState, 'type' | 'owner' | 'progress' | 'cells' | 'natural'>;

/** Distance en cases, diagonales comprises (règle du contact et des chantiers). */
export const chebyshev = (map: Pick<SimMap, 'width'>, a: number, b: number): number =>
  Math.max(
    Math.abs((a % map.width) - (b % map.width)),
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width)),
  );

const euclid = (map: Pick<SimMap, 'width'>, a: number, b: number): number =>
  Math.hypot(
    (a % map.width) - (b % map.width),
    Math.floor(a / map.width) - Math.floor(b / map.width),
  );

/** Bâtiment en service : bâti (niveau ≥ 1), pas en ruine. */
export const isActive = (building: AnyBuilding): boolean => building.level >= 1 && !building.ruined;

/** Structure bâtie (chantier fini). */
export const isBuilt = (structure: Pick<StructureState, 'progress'>): boolean =>
  structure.progress >= 1 - EPSILON;

/** Bâtiments en service d'un joueur, d'un type. */
export function activeOf(
  buildings: readonly AnyBuilding[],
  owner: number,
  type: HeavyBuildingType,
): AnyBuilding[] {
  return buildings.filter((b) => b.owner === owner && b.type === type && isActive(b));
}

/** Effectif maximal des bataillons d'un joueur : 150 avec un camp de niveau 2 (Q2). */
export function maxStrengthFor(buildings: readonly AnyBuilding[], owner: number): number {
  const level2 = activeOf(buildings, owner, 'troopCamp').some((camp) => camp.level >= 2);
  return level2
    ? gameConfig.battalions.maxStrengthWithTroopCampLevel2
    : gameConfig.battalions.maxStrength;
}

/** Types encore verrouillés : génie et artillerie tant que le joueur n'a pas d'atelier. */
export function lockedTypesFor(
  buildings: readonly AnyBuilding[],
  owner: number,
): readonly BattalionType[] {
  return activeOf(buildings, owner, 'workshop').length > 0
    ? []
    : gameConfig.battalions.recruitment.lockedTypes;
}

/** Poussées simultanées : 2, +1 par poste de commandement (2 postes au plus). */
export function maxPushesFor(buildings: readonly AnyBuilding[], owner: number): number {
  const posts = Math.min(
    config.commandPost.maxCount,
    activeOf(buildings, owner, 'commandPost').length,
  );
  return gameConfig.start.simultaneousPushes + posts * config.commandPost.extraPushes;
}

/** Fermes en service d'un joueur (production et plafond de réserve). */
export const farmCount = (buildings: readonly AnyBuilding[], owner: number): number =>
  activeOf(buildings, owner, 'farm').length;

/**
 * Exemplaires d'un type qui comptent pour le facteur ×1,5 : bâtis ou en chantier, pas en ruine
 * (DÉFAUT Q66).
 */
export const copiesOf = (
  buildings: readonly AnyBuilding[],
  owner: number,
  type: HeavyBuildingType,
): number => buildings.filter((b) => b.owner === owner && b.type === type && !b.ruined).length;

/** Prix d'un nouvel exemplaire : coût du premier × 1,5 par exemplaire déjà possédé (GDD). */
export function newBuildingCost(
  buildings: readonly AnyBuilding[],
  owner: number,
  type: HeavyBuildingType,
): number {
  return (
    config.heavy[type].cost * config.sameTypeCostMultiplier ** copiesOf(buildings, owner, type)
  );
}

// ---------------------------------------------------------------------------------------------
// Carte vivante
// ---------------------------------------------------------------------------------------------

const liveCache = new WeakMap<SimMap, { key: string; map: SimMap }>();

/** Cellules de pont réel reliées à `cell` (la travée entière, diagonales comprises). */
export function naturalBridgeCells(map: SimMap, cell: number): number[] {
  if (map.terrain[cell] !== 'bridge') return [];
  const cells = [cell];
  const seen = new Set(cells);
  for (let head = 0; head < cells.length; head++) {
    const at = cells[head] ?? 0;
    const x = at % map.width;
    const y = Math.floor(at / map.width);
    for (let ny = Math.max(0, y - 1); ny <= Math.min(map.height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(map.width - 1, x + 1); nx++) {
        const next = ny * map.width + nx;
        if (!seen.has(next) && map.terrain[next] === 'bridge') {
          seen.add(next);
          cells.push(next);
        }
      }
    }
  }
  return cells.sort((a, b) => a - b);
}

/**
 * Carte de la partie à cet instant : ponts bâtis franchissables (terrain « pont », route), ponts
 * réels détruits redevenus rivière, barrages routiers qui ralentissent (vitesse × 0,4). Même
 * identifiant que la carte de base ; renvoie la carte de base si rien ne change.
 */
export function liveMap(
  map: SimMap,
  state: Pick<GameState, 'structures' | 'brokenBridges'>,
): SimMap {
  const bridges: number[] = [];
  const roadblocks: number[] = [];
  for (const structure of state.structures) {
    if (!isBuilt(structure) || structure.natural) continue;
    if (structure.type === 'bridge') bridges.push(...structure.cells);
    if (structure.type === 'roadblock') roadblocks.push(...structure.cells);
  }
  if (bridges.length === 0 && roadblocks.length === 0 && state.brokenBridges.length === 0) {
    return map;
  }
  const key = `${bridges.join(',')}|${roadblocks.join(',')}|${state.brokenBridges.join(',')}`;
  const cached = liveCache.get(map);
  if (cached?.key === key) return cached.map;
  const terrain: TerrainType[] = [...map.terrain];
  const neutralCost = [...map.neutralCost];
  const isRoad = new Uint8Array(map.isRoad);
  const set = (cell: number, type: TerrainType) => {
    terrain[cell] = type;
    neutralCost[cell] = gameConfig.expansion.neutralCellCost[type];
    isRoad[cell] = type === 'road' || type === 'bridge' ? 1 : 0;
  };
  for (const cell of state.brokenBridges) set(cell, 'river');
  for (const cell of bridges) set(cell, 'bridge');
  let speedFactor: number[] | undefined;
  if (roadblocks.length > 0) {
    speedFactor = new Array<number>(map.size).fill(1);
    for (const cell of roadblocks) speedFactor[cell] = config.roadblock.speedMultiplier;
  }
  const live: SimMap = { ...map, terrain, neutralCost, isRoad, speedFactor };
  liveCache.set(map, { key, map: live });
  return live;
}

// ---------------------------------------------------------------------------------------------
// Effets en combat
// ---------------------------------------------------------------------------------------------

/** Défense ×1,5 à au plus 3 cellules d'un de ses postes fortifiés bâtis (GDD). */
export function fortifiedPostMultiplier(
  world: Pick<World, 'map' | 'structures'>,
  owner: number,
  cell: number,
): number {
  const { radiusCells, defenseMultiplier } = config.fortifiedPost;
  const covered = world.structures.some(
    (s) =>
      s.type === 'fortifiedPost' &&
      s.owner === owner &&
      isBuilt(s) &&
      s.cells.some((c) => euclid(world.map, c, cell) <= radiusCells + EPSILON),
  );
  return covered ? defenseMultiplier : 1;
}

/** Défense ×1,4 au siège d'un lieu dont la cellule porte un mur en bois bâti du défenseur. */
export function wallMultiplier(
  world: Pick<World, 'structures'>,
  placeCell: number,
  owner: number,
): number {
  const walled = world.structures.some(
    (s) =>
      s.type === 'woodenWall' && s.owner === owner && isBuilt(s) && s.cells.includes(placeCell),
  );
  return walled ? config.woodenWall.siegeDefenseMultiplier : 1;
}

// ---------------------------------------------------------------------------------------------
// Revenus et ravitaillement
// ---------------------------------------------------------------------------------------------

/**
 * Revenu des marchés d'un joueur (GDD : +6 par marché, +3 par autre marché relié par route, bonus
 * de liaison plafonné à +9, DÉFAUT Q20). Deux marchés sont reliés s'ils touchent (à une case près)
 * le même tronçon de routes tenues par le joueur.
 */
export function marketIncome(world: World, playerIndex: number): number {
  const markets = activeOf(world.buildings, playerIndex, 'market');
  if (markets.length === 0) return 0;
  const { map } = world;
  const isOwnRoad = (cell: number) =>
    map.isRoad[cell] === 1 && world.owner[cell] === playerIndex + 1;
  const component = new Int32Array(map.size).fill(-1);
  let next = 0;
  for (let start = 0; start < map.size; start++) {
    if (component[start] !== -1 || !isOwnRoad(start)) continue;
    const queue = [start];
    component[start] = next;
    for (let head = 0; head < queue.length; head++) {
      forEachNeighbor(map, queue[head] ?? 0, (n) => {
        if (component[n] === -1 && isOwnRoad(n)) {
          component[n] = next;
          queue.push(n);
        }
      });
    }
    next++;
  }
  const touching = markets.map((market) => {
    const set = new Set<number>();
    const x = market.cell % map.width;
    const y = Math.floor(market.cell / map.width);
    for (let ny = Math.max(0, y - 1); ny <= Math.min(map.height - 1, y + 1); ny++) {
      for (let nx = Math.max(0, x - 1); nx <= Math.min(map.width - 1, x + 1); nx++) {
        const c = component[ny * map.width + nx] ?? -1;
        if (c >= 0) set.add(c);
      }
    }
    return set;
  });
  const { moneyPerTurn, moneyPerLinkedMarket, maxLinkedMarketBonus } = config.market;
  let income = 0;
  touching.forEach((mine, i) => {
    const linked = touching.filter((other, j) => j !== i && [...other].some((c) => mine.has(c)));
    income +=
      moneyPerTurn * cutFactor(world, markets[i]?.cell ?? 0) +
      Math.min(maxLinkedMarketBonus, moneyPerLinkedMarket * linked.length);
  });
  return income;
}

const cutFactor = (world: World, cell: number): number =>
  1 - gameConfig.supply.cutOffProductionLossPerTurn * (world.cutTurns[cell] ?? 0);

/** Un de ses dépôts en service à au plus `depot.radiusCells` de la cellule (DÉFAUT Q68). */
export function nearDepot(
  world: Pick<World, 'map'> & { readonly buildings: readonly AnyBuilding[] },
  owner: number,
  cell: number,
): boolean {
  return activeOf(world.buildings, owner, 'depot').some(
    (depot) => euclid(world.map, depot.cell, cell) <= config.depot.radiusCells + EPSILON,
  );
}

/** Un de ses camps de troupes en service à au plus 3 cellules (renforts, GDD). */
export function nearCamp(
  world: Pick<World, 'map'> & { readonly buildings: readonly AnyBuilding[] },
  owner: number,
  cell: number,
): boolean {
  return activeOf(world.buildings, owner, 'troopCamp').some(
    (camp) =>
      euclid(world.map, camp.cell, cell) <=
      gameConfig.supply.reinforcement.campRadiusCells + EPSILON,
  );
}

// ---------------------------------------------------------------------------------------------
// Étape du tour
// ---------------------------------------------------------------------------------------------

/** Structure (légère) qui couvre une cellule. */
const structureAt = (world: World, cell: number): WorkStructure | undefined =>
  world.structures.find((s) => s.cells.includes(cell));

const buildingAt = (world: World, cell: number): WorkBuilding | undefined =>
  world.buildings.find((b) => b.cell === cell);

/**
 * Cible de démolition d'une cellule : structure légère, bâtiment lourd (pas en ruine), ou pont réel
 * encore debout (une structure « naturelle » est créée à la première attaque).
 */
function demolitionTarget(
  world: World,
  live: SimMap,
  cell: number,
): WorkStructure | WorkBuilding | 'naturalBridge' | null {
  const structure = structureAt(world, cell);
  if (structure) return structure;
  const building = buildingAt(world, cell);
  if (building && !building.ruined) return building;
  // Pont réel encore debout (un pont bâti est trouvé plus haut, comme structure).
  if (live.terrain[cell] === 'bridge') return 'naturalBridge';
  return null;
}

/** Peut-on démolir quelque chose sur cette cellule ? (validation des ordres) */
export function hasDemolitionTarget(world: World, live: SimMap, cell: number): boolean {
  return demolitionTarget(world, live, cell) !== null;
}

/** Retire une structure ; un pont réel détruit redevient rivière. */
function removeStructure(world: World, structure: WorkStructure): void {
  world.structures = world.structures.filter((s) => s !== structure);
  if (structure.natural) {
    for (const cell of structure.cells) {
      if (!world.brokenBridges.includes(cell)) world.brokenBridges.push(cell);
    }
    world.brokenBridges.sort((a, b) => a - b);
  }
}

/** Le bâtiment tombe en ruine : niveau 0, plus de chantier ni de démolition. */
function ruin(building: WorkBuilding): void {
  building.level = 0;
  building.hp = 0;
  building.ruined = true;
  building.buildTurnsLeft = 0;
  building.razing = -1;
}

/**
 * Étape des structures, après les captures du tour : prise des ponts sans garde, démolition par
 * les bataillons, terre brûlée, avancement des chantiers. `engaged` : bataillons qui ont combattu
 * pendant le tour (un chantier attaqué s'interrompt, un bataillon au combat ne démolit pas).
 */
export function advanceStructures(
  world: World,
  live: SimMap,
  engaged: ReadonlySet<number>,
  areHostile: (a: number, b: number) => boolean,
): StructureEvent[] {
  const events: StructureEvent[] = [];
  const { map } = world;

  // 1. Pont sans garde : un bataillon ennemi sur le pont le prend.
  for (const bridge of world.structures) {
    if (bridge.type !== 'bridge' || bridge.natural || !isBuilt(bridge)) continue;
    const near = (radius: number) =>
      world.battalions.filter((b) => bridge.cells.some((c) => chebyshev(map, b.cell, c) <= radius));
    const guards = near(config.bridge.guardRadiusCells).filter(
      (b) => !areHostile(b.owner, bridge.owner),
    );
    if (guards.length > 0) continue;
    const taker = near(0).find((b) => areHostile(b.owner, bridge.owner));
    if (taker) {
      events.push({
        kind: 'captured',
        structure: 'bridge',
        owner: bridge.owner,
        cell: bridge.cells[0] ?? 0,
        by: taker.owner,
      });
      bridge.owner = taker.owner;
      bridge.razing = -1;
    }
  }

  // 2. Démolition par les bataillons (§ Sièges : dégâts par homme et par tour).
  for (const battalion of world.battalions) {
    if (battalion.demolishTarget < 0) continue;
    const target = demolitionTarget(world, live, battalion.demolishTarget);
    if (target === null) {
      battalion.demolishTarget = -1;
      continue;
    }
    if (
      target !== 'naturalBridge' &&
      target.owner >= 0 &&
      target.owner !== battalion.owner &&
      !areHostile(battalion.owner, target.owner)
    ) {
      // Devenu allié ou partenaire de PNA : la démolition s'arrête (GDD § Diplomatie).
      battalion.demolishTarget = -1;
      continue;
    }
    if (engaged.has(battalion.id) || battalion.routed) continue;
    const cells =
      target === 'naturalBridge'
        ? naturalBridgeCells(map, battalion.demolishTarget).filter((c) => !structureAt(world, c))
        : 'cells' in target
          ? target.cells
          : [target.cell];
    if (!cells.some((c) => chebyshev(map, battalion.cell, c) <= 1)) continue;
    const men = battalion.men;
    let damage = 0;
    for (const type of Object.keys(men) as BattalionType[]) {
      damage += men[type] * gameConfig.battalions.types[type].structureDamage;
    }
    if (target !== 'naturalBridge' && 'cells' in target && target.type === 'woodenWall') {
      damage +=
        men.artillery *
        gameConfig.battalions.types.artillery.structureDamage *
        (config.woodenWall.artilleryDamageMultiplier - 1);
    }
    if (damage <= 0) continue;
    let structure: WorkStructure | WorkBuilding;
    if (target === 'naturalBridge') {
      structure = {
        id: world.nextStructureId++,
        type: 'bridge',
        owner: -1,
        cells,
        progress: 1,
        hp: config.durability.bridge,
        builder: -1,
        razing: -1,
        natural: true,
      };
      world.structures.push(structure);
    } else {
      structure = target;
    }
    structure.hp -= damage;
    if ('cells' in structure) {
      if (structure.hp <= EPSILON) {
        removeStructure(world, structure);
        events.push({
          kind: 'destroyed',
          structure: structure.type,
          owner: structure.owner,
          cell: structure.cells[0] ?? 0,
          by: battalion.owner,
        });
      } else {
        events.push({
          kind: 'damaged',
          structure: structure.type,
          owner: structure.owner,
          cell: structure.cells[0] ?? 0,
          by: battalion.owner,
        });
      }
    } else if (structure.level === 0) {
      // Premier chantier, sans solidité : détruit d'un coup.
      world.buildings = world.buildings.filter((b) => b !== structure);
      events.push({
        kind: 'destroyed',
        structure: structure.type,
        owner: structure.owner,
        cell: structure.cell,
        by: battalion.owner,
      });
    } else {
      const level = Math.max(0, Math.ceil(structure.hp / config.heavyDurabilityPerLevel - EPSILON));
      if (level <= 0) {
        ruin(structure);
        events.push({
          kind: 'destroyed',
          structure: structure.type,
          owner: structure.owner,
          cell: structure.cell,
          by: battalion.owner,
        });
      } else {
        if (level < structure.level) {
          events.push({
            kind: 'levelLost',
            structure: structure.type,
            owner: structure.owner,
            cell: structure.cell,
            by: battalion.owner,
          });
        }
        structure.level = level;
      }
    }
  }

  // 3. Terre brûlée : démolition par le propriétaire.
  for (const building of [...world.buildings]) {
    if (building.razing < 0) continue;
    building.razing++;
    if (building.razing < config.razeTurnsPerLevel) continue;
    building.razing = 0;
    building.level = Math.max(0, building.level - 1);
    building.hp = Math.min(building.hp, building.level * config.heavyDurabilityPerLevel);
    if (building.level === 0) {
      ruin(building);
      events.push({
        kind: 'destroyed',
        structure: building.type,
        owner: building.owner,
        cell: building.cell,
        by: building.owner,
      });
    } else {
      events.push({
        kind: 'levelLost',
        structure: building.type,
        owner: building.owner,
        cell: building.cell,
        by: building.owner,
      });
    }
  }
  for (const structure of [...world.structures]) {
    if (structure.razing < 0) continue;
    structure.razing++;
    if (structure.razing >= config.lightRazeTurns[structure.type]) {
      removeStructure(world, structure);
      events.push({
        kind: 'destroyed',
        structure: structure.type,
        owner: structure.owner,
        cell: structure.cells[0] ?? 0,
        by: structure.owner,
      });
    }
  }

  // 4. Chantiers de bâtiments lourds : un tour de moins s'ils sont tenus, reliés et pas attaqués.
  for (const building of world.buildings) {
    if (building.buildTurnsLeft <= 0 || building.owner < 0) continue;
    if (world.owner[building.cell] !== building.owner + 1) continue;
    if ((world.cutTurns[building.cell] ?? 0) > 0) continue;
    const attacked = world.battalions.some(
      (b) => areHostile(b.owner, building.owner) && chebyshev(map, b.cell, building.cell) <= 1,
    );
    if (attacked) continue;
    building.buildTurnsLeft--;
    if (building.buildTurnsLeft === 0) {
      building.level += 1;
      building.ruined = false;
      building.hp = building.level * config.heavyDurabilityPerLevel;
      events.push({
        kind: 'built',
        structure: building.type,
        owner: building.owner,
        cell: building.cell,
        by: -1,
      });
    }
  }

  // 5. Chantiers du génie : vitesse proportionnelle au génie présent (durées pour 100 hommes).
  for (const site of world.structures) {
    if (isBuilt(site) || site.natural) continue;
    const builder = world.battalions.find((b) => b.id === site.builder);
    if (!builder || builder.owner !== site.owner || builder.routed) continue;
    if (engaged.has(builder.id) || builder.path.length > 0) continue;
    const inPlace =
      site.type === 'bridge'
        ? site.cells.some((c) => chebyshev(map, builder.cell, c) <= 1)
        : site.cells.includes(builder.cell);
    if (!inPlace || builder.men.engineers <= 0) continue;
    const rate =
      builder.men.engineers / config.engineerReferenceStrength / config.light[site.type].buildTurns;
    site.progress = Math.min(1, site.progress + rate);
    site.hp = config.durability[site.type] * site.progress;
    if (isBuilt(site)) {
      site.progress = 1;
      site.hp = config.durability[site.type];
      site.builder = -1;
      events.push({
        kind: 'built',
        structure: site.type,
        owner: site.owner,
        cell: site.cells[0] ?? 0,
        by: -1,
      });
    }
  }
  return events;
}

/**
 * Bâtiments d'une cellule qui a changé de main (siège, poussée, capture, territoire coupé) : ils
 * passent au nouveau propriétaire avec un niveau en moins, ou en ruine (GDD § Destruction). Un
 * premier chantier est perdu. Les structures légères (sauf les ponts, pris par un bataillon) suivent
 * leur cellule ; un chantier pris est perdu (DÉFAUT Q66 et Q67).
 */
export function transferBuildings(world: World): StructureEvent[] {
  const events: StructureEvent[] = [];
  for (const building of [...world.buildings]) {
    const owner = (world.owner[building.cell] ?? 0) - 1;
    if (owner === building.owner) continue;
    if (building.level === 0 && !building.ruined) {
      world.buildings = world.buildings.filter((b) => b !== building);
      continue;
    }
    events.push({
      kind: 'captured',
      structure: building.type,
      owner: building.owner,
      cell: building.cell,
      by: owner,
    });
    building.owner = owner;
    building.level = Math.max(0, building.level - config.levelsLostOnCapture);
    building.hp = building.level * config.heavyDurabilityPerLevel;
    building.buildTurnsLeft = 0;
    building.razing = -1;
    if (building.level === 0) building.ruined = true;
  }
  for (const structure of [...world.structures]) {
    if (structure.type === 'bridge' || structure.natural) continue;
    const owner = (world.owner[structure.cells[0] ?? 0] ?? 0) - 1;
    if (owner < 0 || owner === structure.owner) continue;
    if (!isBuilt(structure)) {
      world.structures = world.structures.filter((s) => s !== structure);
      continue;
    }
    events.push({
      kind: 'captured',
      structure: structure.type,
      owner: structure.owner,
      cell: structure.cells[0] ?? 0,
      by: owner,
    });
    structure.owner = owner;
    structure.razing = -1;
  }
  return events;
}

/** Démolitions en cours d'un joueur (bâtiments et structures), pour la limite par tour. */
export const razesOf = (
  state: Pick<GameState, 'buildings' | 'structures'>,
  owner: number,
): number =>
  state.buildings.filter((b) => b.owner === owner && b.razing >= 0).length +
  state.structures.filter((s) => s.owner === owner && s.razing >= 0).length;

/** Une structure bâtie ou un chantier du joueur occupe-t-il cette cellule ? */
export const structureCovers = (structures: readonly AnyStructure[], cell: number): boolean =>
  structures.some((s) => s.cells.includes(cell));
