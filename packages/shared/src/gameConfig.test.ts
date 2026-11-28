import { describe, expect, it } from 'vitest';
import { gameConfig } from './gameConfig.ts';
import { BATTALION_TYPES, PLACE_TYPES, POSTURES } from './types.ts';

/** Liste toutes les valeurs numériques de la configuration avec leur chemin. */
function collectNumbers(value: unknown, path = 'gameConfig'): [string, number][] {
  if (typeof value === 'number') {
    return [[path, value]];
  }
  if (typeof value === 'object' && value !== null) {
    return Object.entries(value).flatMap(([key, child]) => collectNumbers(child, `${path}.${key}`));
  }
  return [];
}

const isStrictlyIncreasing = (values: readonly number[]): boolean =>
  values.every((value, i) => i === 0 || value > (values[i - 1] ?? -Infinity));

describe('gameConfig : cohérence générale', () => {
  it('ne contient que des nombres finis et positifs ou nuls', () => {
    const numbers = collectNumbers(gameConfig);
    expect(numbers.length).toBeGreaterThan(100);
    const invalid = numbers.filter(([, n]) => !Number.isFinite(n) || n < 0);
    expect(invalid).toEqual([]);
  });

  it('est gelée en profondeur', () => {
    const stack: unknown[] = [gameConfig];
    while (stack.length > 0) {
      const value = stack.pop();
      if (typeof value === 'object' && value !== null) {
        expect(Object.isFrozen(value)).toBe(true);
        stack.push(...Object.values(value as Record<string, unknown>));
      }
    }
    expect(() => {
      (gameConfig.start as { money: number }).money = 0;
    }).toThrow(TypeError);
  });

  it('définit chaque posture', () => {
    expect(Object.keys(gameConfig.combat.postures).sort()).toEqual([...POSTURES].sort());
  });
});

describe('gameConfig : seuils de victoire (§ Seuil dégressif)', () => {
  const { thresholds, alertShares } = gameConfig.victory;

  it('commencent au début de la partie avec des paliers croissants dans le temps', () => {
    expect(thresholds[0].fromGameFraction).toBe(0);
    expect(isStrictlyIncreasing(thresholds.map((t) => t.fromGameFraction))).toBe(true);
    expect(thresholds.every((t) => t.fromGameFraction < 1)).toBe(true);
  });

  it('sont strictement décroissants et compris entre 0 et 1', () => {
    const shares = thresholds.map((t) => t.territoryShare);
    expect(isStrictlyIncreasing([...shares].reverse())).toBe(true);
    expect(shares.every((s) => s > 0 && s <= 1)).toBe(true);
  });

  it('tombent sur les tours 1, 19 et 28 d’une partie de 36 tours', () => {
    const { turnsPerGame } = gameConfig.clock;
    const firstTurns = thresholds.map((t) => Math.floor(t.fromGameFraction * turnsPerGame) + 1);
    expect(turnsPerGame).toBe(36);
    expect(firstTurns).toEqual([1, 19, 28]);
  });

  it('déclenchent des alertes croissantes avant le seuil', () => {
    expect(isStrictlyIncreasing(alertShares)).toBe(true);
    expect(alertShares.every((s) => s > 0 && s < 1)).toBe(true);
  });
});

describe('gameConfig : parts et fractions', () => {
  it('garde les parts dans [0, 1]', () => {
    const { expansion, combat, diplomacy, supply } = gameConfig;
    const shares = [
      ...expansion.commitmentShares,
      combat.defaultWithdrawThreshold,
      combat.rout.strengthThreshold,
      diplomacy.transfers.money.fee,
      diplomacy.transfers.money.maxShareOfBalancePerTurn,
      diplomacy.transfers.troops.fee,
      diplomacy.transfers.troops.maxShareOfReservePerTurn,
      diplomacy.betrayal.nonAggression.penalty,
      diplomacy.betrayal.alliance.penalty,
      supply.maxDisorganization,
      supply.cutOffProductionLossPerTurn,
      supply.mergeExperienceRetention,
      gameConfig.randomness.lossVariance,
      gameConfig.troops.garrisonRegenPerTurn,
    ];
    expect(shares.every((s) => s >= 0 && s <= 1)).toBe(true);
  });

  it('propose des engagements de réserve croissants jusqu’à 100 %', () => {
    const shares = gameConfig.expansion.commitmentShares;
    expect(isStrictlyIncreasing(shares)).toBe(true);
    expect(shares.at(-1)).toBe(1);
  });

  it('place la déroute sous le seuil de repli par défaut', () => {
    expect(gameConfig.combat.rout.strengthThreshold).toBeLessThan(
      gameConfig.combat.defaultWithdrawThreshold,
    );
  });
});

describe('gameConfig : ordres de grandeur annoncés par le GDD', () => {
  it('grille de 140 × 140 = 19 600 cellules de 25 m (§ Départ d’un joueur)', () => {
    const { sideMeters, cellSizeMeters, widthCells, heightCells } = gameConfig.map;
    expect(sideMeters / cellSizeMeters).toBe(widthCells);
    expect(widthCells * heightCells).toBe(19_600);
  });

  it('partie d’environ 18 minutes en temps réel et 2,5 jours en asynchrone (§ Horloge)', () => {
    const { turnsPerGame, realtime, async } = gameConfig.clock;
    expect((turnsPerGame * realtime.turnSeconds) / 60).toBe(18);
    const turnsPerDay = ((async.dayEndHour - async.dayStartHour) * 60) / async.turnMinutes;
    const days = turnsPerGame / turnsPerDay;
    expect(days).toBeGreaterThanOrEqual(2.5);
    expect(days).toBeLessThan(3);
  });

  it('l’infanterie traverse la carte en route en environ 7 tours (§ Types et coûts)', () => {
    const roadSpeed = gameConfig.battalions.types.infantry.speed.road;
    expect(gameConfig.map.widthCells / roadSpeed).toBe(7);
  });

  it('4 poussées simultanées avec deux postes de commandement (§ Expansion par clic)', () => {
    const { start, buildings } = gameConfig;
    const pushes =
      start.simultaneousPushes + buildings.commandPost.maxCount * buildings.commandPost.extraPushes;
    expect(pushes).toBe(4);
  });

  it('100 génie démolissent un pont en 2 tours (§ Sièges)', () => {
    const damagePerTurn =
      gameConfig.buildings.engineerReferenceStrength *
      gameConfig.battalions.types.engineers.structureDamage;
    expect(gameConfig.buildings.durability.bridge / damagePerTurn).toBe(2);
  });

  it('100 contre 100 en infanterie : environ 20 % de pertes par tour (§ Résolution)', () => {
    const { attack, defense } = gameConfig.battalions.types.infantry;
    const losses = (gameConfig.combat.lossCoefficient * 100 * attack) / defense;
    expect(losses / 100).toBeCloseTo(0.2);
  });

  it('les lieux plus gros rapportent et défendent davantage (§ Troupes, § Argent)', () => {
    const order = PLACE_TYPES.filter((type) => type !== 'hq');
    for (const table of [
      gameConfig.troops.placeProductionBonus,
      gameConfig.troops.garrison,
      gameConfig.money.placeIncome,
    ]) {
      expect(isStrictlyIncreasing(order.map((type) => table[type]))).toBe(true);
    }
  });

  it('chaque type de bataillon est plus rapide sur route qu’en plaine et qu’en forêt', () => {
    for (const type of BATTALION_TYPES) {
      const { road, plain, forest } = gameConfig.battalions.types[type].speed;
      const speeds = [forest, plain, road].filter((s) => s !== null);
      expect(isStrictlyIncreasing(speeds)).toBe(true);
    }
  });

  it('un camp de niveau 2 relève l’effectif maximal d’un bataillon', () => {
    const { maxStrength, maxStrengthWithTroopCampLevel2 } = gameConfig.battalions;
    expect(maxStrengthWithTroopCampLevel2).toBeGreaterThan(maxStrength);
  });
});
