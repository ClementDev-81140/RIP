/**
 * Ce que chaque joueur reçoit de la partie. Tout message d'état passe par `viewFor` : c'est le
 * seul endroit où décider de ce qu'un joueur voit.
 *
 * - Le territoire et les lieux restent connus de tous (comme au jalon M4).
 * - Les ressources (réserve, Argent, troupes engagées) restent privées.
 * - Brouillard (GDD § Vision, jalon M5) : un bataillon ennemi n'apparaît que s'il est vu par une
 *   troupe du joueur (bataillon ou garnison) à au moins un micro-tick du dernier tour, et seulement
 *   aux micro-ticks où il l'est. On n'en montre que la taille approximative et le type dominant.
 * - Diplomatie (jalon M8) : les alliés partagent leur vision (troupes et garnisons, non
 *   transitive) et se voient en entier (`allies`). Les pactes, les trahisons, les malus et le
 *   journal sont publics ; les propositions ne sont vues que des deux joueurs concernés.
 * - Un joueur éliminé, ou qui ne joue pas, regarde en spectateur : il voit tout.
 */
import { gameConfig } from '../gameConfig.ts';
import { dominantType, strength, upkeep, visionRange } from '../sim/battalions.ts';
import {
  isBuilt,
  lockedTypesFor,
  maxPushesFor,
  maxStrengthFor,
  nearDepot,
  razesOf,
} from '../sim/buildings.ts';
import { simplePower } from '../sim/combat.ts';
import { alliesOf, relationOf } from '../sim/diplomacy.ts';
import type { SimMap } from '../sim/simMap.ts';
import { cellDistance } from '../sim/simMap.ts';
import type {
  BattalionState,
  BattalionTrack,
  CombatReport,
  GameState,
  StructureEvent,
} from '../sim/state.ts';
import { reserveCap, territoryShare } from '../sim/territory.ts';
import { nextThreshold, ranking } from '../sim/victory.ts';
import { victoryThreshold } from '../sim/territory.ts';
import { garrisonViewers, seenBy, type Viewer } from '../sim/vision.ts';
import type { PlayerId } from '../types.ts';
import type {
  AllyBattalionView,
  BuildingView,
  DiplomacyView,
  CombatEventView,
  ForceRange,
  GameView,
  OwnBattalionView,
  SeenBattalionView,
  StructureView,
} from './protocol.ts';

/** Code un tableau d'entiers par plages : `[valeur, longueur, valeur, longueur, …]`. */
export function encodeRuns(values: readonly number[]): number[] {
  const runs: number[] = [];
  for (let i = 0; i < values.length;) {
    const value = values[i] ?? 0;
    let end = i + 1;
    while (end < values.length && values[end] === value) end++;
    runs.push(value, end - i);
    i = end;
  }
  return runs;
}

/** Décode `encodeRuns` dans un tableau de `size` octets ; `null` si le codage est incohérent. */
export function decodeRuns(runs: readonly number[], size: number): Uint8Array | null {
  const values = new Uint8Array(size);
  let at = 0;
  for (let i = 0; i + 1 < runs.length; i += 2) {
    const value = runs[i] ?? 0;
    const length = runs[i + 1] ?? 0;
    if (at + length > size) return null;
    values.fill(value, at, at + length);
    at += length;
  }
  return at === size ? values : null;
}

/** Effectif arrondi au pas de `enemyStrengthRounding`, jamais à zéro (DÉFAUT Q55). */
export function approximateStrength(men: number): number {
  const step = gameConfig.vision.enemyStrengthRounding;
  return Math.max(step, Math.round(men / step) * step);
}

/** Pertes ennemies arrondies au pas de `enemyLossRounding` (DÉFAUT Q63). */
export function roundEnemyLoss(lost: number): number {
  const step = gameConfig.combat.enemyLossRounding;
  return Math.round(lost / step) * step;
}

/**
 * Puissance estimée d'un ennemi vu (DÉFAUT Q64) : effectif approximatif ± un demi-pas d'arrondi,
 * attaque de son type dominant, ± l'incertitude sur la composition.
 */
export function estimatePower(
  approxStrength: number,
  type: SeenBattalionView['dominantType'],
  seenAtEnd: boolean,
): ForceRange {
  const half = gameConfig.vision.enemyStrengthRounding / 2;
  const { seenSpread, lostSightSpread } = gameConfig.combat.estimate;
  const spread = seenAtEnd ? seenSpread : lostSightSpread;
  const attack = gameConfig.battalions.types[type].attack;
  return {
    low: Math.max(0, approxStrength - half) * attack * (1 - spread),
    high: (approxStrength + half) * attack * (1 + spread),
  };
}

/**
 * Cellule de chaque bataillon à chaque micro-tick du dernier tour. Sans trajet (début de partie,
 * reprise d'une partie), une seule image : les positions de l'état.
 */
function frames(
  state: GameState,
  tracks: readonly BattalionTrack[] | null,
): { count: number; cellsOf: (battalion: BattalionState) => readonly number[] } {
  const byId = new Map((tracks ?? []).map((track) => [track.id, track.cells]));
  const count = tracks && tracks.length > 0 ? gameConfig.clock.microTicksPerTurn + 1 : 1;
  return {
    count,
    cellsOf: (battalion) => {
      const cells = byId.get(battalion.id);
      return cells && cells.length === count
        ? cells
        : new Array<number>(count).fill(battalion.cell);
    },
  };
}

export function viewFor(
  map: SimMap,
  state: GameState,
  playerId: PlayerId | null,
  tracks: readonly BattalionTrack[] | null = null,
  combats: readonly CombatReport[] | null = null,
  structureEvents: readonly StructureEvent[] | null = null,
): GameView {
  const index = state.players.findIndex((player) => player.id === playerId);
  const self = state.players[index];
  const over = state.outcome !== null || state.turn >= gameConfig.clock.turnsPerGame;
  // Spectateur : joueur éliminé ou hors de la partie (GDD § Élimination) ; il voit tout.
  const spectator = self === undefined || self.eliminatedTurn >= 0;
  const { count, cellsOf } = frames(state, tracks);
  const own = state.battalions.filter((battalion) => battalion.owner === index);
  const ownTracks = own.map(cellsOf);
  const allies = self === undefined ? [] : alliesOf(state.diplomacy, index);
  const allied = state.battalions.filter((battalion) => allies.includes(battalion.owner));
  const alliedTracks = allied.map(cellsOf);
  const friendlyOwner = (owner: number) => owner === index || allies.includes(owner);

  const battalions: OwnBattalionView[] = own.map((battalion, i) => ({
    id: battalion.id,
    men: { ...battalion.men },
    cell: battalion.cell,
    path: [...battalion.path],
    posture: battalion.posture,
    experience: battalion.experience,
    disorganization: battalion.disorganization,
    track: [...(ownTracks[i] ?? [battalion.cell])],
    arrivalPosture: battalion.arrivalPosture,
    withdraw: { ...battalion.withdraw },
    retreatTo: battalion.retreatTo,
    routed: battalion.routed,
    contactTurns: battalion.contactTurns,
    holdingTurns: battalion.holdingTurns,
    combatStartMen: battalion.combatStartMen,
    demolishTarget: battalion.demolishTarget,
    estimate: null,
  }));

  const alliedViews: AllyBattalionView[] = allied.map((battalion, i) => ({
    id: battalion.id,
    owner: battalion.owner,
    men: { ...battalion.men },
    cell: battalion.cell,
    posture: battalion.posture,
    routed: battalion.routed,
    track: [...(alliedTracks[i] ?? [battalion.cell])],
  }));

  const seen: SeenBattalionView[] = [];
  if (self !== undefined || spectator) {
    const garrisons = [index, ...allies].flatMap((player) => garrisonViewers(state, player));
    const viewersAt: Viewer[][] = [];
    for (let tick = 0; tick < count; tick++) {
      viewersAt.push([
        ...garrisons,
        ...own.map((battalion, i) => ({
          cell: ownTracks[i]?.[tick] ?? battalion.cell,
          range: visionRange(battalion.men),
        })),
        ...allied.map((battalion, i) => ({
          cell: alliedTracks[i]?.[tick] ?? battalion.cell,
          range: visionRange(battalion.men),
        })),
      ]);
    }
    for (const battalion of state.battalions) {
      if (friendlyOwner(battalion.owner)) continue;
      const cells = cellsOf(battalion);
      const track = spectator
        ? [...cells]
        : cells.map((cell, tick) => (seenBy(map, viewersAt[tick] ?? [], cell) ? cell : -1));
      if (track.every((cell) => cell < 0)) continue;
      const seenAtEnd = (track.at(-1) ?? -1) >= 0;
      const approxStrength = spectator
        ? strength(battalion.men)
        : approximateStrength(strength(battalion.men));
      const type = dominantType(battalion.men);
      seen.push({
        id: battalion.id,
        owner: battalion.owner,
        approxStrength,
        dominantType: type,
        track,
        power: estimatePower(approxStrength, type, seenAtEnd),
        entrenched:
          seenAtEnd &&
          (map.terrain[battalion.cell] === 'forest' ||
            (battalion.posture === 'hold' &&
              battalion.holdingTurns >= gameConfig.combat.failedCharge.entrenchedAfterHoldTurns)),
        routed: seenAtEnd && battalion.routed,
      });
    }
    // Estimation du rapport de force de chacun de ses bataillons (DÉFAUT Q64).
    battalions.forEach((view, i) => {
      const ownPower = simplePower(own[i]);
      if (ownPower <= 0) return;
      let low = 0;
      let high = 0;
      for (const enemy of seen) {
        const at = enemy.track.at(-1) ?? -1;
        if (at < 0 || cellDistance(map, at, view.cell) > gameConfig.combat.estimate.radiusCells) {
          continue;
        }
        low += enemy.power.low;
        high += enemy.power.high;
      }
      if (high > 0)
        battalions[i] = { ...view, estimate: { low: low / ownPower, high: high / ownPower } };
    });
  }
  const seenIds = new Set(seen.map((enemy) => enemy.id));

  // Bâtiments et structures (DÉFAUT Q66) : les siens, et ceux des autres vus à la fin du tour.
  const endViewers: Viewer[] =
    self === undefined
      ? []
      : [
          ...[index, ...allies].flatMap((player) => garrisonViewers(state, player)),
          ...[...own, ...allied].map((battalion) => ({
            cell: battalion.cell,
            range: visionRange(battalion.men),
          })),
        ];
  const sight = (cell: number) => spectator || seenBy(map, endViewers, cell);
  const known = (owner: number, cells: readonly number[]) =>
    (index >= 0 && friendlyOwner(owner)) || cells.some(sight);
  const buildings: BuildingView[] = state.buildings
    .filter((b) => known(b.owner, [b.cell]))
    .map((b) => ({
      id: b.id,
      type: b.type,
      owner: b.owner,
      cell: b.cell,
      level: b.level,
      hp: b.hp,
      buildTurnsLeft: b.buildTurnsLeft,
      buildTurns: b.buildTurnsLeft > 0 ? gameConfig.buildings.heavy[b.type].buildTurns : 0,
      razing: b.razing,
      ruined: b.ruined,
    }));
  const structures: StructureView[] = state.structures
    .filter((s) => known(s.owner, s.cells))
    .map((s) => ({
      id: s.id,
      type: s.type,
      owner: s.owner,
      cells: [...s.cells],
      progress: s.progress,
      hp: s.hp,
      maxHp: gameConfig.buildings.durability[s.type],
      builder: index >= 0 && s.owner === index && !isBuilt(s) ? s.builder : -1,
      razing: s.razing,
    }));
  const structureEventViews = (structureEvents ?? []).filter(
    (event) => (index >= 0 && (event.owner === index || event.by === index)) || sight(event.cell),
  );
  const combatViews: CombatEventView[] = [];
  for (const report of combats ?? []) {
    if (report.kind === 'siege') {
      const involved = spectator || report.defender === index || report.attackers.includes(index);
      if (involved || report.capturedBy >= 0) combatViews.push(report);
      continue;
    }
    if (report.owner === index || allies.includes(report.owner) || spectator) {
      combatViews.push(report);
    } else if (index >= 0 && (report.enemies.includes(index) || seenIds.has(report.battalion))) {
      combatViews.push({
        ...report,
        menBefore: approximateStrength(report.menBefore),
        lost: roundEnemyLoss(report.lost),
      });
    }
  }

  return {
    mapId: state.mapId,
    turn: state.turn,
    turnsPerGame: gameConfig.clock.turnsPerGame,
    over,
    own:
      self === undefined
        ? null
        : {
            index,
            reserve: self.reserve,
            reserveCap: reserveCap(state, self.id),
            money: self.money,
            engaged:
              self.pushes.reduce((sum, push) => sum + push.troops, 0) +
              own.reduce((sum, battalion) => sum + strength(battalion.men), 0),
            upkeep: own.reduce(
              (sum, battalion) =>
                sum +
                upkeep(battalion.men) *
                  (nearDepot({ map, buildings: state.buildings }, index, battalion.cell)
                    ? 1 - gameConfig.buildings.depot.upkeepReduction
                    : 1),
              0,
            ),
            limits: {
              maxStrength: maxStrengthFor(state.buildings, index),
              maxPushes: maxPushesFor(state.buildings, index),
              lockedTypes: lockedTypesFor(state.buildings, index),
              razes: razesOf(state, index),
              maxRazes: gameConfig.buildings.maxConcurrentRazes,
            },
          },
    players: state.players.map((player, i) => ({
      id: player.id,
      hqCell: player.hqCell,
      territoryShare: territoryShare(state, player.id),
      eliminatedTurn: player.eliminatedTurn,
      lastStand: player.lastStand,
      betrayals: state.diplomacy.betrayals[i] ?? 0,
      relation: index >= 0 && i !== index ? relationOf(state.diplomacy, index, i) : 'none',
      inactive: state.diplomacy.inactive[i] ?? false,
      pushes: player.pushes.map((push) => ({
        id: push.id,
        targetCell: push.targetCell,
        troops: player.id === playerId ? push.troops : null,
      })),
    })),
    ownerRuns: encodeRuns(state.owner),
    places: state.places.map((place) => ({ ...place })),
    ranking: over ? (state.outcome?.ranking ?? ranking(state)) : null,
    spectator,
    allies: alliedViews,
    diplomacy: diplomacyView(state, index),
    log: [...state.log],
    outcome: state.outcome,
    victory: victoryView(state),
    battalions,
    seen,
    combats: combatViews,
    buildings,
    structures,
    brokenBridges: [...state.brokenBridges],
    structureEvents: structureEventViews,
  };
}

/**
 * Diplomatie vue par un joueur : pactes, trahisons, malus et bonus publics ; propositions,
 * délais et plafonds d'échange du joueur seulement. Les tours sont des numéros de tour (1 à 36).
 */
function diplomacyView(state: GameState, index: number): DiplomacyView {
  const { diplomacy } = state;
  const { pactProposalValidityTurns, pactProposalCooldownTurns } = gameConfig.communication;
  const mine = (a: number, b: number) => index >= 0 && (a === index || b === index);
  return {
    pacts: diplomacy.pacts.map((pact) => ({
      a: pact.a,
      b: pact.b,
      kind: pact.kind,
      sinceTurn: pact.since + 1,
      lastTurn: pact.endsAt,
    })),
    betrayals: [...diplomacy.betrayals],
    proposals: diplomacy.proposals
      .filter((p) => mine(p.from, p.to))
      .map((p) => ({
        from: p.from,
        to: p.to,
        kind: p.kind,
        lastTurn: p.turn + pactProposalValidityTurns + 1,
      })),
    nextProposalTurns: diplomacy.lastProposals
      .filter((p) => p.from === index)
      .map((p) => ({ player: p.to, turn: p.turn + pactProposalCooldownTurns + 1 })),
    cooldowns: diplomacy.cooldowns
      .filter((c) => mine(c.a, c.b))
      .map((c) => ({ player: c.a === index ? c.b : c.a, turn: c.until + 1 })),
    modifiers: diplomacy.modifiers.map((m) => ({
      player: m.player,
      reason: m.reason,
      attack: m.attack,
      defense: m.defense,
      lastTurn: m.until,
    })),
    graces: diplomacy.graces
      .filter((g) => mine(g.guest, g.host))
      .map((g) => ({ guest: g.guest, host: g.host, lastTurn: g.until })),
    allowance: index >= 0 ? { ...(diplomacy.allowances[index] ?? { money: 0, troops: 0 }) } : null,
  };
}

/** Seuil du tour qui se joue, prochain palier et tours restants (GDD § Information publique). */
function victoryView(state: GameState): GameView['victory'] {
  const turn = Math.min(state.turn + 1, gameConfig.clock.turnsPerGame);
  return {
    threshold: victoryThreshold(turn),
    next: nextThreshold(turn),
    turnsLeft: Math.max(0, gameConfig.clock.turnsPerGame - state.turn),
    alertShares: [...gameConfig.victory.alertShares],
  };
}
