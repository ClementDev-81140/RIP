/**
 * Combat à l'écran (jalon M6) : ce que la vue envoyée par le serveur donne à afficher du combat.
 * Journal des combats du dernier tour, repères de contact et de siège, pertes rejouées pendant la
 * lecture du tour, avertissement avant une charge contre une position retranchée, textes de
 * l'estimation et de la condition de repli. Aucune règle de combat ici : pertes, déroutes et
 * estimations viennent de `viewFor` ; le client ne fait que les mettre en mots et en images.
 */
import {
  gameConfig,
  type BattalionType,
  type CombatEventView,
  type CombatOutcome,
  type ForceRange,
  type GameView,
  type OwnBattalionView,
  type Posture,
  type SeenBattalionView,
  type WithdrawCondition,
} from '@rip/shared';
import type { Point } from '../scene/polylines.ts';
import { de } from './french';

const TICKS = gameConfig.clock.microTicksPerTurn;
const CONTACT = gameConfig.combat.contactDistanceCells;
const ENTRENCHED_AFTER = gameConfig.combat.failedCharge.entrenchedAfterHoldTurns;

const whole = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat('fr-FR', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});
const short = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 1 });
const percent = new Intl.NumberFormat('fr-FR', { style: 'percent', maximumFractionDigits: 0 });

/** Centre d'une cellule (index), en cellules. */
const cellCenter = (cell: number, width: number): Point => ({
  x: (cell % width) + 0.5,
  y: Math.floor(cell / width) + 0.5,
});

/** Distance entre deux cellules (en cases, diagonales comprises), comme la règle du contact. */
export function chebyshev(a: number, b: number, width: number): number {
  return Math.max(
    Math.abs((a % width) - (b % width)),
    Math.abs(Math.floor(a / width) - Math.floor(b / width)),
  );
}

export const OUTCOME_TEXTS: Record<CombatOutcome, string> = {
  fighting: 'au contact',
  won: 'victoire',
  retreated: 'se replie',
  routed: 'en déroute',
  destroyed: 'anéanti',
};

const TYPE_PLURALS: Record<BattalionType, string> = {
  infantry: 'fantassins',
  cavalry: 'cavaliers',
  scouts: 'éclaireurs',
  engineers: 'sapeurs',
  artillery: 'artilleurs',
};

/** Ce qu'il faut pour nommer joueurs et lieux dans le journal. */
export interface CombatNames {
  readonly player: (index: number) => string;
  readonly place: (cell: number) => string;
}

/** Une ligne du journal des combats. */
export interface CombatLine {
  readonly key: string;
  /** Cellule où centrer la vue quand on clique la ligne. */
  readonly cell: number;
  readonly text: string;
  /** Ses propres troupes (pertes exactes), un ennemi (arrondi) ou un siège. */
  readonly tone: 'own' | 'enemy' | 'siege';
  /** Mauvaise nouvelle pour soi (déroute, anéanti, lieu perdu…). */
  readonly bad: boolean;
}

function flags(report: Extract<CombatEventView, { kind: 'battalion' }>): string[] {
  const out: string[] = [];
  if (report.ambushed) out.push('embuscade');
  if (report.flanked) out.push('pris de flanc');
  if (report.failedCharge) out.push('charge brisée');
  if (report.shelled) out.push('sous le feu de l’artillerie');
  return out;
}

const listNames = (indices: readonly number[], names: CombatNames) =>
  indices.length === 0 ? 'la garnison' : indices.map((i) => names.player(i)).join(', ');

/**
 * Journal des combats du dernier tour, dans l'ordre : ses bataillons, les ennemis, les sièges.
 * Textes en français ; les pertes d'un ennemi sont déjà arrondies par le serveur (« env. »).
 */
export function combatLines(view: GameView, names: CombatNames): CombatLine[] {
  const me = view.own?.index ?? -1;
  const own: CombatLine[] = [];
  const enemy: CombatLine[] = [];
  const sieges: CombatLine[] = [];
  for (const report of view.combats) {
    if (report.kind === 'siege') {
      const place = names.place(report.placeCell);
      const left = report.garrisonBefore - report.garrisonLost;
      const defender = report.defender >= 0 ? names.player(report.defender) : 'neutre';
      let text = `Siège ${de(place)} (${defender}) : garnison ${whole.format(report.garrisonBefore)} → ${whole.format(Math.max(0, left))}`;
      if (report.capturedBy >= 0) text = `${names.player(report.capturedBy)} prend ${place}`;
      sieges.push({
        key: `s${String(report.placeCell)}`,
        cell: report.placeCell,
        text,
        tone: 'siege',
        bad: report.defender === me && me >= 0 && report.capturedBy >= 0,
      });
      continue;
    }
    const after = report.menBefore - report.lost;
    const extra = flags(report);
    const tail = [OUTCOME_TEXTS[report.outcome], ...extra].join(', ');
    const against = listNames(
      report.enemies.filter((i) => i !== report.owner),
      names,
    );
    if (report.owner === me) {
      const losses = report.lost > 0 ? `−${whole.format(report.lost)} hommes` : 'aucune perte';
      own.push({
        key: `o${String(report.battalion)}`,
        cell: report.cell,
        text: `Bataillon ${String(report.battalion)} contre ${against} : ${losses} (${whole.format(report.menBefore)} → ${whole.format(Math.max(0, after))}), ${tail}`,
        tone: 'own',
        bad:
          report.outcome === 'routed' ||
          report.outcome === 'destroyed' ||
          report.outcome === 'retreated',
      });
    } else {
      const losses =
        report.lost > 0 ? `env. −${whole.format(report.lost)}` : 'pertes faibles ou nulles';
      enemy.push({
        key: `e${String(report.battalion)}`,
        cell: report.cell,
        text: `${names.player(report.owner)}, ~${whole.format(report.menBefore)} ${TYPE_PLURALS[report.dominantType]} : ${losses}, ${tail}`,
        tone: 'enemy',
        bad: false,
      });
    }
  }
  return [...own, ...enemy, ...sieges];
}

/** Repère de combat sur la carte : mêlée entre deux bataillons, ou siège d'un lieu. */
export interface CombatMarker {
  readonly key: string;
  readonly kind: 'clash' | 'siege';
  readonly center: Point;
}

/**
 * Repères des combats du dernier tour : une mêlée entre chaque bataillon et l'ennemi au contact
 * (au milieu des deux), un siège sur chaque lieu attaqué. Les bataillons qui ont quitté le combat
 * (repli, déroute) n'en laissent pas : seuls ceux encore au contact ou vainqueurs.
 */
export function combatMarkers(view: GameView, width: number): CombatMarker[] {
  const markers = new Map<string, CombatMarker>();
  const battles = view.combats.filter(
    (report): report is Extract<CombatEventView, { kind: 'battalion' }> =>
      report.kind === 'battalion',
  );
  const sieged = new Set<number>();
  for (const report of view.combats) {
    if (report.kind !== 'siege' || report.capturedBy >= 0) continue;
    sieged.add(report.placeCell);
    markers.set(`s${String(report.placeCell)}`, {
      key: `s${String(report.placeCell)}`,
      kind: 'siege',
      center: cellCenter(report.placeCell, width),
    });
  }
  for (const report of battles) {
    if (report.outcome !== 'fighting' && report.outcome !== 'won') continue;
    const partner = battles.find(
      (other) =>
        other !== report &&
        other.owner !== report.owner &&
        report.enemies.includes(other.owner) &&
        chebyshev(other.cell, report.cell, width) <= CONTACT + 1,
    );
    const a = cellCenter(report.cell, width);
    if (!partner) {
      // Contre une garnison (déjà repérée par le siège) ou un ennemi hors de vue.
      if ([...sieged].some((cell) => chebyshev(cell, report.cell, width) <= CONTACT + 1)) continue;
      markers.set(`c${String(report.cell)}`, {
        key: `c${String(report.cell)}`,
        kind: 'clash',
        center: a,
      });
      continue;
    }
    const pair = [report.cell, partner.cell].sort((x, y) => x - y).join('-');
    const b = cellCenter(partner.cell, width);
    markers.set(`c${pair}`, {
      key: `c${pair}`,
      kind: 'clash',
      center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    });
  }
  return [...markers.values()];
}

/** Pertes à rejouer pendant la lecture du tour, par bataillon (clé `o12` ou `e7`). */
export interface LossReplay {
  readonly lost: number;
  readonly type: BattalionType;
  readonly cell: number;
  readonly owner: number;
  readonly destroyed: boolean;
}

/** Pertes du dernier tour de ses bataillons et des ennemis vus, pour les faire tomber à l'écran. */
export function lossReplays(view: GameView): Map<string, LossReplay> {
  const me = view.own?.index ?? -1;
  const out = new Map<string, LossReplay>();
  for (const report of view.combats) {
    if (report.kind !== 'battalion' || report.lost <= 0) continue;
    const key = `${report.owner === me ? 'o' : 'e'}${String(report.battalion)}`;
    out.set(key, {
      lost: report.lost,
      type: report.dominantType,
      cell: report.cell,
      owner: report.owner,
      destroyed: report.outcome === 'destroyed',
    });
  }
  return out;
}

/**
 * Hommes encore debout à l'écran au micro-tick `tick`, en plus de l'effectif de fin de tour : les
 * pertes tombent régulièrement pendant la lecture (le serveur les retire en fin de tour).
 */
export function pendingLosses(lost: number, tick: number): number {
  if (lost <= 0) return 0;
  const f = Math.min(1, Math.max(0, tick / TICKS));
  return Math.round(lost * (1 - f));
}

/** Retranché aux yeux du joueur : tient depuis assez de tours (la forêt n'est pas vue ici). */
export const ownEntrenched = (battalion: OwnBattalionView): boolean =>
  battalion.posture === 'hold' && battalion.holdingTurns >= ENTRENCHED_AFTER;

/**
 * Ennemis vus et retranchés qu'une charge irait frapper : ceux dont la dernière position vue est
 * à portée de contact (plus une case de marge) de `cell`. Vide si la posture n'est pas la charge.
 */
export function entrenchedTargets(
  seen: readonly SeenBattalionView[],
  cell: number,
  posture: Posture | null,
  width: number,
): SeenBattalionView[] {
  if (posture !== 'charge') return [];
  return seen.filter((enemy) => {
    if (!enemy.entrenched) return false;
    let at = -1;
    for (let i = enemy.track.length - 1; i >= 0 && at < 0; i--) at = enemy.track[i] ?? -1;
    return at >= 0 && chebyshev(at, cell, width) <= CONTACT + 1;
  });
}

/** Texte de l'avertissement avant une charge contre une position retranchée (GDD § Combat). */
export function chargeWarningText(count: number): string {
  const { cavalryLossMultiplier: cavalry, infantryLossMultiplier: infantry } =
    gameConfig.combat.failedCharge;
  const target = count > 1 ? `${String(count)} positions retranchées` : 'une position retranchée';
  return `Charge contre ${target} : la charge échouera (pertes ×${short.format(cavalry)} pour la cavalerie, ×${short.format(infantry)} pour l’infanterie).`;
}

/** Estimation du rapport de force en mots : « 0,8 à 1,2 fois ta force ». */
export function estimateText(range: ForceRange | null): string {
  if (range === null) return 'Aucun ennemi vu à portée.';
  const low = decimal.format(range.low);
  const high = decimal.format(range.high);
  return low === high
    ? `Ennemis vus à portée : ${low} fois ta force.`
    : `Ennemis vus à portée : ${low} à ${high} fois ta force.`;
}

/** Ton de l'estimation : favorable, incertaine ou défavorable. */
export function estimateTone(range: ForceRange | null): 'good' | 'even' | 'bad' | null {
  if (range === null) return null;
  if (range.high < 1) return 'good';
  if (range.low > 1) return 'bad';
  return 'even';
}

/** Condition de repli en mots. */
export function withdrawText(withdraw: WithdrawCondition): string {
  return withdraw.kind === 'losses'
    ? `Se replie quand il ne reste que ${percent.format(withdraw.remainingShare)} de l’effectif.`
    : `Se replie si l’ennemi est ${short.format(withdraw.ratio)} fois plus fort.`;
}

/** Ses lieux, du plus proche au plus loin d'une cellule, pour choisir un lieu de repli. */
export function ownPlaces(
  view: GameView,
  owners: ArrayLike<number> | null,
  from: number,
  width: number,
): number[] {
  if (!view.own || !owners) return [];
  const mine = view.own.index + 1;
  return view.places
    .filter((place) => owners[place.cell] === mine)
    .map((place) => place.cell)
    .sort((a, b) => chebyshev(a, from, width) - chebyshev(b, from, width) || a - b);
}
