/**
 * Bâtiments et structures côté client (jalon M7) : catalogue du menu de construction (nom, coût,
 * durée, effet), cellules où bâtir, cibles d'un pont, données de dessin des bâtiments et des
 * structures, journal des chantiers. Le serveur reste seul juge : ces fonctions n'affichent que
 * ce que la vue permet de savoir, et un ordre refusé revient avec sa raison.
 */
import {
  bridgeSpan,
  gameConfig,
  HEAVY_BUILDING_TYPES,
  isActive,
  LIGHT_STRUCTURE_TYPES,
  liveMap,
  newBuildingCost,
  type BuildingView,
  type GameView,
  type HeavyBuildingType,
  type LightStructureType,
  type OwnBattalionView,
  type PendingOrderView,
  type SimMap,
  type StructureEvent,
  type StructureState,
  type StructureView,
} from '@rip/shared';
import type { CombatLine, CombatNames } from './combatView.ts';

const B = gameConfig.buildings;
const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });

export const HEAVY_NAMES: Record<HeavyBuildingType, string> = {
  market: 'Marché',
  farm: 'Ferme',
  depot: 'Dépôt',
  troopCamp: 'Camp de troupes',
  workshop: 'Atelier',
  commandPost: 'Poste de commandement',
};

export const LIGHT_NAMES: Record<LightStructureType, string> = {
  fortifiedPost: 'Poste fortifié',
  roadblock: 'Barrage routier',
  woodenWall: 'Mur en bois',
  bridge: 'Pont',
};

/** Effet en une ligne, tiré de la configuration (GDD § Bâtiments lourds, § Structures légères). */
export const HEAVY_EFFECTS: Record<HeavyBuildingType, string> = {
  market: `+${String(B.market.moneyPerTurn)} Argent par tour, +${String(B.market.moneyPerLinkedMarket)} par marché relié par route`,
  farm: `+${String(B.farm.troopsPerTurn)} troupes par tour, réserve +${String(B.farm.reserveCapBonus)}`,
  depot: `Entretien −${String(B.depot.upkeepReduction * 100)} % et ravitaillement à ${String(B.depot.radiusCells)} cellules`,
  troopCamp: `Recrutement ici, −${String(B.troopCamp.recruitCostReduction * 100)} % ; niveau 2 : ${String(gameConfig.battalions.maxStrengthWithTroopCampLevel2)} hommes`,
  workshop: 'Déverrouille le génie et l’artillerie',
  commandPost: `+${String(B.commandPost.extraPushes)} poussée simultanée (${String(B.commandPost.maxCount)} postes au plus)`,
};

export const LIGHT_EFFECTS: Record<LightStructureType, string> = {
  fortifiedPost: `Défense ×${decimal.format(B.fortifiedPost.defenseMultiplier)} à ${String(B.fortifiedPost.radiusCells)} cellules`,
  roadblock: `Vitesse sur la route ×${decimal.format(B.roadblock.speedMultiplier)}`,
  woodenWall: `Siège : défense ×${decimal.format(B.woodenWall.siegeDefenseMultiplier)}, fragile face à l’artillerie`,
  bridge: 'Rend la rivière franchissable',
};

const coord = (cell: number, width: number) => ({ x: cell % width, y: Math.floor(cell / width) });

/** Une ligne du menu de construction. */
export interface BuildOption<T extends string> {
  readonly type: T;
  readonly name: string;
  readonly effect: string;
  readonly cost: number;
  readonly turns: number;
  /** Raison pour laquelle on ne peut pas le lancer, ou `null`. */
  readonly problem: string | null;
}

/** Bâtiments du joueur (indice), chantiers et ruines compris. */
const ownBuildings = (view: GameView): BuildingView[] =>
  view.own ? view.buildings.filter((b) => b.owner === view.own?.index) : [];

/** Menu des bâtiments lourds : prix du prochain exemplaire (×1,5 par exemplaire). */
export function heavyOptions(view: GameView): BuildOption<HeavyBuildingType>[] {
  const own = view.own;
  const mine = ownBuildings(view);
  return HEAVY_BUILDING_TYPES.map((type) => {
    const cost = own ? newBuildingCost(mine, own.index, type) : B.heavy[type].cost;
    const copies = mine.filter((b) => b.type === type && !b.ruined).length;
    let problem: string | null = null;
    if (type === 'commandPost' && copies >= B.commandPost.maxCount) {
      problem = `${String(B.commandPost.maxCount)} postes au plus.`;
    } else if (!own || cost > own.money) {
      problem = 'Pas assez d’Argent.';
    }
    return {
      type,
      name: HEAVY_NAMES[type],
      effect: HEAVY_EFFECTS[type],
      cost,
      turns: B.heavy[type].buildTurns,
      problem,
    };
  });
}

/**
 * Menu du génie : la durée dépend du génie présent (durées du GDD pour 100 hommes). Pas de
 * génie : tout est refusé.
 */
export function lightOptions(
  view: GameView,
  battalion: OwnBattalionView,
): BuildOption<LightStructureType>[] {
  const engineers = battalion.men.engineers;
  return LIGHT_STRUCTURE_TYPES.map((type) => {
    const { cost, buildTurns } = B.light[type];
    const turns =
      engineers > 0 ? Math.ceil((buildTurns * B.engineerReferenceStrength) / engineers) : 0;
    let problem: string | null = null;
    if (engineers <= 0) problem = 'Il faut du génie dans le bataillon.';
    else if (battalion.routed) problem = 'Le bataillon est en déroute.';
    else if (!view.own || cost > view.own.money) problem = 'Pas assez d’Argent.';
    return { type, name: LIGHT_NAMES[type], effect: LIGHT_EFFECTS[type], cost, turns, problem };
  });
}

/** Carte vivante vue du client : ponts bâtis connus et ponts détruits (pour les déplacements). */
export function viewLiveMap(map: SimMap, view: GameView): SimMap {
  const structures: StructureState[] = view.structures.map((s) => ({
    ...s,
    natural: s.owner < 0,
  }));
  return liveMap(map, { structures, brokenBridges: view.brokenBridges });
}

/**
 * Cellules où l'on peut lancer un bâtiment lourd, d'après ce que l'on sait : son territoire, hors
 * lieux, eau et ponts, hors structures, à 6 cellules au moins des bâtiments connus. Le serveur
 * vérifie en plus que la cellule n'est pas coupée.
 */
export function buildableCells(
  view: GameView,
  owners: ArrayLike<number> | null,
  map: SimMap,
): Uint8Array {
  const cells = new Uint8Array(map.size);
  const own = view.own;
  if (!own || !owners) return cells;
  const live = viewLiveMap(map, view);
  const blocked = new Set<number>(view.places.map((p) => p.cell));
  for (const player of view.players) blocked.add(player.hqCell);
  for (const s of view.structures) for (const c of s.cells) blocked.add(c);
  const spacing = B.minSpacingCells;
  const anchors = view.buildings.map((b) => coord(b.cell, map.width));
  for (let cell = 0; cell < map.size; cell++) {
    if (owners[cell] !== own.index + 1 || blocked.has(cell)) continue;
    const terrain = live.terrain[cell];
    if (terrain === 'river' || terrain === 'bridge') continue;
    const x = cell % map.width;
    const y = Math.floor(cell / map.width);
    if (anchors.some((a) => Math.hypot(a.x - x, a.y - y) < spacing - 1e-9)) continue;
    cells[cell] = 1;
  }
  return cells;
}

/** Cellules de rivière voisines d'où le génie peut lancer un pont (rive accessible en face). */
export function bridgeTargets(map: SimMap, view: GameView, battalion: OwnBattalionView): number[] {
  // Comme le serveur : la rivière de la carte d'origine (un pont réel détruit ne se relance pas).
  const taken = new Set(view.structures.flatMap((s) => s.cells));
  const { width } = map;
  const x = battalion.cell % width;
  const y = Math.floor(battalion.cell / width);
  const out: number[] = [];
  for (const [dx, dy] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= width || ny >= map.height) continue;
    const cell = ny * width + nx;
    const span = bridgeSpan(map, battalion.cell, cell);
    if (span !== null && !span.some((c) => taken.has(c))) out.push(cell);
  }
  return out;
}

/** Bâtiment lourd à dessiner. */
export interface HeavySprite {
  readonly key: string;
  readonly type: HeavyBuildingType;
  readonly cell: number;
  /** Couleur du joueur (1 à 8), 0 : neutre. */
  readonly player: number;
  readonly level: number;
  /** Avancement du chantier (0 à 1), `null` sans chantier. */
  readonly progress: number | null;
  readonly ruined: boolean;
  /** Démolition par le propriétaire en cours. */
  readonly razing: boolean;
  /** Solidité restante (0 à 1). */
  readonly integrity: number;
}

/** Structure légère à dessiner. */
export interface LightSprite {
  readonly key: string;
  readonly type: LightStructureType;
  readonly cells: readonly number[];
  readonly player: number;
  /** Avancement du chantier (0 à 1) ; 1 : bâtie. */
  readonly progress: number;
  readonly integrity: number;
  readonly razing: boolean;
  /** Pont : travée d'ouest en est (sinon du nord au sud). */
  readonly horizontal: boolean;
}

/** La rivière coule-t-elle d'ouest en est à cette cellule (plus de rivière à gauche et à droite) ? */
export function riverHorizontalAt(map: SimMap, cell: number): boolean {
  const x = cell % map.width;
  const river = (dx: number, dy: number) => {
    const nx = x + dx;
    const ny = Math.floor(cell / map.width) + dy;
    if (nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) return 0;
    return map.terrain[ny * map.width + nx] === 'river' ? 1 : 0;
  };
  return river(-1, 0) + river(1, 0) > river(0, -1) + river(0, 1);
}

/** Sens d'une travée : d'après ses cellules, ou en travers de la rivière pour une seule cellule. */
export function spanHorizontal(map: SimMap, cells: readonly number[]): boolean {
  const first = cells[0] ?? 0;
  const last = cells[cells.length - 1] ?? first;
  if (first !== last) return Math.abs(last - first) < map.width;
  return !riverHorizontalAt(map, first);
}

export function buildingSprites(
  view: GameView,
  colors: readonly number[],
  map: SimMap,
  pending: readonly PendingOrderView[] = [],
): { heavy: HeavySprite[]; light: LightSprite[]; pendingHeavy: number[]; pendingLight: number[] } {
  const color = (owner: number) => (owner >= 0 ? (colors[owner] ?? 0) : 0);
  const heavy = view.buildings.map((b) => ({
    key: `b${String(b.id)}`,
    type: b.type,
    cell: b.cell,
    player: color(b.owner),
    level: b.level,
    progress: b.buildTurnsLeft > 0 && b.buildTurns > 0 ? 1 - b.buildTurnsLeft / b.buildTurns : null,
    ruined: b.ruined,
    razing: b.razing >= 0,
    integrity: b.level > 0 ? Math.min(1, b.hp / (b.level * B.heavyDurabilityPerLevel)) : 0,
  }));
  const light = view.structures.map((s) => ({
    key: `s${String(s.id)}`,
    type: s.type,
    cells: s.cells,
    player: color(s.owner),
    progress: s.progress,
    integrity: s.maxHp > 0 ? Math.min(1, s.hp / s.maxHp) : 0,
    razing: s.razing >= 0,
    horizontal: spanHorizontal(map, s.cells),
  }));
  const known = new Set(view.buildings.map((b) => b.cell));
  const pendingHeavy: number[] = [];
  const pendingLight: number[] = [];
  for (const order of pending) {
    const cell = order.type === 'build' || order.type === 'buildLight' ? order.at : null;
    if (cell === null) continue;
    const index = cell.y * map.width + cell.x;
    if (order.type === 'build' && !known.has(index)) pendingHeavy.push(index);
    if (order.type === 'buildLight') pendingLight.push(index);
  }
  return { heavy, light, pendingHeavy, pendingLight };
}

/** Son bâtiment ou sa structure sur une cellule (pour la fiche), sinon `null`. */
export function ownWorkAt(
  view: GameView,
  cell: number,
): { kind: 'heavy'; building: BuildingView } | { kind: 'light'; structure: StructureView } | null {
  const me = view.own?.index ?? -1;
  if (me < 0) return null;
  const building = view.buildings.find((b) => b.cell === cell && b.owner === me);
  if (building) return { kind: 'heavy', building };
  const structure = view.structures.find((s) => s.cells.includes(cell) && s.owner === me);
  return structure ? { kind: 'light', structure } : null;
}

/** Actions possibles sur un de ses bâtiments, avec leur prix. */
export interface HeavyActions {
  readonly upgrade: { readonly cost: number; readonly turns: number } | null;
  readonly rebuild: { readonly cost: number; readonly turns: number } | null;
  readonly raze: boolean;
  readonly cancel: 'site' | 'raze' | null;
  /** Argent rendu si l'on annule le chantier. */
  readonly refund: number;
}

export function heavyActions(view: GameView, building: BuildingView): HeavyActions {
  const own = view.own;
  const base = B.heavy[building.type];
  const site = building.buildTurnsLeft > 0;
  const razing = building.razing >= 0;
  const idle = !site && !razing;
  const mine = ownBuildings(view);
  const rebuildCost = own
    ? newBuildingCost(mine, own.index, building.type) * B.ruinRebuildCostFactor
    : 0;
  const upgradeCost = base.cost * B.upgradeCostFactor;
  const paid = building.ruined
    ? rebuildCost
    : building.level === 0
      ? own
        ? newBuildingCost(
            mine.filter((b) => b.id !== building.id),
            own.index,
            building.type,
          )
        : base.cost
      : upgradeCost;
  return {
    upgrade:
      idle && isActive(building) && building.level < B.maxLevel
        ? { cost: upgradeCost, turns: base.buildTurns }
        : null,
    rebuild: idle && building.ruined ? { cost: rebuildCost, turns: base.buildTurns } : null,
    raze: idle && isActive(building) && (own ? own.limits.razes < own.limits.maxRazes : false),
    cancel: site ? 'site' : razing ? 'raze' : null,
    refund: site ? paid * B.cancelRefundShare : 0,
  };
}

const turnsWord = (n: number) => `${String(n)} tour${n > 1 ? 's' : ''}`;

/** État d'un bâtiment, en une ligne. */
export function heavyStatus(building: BuildingView): string {
  if (building.ruined && building.buildTurnsLeft === 0) return 'En ruine';
  if (building.buildTurnsLeft > 0) {
    const target = building.ruined ? 1 : building.level + 1;
    return `Chantier du niveau ${String(target)} : encore ${String(building.buildTurnsLeft)} tour${building.buildTurnsLeft > 1 ? 's' : ''}`;
  }
  const left = Math.max(1, B.razeTurnsPerLevel - building.razing);
  const raze =
    building.razing >= 0 ? ` · démolition : un niveau perdu dans ${turnsWord(left)}` : '';
  return `Niveau ${String(building.level)} · solidité ${whole.format(building.hp)}${raze}`;
}

export function lightStatus(structure: StructureView): string {
  if (structure.progress < 1) return `Chantier : ${whole.format(structure.progress * 100)} %`;
  const raze = structure.razing >= 0 ? ' · démolition en cours' : '';
  return `Solidité ${whole.format(structure.hp)} / ${whole.format(structure.maxHp)}${raze}`;
}

const workName = (type: StructureEvent['structure']): string =>
  type in HEAVY_NAMES
    ? HEAVY_NAMES[type as HeavyBuildingType]
    : LIGHT_NAMES[type as LightStructureType];

/** Journal des chantiers du dernier tour (même forme que le journal des combats). */
export function structureLines(view: GameView, names: CombatNames): CombatLine[] {
  const me = view.own?.index ?? -1;
  return view.structureEvents.map((event, i) => {
    const name = workName(event.structure);
    const owner = event.owner >= 0 ? names.player(event.owner) : 'la carte';
    const by = event.by >= 0 ? names.player(event.by) : '';
    const mine = event.owner === me;
    let text: string;
    switch (event.kind) {
      case 'built':
        text = mine ? `Chantier terminé : ${name}` : `${owner} termine : ${name}`;
        break;
      case 'captured':
        text = `${by} prend ${name} (${owner})`;
        break;
      case 'destroyed':
        text =
          event.by === event.owner
            ? `${name} rasé par ${owner}`
            : `${name} (${owner}) détruit par ${by}`;
        break;
      case 'levelLost':
        text = `${name} (${owner}) perd un niveau`;
        break;
      case 'damaged':
        text = `${name} (${owner}) endommagé par ${by}`;
        break;
    }
    return {
      key: `w${String(i)}`,
      cell: event.cell,
      text,
      tone: mine ? 'own' : 'enemy',
      bad: mine && event.kind !== 'built' && event.by !== me,
    };
  });
}

/**
 * Ses camps de troupes actifs sur son territoire, où l'on recrute dès qu'on en a un (sinon au QG).
 */
export function recruitCamps(view: GameView, rawOwners: ArrayLike<number> | null): number[] {
  const me = view.own?.index ?? -1;
  if (me < 0) return [];
  return view.buildings
    .filter(
      (b) =>
        b.owner === me &&
        b.type === 'troopCamp' &&
        isActive(b) &&
        (rawOwners === null || rawOwners[b.cell] === me + 1),
    )
    .map((b) => b.cell);
}

/** Coordonnée d'une cellule pour un ordre. */
export const cellCoord = coord;
