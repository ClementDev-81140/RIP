/**
 * Combat (GDD « Combat » : Résolution, Caractéristiques par type, Postures, Terrain et largeur de
 * front, Situations spéciales, Artillerie, Sièges).
 *
 * Déroulé d'un tour (DÉFAUT Q57) :
 * - à chaque micro-tick, après les déplacements, `observe` relève les contacts (deux ennemis à
 *   1 cellule, ou un bataillon sur un lieu ennemi qui a une garnison) et les tirs d'artillerie ;
 *   il ajoute 1/60 des pertes d'un tour, calculées sur les effectifs du début du tour ;
 * - en fin de tour, `finish` retire les pertes (hasard de ±10 % éventuel), puis décide des
 *   déroutes, des replis, de l'expérience et des destructions.
 * Un tour entier de contact donne donc exactement `Pertes_A = 0,20 × Puissance_B ÷ Défense_A`.
 *
 * Toute règle entre deux camps passe par `areHostile`.
 */
import { gameConfig } from '../gameConfig.ts';
import { createRng } from '../rng.ts';
import { BATTALION_TYPES, type BattalionType } from '../types.ts';
import { fortifiedPostMultiplier, wallMultiplier } from './buildings.ts';
import { dominantType, speedOn, strength, visionRange } from './battalions.ts';
import { retreatPath } from './retreat.ts';
import { seenBy, type Viewer } from './vision.ts';
import { cellDistance, type SimMap } from './simMap.ts';
import { hostileIn } from './diplomacy.ts';
import type {
  BattalionCombatReport,
  CombatOutcome,
  CombatReport,
  DiplomacyState,
  SiegeReport,
} from './state.ts';
import type { WorkBattalion, World } from './world.ts';

const EPSILON = 1e-9;
const config = gameConfig.combat;

/**
 * Deux joueurs (indices) sont-ils ennemis ? Deux joueurs différents sans pacte (jalon M8). Pendant
 * un tour, toute règle qui oppose deux camps passe par `world.hostile`, construit sur cette règle.
 */
export const areHostile = (
  diplomacy: Pick<DiplomacyState, 'pacts'>,
  a: number,
  b: number,
): boolean => hostileIn(diplomacy)(a, b);

/** Distance de contact : les 8 voisines ou la même cellule (DÉFAUT Q57). */
export const chebyshev = (map: SimMap, a: number, b: number): number =>
  Math.max(
    Math.abs((a % map.width) - (b % map.width)),
    Math.abs(Math.floor(a / map.width) - Math.floor(b / map.width)),
  );

/** Le terrain d'une cellule pour le combat : lieu bâti, QG ou terrain de la carte. */
function combatTerrain(world: World, cell: number): { defense: number; frontWidth: number } {
  const placeIndex = world.placeAt.get(cell);
  if (placeIndex !== undefined) {
    const place = world.places[placeIndex];
    return place?.type === 'hq'
      ? { defense: config.siege.hqDefenseMultiplier, frontWidth: config.builtUp.frontWidth }
      : config.builtUp;
  }
  const terrain = world.map.terrain[cell] ?? 'plain';
  return terrain === 'river' ? config.terrain.plain : config.terrain[terrain];
}

const isForest = (world: World, cell: number) => world.map.terrain[cell] === 'forest';

/** Défense moyenne de la composition (§ Résolution : moyenne pondérée). */
function baseDefense(men: Readonly<Record<BattalionType, number>>): number {
  const total = strength(men);
  if (total <= 0) return 1;
  let sum = 0;
  for (const type of BATTALION_TYPES) sum += men[type] * gameConfig.battalions.types[type].defense;
  return sum / total;
}

/** Multiplicateur de défense de la posture (§ Postures, DÉFAUT Q11 pour « tenir »). */
function postureDefense(battalion: WorkBattalion): number {
  const postures = config.postures;
  if (battalion.posture === 'hold') {
    const bonus = Math.min(
      postures.hold.maxDefenseBonus,
      postures.hold.defenseBonusPerTurn * battalion.holdingTurns,
    );
    return postures.hold.defense + bonus;
  }
  return postures[battalion.posture].defense;
}

/**
 * Cible retranchée (§ Postures, Échec de charge) : en forêt ou en position tenue depuis 2 tours.
 * Le poste fortifié arrive avec les structures (jalon M7).
 */
export const isEntrenched = (world: World, battalion: WorkBattalion): boolean =>
  isForest(world, battalion.cell) ||
  (battalion.posture === 'hold' &&
    battalion.holdingTurns >= config.failedCharge.entrenchedAfterHoldTurns);

/**
 * Ce que voit un camp : ses bataillons à leur cellule et les garnisons de ses lieux, plus ceux de
 * ses alliés (vision partagée, non transitive).
 */
function viewersOf(world: World, owner: number, cells: readonly number[]): Viewer[] {
  const viewers: Viewer[] = [];
  world.battalions.forEach((battalion, i) => {
    if (world.friendly(owner, battalion.owner) && strength(battalion.men) > 0) {
      viewers.push({ cell: cells[i] ?? battalion.cell, range: visionRange(battalion.men) });
    }
  });
  const garrisonRange = gameConfig.battalions.types[gameConfig.vision.garrisonVisionType].vision;
  for (const place of world.places) {
    const holder = (world.owner[place.cell] ?? 0) - 1;
    if (place.garrison > 0 && holder >= 0 && world.friendly(owner, holder)) {
      viewers.push({ cell: place.cell, range: garrisonRange });
    }
  }
  return viewers;
}

/** Cible d'un attaquant : un bataillon (indice) ou une garnison (indice de lieu). */
type Target =
  | { readonly kind: 'battalion'; readonly index: number }
  | {
      readonly kind: 'place';
      readonly index: number;
    };

interface CombatRecord {
  enemies: Set<number>;
  ambushed: boolean;
  flanked: boolean;
  failedCharge: boolean;
  shelled: boolean;
  /** Au contact à au moins un micro-tick. */
  engaged: boolean;
  /** Adversaires (bataillons) du dernier micro-tick de contact. */
  lastOpponents: number[];
}

export interface CombatTurn {
  /** Bataillons au contact au dernier micro-tick observé (ne bougent pas, sauf repli). */
  readonly engaged: ReadonlySet<number>;
  /** Relève les contacts du micro-tick et accumule les pertes (rien au micro-tick 0). */
  observe(tick: number): void;
  /** Le bataillon (indice) est-il encerclé ? (§ Postures : retraite impossible.) */
  encircled(index: number): boolean;
}

/**
 * Prépare le combat d'un tour : effectifs et garnisons du début du tour, gelés pour le calcul des
 * pertes. `world.battalions` ne change pas d'ordre avant `finishCombat`.
 */
export function startCombat(world: World): CombatTurn & {
  readonly lossRate: number[];
  readonly garrisonLoss: number[];
  readonly records: CombatRecord[];
  readonly besieged: Set<number>;
  /** Dégâts infligés aux garnisons pendant le tour, par identifiant de bataillon. */
  readonly damageById: ReadonlyMap<number, number>;
  readonly menAtStart: number[];
  readonly compositionAtStart: Readonly<Record<BattalionType, number>>[];
} {
  const { map } = world;
  const ticks = gameConfig.clock.microTicksPerTurn;
  const n = world.battalions.length;
  const men0 = world.battalions.map((b) => ({ ...b.men }));
  const total0 = men0.map((men) => strength(men));
  const garrison0 = world.places.map((place) => place.garrison);
  const lossRate = new Array<number>(n).fill(0);
  const garrisonLoss = new Array<number>(world.places.length).fill(0);
  const records: CombatRecord[] = world.battalions.map(() => ({
    enemies: new Set<number>(),
    ambushed: false,
    flanked: false,
    failedCharge: false,
    shelled: false,
    engaged: false,
    lastOpponents: [],
  }));
  const besieged = new Set<number>();
  const damageById = new Map<number, number>();
  let engaged = new Set<number>();
  let previousPairs = new Set<string>();
  const startCells = world.battalions.map((b) => b.cell);
  const startViewers = new Map<number, Viewer[]>();
  const seenAtStart = (owner: number, index: number): boolean => {
    let viewers = startViewers.get(owner);
    if (!viewers) {
      viewers = viewersOf(world, owner, startCells);
      startViewers.set(owner, viewers);
    }
    return seenBy(map, viewers, startCells[index] ?? 0);
  };
  /** Embuscades du tour : `a>b` si a attaque b sans avoir été vu. */
  const ambushes = new Set<string>();

  const alive = (i: number) => (total0[i] ?? 0) > 0;
  const battalionAt = (i: number) => world.battalions[i] as WorkBattalion;

  /** Puissance d'un attaquant contre une cible (§ Résolution, § Postures, § Situations spéciales). */
  function power(a: number, target: Target): number {
    const attacker = battalionAt(a);
    const men = men0[a] ?? attacker.men;
    const defender = target.kind === 'battalion' ? battalionAt(target.index) : null;
    const entrenched = defender !== null && isEntrenched(world, defender);
    const firstTurn = attacker.contactTurns === 0;
    const charging = attacker.posture === 'charge' && !entrenched;
    let postureAttack: number;
    if (attacker.routed) {
      postureAttack = config.postures.march.attack * config.rout.attackMultiplier;
    } else if (attacker.posture === 'charge') {
      // « Bonus perdu contre une cible retranchée » (DÉFAUT Q58 : multiplicateur 1).
      postureAttack = !charging
        ? 1
        : firstTurn
          ? config.postures.charge.attack
          : config.postures.charge.sustainedAttack;
    } else {
      postureAttack = config.postures[attacker.posture].attack;
    }
    const fightCell =
      defender?.cell ?? (target.kind === 'place' ? world.places[target.index]?.cell : undefined);
    const inForest =
      isForest(world, attacker.cell) || (fightCell !== undefined && isForest(world, fightCell));
    const hqTarget = target.kind === 'place' && world.places[target.index]?.type === 'hq';
    const immune = config.siege.hqImmuneToTypes as readonly BattalionType[];
    let sum = 0;
    for (const type of BATTALION_TYPES) {
      if (men[type] <= 0 || (hqTarget && immune.includes(type))) continue;
      let attack: number = gameConfig.battalions.types[type].attack;
      if (type === 'cavalry') {
        if (charging && firstTurn) attack = gameConfig.battalions.specialRules.cavalry.chargeAttack;
        if (inForest) attack *= gameConfig.battalions.specialRules.cavalry.forestAttackMultiplier;
      }
      if (type === 'artillery' && defender?.posture === 'hold') {
        attack *= gameConfig.battalions.specialRules.artillery.vsHoldingAttackMultiplier;
      }
      sum += men[type] * attack;
    }
    const ambush =
      defender !== null && ambushes.has(`${String(a)}>${String(target.index)}`)
        ? config.ambushAttackMultiplier
        : 1;
    return (
      sum *
      postureAttack *
      (1 + attacker.experience) *
      (1 - attacker.disorganization) *
      ambush *
      (world.attackMod[attacker.owner] ?? 1)
    );
  }

  /** Défense d'un bataillon (§ Résolution : moyenne pondérée × modificateurs). */
  const defense = (i: number): number => {
    const battalion = battalionAt(i);
    return Math.max(
      EPSILON,
      baseDefense(men0[i] ?? battalion.men) *
        postureDefense(battalion) *
        combatTerrain(world, battalion.cell).defense *
        fortifiedPostMultiplier(world, battalion.owner, battalion.cell) *
        (1 - battalion.disorganization) *
        (world.defenseMod[battalion.owner] ?? 1),
    );
  };

  /** Part des hommes qui combattent, selon le terrain de leur cellule (largeur de front). */
  const frontShare = (cell: number, menCount: number) =>
    menCount > 0 ? Math.min(1, combatTerrain(world, cell).frontWidth / menCount) : 0;

  /**
   * Hommes du camp d'un bataillon sur sa cellule : les bataillons empilés du joueur et de ses
   * alliés partagent la largeur de front (GDD § Ce qui se partage entre alliés).
   */
  const stackMen = (i: number): number => {
    const battalion = battalionAt(i);
    let sum = 0;
    for (let j = 0; j < n; j++) {
      const other = battalionAt(j);
      if (
        alive(j) &&
        other.cell === battalion.cell &&
        world.friendly(battalion.owner, other.owner)
      ) {
        sum += total0[j] ?? 0;
      }
    }
    return sum;
  };

  /** Pertes réparties sur les types, artillerie escortée ou non (§ Artillerie, DÉFAUT Q13). */
  const escortFactor = (i: number): number => {
    const men = men0[i] ?? battalionAt(i).men;
    const total = strength(men);
    if (total <= 0 || men.artillery <= 0) return 1;
    const share = artilleryLossShare(men);
    return (total - men.artillery + men.artillery * share) / total;
  };

  /** Pertes multipliées d'une charge contre une cible retranchée (§ Postures, Échec de charge). */
  const failedChargeFactor = (i: number): number => {
    const men = men0[i] ?? battalionAt(i).men;
    const total = strength(men);
    if (total <= 0) return 1;
    const { cavalryLossMultiplier, infantryLossMultiplier } = config.failedCharge;
    return (
      (men.cavalry * cavalryLossMultiplier +
        men.infantry * infantryLossMultiplier +
        (total - men.cavalry - men.infantry)) /
      total
    );
  };

  /** Tir de poursuite contre un bataillon qui se replie (§ Postures, Retraite). */
  const pursuitFactor = (i: number, attackers: readonly number[]): number =>
    pursuitShare(
      world.map,
      { ...battalionAt(i), men: men0[i] ?? battalionAt(i).men },
      attackers.map((a) => ({ ...battalionAt(a), men: men0[a] ?? battalionAt(a).men })),
    );

  const encircled = (i: number): boolean => {
    const battalion = battalionAt(i);
    const x = battalion.cell % map.width;
    const y = Math.floor(battalion.cell / map.width);
    const hostiles = world.battalions
      .map((other, j) => ({ other, j }))
      .filter(({ other, j }) => alive(j) && world.hostile(battalion.owner, other.owner));
    for (let ny = y - 1; ny <= y + 1; ny++) {
      for (let nx = x - 1; nx <= x + 1; nx++) {
        if ((nx === x && ny === y) || nx < 0 || ny < 0 || nx >= map.width || ny >= map.height) {
          continue;
        }
        const cell = ny * map.width + nx;
        const terrain = map.terrain[cell];
        if (terrain === undefined || speedOn(battalion.men, terrain) === null) continue;
        if (
          !hostiles.some(
            ({ other }) => chebyshev(map, other.cell, cell) <= config.contactDistanceCells,
          )
        ) {
          return false;
        }
      }
    }
    return true;
  };

  function observe(tick: number): void {
    const pairs = new Set<string>();
    const opponents: number[][] = world.battalions.map(() => []);
    const sieges: number[][] = world.battalions.map(() => []);
    const besiegers: number[][] = world.places.map(() => []);
    for (let i = 0; i < n; i++) {
      if (!alive(i)) continue;
      const a = battalionAt(i);
      for (let j = i + 1; j < n; j++) {
        if (!alive(j)) continue;
        const b = battalionAt(j);
        if (!world.hostile(a.owner, b.owner)) continue;
        if (chebyshev(map, a.cell, b.cell) > config.contactDistanceCells) continue;
        opponents[i]?.push(j);
        opponents[j]?.push(i);
        pairs.add(`${String(i)}-${String(j)}`);
      }
      const placeIndex = world.placeAt.get(a.cell);
      if (placeIndex !== undefined) {
        const placeOwner = (world.owner[a.cell] ?? 0) - 1;
        if (
          placeOwner >= 0 &&
          world.hostile(a.owner, placeOwner) &&
          (garrison0[placeIndex] ?? 0) - (garrisonLoss[placeIndex] ?? 0) > EPSILON
        ) {
          sieges[i]?.push(placeIndex);
          besiegers[placeIndex]?.push(i);
        }
      }
    }

    // Embuscade (§ Situations spéciales, DÉFAUT Q61) : à un nouveau contact, un bataillon qui
    // n'était pas déjà en combat et que le camp adverse ne voyait pas au début du tour (quand son
    // joueur a donné ses ordres) frappe à ×1,5 pendant ce tour. Les deux camps peuvent en profiter.
    if (tick > 0) {
      for (const key of pairs) {
        if (previousPairs.has(key)) continue;
        const [i, j] = key.split('-').map(Number) as [number, number];
        for (const [x, y] of [
          [i, j],
          [j, i],
        ] as const) {
          const attacker = battalionAt(x);
          if (attacker.contactTurns > 0) continue;
          const defenderOwner = battalionAt(y).owner;
          if (!seenAtStart(defenderOwner, x)) {
            ambushes.add(`${String(x)}>${String(y)}`);
            const record = records[x];
            if (record) record.ambushed = true;
          }
        }
      }
    }

    const nextEngaged = new Set<number>();
    for (let i = 0; i < n; i++) {
      if ((opponents[i]?.length ?? 0) > 0 || (sieges[i]?.length ?? 0) > 0) {
        nextEngaged.add(battalionAt(i).id);
      }
    }

    if (tick > 0) {
      const share = 1 / ticks;
      // Cibles de chaque attaquant et répartition de sa puissance au prorata des effectifs.
      const targetsOf = (i: number): Target[] => [
        ...(opponents[i] ?? []).map((index) => ({ kind: 'battalion' as const, index })),
        ...(sieges[i] ?? []).map((index) => ({ kind: 'place' as const, index })),
      ];
      const targetMen = (target: Target) =>
        target.kind === 'battalion'
          ? (total0[target.index] ?? 0)
          : Math.max(0, (garrison0[target.index] ?? 0) - (garrisonLoss[target.index] ?? 0));
      const allocation = (i: number, target: Target): number => {
        const all = targetsOf(i);
        const sum = all.reduce((acc, t) => acc + targetMen(t), 0);
        return sum > 0 ? targetMen(target) / sum : 0;
      };

      // Bataillons : pertes reçues des bataillons et des garnisons au contact.
      for (let b = 0; b < n; b++) {
        const attackers = opponents[b] ?? [];
        const places = sieges[b] ?? [];
        if (attackers.length === 0 && places.length === 0) continue;
        const record = records[b];
        if (record) {
          record.engaged = true;
          record.lastOpponents = [...attackers];
          for (const a of attackers) record.enemies.add(battalionAt(a).owner);
          for (const p of places) {
            const owner = (world.owner[world.places[p]?.cell ?? 0] ?? 0) - 1;
            if (owner >= 0) record.enemies.add(owner);
          }
        }
        const target: Target = { kind: 'battalion', index: b };
        const defender = battalionAt(b);
        let incoming = 0;
        let fighting = 0;
        const contributions: { amount: number; men: number; entrenched: boolean }[] = [];
        for (const a of attackers) {
          const attacker = battalionAt(a);
          const share_ = allocation(a, target);
          const front = frontShare(attacker.cell, stackMen(a));
          contributions.push({
            amount: power(a, target) * front * share_,
            men: (total0[a] ?? 0) * front * share_,
            entrenched: isEntrenched(world, attacker),
          });
        }
        for (const p of places) {
          // La garnison combat comme de l'infanterie, sans posture (DÉFAUT Q62).
          const garrisonMen = garrison0[p] ?? 0;
          const besiegerList = besiegers[p] ?? [];
          const totalBesiegers = besiegerList.reduce((acc, x) => acc + (total0[x] ?? 0), 0);
          const share_ = totalBesiegers > 0 ? (total0[b] ?? 0) / totalBesiegers : 0;
          const front = frontShare(world.places[p]?.cell ?? 0, garrisonMen);
          const attack = gameConfig.battalions.types[config.siege.garrisonType].attack;
          contributions.push({
            amount: garrisonMen * attack * front * share_,
            men: garrisonMen * front * share_,
            entrenched: false,
          });
        }
        for (const c of contributions) fighting += c.men;
        const width = combatTerrain(world, defender.cell).frontWidth;
        const squeeze = fighting > width ? width / fighting : 1;
        const charging = defender.posture === 'charge' && !defender.routed;
        for (const c of contributions) {
          const failed = charging && c.entrenched;
          if (failed && record) record.failedCharge = true;
          incoming += c.amount * squeeze * (failed ? failedChargeFactor(b) : 1);
        }
        let factor = escortFactor(b) * pursuitFactor(b, attackers);
        if (
          isFlanked(
            map,
            defender.cell,
            attackers.map((a) => battalionAt(a).cell),
          )
        ) {
          factor *= config.flank.lossMultiplier;
          if (record) record.flanked = true;
        }
        lossRate[b] =
          (lossRate[b] ?? 0) + (config.lossCoefficient * incoming * factor * share) / defense(b);
      }

      // Garnisons assiégées : pertes reçues des bataillons sur la cellule du lieu.
      for (let p = 0; p < world.places.length; p++) {
        const list = besiegers[p] ?? [];
        if (list.length === 0) continue;
        const place = world.places[p];
        if (!place) continue;
        besieged.add(p);
        const target: Target = { kind: 'place', index: p };
        let incoming = 0;
        let fighting = 0;
        const parts = list.map((a) => {
          const battalion = battalionAt(a);
          const share_ = allocation(a, target);
          const front = frontShare(battalion.cell, stackMen(a));
          fighting += (total0[a] ?? 0) * front * share_;
          return power(a, target) * front * share_;
        });
        const terrain = combatTerrain(world, place.cell);
        const squeeze = fighting > terrain.frontWidth ? terrain.frontWidth / fighting : 1;
        for (const part of parts) incoming += part * squeeze;
        // Mur en bois (×1,4 au siège) et poste fortifié (×1,5) du défenseur (GDD § Structures).
        const holder = (world.owner[place.cell] ?? 0) - 1;
        const garrisonDefense =
          gameConfig.battalions.types[config.siege.garrisonType].defense *
          terrain.defense *
          wallMultiplier(world, place.cell, holder) *
          fortifiedPostMultiplier(world, holder, place.cell) *
          (world.defenseMod[holder] ?? 1);
        garrisonLoss[p] =
          (garrisonLoss[p] ?? 0) + (config.lossCoefficient * incoming * share) / garrisonDefense;
        // Dégâts de chaque assiégeant, pour départager une capture à plusieurs (§ Cas limites).
        list.forEach((a, k) => {
          const id = battalionAt(a).id;
          damageById.set(
            id,
            (damageById.get(id) ?? 0) +
              (config.lossCoefficient * (parts[k] ?? 0) * squeeze * share) / garrisonDefense,
          );
        });
      }

      // Artillerie (§ Artillerie) : à portée, hors mêlée, sur l'ennemi le plus proche.
      const artillery = gameConfig.battalions.specialRules.artillery;
      for (let a = 0; a < n; a++) {
        const shooter = battalionAt(a);
        const guns = men0[a]?.artillery ?? 0;
        if (guns <= 0 || nextEngaged.has(shooter.id) || shooter.routed) continue;
        let target = -1;
        let best = Infinity;
        for (let b = 0; b < n; b++) {
          if (!alive(b) || !world.hostile(shooter.owner, battalionAt(b).owner)) continue;
          const distance = cellDistance(map, shooter.cell, battalionAt(b).cell);
          if (distance <= artillery.rangeCells && distance < best) {
            best = distance;
            target = b;
          }
        }
        if (target < 0) continue;
        const victim = battalionAt(target);
        const seen = seenBy(
          map,
          viewersOf(
            world,
            shooter.owner,
            world.battalions.map((x) => x.cell),
          ),
          victim.cell,
        );
        const posture =
          shooter.posture === 'charge'
            ? config.postures.charge.sustainedAttack
            : config.postures[shooter.posture].attack;
        const vsHold = victim.posture === 'hold' ? artillery.vsHoldingAttackMultiplier : 1;
        const shot =
          guns *
          gameConfig.battalions.types.artillery.attack *
          posture *
          vsHold *
          (1 + shooter.experience) *
          (1 - shooter.disorganization) *
          (world.attackMod[shooter.owner] ?? 1) *
          (seen ? 1 : artillery.blindFireDamageShare);
        lossRate[target] =
          (lossRate[target] ?? 0) +
          (config.lossCoefficient * shot * escortFactor(target) * share) / defense(target);
        const record = records[target];
        if (record) {
          record.shelled = true;
          record.enemies.add(shooter.owner);
        }
      }
    }

    engaged = nextEngaged;
    previousPairs = pairs;
    result.engaged = engaged;
  }

  const result = {
    engaged,
    observe,
    encircled,
    lossRate,
    garrisonLoss,
    records,
    besieged,
    damageById,
    menAtStart: total0,
    compositionAtStart: men0,
  };
  return result;
}

/**
 * Multiplicateur des pertes d'un bataillon qui se replie au contact (§ Postures, Retraite) : tir de
 * poursuite à 15 % des pertes normales, doublé face à de la cavalerie, annulé s'il est plus rapide
 * que tous ses poursuivants ou s'il est en forêt. Les éclaireurs se désengagent sans pertes : leur
 * part de l'effectif ne compte pas (DÉFAUT Q60). En déroute, aucun abattement : « pas de
 * prisonniers », les fuyards rattrapés sont tués.
 */
export function pursuitShare(
  map: SimMap,
  retreater: {
    readonly men: Readonly<Record<BattalionType, number>>;
    readonly cell: number;
    readonly posture: string;
    readonly routed: boolean;
  },
  pursuers: readonly {
    readonly men: Readonly<Record<BattalionType, number>>;
    readonly cell: number;
  }[],
): number {
  if (retreater.routed || retreater.posture !== 'retreat') return 1;
  if (map.terrain[retreater.cell] === 'forest') return 0;
  const ownSpeed = speedOn(retreater.men, map.terrain[retreater.cell] ?? 'plain') ?? 0;
  const pursuerSpeed = Math.max(
    0,
    ...pursuers.map((p) => speedOn(p.men, map.terrain[p.cell] ?? 'plain') ?? 0),
  );
  if (ownSpeed > pursuerSpeed + EPSILON) return 0;
  const total = strength(retreater.men);
  const free = config.retreat.lossFreeDisengageTypes as readonly BattalionType[];
  const freeMen = free.reduce((sum, type) => sum + retreater.men[type], 0);
  const cavalry = pursuers.some((p) => p.men.cavalry > 0)
    ? config.retreat.pursuitVsCavalryMultiplier
    : 1;
  return config.retreat.pursuitLossShare * cavalry * (total > 0 ? 1 - freeMen / total : 1);
}

/** Part des pertes de l'artillerie selon son escorte (§ Artillerie, DÉFAUT Q13). */
export function artilleryLossShare(men: Readonly<Record<BattalionType, number>>): number {
  const total = strength(men);
  const rules = gameConfig.battalions.specialRules.artillery;
  if (total <= 0 || men.artillery <= 0) return 1;
  return (total - men.artillery) / total >= rules.minEscortShare - EPSILON
    ? rules.escortedLossShare
    : rules.unescortedLossShare;
}

/**
 * Flanc (§ Situations spéciales, DÉFAUT Q61) : attaqué depuis deux directions qui font au moins
 * 90°. Un attaquant sur la même cellule ne donne pas de direction.
 */
export function isFlanked(map: SimMap, cell: number, attackerCells: readonly number[]): boolean {
  const cos = Math.cos((config.flank.minAngleDegrees * Math.PI) / 180);
  const x = cell % map.width;
  const y = Math.floor(cell / map.width);
  const directions = attackerCells
    .filter((other) => other !== cell)
    .map((other) => {
      const dx = (other % map.width) - x;
      const dy = Math.floor(other / map.width) - y;
      const length = Math.hypot(dx, dy);
      return { dx: dx / length, dy: dy / length };
    });
  for (let i = 0; i < directions.length; i++) {
    for (let j = i + 1; j < directions.length; j++) {
      const a = directions[i];
      const b = directions[j];
      if (a && b && a.dx * b.dx + a.dy * b.dy <= cos + EPSILON) return true;
    }
  }
  return false;
}

/** Retire `count` hommes, au prorata des effectifs pondérés (artillerie escortée ou non). */
export function removeMen(men: Record<BattalionType, number>, count: number): void {
  const artilleryShare = artilleryLossShare(men);
  for (let k = 0; k < count; k++) {
    let best: BattalionType | null = null;
    let bestWeight = 0;
    for (const type of BATTALION_TYPES) {
      const weight = men[type] * (type === 'artillery' ? artilleryShare : 1);
      if (men[type] > 0 && weight > bestWeight) {
        best = type;
        bestWeight = weight;
      }
    }
    if (best === null) return;
    men[best]--;
  }
}

type StartedCombat = ReturnType<typeof startCombat>;

/**
 * Fin du combat du tour : pertes (avec hasard éventuel), déroutes, replis, expérience,
 * destructions. Renvoie les rapports et le nouvel état du générateur.
 */
export function finishCombat(
  world: World,
  combat: StartedCombat,
  moved: ReadonlySet<number>,
  options: { readonly randomness: boolean; readonly rngState: number },
): { reports: CombatReport[]; rngState: number } {
  const { map } = world;
  const rng = createRng(options.rngState);
  const variance = gameConfig.randomness.lossVariance;
  const noise = () => (options.randomness ? 1 + variance * (2 * rng.nextFloat() - 1) : 1);
  const reports: CombatReport[] = [];
  const outcomes = new Map<number, CombatOutcome>();
  const losers: number[] = [];

  // Garnisons.
  const sieges: SiegeReport[] = [];
  world.places.forEach((place, p) => {
    const loss = combat.garrisonLoss[p] ?? 0;
    if (!combat.besieged.has(p)) return;
    const before = place.garrison;
    const lost = Math.min(before, loss * noise());
    place.garrison = Math.max(0, before - lost);
    const attackers = new Set<number>();
    world.battalions.forEach((battalion) => {
      if (battalion.cell === place.cell) attackers.add(battalion.owner);
    });
    sieges.push({
      kind: 'siege',
      placeCell: place.cell,
      defender: (world.owner[place.cell] ?? 0) - 1,
      attackers: [...attackers].sort((a, b) => a - b),
      garrisonBefore: before,
      garrisonLost: lost,
      capturedBy: -1,
    });
  });

  // Pertes des bataillons.
  world.battalions.forEach((battalion, i) => {
    const rate = combat.lossRate[i] ?? 0;
    if (rate <= EPSILON) return;
    const loss = battalion.pendingLoss + rate * noise();
    const whole = Math.floor(loss + EPSILON);
    battalion.pendingLoss = Math.max(0, loss - whole);
    removeMen(battalion.men, whole);
  });

  // Déroutes, replis, fin de combat.
  world.battalions.forEach((battalion, i) => {
    const record = combat.records[i];
    if (!record) return;
    const total = strength(battalion.men);
    const startMen = combat.menAtStart[i] ?? 0;
    const engagedNow = combat.engaged.has(battalion.id);
    if (total <= 0) {
      outcomes.set(battalion.id, 'destroyed');
      losers.push(i);
      return;
    }
    if (record.engaged && battalion.combatStartMen <= 0) battalion.combatStartMen = startMen;
    const base = battalion.combatStartMen;
    if (
      record.engaged &&
      !battalion.routed &&
      total <= config.rout.strengthThreshold * base + EPSILON
    ) {
      battalion.routed = true;
      battalion.posture = 'retreat';
      battalion.arrivalPosture = null;
      battalion.path = retreatPath(map, world, battalion) ?? [];
      battalion.progress = 0;
      outcomes.set(battalion.id, 'routed');
      losers.push(i);
    } else if (engagedNow && !battalion.routed && battalion.posture !== 'retreat') {
      const withdraw = battalion.withdraw;
      let leave: boolean;
      if (withdraw.kind === 'losses') {
        leave = total <= withdraw.remainingShare * base + EPSILON;
      } else {
        const enemyPower = record.lastOpponents.reduce(
          (sum, j) => sum + simplePower(world.battalions[j]),
          0,
        );
        leave = enemyPower >= withdraw.ratio * simplePower(battalion) - EPSILON;
      }
      if (leave) {
        const path = combat.encircled(i) ? null : retreatPath(map, world, battalion);
        if (path === null) {
          // Retraite impossible (encerclé, rivière sans pont) : il tient (DÉFAUT Q60).
          battalion.posture = 'hold';
        } else {
          battalion.posture = 'retreat';
          battalion.arrivalPosture = null;
          battalion.path = path;
          battalion.progress = 0;
          outcomes.set(battalion.id, 'retreated');
          losers.push(i);
        }
      }
    } else if (
      engagedNow &&
      battalion.posture === 'retreat' &&
      !battalion.routed &&
      combat.encircled(i)
    ) {
      // Ordre de retraite impossible : encerclé, il se défend (DÉFAUT Q60).
      battalion.posture = 'hold';
      battalion.path = [];
      battalion.progress = 0;
    }
    if (!outcomes.has(battalion.id) && record.engaged) outcomes.set(battalion.id, 'fighting');

    battalion.contactTurns = engagedNow ? battalion.contactTurns + 1 : 0;
    if (!record.engaged && battalion.contactTurns === 0) battalion.combatStartMen = 0;
    if (!record.engaged && battalion.path.length === 0) {
      if (battalion.routed) {
        battalion.routed = false;
        battalion.posture = 'hold';
        battalion.combatStartMen = 0;
      } else if (battalion.posture === 'retreat') {
        battalion.posture = 'hold';
      }
    }
    const still = !moved.has(battalion.id);
    battalion.holdingTurns = battalion.posture === 'hold' && still ? battalion.holdingTurns + 1 : 0;
  });

  // Expérience (§ Situations spéciales, DÉFAUT Q26) : chaque adversaire d'un bataillon détruit,
  // en déroute ou en repli gagne une victoire.
  const winners = new Set<number>();
  for (const i of losers) {
    for (const j of combat.records[i]?.lastOpponents ?? []) {
      const winner = world.battalions[j];
      if (!winner || strength(winner.men) <= 0 || losers.includes(j) || winners.has(j)) continue;
      winners.add(j);
      winner.experience = Math.min(
        config.experience.maxAttackBonus,
        winner.experience + config.experience.attackBonusPerVictory,
      );
      outcomes.set(winner.id, 'won');
    }
  }

  world.battalions.forEach((battalion, i) => {
    const record = combat.records[i];
    const outcome = outcomes.get(battalion.id);
    if (!record || (outcome === undefined && !record.shelled)) return;
    const startMen = combat.menAtStart[i] ?? 0;
    const report: BattalionCombatReport = {
      kind: 'battalion',
      battalion: battalion.id,
      owner: battalion.owner,
      cell: battalion.cell,
      menBefore: startMen,
      dominantType: dominantType(combat.compositionAtStart[i] ?? battalion.men),
      lost: startMen - strength(battalion.men),
      enemies: [...record.enemies].sort((a, b) => a - b),
      outcome: outcome ?? 'fighting',
      ambushed: record.ambushed,
      flanked: record.flanked,
      failedCharge: record.failedCharge,
      shelled: record.shelled,
    };
    reports.push(report);
  });
  reports.push(...sieges);

  world.battalions = world.battalions.filter((battalion) => strength(battalion.men) > 0);
  return { reports, rngState: rng.getState() };
}

/** Puissance brute d'un bataillon (attaque × hommes, sans contexte) : condition de repli. */
export function simplePower(
  battalion:
    | {
        readonly men: Readonly<Record<BattalionType, number>>;
        readonly experience: number;
        readonly disorganization: number;
      }
    | undefined,
): number {
  if (!battalion) return 0;
  let sum = 0;
  for (const type of BATTALION_TYPES) {
    sum += battalion.men[type] * gameConfig.battalions.types[type].attack;
  }
  return sum * (1 + battalion.experience) * (1 - battalion.disorganization);
}

/**
 * Prise d'un lieu (§ Sièges, DÉFAUT Q62) : un bataillon resté tout le tour (`holdTurns` = 1) sur
 * un lieu ennemi dont la garnison est détruite, sans ennemi au contact, prend le lieu ;
 * les cellules de l'ancien propriétaire à 4 cellules au plus passent au vainqueur si aucun de ses
 * bataillons ne les touche.
 */
export function captureSieges(
  world: World,
  moved: ReadonlySet<number>,
  transfer: (cell: number, playerIndex: number) => void,
  reports: CombatReport[],
  damageById: ReadonlyMap<number, number> = new Map(),
): void {
  const { map } = world;
  const radius = config.siege.captureRadiusCells;
  // Capture à plusieurs (GDD § Cas limites) : parmi les bataillons qui peuvent prendre le lieu, le
  // plus gros effectif l'emporte, puis celui qui a infligé le plus de dégâts à la garnison.
  const takers = new Map<number, WorkBattalion>();
  for (const battalion of world.battalions) {
    const p = world.placeAt.get(battalion.cell);
    if (p === undefined || moved.has(battalion.id)) continue;
    const place = world.places[p];
    const previous = (world.owner[battalion.cell] ?? 0) - 1;
    if (!place || previous < 0 || !world.hostile(battalion.owner, previous)) continue;
    if (place.garrison > EPSILON) continue;
    const contested = world.battalions.some(
      (other) =>
        world.hostile(battalion.owner, other.owner) &&
        chebyshev(map, other.cell, battalion.cell) <= config.contactDistanceCells,
    );
    if (contested) continue;
    const best = takers.get(p);
    const men = strength(battalion.men);
    const bestMen = best ? strength(best.men) : -1;
    const better =
      !best ||
      men > bestMen + EPSILON ||
      (Math.abs(men - bestMen) <= EPSILON &&
        (damageById.get(battalion.id) ?? 0) > (damageById.get(best.id) ?? 0) + EPSILON);
    if (better) takers.set(p, battalion);
  }
  for (const [p, battalion] of [...takers].sort((x, y) => x[0] - y[0])) {
    const place = world.places[p];
    const previous = (world.owner[battalion.cell] ?? 0) - 1;
    if (!place || previous < 0) continue;
    transfer(place.cell, battalion.owner);
    place.garrison = 0;
    const r = Math.ceil(radius);
    const px = place.cell % map.width;
    const py = Math.floor(place.cell / map.width);
    for (let y = Math.max(0, py - r); y <= Math.min(map.height - 1, py + r); y++) {
      for (let x = Math.max(0, px - r); x <= Math.min(map.width - 1, px + r); x++) {
        const cell = y * map.width + x;
        if (world.owner[cell] !== previous + 1 || world.placeAt.has(cell)) continue;
        if (Math.hypot(x - px, y - py) > radius) continue;
        const defended = world.battalions.some(
          (other) =>
            other.owner === previous &&
            chebyshev(map, other.cell, cell) <= config.contactDistanceCells,
        );
        if (!defended) transfer(cell, battalion.owner);
      }
    }
    const index = reports.findIndex((r_) => r_.kind === 'siege' && r_.placeCell === place.cell);
    const existing = reports[index];
    const report: SiegeReport =
      existing?.kind === 'siege'
        ? { ...existing, capturedBy: battalion.owner }
        : {
            kind: 'siege',
            placeCell: place.cell,
            defender: previous,
            attackers: [battalion.owner],
            garrisonBefore: 0,
            garrisonLost: 0,
            capturedBy: battalion.owner,
          };
    if (index >= 0) reports[index] = report;
    else reports.push(report);
  }
}

/**
 * Dégâts contre une structure (§ Sièges) : somme des dégâts par homme et par tour, en points de
 * solidité. Les structures elles-mêmes arrivent au jalon M7.
 */
export function structureDamagePerTurn(men: Readonly<Record<BattalionType, number>>): number {
  let sum = 0;
  for (const type of BATTALION_TYPES) {
    sum += men[type] * gameConfig.battalions.types[type].structureDamage;
  }
  return sum;
}
