/**
 * Configuration centrale du jeu : toutes les valeurs numériques du GDD (docs/GDD.md).
 *
 * Règles :
 * - Aucune valeur de jeu ne doit apparaître en dur ailleurs dans le code.
 * - Chaque groupe cite la section du GDD dont il vient (« § Titre de section »).
 * - Les valeurs marquées « DÉFAUT Qn » ne sont pas fixées par le GDD : ce sont des
 *   valeurs par défaut proposées en attendant une réponse à la question n de
 *   docs/QUESTIONS.md.
 * - Les pourcentages sont exprimés en fractions (10 % → 0.1) et les multiplicateurs
 *   tels quels (×1,4 → 1.4). Une valeur `null` signifie « impossible ».
 */
import { deepFreeze } from './deepFreeze.ts';
import type {
  BattalionType,
  HeavyBuildingType,
  LightStructureType,
  PlaceType,
  TerrainType,
} from './types.ts';

/** Classe de déplacement : le GDD donne les vitesses sur route, plaine et forêt. */
export type MovementClass = 'road' | 'plain' | 'forest';

interface BattalionTypeConfig {
  /** Coût de recrutement en Troupes, par homme. */
  readonly troopCost: number;
  /** Coût de recrutement en Argent, par homme. */
  readonly moneyCost: number;
  /** Entretien en Argent par tour, par homme. */
  readonly upkeep: number;
  /** Vitesse en cellules par tour ; `null` : ne passe pas. */
  readonly speed: Readonly<Record<MovementClass, number | null>>;
  /** Portée de vision en cellules. */
  readonly vision: number;
  /** Attaque par homme (hors premier tour de charge, voir `specialRules`). */
  readonly attack: number;
  /** Défense par homme. */
  readonly defense: number;
  /** Dégâts par homme et par tour contre les structures. */
  readonly structureDamage: number;
}

interface BuildCost {
  /** Coût en Argent du premier exemplaire. */
  readonly cost: number;
  /** Durée de construction en tours. */
  readonly buildTurns: number;
}

interface CombatTerrain {
  readonly defense: number;
  /** Nombre d'hommes par camp qui combattent sur ce terrain. */
  readonly frontWidth: number;
}

export const gameConfig = deepFreeze({
  // § Vision et identité
  players: {
    min: 2,
    max: 8,
    /**
     * § Couleurs des joueurs : 8 couleurs (rouge vif, bleu vif, jaune, orange, violet, cyan,
     * menthe, vert citron), indices 0 à 7 dans cet ordre. DÉFAUT Q93 : chaque joueur choisit la
     * sienne, unique dans le salon ; elle le suit, pas sa place.
     */
    colors: 8,
  },

  // § Vision et identité (carte de 3,5 km, Vaour au centre), § Départ d'un joueur (cellules de 25 m,
  // 140 × 140) et § Expansion par clic (« forte pente »)
  map: {
    sideMeters: 3500,
    cellSizeMeters: 25,
    widthCells: 140,
    heightCells: 140,
    /**
     * « Vaour au centre de la carte » : tolérance de la validation (prompt M1), appliquée au lieu
     * clé de toute carte centrée sur un nœud place (DÉFAUT Q89).
     */
    vaourMaxCenterDistanceCells: 5,
    /** Pente (dénivelé ÷ distance) à partir de laquelle une cellule est une « forte pente » (DÉFAUT Q34). */
    steepSlopeThreshold: 0.2,
    /** Un lieu-dit entouré d'au moins ce nombre de bâtiments proches devient un hameau (Q37, tranchée). */
    hamletMinBuildings: 3,
    /** Distance maximale entre deux bâtiments (ou le lieu et un bâtiment) d'un même groupe (DÉFAUT Q38). */
    hamletBuildingLinkMeters: 50,
  },

  /**
   * Cartes jouables (jalon M10-bis). Le GDD ne connaît que Vaour (§ Vision et identité : « Vaour
   * seul ») ; les deux autres cartes sont des options de partie hors GDD. Même taille de cellule
   * partout (25 m, § Départ d'un joueur) ; DÉFAUT Q88 : 2 km × 2 km, soit 80 × 80 cellules, pour
   * Saint-Antonin-Noble-Val et la forêt de la Grésigne.
   *
   * `maxPlayers` : joueurs au plus dans un salon sur cette carte, bots compris (DÉFAUT Q90 et
   * Q92) : le nombre conseillé, 8 sur Vaour (§ Vision et identité : 2 à 8 joueurs), 4 sur les
   * cartes de 2 km, où un 5ᵉ QG peut ne plus trouver de place à 800 m des autres.
   */
  maps: {
    vaour: { sideMeters: 3500, widthCells: 140, heightCells: 140, maxPlayers: 8 },
    'saint-antonin': { sideMeters: 2000, widthCells: 80, heightCells: 80, maxPlayers: 4 },
    gresigne: { sideMeters: 2000, widthCells: 80, heightCells: 80, maxPlayers: 4 },
  },

  // § Horloge et modes de jeu, § Résolution d'un tour
  clock: {
    turnsPerGame: 36,
    microTicksPerTurn: 60,
    realtime: {
      /** Durée d'un tour par défaut (§ Horloge et modes de jeu : 30 s). */
      turnSeconds: 30,
      /**
       * DÉFAUT Q91 : durées au choix du créateur du salon, en secondes (30 s, celle du GDD, par
       * défaut). L'asynchrone garde son calendrier.
       */
      turnSecondsOptions: [15, 30, 60, 120],
    },
    async: {
      turnMinutes: 60,
      /** Les tours s'enchaînent de 8h à 22h, la nuit est gelée. */
      dayStartHour: 8,
      dayEndHour: 22,
      /** DÉFAUT Q28 : fuseau horaire de référence pour la plage 8h-22h. */
      timeZone: 'Europe/Paris',
      /** DÉFAUT Q74 : durée du placement secret des QG en asynchrone, en minutes. */
      placementMinutes: 60,
    },
  },

  // § Résolution d'un tour et § Combat : ±10 % sur les pertes d'un tour, actif par défaut
  randomness: {
    enabledByDefault: true,
    lossVariance: 0.1,
  },

  // § Départ, économie et expansion par clic, § Départ d'un joueur
  start: {
    reserveTroops: 150,
    money: 200,
    territoryCells: 60,
    simultaneousPushes: 2,
    /** DÉFAUT Q1 : le GDD dit « au moins 800 m à 1 km ». */
    minHqDistanceMeters: 800,
  },

  // § Troupes
  troops: {
    productionPerCell: 0.04,
    placeProductionBonus: {
      hamlet: 3,
      village: 6,
      town: 12,
      vaour: 25,
      hq: 10,
    } as const satisfies Record<PlaceType, number>,
    /** Plafond = base + perCell × cellules + perPlace × lieux. */
    reserveCap: {
      base: 200,
      perCell: 2,
      perPlace: 50,
      /** DÉFAUT Q18 : les cinq types de lieu comptent, pas les fermes ni les lieux-dits. */
      countedPlaceTypes: [
        'hamlet',
        'village',
        'town',
        'vaour',
        'hq',
      ] as const satisfies readonly PlaceType[],
    },
    garrison: {
      hamlet: 20,
      village: 40,
      town: 80,
      vaour: 150,
      hq: 200,
    } as const satisfies Record<PlaceType, number>,
    /** Reconstitution par tour si ravitaillé et hors contact (DÉFAUT Q17 : fraction de la garnison maximale). */
    garrisonRegenPerTurn: 0.1,
  },

  // § Argent
  money: {
    placeIncome: {
      hamlet: 2,
      village: 4,
      town: 8,
      vaour: 20,
      hq: 5,
    } as const satisfies Record<PlaceType, number>,
    farmOrLocalityIncome: 1,
    /** Par cellule d'une route qui relie deux lieux du joueur. */
    connectingRoadIncomePerCell: 0.15,
    /** Un lieu est relié à une route s'il est à au plus cette distance (en cellules, diagonales comprises) d'une de ses cellules (DÉFAUT Q42). */
    connectingRoadPlaceReachCells: 1,
  },

  // § Expansion par clic
  expansion: {
    /** Parts de la réserve que le joueur peut engager dans une poussée. */
    commitmentShares: [0.1, 0.25, 0.5, 1],
    /** Coût en troupes d'une cellule neutre (pente et pont : Q6, tranchée). */
    neutralCellCost: {
      road: 0.5,
      plain: 1,
      forest: 2,
      slope: 2,
      bridge: 0.5,
      river: null,
    } as const satisfies Record<TerrainType, number | null>,
    /** Une cellule ennemie coûte ce multiple du coût du terrain, plus ses défenseurs. */
    enemyCellCostMultiplier: 2,
    /**
     * Densité locale de défense d'un territoire = part de la réserve non engagée du défenseur
     * ÷ son nombre de cellules (DÉFAUT Q21, accepté pour l'instant).
     */
    defenseDensityReserveShare: 1,
    /** Garnison d'un lieu neutre au départ, en part de sa garnison maximale ; elle s'ajoute au coût de capture (DÉFAUT Q39). */
    neutralPlaceGarrisonShare: 1,
    /**
     * Forme d'une poussée : chaque cellule capturée est celle qui minimise
     * « distance à la cible − pushNeighbourWeight × voisines déjà possédées » (DÉFAUT Q40).
     */
    pushNeighbourWeight: 2,
    maxCellsPerPushPerTurn: 40,
    /** Attaque et défense d'une levée face aux bataillons. */
    levyCombatMultiplier: 0.6,
  },

  // § Bâtiments et structures légères, § Destruction et terre brûlée, § Solidité des structures
  buildings: {
    /** DÉFAUT Q33 : espacement et facteur de coût appliqués aux seuls bâtiments lourds. */
    minSpacingCells: 6,
    sameTypeCostMultiplier: 1.5,
    maxLevel: 3,
    /** Démolition par le propriétaire : un niveau perdu tous les 2 tours. */
    razeTurnsPerLevel: 2,
    ruinRebuildCostFactor: 0.5,
    levelsLostOnCapture: 1,
    /**
     * « On ne peut pas tout raser en un tour » (DÉFAUT Q66) : démolitions par le propriétaire en
     * même temps, bâtiments et structures confondus.
     */
    maxConcurrentRazes: 2,
    /** Amélioration d'un niveau : prix et durée de base, sans le facteur ×1,5 (DÉFAUT Q3). */
    upgradeCostFactor: 1,
    /** Part de l'Argent rendue quand on annule un chantier (DÉFAUT Q66). */
    cancelRefundShare: 0.5,

    // § Bâtiments lourds (coûts du premier exemplaire)
    heavy: {
      market: { cost: 80, buildTurns: 3 },
      farm: { cost: 70, buildTurns: 2 },
      depot: { cost: 100, buildTurns: 3 },
      troopCamp: { cost: 150, buildTurns: 3 },
      workshop: { cost: 220, buildTurns: 4 },
      commandPost: { cost: 200, buildTurns: 4 },
    } as const satisfies Record<HeavyBuildingType, BuildCost>,
    market: {
      moneyPerTurn: 6,
      moneyPerLinkedMarket: 3,
      /** DÉFAUT Q20 : plafond du seul bonus de liaison. */
      maxLinkedMarketBonus: 9,
    },
    farm: {
      troopsPerTurn: 4,
      reserveCapBonus: 40,
    },
    depot: {
      upkeepReduction: 0.3,
      /**
       * Bataillons « proches » (DÉFAUT Q68) : à au plus ce rayon (cellules) d'un dépôt, entretien
       * réduit et ravitaillés même loin du territoire relié.
       */
      radiusCells: 8,
    },
    troopCamp: {
      recruitCostReduction: 0.2,
      // Niveau 2 : bataillons de 150 hommes au maximum (Q2, tranchée), voir battalions.
    },
    commandPost: {
      extraPushes: 1,
      maxCount: 2,
    },

    // § Structures légères (durées pour un bataillon de génie pur de 100 hommes)
    light: {
      fortifiedPost: { cost: 90, buildTurns: 2 },
      roadblock: { cost: 40, buildTurns: 1 },
      /** Coût par segment (DÉFAUT Q15 : un segment = une cellule). */
      woodenWall: { cost: 60, buildTurns: 2 },
      bridge: { cost: 120, buildTurns: 3 },
    } as const satisfies Record<LightStructureType, BuildCost>,
    engineerReferenceStrength: 100,
    fortifiedPost: {
      defenseMultiplier: 1.5,
      radiusCells: 3,
    },
    roadblock: {
      /** −60 % de vitesse sur la route. */
      speedMultiplier: 0.4,
    },
    woodenWall: {
      siegeDefenseMultiplier: 1.4,
      /** « Fragile face à l'artillerie » (DÉFAUT Q67) : dégâts de l'artillerie multipliés. */
      artilleryDamageMultiplier: 2,
    },
    bridge: {
      /** Travée la plus longue : cellules de rivière d'affilée qu'un pont peut couvrir (DÉFAUT Q67). */
      maxSpanCells: 3,
      /**
       * « Un pont sans garde peut être pris par un simple éclaireur » (DÉFAUT Q67) : un bataillon
       * sur le pont le prend si aucun ennemi n'est à cette distance (cellules) du pont.
       */
      guardRadiusCells: 1,
    },
    /** « Elles tombent en 1 à 2 tours » (DÉFAUT Q16 : répartition par structure). */
    lightRazeTurns: {
      fortifiedPost: 2,
      roadblock: 1,
      woodenWall: 2,
      bridge: 2,
    } as const satisfies Record<LightStructureType, number>,

    // § Solidité des structures
    durability: {
      roadblock: 60,
      woodenWall: 100,
      fortifiedPost: 150,
      bridge: 200,
    } as const satisfies Record<LightStructureType, number>,
    heavyDurabilityPerLevel: 200,
  },

  // § Bataillons, vision et ravitaillement, § Types et coûts, § Caractéristiques par type, § Sièges
  battalions: {
    maxStrength: 100,
    /** 150 hommes avec un camp de troupes de niveau 2 (Q2, tranchée). */
    maxStrengthWithTroopCampLevel2: 150,
    types: {
      infantry: {
        troopCost: 1,
        moneyCost: 0.5,
        upkeep: 0.1,
        speed: { road: 20, plain: 10, forest: 5 },
        vision: 4,
        attack: 1,
        defense: 1,
        structureDamage: 0.3,
      },
      cavalry: {
        troopCost: 1,
        moneyCost: 2,
        upkeep: 0.3,
        speed: { road: 35, plain: 18, forest: 6 },
        vision: 5,
        attack: 0.8,
        defense: 0.7,
        structureDamage: 0.1,
      },
      scouts: {
        troopCost: 1,
        moneyCost: 1.5,
        upkeep: 0.2,
        speed: { road: 30, plain: 20, forest: 10 },
        vision: 8,
        attack: 0.5,
        defense: 0.5,
        structureDamage: 0.05,
      },
      engineers: {
        troopCost: 1,
        moneyCost: 1.5,
        upkeep: 0.2,
        speed: { road: 15, plain: 8, forest: 4 },
        vision: 3,
        attack: 0.4,
        defense: 0.6,
        structureDamage: 1,
      },
      artillery: {
        troopCost: 1,
        moneyCost: 4,
        upkeep: 0.4,
        /** Route et plaine seulement, jamais en forêt ni sur pente (Q5, tranchée). */
        speed: { road: 8, plain: 3, forest: null },
        vision: 3,
        attack: 2,
        defense: 0.3,
        structureDamage: 2.5,
      },
    } as const satisfies Record<BattalionType, BattalionTypeConfig>,
    /** Classe de déplacement de chaque terrain (pente et pont : Q6, rivière : Q4, tranchées). */
    movementClassByTerrain: {
      road: 'road',
      bridge: 'road',
      plain: 'plain',
      forest: 'forest',
      slope: 'forest',
      river: null,
    } as const satisfies Record<TerrainType, MovementClass | null>,
    /**
     * Recrutement avant le camp de troupes (jalon M7) : partout sur son territoire, à plein tarif,
     * avec la garnison du QG comme point d'apparition (DÉFAUT Q51, provisoire à la place de Q8).
     */
    recruitment: {
      /** Types verrouillés tant qu'il n'y a pas d'atelier (§ Types et coûts). */
      lockedTypes: ['engineers', 'artillery'] as const satisfies readonly BattalionType[],
      /** Lieux d'apparition, dans l'ordre de préférence, quand le QG n'est plus tenu (DÉFAUT Q51). */
      spawnPlaceTypes: ['hq', 'vaour', 'town', 'village'] as const satisfies readonly PlaceType[],
    },
    // § Types et coûts, § Résolution d'un tour : itinéraire et déplacement par micro-ticks
    movement: {
      /** Longueur d'un pas en diagonale, en cellules (DÉFAUT Q52 : géométrie de la grille). */
      diagonalStepLength: Math.SQRT2,
      /** Points de passage au plus dans un ordre de déplacement (DÉFAUT Q52). */
      maxWaypoints: 8,
    },
    /** Posture de départ d'un bataillon (§ Postures). */
    defaultPosture: 'march' as const,
    // Dégâts contre les structures : seul le tableau du § Sièges fait foi (Q9, tranchée).
    specialRules: {
      cavalry: {
        /** Attaque au premier tour de contact en charge (DÉFAUT Q10 : se cumule avec la posture). */
        chargeAttack: 1.5,
        forestAttackMultiplier: 0.6,
      },
      artillery: {
        rangeCells: 3,
        /** Contre une unité en posture « tenir ». */
        vsHoldingAttackMultiplier: 1.5,
        /** Dégâts d'un tir sans cible vue. */
        blindFireDamageShare: 0.3,
        /** Part minimale d'autres types pour que l'artillerie soit escortée. */
        minEscortShare: 0.3,
        /** Part des pertes de l'artillerie escortée (DÉFAUT Q13 : seuil strict). */
        escortedLossShare: 0.4,
        unescortedLossShare: 1.5,
      },
    },
  },

  // § Vision
  vision: {
    /** Bonus de portée maximal dû à l'altitude (+100 %). */
    maxAltitudeRangeBonus: 1,
    /** Les forêts divisent par deux la vision ennemie. */
    forestEnemyVisionMultiplier: 0.5,
    /**
     * Bonus d'altitude : linéaire entre l'altitude la plus basse et la plus haute de la carte, de 0
     * à `maxAltitudeRangeBonus` (DÉFAUT Q53).
     */
    altitudeBonusCurve: 'linearMapRange' as const,
    /** Une garnison de lieu voit comme ce type de troupe (DÉFAUT Q54 : « une petite garnison »). */
    garrisonVisionType: 'infantry' as const satisfies BattalionType,
    /** Effectif d'un bataillon ennemi vu, arrondi à ce pas (DÉFAUT Q55 : taille approximative). */
    enemyStrengthRounding: 10,
  },

  // § Territoire coupé, § Capture par les bataillons, § Ravitaillement et renforts
  supply: {
    /** Perte de production par tour d'une cellule coupée (DÉFAUT Q23 : cumulative ; DÉFAUT Q43 : sur tous ses revenus). */
    cutOffProductionLossPerTurn: 0.1,
    /** Lieux de rattachement du territoire (DÉFAUT Q24). */
    attachmentPlaceTypes: [
      'village',
      'town',
      'vaour',
      'hq',
    ] as const satisfies readonly PlaceType[],
    cutOffTurnsToNeutral: 5,
    battalionCapture: {
      holdTurns: 1,
      radiusCells: 2,
      revertTurns: 5,
    },
    /** Désorganisation maximale hors ravitaillement, en attaque et en défense. */
    maxDisorganization: 0.3,
    /** DÉFAUT Q25 : progression de la désorganisation par tour hors ravitaillement. */
    disorganizationPerTurn: 0.1,
    /** DÉFAUT Q25 : retour à l'ordre par tour, une fois ravitaillé et payé. */
    reorganizationPerTurn: 0.1,
    /**
     * DÉFAUT Q25 : un bataillon est ravitaillé à au plus cette distance (en cellules, pas de 1)
     * d'une cellule de son territoire relié à un lieu de rattachement.
     */
    supplyRangeCells: 4,
    reinforcement: {
      campRadiusCells: 3,
      menPerTurn: 20,
    },
    /** Part de l'expérience conservée lors d'une fusion. */
    mergeExperienceRetention: 0.5,
  },

  // § Combat, § Résolution, § Postures, § Terrain et largeur de front, § Situations spéciales, § Sièges
  combat: {
    /**
     * Contact à 1 cellule : les 8 voisines ou la même cellule (DÉFAUT Q57 : distance de Tchebychev).
     * Les pertes s'accumulent à chaque micro-tick de contact sur les effectifs du début du tour et
     * sont retirées en fin de tour (DÉFAUT Q57 : un tour entier de contact donne la formule exacte).
     */
    contactDistanceCells: 1,
    /** Pertes de A par tour = lossCoefficient × Puissance de B ÷ Défense de A. */
    lossCoefficient: 0.2,
    postures: {
      march: { attack: 0.8, defense: 0.8 },
      /** `attack` au premier tour de contact, `sustainedAttack` ensuite. */
      charge: { attack: 1.4, sustainedAttack: 1.1, defense: 0.8 },
      /** DÉFAUT Q11 : le bonus par tour tenu s'ajoute au multiplicateur de défense. */
      hold: { attack: 0.8, defense: 1.3, defenseBonusPerTurn: 0.1, maxDefenseBonus: 0.3 },
      retreat: { attack: 0, defense: 1 },
    },
    retreat: {
      /** Tir de poursuite, en part des pertes normales. */
      pursuitLossShare: 0.15,
      pursuitVsCavalryMultiplier: 2,
      /** « Se désengagent sans pertes » : le tir de poursuite est réduit de leur part (DÉFAUT Q60). */
      lossFreeDisengageTypes: ['scouts'] as const satisfies readonly BattalionType[],
      /** Lieux essayés, du plus proche au plus loin, pour trouver un chemin de repli (DÉFAUT Q60). */
      maxPlacesTried: 6,
    },
    /**
     * Seuil de repli réglable par le joueur, en part de l'effectif du début du combat qui doit
     * rester (DÉFAUT Q59). Le GDD dit « 40 % par défaut » : tranché par le propriétaire, c'est
     * 40 % de pertes, donc le bataillon se replie quand il lui reste 60 % de ses hommes.
     */
    defaultWithdrawThreshold: 0.6,
    /** Bornes des conditions de repli qu'un joueur peut choisir (DÉFAUT Q59). */
    withdrawLimits: {
      minRemainingShare: 0.25,
      maxRemainingShare: 0.9,
      minRatio: 1,
      maxRatio: 5,
    },
    rout: {
      strengthThreshold: 0.25,
      attackMultiplier: 0.5,
    },
    failedCharge: {
      cavalryLossMultiplier: 2,
      infantryLossMultiplier: 1.5,
      /** Une position tenue depuis ce nombre de tours compte comme retranchée. */
      entrenchedAfterHoldTurns: 2,
    },
    terrain: {
      plain: { defense: 1, frontWidth: 120 },
      road: { defense: 1, frontWidth: 60 },
      forest: { defense: 1.4, frontWidth: 70 },
      slope: { defense: 1.3, frontWidth: 90 },
      bridge: { defense: 1, frontWidth: 30 },
    } as const satisfies Record<Exclude<TerrainType, 'river'>, CombatTerrain>,
    builtUp: { defense: 1.3, frontWidth: 80 } as const satisfies CombatTerrain,
    flank: {
      minDirections: 2,
      lossMultiplier: 1.3,
      /** Deux directions d'attaque comptent si elles font au moins cet angle (DÉFAUT Q61). */
      minAngleDegrees: 90,
    },
    ambushAttackMultiplier: 1.5,
    experience: {
      attackBonusPerVictory: 0.05,
      maxAttackBonus: 0.2,
    },
    siege: {
      holdTurns: 1,
      captureRadiusCells: 4,
      /** DÉFAUT Q14 : remplace le ×1,3 du lieu bâti sur la cellule du QG. */
      hqDefenseMultiplier: 1.5,
      /**
       * « Ne peut pas être pris par de l'infanterie seule » : ces types n'infligent aucune perte
       * à la garnison d'un QG (DÉFAUT Q62).
       */
      hqImmuneToTypes: ['infantry'] as const satisfies readonly BattalionType[],
      /** Une garnison combat comme ce type, sans posture (DÉFAUT Q62). */
      garrisonType: 'infantry' as const satisfies BattalionType,
    },
    /** Journal : pertes ennemies arrondies à ce pas pour qui ne fait que les voir (DÉFAUT Q63). */
    enemyLossRounding: 5,
    /**
     * Estimation du rapport de force (§ Ordres du joueur), calculée sur ce que le joueur voit
     * (DÉFAUT Q64) : ennemis vus à la fin du tour à cette distance au plus de son bataillon ;
     * incertitude relative sur la puissance d'un ennemi vu (composition inconnue), plus large s'il
     * n'était vu qu'en cours de tour.
     */
    estimate: {
      radiusCells: 3,
      seenSpread: 0.15,
      lostSightSpread: 0.3,
    },
    /** Cessez-le-feu en plein combat : les bataillons se séparent de cette distance. */
    ceasefireSeparationCells: 1,
  },

  // § Diplomatie, § Sortir d'un pacte, § Malus de trahison, § Ce qui se partage entre alliés
  diplomacy: {
    /** DÉFAUT Q93 : durée d'un pacte en tours, sans reconduction automatique. */
    pactDurationTurns: 12,
    /** Alliance vers PNA : délai laissé aux troupes alliées pour quitter le territoire. */
    allianceExitGraceTurns: 2,
    /** PNA vers sans pacte : préavis sans attaque. */
    nonAggressionNoticeTurns: 2,
    betrayal: {
      nonAggression: { penalty: 0.15, turns: 2 },
      alliance: { penalty: 0.25, turns: 3 },
      victimDefenseBonus: 0.15,
      victimBonusTurns: 2,
      repactCooldownTurns: 6,
    },
    transfers: {
      money: { fee: 0.1, maxShareOfBalancePerTurn: 0.5 },
      troops: { fee: 0.2, maxShareOfReservePerTurn: 0.3 },
    },
  },

  // § Communication
  communication: {
    realtimePingCooldownSeconds: 5,
    asyncPingsPerTurn: 3,
    /** DÉFAUT Q29 : appliqué aux deux modes (en temps réel, 3 tours de 30 s). */
    pactProposalValidityTurns: 3,
    pactProposalCooldownTurns: 2,
    /**
     * Phrases enregistrées et emojis (DÉFAUT Q72) : un message toutes les 2 s par joueur en temps
     * réel, en plus du débit général des messages (`server.rateLimit`).
     */
    realtimeMessageCooldownSeconds: 2,
  },

  // § Seuil dégressif, § Information publique
  victory: {
    /**
     * Un palier s'applique aux tours t tels que t ÷ turnsPerGame > fromGameFraction,
     * soit les tours 1-18, 19-27 et 28-36 pour une partie de 36 tours.
     */
    thresholds: [
      { fromGameFraction: 0, territoryShare: 0.75 },
      { fromGameFraction: 0.5, territoryShare: 0.6 },
      { fromGameFraction: 0.75, territoryShare: 0.5 },
    ],
    /** Alertes publiques à 85 % puis 95 % du seuil en cours. */
    alertShares: [0.85, 0.95],
    /**
     * Lieux comptés comme « villages » au classement de fin de partie (DÉFAUT Q71) : villages et
     * bourgs ; les hameaux ne comptent pas, le lieu clé de la carte (Vaour sur Vaour, Q50 et
     * Q89) a son propre critère.
     */
    rankingVillageTypes: ['village', 'town'] as const satisfies readonly PlaceType[],
  },

  // § Élimination
  elimination: {
    lastStandMaxTurns: 3,
    /**
     * QG trophée (DÉFAUT Q31) : pour chaque QG d'un autre joueur qu'il tient, son propriétaire
     * produit 10 % de troupes et d'Argent en plus et paie ses recrues et renforts 10 % moins cher
     * en Argent (bonus cumulés, réduction plafonnée à 30 %).
     */
    hqTrophy: {
      productionBonusPerHq: 0.1,
      recruitCostReductionPerHq: 0.1,
      maxRecruitCostReduction: 0.3,
    },
  },

  // § Horloge et modes de jeu, § Inactifs et bots
  // § Inactifs et bots (jalon M9). Le GDD ne chiffre aucun comportement : tout est DÉFAUT Q79-Q81.
  bots: {
    /** Noms donnés aux bots de jeu, dans l'ordre (signalés comme bots dans l'interface). */
    names: ['Bertrand', 'Jeanne', 'Guilhem', 'Esclarmonde', 'Raymond', 'Mathilde', 'Arnaud'],
    expansion: {
      /** Pas de nouvelle poussée sous ce nombre de troupes en réserve. */
      minReserve: 40,
      /** Part de la réserve engagée ; `richShare` au-dessus de `richReserveShare` du plafond. */
      share: 0.25,
      richShare: 0.5,
      richReserveShare: 0.6,
      /** Portée (cellules) de la recherche d'un lieu neutre à prendre. */
      placeRadius: 14,
      /** Distance visée pour une poussée sans lieu à portée. */
      openGround: 6,
      /** Écart minimal (cellules) entre les cibles de deux poussées simultanées. */
      pushSpacing: 5,
    },
    recruitment: {
      /** Part de la réserve qu'un recrutement peut prendre. */
      reserveShare: 0.35,
      /** Effectif minimal d'un bataillon recruté. */
      minMen: 20,
    },
    /**
     * Difficulté (DÉFAUT Q80) : qualité du jeu militaire seulement. `maxBattalions` : bataillons
     * entretenus ; `minAttackMen` : effectif pour partir à l'attaque ; `maxAttackRatio` : rapport de
     * force estimé (ennemi ÷ soi) au-delà duquel le bataillon renonce (`null` : jamais) ;
     * `composition` : parts des types au recrutement (l'artillerie demande un atelier, sinon de
     * l'infanterie) ; `merge` : regroupe les bataillons d'une même cellule ; `avoidEntrenched` :
     * ne charge pas une position retranchée.
     */
    difficulty: {
      easy: {
        maxBattalions: 2,
        minAttackMen: 15,
        maxAttackRatio: null,
        arrivalPosture: 'charge',
        withdraw: null,
        composition: { infantry: 1, cavalry: 0, scouts: 0, engineers: 0, artillery: 0 },
        merge: false,
        avoidEntrenched: false,
      },
      normal: {
        maxBattalions: 4,
        minAttackMen: 40,
        maxAttackRatio: 1.3,
        arrivalPosture: 'march',
        withdraw: { kind: 'losses', remainingShare: 0.5 },
        composition: { infantry: 0.8, cavalry: 0.2, scouts: 0, engineers: 0, artillery: 0 },
        merge: false,
        avoidEntrenched: true,
      },
      hard: {
        maxBattalions: 6,
        minAttackMen: 60,
        maxAttackRatio: 0.9,
        arrivalPosture: 'march',
        withdraw: { kind: 'ratio', ratio: 1.5 },
        composition: { infantry: 0.65, cavalry: 0.2, scouts: 0, engineers: 0, artillery: 0.15 },
        merge: true,
        avoidEntrenched: true,
      },
    },
    /** Personnalités (DÉFAUT Q79). */
    personalities: {
      /** Le pacifiste propose une alliance à un partenaire de PNA après ce nombre de tours. */
      pacifistAllianceAfterTurns: 3,
      /** L'opportuniste trahit quand sa part atteint cette fraction du seuil de victoire. */
      opportunistBetrayAt: 0.8,
      /** Le stratège se ligue contre le meneur dès que celui-ci le devance de ce facteur. */
      strategistLeaderLead: 1.1,
      /** Propositions de pacte envoyées au plus par tour. */
      maxProposalsPerTurn: 2,
    },
    guardian: {
      /** Un ennemi vu à moins de ce nombre de cellules d'un lieu le menace. */
      threatRadius: 10,
      /** Bataillons que le gardien recrute au plus pour défendre. */
      maxBattalions: 2,
    },
  },

  inactivity: {
    realtimeGuardianAfterSeconds: 60,
    asyncGuardianAfterTurns: 3,
  },

  // Serveur et salons (jalon M4). Le GDD ne fixe aucune de ces valeurs : salons privés entre amis
  // (§ Vision et identité), placement secret et simultané des QG (§ Départ, économie et expansion
  // par clic), tour de 30 s en temps réel (`clock.realtime`).
  server: {
    /** Durée de la phase de placement secret des QG, en secondes (DÉFAUT Q45). */
    placementSeconds: 60,
    /** Essais aléatoires du placement automatique d'un QG avant un balayage complet (DÉFAUT Q45). */
    autoPlacementAttempts: 2000,
    /** Conservation d'un salon sans aucun joueur connecté, en secondes (DÉFAUT Q46). */
    emptyRoomRetentionSeconds: 600,
    /** Nombre maximal de salons ouverts en même temps sur un serveur (DÉFAUT Q46). */
    maxRooms: 200,
    /** Taille maximale d'un message de joueur, en octets de JSON (DÉFAUT Q47). */
    maxMessageBytes: 1024,
    /** Débit de messages par joueur : seau à jetons (DÉFAUT Q47). */
    rateLimit: {
      messagesPerSecond: 8,
      burst: 20,
    },
    /**
     * Ordres en attente au plus par joueur et par tour (DÉFAUT Q86) : chaque ordre est validé
     * contre les précédents, et un tour asynchrone dure une heure.
     */
    maxPendingOrdersPerTurn: 100,
    /** Longueur maximale du nom d'un joueur, en caractères (DÉFAUT Q48). */
    playerNameMaxLength: 20,
    /** Octets aléatoires du lien de salon et du jeton de session (DÉFAUT Q48). */
    roomIdBytes: 16,
    sessionTokenBytes: 32,
    /** DÉFAUT Q75 : salle d'attente asynchrone sans joueur connecté gardée ce nombre d'heures. */
    asyncLobbyRetentionHours: 24,
    /** DÉFAUT Q75 : partie finie gardée (classement, base de données) ce nombre d'heures. */
    endedRoomRetentionHours: 48,
  },

  /* ------------------------------------------------------------------ *
   * V2 — damier de zones (docs/GDD-v2.md, source de vérité du cœur
   * réécrit). Chaque groupe cite sa section du GDD v2. Les valeurs
   * marquées « DÉFAUT Qn » ne sont pas fixées par le GDD v2 : valeurs
   * par défaut en attendant une réponse à docs/QUESTIONS.md.
   * ------------------------------------------------------------------ */
  v2: {
    // § Carte et damier : zones carrées de 100 m, 4 voisines, pas de diagonale (V1).
    zones: {
      /** Côté d'une zone en mètres (GDD v2 « Carte et damier »). */
      sizeMeters: 100,
      /** Grille par carte : Vaour 35 × 35, les deux cartes de 2 km 20 × 20 (GDD v2 § Carte). */
      grid: {
        vaour: { width: 35, height: 35 },
        'saint-antonin': { width: 20, height: 20 },
        gresigne: { width: 20, height: 20 },
      } as const,
      /**
       * Seuils de dérivation du type d'une zone (GDD v2 « Type d'une zone », DÉFAUT Q94 :
       * seuils à ajuster d'après les statistiques de la vraie carte).
       */
      derivation: {
        /** Rivière : part minimale d'eau (rivière ou canal) dans la zone. */
        riverWaterShare: 0.25,
        /** Bâti dense : part minimale de bâtiments dans la zone. */
        builtUpBuildingShare: 0.4,
        /** Escarpé : dénivelé minimal dans la zone, en mètres. */
        steepElevationMeters: 40,
        /** Forêt : part minimale de forêt dans la zone. */
        forestShare: 0.5,
        /** Colline : dénivelé minimal (Colline 15-40 m ; seuil haut de la fourchette). */
        hillElevationMeters: 40,
        /** Colline : dénivelé minimal pour être une colline, en mètres. */
        hillMinElevationMeters: 15,
      },
      /** Part maximale de zones infranchissables acceptée (GDD v2 « Garanties »). */
      maxBlockedShare: 0.25,
    },

    // § Terrain et défense : défense et largeur de front par type de zone.
    terrain: {
      plain: { defense: 1.0, frontWidth: 120 },
      road: { defense: 1.0, frontWidth: 60 },
      forest: { defense: 1.4, frontWidth: 70 },
      hill: { defense: 1.3, frontWidth: 90 },
      place: { defense: 1.3, frontWidth: 80 },
      /** Bâti dense ou escarpé traversé par une route (GDD v2 « Les routes passent »). */
      builtUpRoad: { defense: 1.3, frontWidth: 60 },
      bridge: { defense: 1.0, frontWidth: 30 },
    } as const,

    // § Déplacement par type et par terrain : points de mouvement (PM) par zone.
    movement: {
      /** Coût en PM par classe de zone (GDD v2 « Déplacement par type et par terrain »). */
      costByClass: {
        road: 1,
        plain: 2,
        forest: 4,
        /** `null` : infranchissable sans pont ni route. */
        blocked: null,
      } as const,
      /** La cavalerie paie ce multiple en forêt et en colline (GDD v2, note du tableau). */
      cavalryForestMultiplier: 1.5,
      /** L'artillerie ne passe que route, pont, plaine et lieu (GDD v2 « Déplacement »). */
      artilleryPassableClasses: ['road', 'plain'] as const,
      /** Points de passage au plus dans un ordre de déplacement (GDD v2 « Les ordres »). */
      maxWaypoints: 8,
    },

    // § Bataillons, § Types, coûts et vitesses (GDD v2). Un bataillon occupe une zone.
    battalions: {
      /** Bataillons au plus par zone, pour un joueur et ses alliés (V6). */
      maxPerZone: 3,
      /** Effectif maximal d'un bataillon (GDD v2 « Bataillons »). */
      maxStrength: 100,
      /** Effectif maximal avec un camp de troupes de niveau 2 (GDD v2 « Bâtiments lourds »). */
      maxStrengthWithTroopCampLevel2: 150,
      types: {
        infantry: {
          /** Coût en Argent par homme (GDD v2 « Types, coûts et vitesses »). */
          moneyCost: 1.5,
          /** Points de mouvement par tour (GDD v2 « Déplacement par type et par terrain »). */
          movementPoints: 4,
          vision: 2,
          attack: 1.0,
          defense: 1.0,
          structureDamage: 0.3,
        },
        cavalry: {
          moneyCost: 4,
          movementPoints: 8,
          vision: 3,
          /** Attaque à la charge au premier tour, puis l'attaque de base (GDD v2 « Types »). */
          chargeAttack: 1.5,
          attack: 0.8,
          defense: 0.7,
          /** Attaque ×0,6 en forêt (GDD v2 « Types »). */
          forestAttackMultiplier: 0.6,
          structureDamage: 0.1,
        },
        scouts: {
          moneyCost: 3,
          movementPoints: 6,
          vision: 4,
          attack: 0.5,
          defense: 0.5,
          structureDamage: 0.05,
        },
        engineers: {
          moneyCost: 3,
          movementPoints: 3,
          vision: 1,
          attack: 0.4,
          defense: 0.6,
          structureDamage: 1.0,
        },
        artillery: {
          moneyCost: 8,
          movementPoints: 2,
          vision: 1,
          attack: 2.0,
          defense: 0.3,
          structureDamage: 2.5,
          /** Portée en zones (GDD v2 « Artillerie »). */
          rangeZones: 2,
        },
      } as const,
      /**
       * Types verrouillés tant qu'il n'y a pas d'atelier (GDD v2 « Bâtiments lourds »).
       */
      lockedTypes: ['engineers', 'artillery'] as const,
      /**
       * Forces de départ (GDD v2 « Forces de départ », DÉFAUT Q98 : composition à régler).
       * 4 bataillons : 2 d'infanterie de 100, 1 de cavalerie de 50, 1 d'éclaireurs de 30.
       */
      start: {
        battalions: [
          { type: 'infantry', men: 100 },
          { type: 'infantry', men: 100 },
          { type: 'cavalry', men: 50 },
          { type: 'scouts', men: 30 },
        ] as const,
        /** Argent de départ (GDD v2 « Forces de départ »). */
        money: 200,
        /** Zones de territoire de départ : la zone du QG et ses 4 voisines (GDD v2). */
        territoryZones: 5,
        /** Garnison du QG et sa défense (GDD v2 « Forces de départ »). */
        hqGarrison: 200,
        hqDefenseMultiplier: 1.5,
      },
    },

    // § Bataille, § Les trois choix, § Pertes, § Situations spéciales, § Artillerie (GDD v2).
    battle: {
      /** Pertes de A = lossCoefficient × Puissance de B ÷ Défense de A (GDD v2 « Pertes »). */
      lossCoefficient: 0.2,
      /** Choix de bataille (GDD v2 « Les trois choix »). */
      choices: {
        attack: { attack: 1.4, defense: 0.8 },
        hold: {
          attack: 0.8,
          defense: 1.3,
          /** Bonus de défense par tour tenu, plafonné (GDD v2 « Tenir la zone »). */
          defenseBonusPerTurn: 0.1,
          maxDefenseBonus: 0.3,
        },
        flee: { attack: 0.0, defense: 1.0 },
      } as const,
      /** Fuite : part des pertes normales subies en poursuite (GDD v2 « Poursuite »). */
      pursuitLossShare: 0.15,
      /** Poursuite face à la cavalerie : multiple des pertes de fuite (GDD v2 « Poursuite »). */
      pursuitVsCavalryMultiplier: 2,
      /** Les éclaireurs se désengagent sans pertes (GDD v2 « Types »). */
      lossFreeDisengageTypes: ['scouts'] as const,
      /** Déroute à cette part de l'effectif du début de la bataille (GDD v2 « Fuite automatique »). */
      routStrengthThreshold: 0.25,
      /** En déroute : attaque × ce multiple (GDD v2 « Fuite automatique »). */
      routAttackMultiplier: 0.5,
      /** Seuil de pertes par défaut pour la fuite automatique (GDD v2 « Fuite automatique »). */
      defaultFleeLossShare: 0.4,
      /** Flanc : pertes × ce multiple (GDD v2 « Flanc »). */
      flankLossMultiplier: 1.3,
      /** Flanc : nombre minimal de directions d'attaque (GDD v2 « Flanc »). */
      flankMinDirections: 2,
      /** Embuscade : attaque × ce multiple au premier tour (GDD v2 « Embuscade »). */
      ambushAttackMultiplier: 1.5,
      /** Échec de charge : pertes × ce multiple (GDD v2 « Échec de charge »). */
      failedChargeCavalryLossMultiplier: 2,
      failedChargeInfantryLossMultiplier: 1.5,
      /** Une position tenue depuis ce nombre de tours compte comme retranchée (GDD v2 « Échec »). */
      entrenchedAfterHoldTurns: 2,
      /** Expérience : +5 % d'attaque par victoire, plafonné (GDD v2 « Expérience »). */
      experienceAttackBonusPerVictory: 0.05,
      experienceMaxAttackBonus: 0.2,
      /** Artillerie : part des dégâts d'un tir sans cible vue (GDD v2 « Artillerie »). */
      artilleryBlindFireDamageShare: 0.3,
      /** Artillerie : part minimale d'autres types pour être escortée (GDD v2 « Artillerie »). */
      artilleryMinEscortShare: 0.3,
      /** Artillerie escortée : part des pertes reçues (GDD v2 « Artillerie »). */
      artilleryEscortedLossShare: 0.4,
      /** Artillerie seule : part des pertes reçues (GDD v2 « Artillerie »). */
      artilleryUnescortedLossShare: 1.5,
      /** Artillerie : contre une unité qui tient (GDD v2 « Trois contres »). */
      artilleryVsHoldingAttackMultiplier: 1.5,
      /** Hasard sur les pertes (±10 %), actif par défaut (GDD v2 « Résolution »). */
      randomness: { enabledByDefault: true, lossVariance: 0.1 },
    },

    // § Conquête des zones, § Lieux et garnisons, § Production et ravitaillement (GDD v2).
    conquest: {
      /** Bonus de défense du propriétaire d'une zone (GDD v2 « À un joueur », DÉFAUT Q95). */
      ownerDefenseBonus: 0.15,
      /** Effets en zone disputée d'un joueur : bâtiments et chantiers × ce multiple (DÉFAUT Q96). */
      disputedBuildingMultiplier: 0.5,
      /** Tours coupés avant qu'une zone coupée redevienne neutre (GDD v2 « Territoire coupé »). */
      cutOffTurnsToNeutral: 5,
      /** Garnisons des lieux (GDD v2 « Lieux et garnisons »). */
      garrison: {
        hamlet: 20,
        village: 40,
        town: 80,
        /** Lieu clé (Vaour sur la carte de Vaour, § Victoire). */
        vaour: 150,
        hq: 200,
      } as const,
      /** Reconstitution d'une garnison par tour si ravitaillée et hors bataille (GDD v2). */
      garrisonRegenPerTurn: 0.1,
      /** Lieux de rattachement du territoire (GDD v2 « Territoire coupé »). */
      attachmentPlaceTypes: ['village', 'town', 'vaour', 'hq'] as const,
      /** Bataillon hors ravitaillement : attaque et défense × ce multiple (GDD v2 « Hors ravitaillement »). */
      disorganizedCombatMultiplier: 0.7,
      /** Désorganisation maximale (GDD v2 « Hors ravitaillement »). */
      maxDisorganization: 0.3,
      /** Renforts : hommes par tour près d'un camp (V10). */
      reinforcementMenPerTurn: 10,
      /** Part de l'expérience conservée lors d'une fusion (GDD v2 « Fusion »). */
      mergeExperienceRetention: 0.5,
      /** Ravitaillement : distance max à un dépôt pour être ravitaillé (GDD v2 « Hors ravitaillement »). */
      depotSupplyRadiusZones: 3,
    },

    // § Économie (GDD v2). Argent unique, bataillons chers, pas d'entretien (V7).
    economy: {
      /** Revenu par zone à soi et reliée au réseau (GDD v2 « Revenus par tour »). */
      zoneIncome: 0.1,
      /** Revenus par lieu (GDD v2 « Revenus par tour »). */
      placeIncome: {
        hamlet: 2,
        village: 4,
        town: 8,
        vaour: 20,
        hq: 5,
      } as const,
      /** Ferme ou lieu-dit réel (GDD v2 « Revenus par tour »). */
      farmOrLocalityIncome: 1,
      /**
       * Revenu d'un QG adverse tenu : bonus par QG, plafonné (GDD v2 « Élimination »).
       */
      hqTrophy: {
        incomeBonusPerHq: 0.1,
        maxIncomeBonus: 0.3,
      },
    },

    // § Bâtiments et génie, § Structures légères, § Destruction et solidité (GDD v2).
    buildings: {
      /** Côté de la zone occupée par un bâtiment lourd (une zone = un bâtiment max). */
      onePerZone: true,
      /** Coût multiplié par ce multiple à chaque exemplaire du même type (GDD v2 « Bâtiments »). */
      sameTypeCostMultiplier: 1.5,
      /** Bâtiments lourds (GDD v2 « Bâtiments lourds »). */
      heavy: {
        market: {
          cost: 120,
          buildTurns: 3,
          moneyPerTurn: 8,
          moneyPerLinkedMarket: 2,
          maxLinkedMarketBonus: 6,
        },
        farm: { cost: 70, buildTurns: 2, moneyPerTurn: 4 },
        depot: { cost: 100, buildTurns: 3 },
        troopCamp: { cost: 150, buildTurns: 3, recruitCostReduction: 0.2 },
        workshop: { cost: 220, buildTurns: 4 },
        commandPost: {
          cost: 200,
          buildTurns: 4,
          attackDefenseBonus: 0.1,
          visionBonus: 1,
          maxCount: 2,
        },
      } as const,
      /** Structures légères (GDD v2 « Structures légères »). */
      light: {
        fortifiedPost: { cost: 90, buildTurns: 2, defenseMultiplier: 1.5, radiusZones: 1 },
        roadblock: { cost: 40, buildTurns: 1, entryCostMultiplier: 2.5 },
        woodenWall: {
          cost: 60,
          buildTurns: 2,
          siegeDefenseMultiplier: 1.4,
          artilleryDamageMultiplier: 2,
        },
        bridge: { cost: 120, buildTurns: 3 },
      } as const,
      /** Solidité des structures (GDD v2 « Solidité »). */
      durability: {
        roadblock: 60,
        woodenWall: 100,
        fortifiedPost: 150,
        bridge: 200,
        heavyPerLevel: 200,
      } as const,
      /** Niveaux d'un bâtiment lourd (GDD v2 « Bâtiments lourds »). */
      maxLevel: 3,
      /** Démolition : un niveau perdu tous les 2 tours (GDD v2 « Destruction »). */
      razeTurnsPerLevel: 2,
      /** Ruine : reconstruite à moitié prix (GDD v2 « Destruction »). */
      ruinRebuildCostFactor: 0.5,
      /** Niveaux perdus lors d'une prise de zone, sauf si rasés (GDD v2 « Destruction »). */
      levelsLostOnCapture: 1,
      /** Dégâts par homme et par tour contre les structures (GDD v2 « Destruction »). */
      structureDamage: {
        infantry: 0.3,
        cavalry: 0.1,
        scouts: 0.05,
        engineers: 1.0,
        artillery: 2.5,
      } as const,
    },

    // § Victoire et fin de partie, § Points de victoire, § Élimination (GDD v2).
    victory: {
      /** Domination : part des zones franchissables et tours consécutifs (GDD v2 « Domination »). */
      domination: { zoneShare: 0.6, consecutiveTurns: 12 },
      /** Points de victoire par lieu tenu (GDD v2 « Points de victoire »). */
      placePoints: {
        hamlet: 1,
        village: 2,
        town: 4,
        vaour: 8,
        enemyHq: 5,
      } as const,
      /** Total cible : ce multiple de la somme des points par tour des lieux (GDD v2 « Points »). */
      targetMultiple: 25,
      /** Alertes publiques aux paliers (GDD v2 « Alertes »). */
      alertShares: [0.85, 0.95] as const,
      /** Dernier souffle : tours sans zone mais avec un bataillon vivant (GDD v2 « Élimination »). */
      lastStandMaxTurns: 3,
    },

    // § Tour et rythme (GDD v2). Pas de limite de tours par défaut.
    clock: {
      /** Limite de tours : désactivée par défaut, optionnelle (GDD v2 « Limite de tours »). */
      turnLimit: null,
      /** Tours au plus optionnels (GDD v2 « Options de fin »). */
      turnLimitOptions: [50, 100, 200] as const,
      realtime: {
        /** Durées d'un tour au choix (GDD v2 « Tour et rythme »). */
        turnSecondsOptions: [15, 30, 60, 120] as const,
        defaultTurnSeconds: 60,
      },
      async: {
        turnMinutes: 60,
        dayStartHour: 9,
        dayEndHour: 22,
        timeZone: 'Europe/Paris',
      },
      /** Bots gardiens : déclenchement de l'inactivité (GDD v2 « Inactifs et bots »). */
      inactivity: {
        realtimeGuardianAfterSeconds: 60,
        asyncGuardianAfterTurns: 3,
      },
    },

    // § Joueurs, départ et placement, § Positions (GDD v2, DÉFAUT Q106 : positions à calculer).
    positions: {
      /**
       * Positions de départ : en anneau autour du centre, à égale distance, sur des types
       * comparables (GDD v2 « Positions »). DÉFAUT Q106.
       */
      ringRadiusRatio: 0.6,
      /** Nombre de positions de départ visé (GDD v2 « Positions »). */
      startCount: 8,
      /** Nombre minimum de positions garanti sur chaque carte (2 joueurs minimum jouables). */
      minStartCount: 4,
      /** Séparation minimale entre deux positions, en zones (GDD v2 « Positions »). */
      minPositionSeparationZones: 3,
      /** Types de terrain acceptés pour une position (plaine ou route, GDD v2 « Positions »). */
      allowedZoneTypes: ['plain', 'road'] as const,
    },
  },
} as const);

export type GameConfig = typeof gameConfig;
