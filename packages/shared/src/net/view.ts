/**
 * Ce que chaque joueur reçoit de la partie V2 (GDD v2 « Communication et information publique »,
 * « Vision et brouillard »). Tout message d'état passe par `viewFor` : c'est le seul endroit où
 * décider de ce qu'un joueur voit.
 *
 * - Le territoire, les propriétaires de zone et les lieux restent connus de tous (GDD v2
 *   « Propriétaires publics »).
 * - Les ressources (Argent) restent privées.
 * - Brouillard : un bataillon ennemi n'apparaît que s'il est vu par une troupe du joueur (bataillon
 *   ou garnison) à la fin du tour, à une distance ≤ sa portée de vision en zones. On n'en montre
 *   que la taille approximative et le type dominant. Pas de micro-ticks (GDD v2 « À supprimer ») :
 *   une seule image par tour, la position de fin de tour.
 * - Diplomatie (conservée, adaptée aux zones) : les alliés partagent leur vision (non transitive) et
 *   se voient en entier (`allies`). Les pactes, trahisons et le journal sont publics.
 * - Un joueur éliminé, ou qui ne joue pas, regarde en spectateur : il voit tout.
 */
import { gameConfig } from '../gameConfig.ts';
import { dominantType, totalMen, visionRange } from '../sim/battalions.ts';

/** Identifie les plages consécutives de même valeur (codage compact du propriétaire des zones). */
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

import type { SimZoneMap } from '../sim/zoneMap.ts';
import { zoneDistance } from '../sim/zoneMap.ts';
import type {
  DiplomacyState,
  GameState,
  GameOutcome,
  RankingEntry,
  BattleReport,
  PublicEvent,
} from '../sim/state.ts';
import type { PlayerId, Posture, BattalionType, Composition, BattleChoice } from '../types.ts';
import type {
  AllyBattalionView,
  BuildingView,
  DiplomacyView,
  GameView,
  OwnBattalionView,
  OwnView,
  SeenBattalionView,
  StructureView,
} from './protocol.ts';
import type { BattleReport as BattleReportView } from '../sim/state.ts';

/** Effectif arrondi au pas de `enemyStrengthRounding`, jamais à zéro (DÉFAUT Q55). */
export function approximateStrength(men: number): number {
  const step = gameConfig.vision.enemyStrengthRounding;
  return Math.max(step, Math.round(men / step) * step);
}

/**
 * Vérifie si une zone `target` est vue par un ensemble de « viewers » (bataillons et garnisons) à
 * la fin du tour. Un viewer voit dans un rayon de `visionRange` zones (distance de Manhattan).
 */
function seenBy(
  map: SimZoneMap,
  viewers: readonly { readonly zone: number; readonly range: number }[],
  target: number,
): boolean {
  for (const viewer of viewers) {
    if (zoneDistance(map, viewer.zone, target) <= viewer.range) return true;
  }
  return false;
}

/** Camps alliés à `index` (alliances, non transitives, GDD v2 « Ce qui se partage entre alliés »). */
function alliesOf(diplomacy: DiplomacyState, index: number): number[] {
  const allies: number[] = [];
  for (const pact of diplomacy.pacts) {
    if (pact.kind !== 'alliance') continue;
    if (pact.a === index) allies.push(pact.b);
    else if (pact.b === index) allies.push(pact.a);
  }
  return allies;
}

/** Relation de `index` vers `other` (GDD v2 « Diplomatie et trahison »). */
function relationOf(
  diplomacy: DiplomacyState,
  index: number,
  other: number,
): GameView['players'][number]['relation'] {
  if (index === other) return 'none';
  for (const pact of diplomacy.pacts) {
    if (pact.kind !== 'alliance') continue;
    if ((pact.a === index && pact.b === other) || (pact.b === index && pact.a === other)) {
      return 'allied';
    }
  }
  // Hostile si un pacte de non-agression a été rompu entre les deux, sinon neutre.
  const broken = diplomacy.betrayals.length > 0;
  return broken ? 'hostile' : 'neutral';
}

/** Part des zones franchissables tenues par un joueur (GDD v2 « Points de victoire »). */
export function zoneShareOf(state: GameState, map: SimZoneMap, playerIndex: number): number {
  if (map.passableZones === 0) return 0;
  const owned = state.owner.reduce((count, owner, zone) => {
    if (owner !== playerIndex + 1) return count;
    return map.passable[zone] === 1 ? count + 1 : count;
  }, 0);
  return owned / map.passableZones;
}

/** Compte les zones franchissables d'un joueur (pour le classement). */
export function zoneCountOf(state: GameState, map: SimZoneMap, playerIndex: number): number {
  return state.owner.reduce((count, owner, zone) => {
    if (owner !== playerIndex + 1) return count;
    return map.passable[zone] === 1 ? count + 1 : count;
  }, 0);
}

export function viewFor(
  map: SimZoneMap,
  state: GameState,
  playerId: PlayerId | null,
  battles: readonly BattleReport[] | null = null,
): GameView {
  const index = state.players.findIndex((player) => player.id === playerId);
  const self = state.players[index];
  const over =
    state.outcome !== null || (state.turnLimit !== null && state.turn >= state.turnLimit);
  // Spectateur : joueur éliminé ou hors de la partie ; il voit tout.
  const spectator = self === undefined || self.eliminatedTurn >= 0;
  const own = state.battalions.filter((battalion) => battalion.owner === index);
  const allies = self === undefined ? [] : alliesOf(state.diplomacy, index);
  const allied = state.battalions.filter((battalion) => allies.includes(battalion.owner));
  const friendlyOwner = (owner: number) => owner === index || allies.includes(owner);

  const battalions: OwnBattalionView[] = own.map((battalion) => ({
    id: battalion.id,
    men: { ...battalion.men },
    zone: battalion.zone,
    path: [...battalion.path],
    arrivalPosture: battalion.arrivalPosture,
    lastChoice: battalion.lastChoice,
    fleeThreshold: battalion.fleeThreshold,
    routed: battalion.routed,
    holdingTurns: battalion.holdingTurns,
    battleStartMen: battalion.battleStartMen,
    experience: battalion.experience,
    disorganized: battalion.disorganized,
    inBattle:
      state.disputed.some((zone) => zone.battalions.includes(battalion.id)) ||
      state.battalions.some(
        (other) =>
          other.zone === battalion.zone &&
          other.owner !== battalion.owner &&
          !state.diplomacy.pacts.some(
            (pact) =>
              (pact.a === other.owner && pact.b === battalion.owner) ||
              (pact.b === other.owner && pact.a === battalion.owner),
          ),
      ),
  }));

  const alliedViews: AllyBattalionView[] = allied.map((battalion) => ({
    id: battalion.id,
    owner: battalion.owner,
    men: { ...battalion.men },
    zone: battalion.zone,
    routed: battalion.routed,
  }));

  // Viewers à la fin du tour : bataillons (soi + alliés) et garnisons (soi + alliés).
  const endViewers: { zone: number; range: number }[] =
    self === undefined
      ? []
      : [
          ...[index, ...allies].flatMap((player) => {
            return state.garrisons
              .filter((garrison) => state.owner[garrison.zone] === player + 1)
              .map((garrison) => ({
                zone: garrison.zone,
                range: visionRange(garrisonMenComposition(garrison)),
              }));
          }),
          ...[...own, ...allied].map((battalion) => ({
            zone: battalion.zone,
            range: visionRange(battalion.men),
          })),
        ];

  const seen: SeenBattalionView[] = [];
  if (self !== undefined || spectator) {
    for (const battalion of state.battalions) {
      if (friendlyOwner(battalion.owner)) continue;
      const zone = battalion.zone;
      const visible = spectator || seenBy(map, endViewers, zone);
      if (!visible) continue;
      const men = totalMen(battalion.men);
      seen.push({
        id: battalion.id,
        owner: battalion.owner,
        approxStrength: spectator ? men : approximateStrength(men),
        dominantType: dominantType(battalion.men),
        zone: spectator ? zone : zone,
        routed: battalion.routed,
      });
    }
  }

  // Bâtiments et structures : les siens, et ceux des autres vus à la fin du tour.
  const sight = (zone: number) => spectator || seenBy(map, endViewers, zone);
  const known = (owner: number, zone: number) =>
    (index >= 0 && friendlyOwner(owner)) || sight(zone);
  const buildings: BuildingView[] = state.buildings
    .filter((b) => known(b.owner, b.zone))
    .map((b) => ({
      id: b.id,
      type: b.type,
      owner: b.owner,
      zone: b.zone,
      level: b.level,
      hp: b.hp,
      buildTurnsLeft: b.buildTurnsLeft,
      ruined: b.ruined,
    }));
  const structures: StructureView[] = state.structures
    .filter((s) => known(s.owner, s.zone))
    .map((s) => ({
      id: s.id,
      type: s.type,
      owner: s.owner,
      zone: s.zone,
      progress: s.progress,
      hp: s.hp,
      builder: index >= 0 && s.owner === index ? s.builder : -1,
    }));

  // Batailles du dernier tour : celles qui le concernent ou qu'il a vues.
  const seenIds = new Set(seen.map((enemy) => enemy.id));
  const battleViews: BattleReportView[] = (battles ?? []).filter((report) => {
    if (spectator) return true;
    return report.battalions.some(
      (b) => b.owner === index || allies.includes(b.owner) || seenIds.has(b.id),
    );
  });

  const ownView: OwnView | null =
    self === undefined
      ? null
      : {
          index,
          money: self.money,
          limits: {
            maxStrength: gameConfig.v2.battalions.maxStrength,
            lockedTypes: lockedTypesFor(state, index),
          },
        };

  return {
    mapId: state.mapId,
    turn: state.turn,
    turnLimit: state.turnLimit,
    over,
    own: ownView,
    players: state.players.map((player, i) => ({
      id: player.id,
      hqZone: player.hqZone,
      zoneShare: zoneShareOf(state, map, i),
      eliminatedTurn: player.eliminatedTurn,
      lastStand: player.lastStand,
      betrayals: state.diplomacy.betrayals[i] ?? 0,
      relation: index >= 0 && i !== index ? relationOf(state.diplomacy, index, i) : 'none',
      inactive: state.diplomacy.inactive[i] ?? false,
    })),
    ownerRuns: encodeRuns(state.owner),
    places: state.garrisons.map((garrison) => ({
      zone: garrison.zone,
      type: garrison.type,
      garrison: garrison.men,
      max: garrison.max,
    })),
    starts: map.startPositions.map((start, i) => ({ index: i, zone: start.zone })),
    ranking: over ? (state.outcome?.ranking ?? defaultRanking(state, map)) : null,
    battalions,
    seen,
    battles: battleViews,
    buildings,
    structures,
    spectator,
    allies: alliedViews,
    diplomacy: diplomacyView(state.diplomacy, index),
    log: [...state.log],
    outcome: state.outcome,
  };
}

/** Types de bataillon verrouillés sans atelier (GDD v2 « Bâtiments lourds »). */
function lockedTypesFor(state: GameState, index: number): readonly BattalionType[] {
  const hasWorkshop = state.buildings.some((b) => b.owner === index && b.type === 'workshop');
  if (hasWorkshop) return [];
  return gameConfig.v2.battalions.lockedTypes;
}

/** Composition d'une garnison (vu comme infanterie, GDD v2 « Vision »). */
function garrisonMenComposition(garrison: { men: number }): Composition {
  const infantry = Math.min(garrison.men, gameConfig.v2.battalions.maxStrength);
  return { infantry, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 };
}

/** Classement par part de zones, utilisé si `outcome` est absent (fin par limite de tours). */
function defaultRanking(state: GameState, map: SimZoneMap): RankingEntry[] {
  const entries = state.players.map((player, i) => ({
    playerId: player.id,
    zoneShare: zoneShareOf(state, map, i),
    zones: zoneCountOf(state, map, i),
    eliminatedTurn: player.eliminatedTurn,
    victoryPoints: player.victoryPoints ?? 0,
  }));
  entries.sort((a, b) => b.zones - a.zones || a.eliminatedTurn - b.eliminatedTurn);
  return entries.map((entry, rank) => ({
    playerId: entry.playerId,
    rank: rank + 1,
    zoneShare: entry.zoneShare,
    hqs: 0,
    victoryPoints: entry.victoryPoints,
    eliminatedTurn: entry.eliminatedTurn,
  }));
}

/** Diplomatie vue par un joueur (GDD v2 « Communication et information publique »). */
function diplomacyView(diplomacy: DiplomacyState, index: number): DiplomacyView {
  const mine = (a: number, b: number) => index >= 0 && (a === index || b === index);
  const legacy = diplomacy as Partial<DiplomacyState>;
  return {
    pacts: diplomacy.pacts.map((pact) => ({
      a: pact.a,
      b: pact.b,
      kind: pact.kind,
      sinceTurn: pact.since + 1,
      lastTurn: pact.endsAt,
      ...(pact.noticeEndsAt === undefined ? {} : { noticeEndsAt: pact.noticeEndsAt }),
    })),
    betrayals: [...diplomacy.betrayals],
    proposals: (legacy.proposals ?? [])
      .filter((proposal) => mine(proposal.from, proposal.to))
      .map((proposal) => ({ ...proposal })),
    cooldowns: (legacy.betrayalCooldowns ?? [])
      .filter((entry) => mine(entry.a, entry.b))
      .map((entry) => ({ player: entry.a === index ? entry.b : entry.a, turn: entry.until })),
  };
}

export type { GameOutcome, PublicEvent, Posture, BattleChoice };
