/**
 * Thème unique du client : toutes les valeurs de style (teintes, épaisseurs, tailles,
 * opacités). Aucune valeur de jeu ici : elles sont dans `@rip/shared` (`gameConfig.ts`).
 * Références : GDD § Rendu visuel et interface, et la maquette `docs/refs/rendu/`.
 *
 * Les tailles « Cells » sont en cellules de la carte : elles suivent le zoom. Les tailles « Px »
 * (noms de lieux, HUD) sont des pixels d'écran, constants quel que soit le zoom.
 */

/** Niveau de détail du rendu : vue de jeu (environ 56 × 56 cellules) ou carte entière. */
export type Lod = 'game' | 'strategic';

/** Silhouette de placement : cellule possible, cellule refusée (carte et HUD). */
const PLACE_OK = 0x7fc98a;
const PLACE_BAD = 0xe0645a;
const cssHex = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

export const theme = {
  /** Unités du monde Pixi par cellule de la carte. */
  worldPxPerCell: 32,

  camera: {
    /** Cellules visibles sur le plus petit côté de l'écran en vue de jeu. */
    gameViewCells: 56,
    /** Zoom maximal : cellules visibles sur le plus petit côté. */
    minVisibleCells: 18,
    /** Au-delà de ce nombre de cellules visibles, on passe en vue stratégique. */
    strategicFromCells: 90,
    /** Facteur de zoom par cran de molette (deltaY de 100). */
    wheelZoomStep: 1.18,
  },

  /** GDD § Couches : fond anthracite, masses grises en bordure. */
  background: {
    map: 0x232120,
    outside: 0x3c3a37,
    outsideEdge: 0x161514,
    /** Ombre portée du bord de la carte sur les masses grises (cellules). */
    edgeShadowCells: 0.6,
  },

  /** Terrasses d'altitude (maquette : 28 m, très discrètes). */
  relief: {
    /** 20 pixels par cellule : trait d'un pixel environ en vue de jeu (2 800 × 2 800 pour 140 cellules). */
    texturePxPerCell: 20,
    terraceMeters: 28,
    baseMeters: 270,
    /** Éclaircissement par terrasse (sur 255), plafonné à `maxTerraces`. */
    liftPerTerrace: 3,
    maxTerraces: 9,
    /** Lissage de l'altitude avant découpage, en cellules (écart type). */
    smoothingCells: 1.2,
    edge: 0x171615,
    /** Largeur du trait entre terrasses, en pixels de texture (antialiasé). */
    edgeWidthPx: 1,
    /** Reflet clair décalé sous le trait (sur 255), et son décalage en pixels de texture. */
    edgeHighlight: 8,
    highlightOffsetPx: 2,
  },

  /** Nuages de points ternes (GDD : vert-gris désaturé, jamais un aplat). */
  forest: {
    seed: 7,
    colors: [0x465449, 0x3a473e, 0x526154],
    /** Opacité et taille en vue de jeu relevées pour rester lisibles sous les territoires. */
    alpha: 0.95,
    game: { dotsPerCell: 18, radiusMinCells: 0.055, radiusMaxCells: 0.115 },
    strategic: { dotsPerCell: 4, radiusMinCells: 0.07, radiusMaxCells: 0.14 },
  },

  /** Ruisseaux en trait fin bleu-gris, ponts en petit carré cerclé. */
  water: {
    colors: { river: 0x64869a, stream: 0x64869a, ditch: 0x4b5f6a },
    widthCells: { river: 0.16, stream: 0.1, ditch: 0.05 },
    simplifyToleranceCells: 0.45,
    smoothingPasses: 3,
    bridge: 0xeee9dc,
    /** Plus large que la route principale, pour que le carré dépasse du tracé qui le recouvre. */
    bridgeSizeCells: 0.8,
    bridgeLineCells: 0.07,
  },

  /** Routes : le héros visuel, trois épaisseurs et trois teintes. Les chemins seulement en vue de jeu. */
  roads: {
    main: { color: 0xeee9dc, widthCells: 0.5 },
    secondary: { color: 0xaaa69b, widthCells: 0.3 },
    path: { color: 0x5c5953, widthCells: 0.11 },
    /** Tolérance de simplification de l'escalier de la grille, en cellules. */
    simplifyToleranceCells: 0.75,
    /** Passes de lissage de Chaikin. */
    smoothingPasses: 3,
  },

  /** Bâtiments : blocs gris extrudés avec ombre portée (empreintes OSM en rectangles orientés). */
  buildings: {
    roof: 0x9e9b94,
    wall: 0x54514d,
    shadow: 0x0c0b0b,
    /**
     * Ombre douce : `shadowSteps` ombres superposées de plus en plus courtes, d'opacité cumulée
     * `shadowAlpha` au pied du bloc, qui s'estompe vers le bout de l'ombre.
     */
    shadowAlpha: 0.42,
    shadowSteps: 3,
    /** Hauteur apparente : base + part de la racine de la surface, puis ± `heightVariation`. */
    heightBaseCells: 0.1,
    heightPerSqrtAreaCells: 0.3,
    heightVariation: 0.2,
    /** Décalage de l'ombre (vers le sud-est) par unité de hauteur. */
    shadowOffset: { x: 0.9, y: 1.1 },
    /** Retrait de chaque bloc (somme des deux côtés), pour un joint visible entre voisins. */
    gapCells: 0.04,
    /** Taille minimale dessinée d'un côté, en cellules. */
    minSideCells: 0.14,
  },

  /** Territoires : aplat translucide, contour net, frontières lisses. */
  territories: {
    fillAlpha: 0.14,
    outlineAlpha: 0.92,
    outlineCells: { game: 0.07, strategic: 0.12 },
    /** Lissage des frontières : tolérance de simplification (cellules) et passes de Chaikin. */
    contour: { toleranceCells: 0.3, smoothingPasses: 3 },
  },

  /** Couleurs des joueurs (GDD § Couleurs des joueurs), du joueur 1 au joueur 8. */
  players: [
    0xe83a3a, // 1 rouge vif
    0x3a66f0, // 2 bleu vif
    0xf0c828, // 3 jaune
    0xff8a1f, // 4 orange
    0xa64dff, // 5 violet
    0x22d3ee, // 6 cyan
    0x2ee6a6, // 7 menthe / turquoise (valeur citée par le GDD)
    0xb6f23a, // 8 vert citron lumineux
  ],

  /**
   * Motifs daltoniens (jalon M10, DÉFAUT Q83), du joueur 1 au joueur 8 : en plus de la couleur,
   * un motif dans le territoire et une forme de contour propres à chaque joueur (GDD § Couleurs
   * des joueurs : « la couleur est doublée […] d'un liseré sur les bords du territoire »). Les
   * paires que le GDD signale (rouge et orange, bleu et cyan, cyan et menthe, jaune et citron)
   * diffèrent à la fois par le motif et par le contour. Activables dans les réglages.
   */
  patterns: {
    /** Motif du territoire, par joueur. */
    fills: ['slash', 'dots', 'horizontal', 'cross', 'backslash', 'vertical', 'rings', 'grid'],
    /**
     * Contour, par joueur : longueurs alternées trait, blanc, trait… en cellules (vide : trait
     * plein) ; `double` : trait sombre au milieu.
     */
    outlines: [
      { dash: [], double: false },
      { dash: [0.7, 0.32], double: false },
      { dash: [0.02, 0.3], double: false },
      { dash: [0.7, 0.22, 0.02, 0.22], double: false },
      { dash: [], double: true },
      { dash: [0.26, 0.2], double: false },
      { dash: [0.7, 0.2, 0.02, 0.16, 0.02, 0.2], double: false },
      { dash: [1, 0.2, 0.32, 0.2], double: false },
    ],
    /** Période du motif, en cellules ; épaisseur des traits du motif ; opacité. */
    periodCells: 0.75,
    strokeCells: 0.07,
    alpha: 0.5,
    /** Contour en motif : plus épais que le contour simple, pour que les tirets se lisent. */
    outlineCells: { game: 0.11, strategic: 0.18 },
    /** Trait sombre du contour double, en part de l'épaisseur. */
    doubleInner: 0.4,
    doubleColor: 0x232120,
    /** Bataillons : repère du joueur au-dessus du bloc, dans sa forme de contour. */
    battalionTagCells: 0.08,
    battalionTagGapCells: 0.22,
  },

  /**
   * Caméra inclinée (jalon M10, DÉFAUT Q84) : vue oblique légère, en option. Le sol est tassé
   * verticalement (cos de l'inclinaison) et les blocs extrudés montent plus haut.
   */
  tilt: {
    /** Inclinaison, en degrés depuis la verticale. */
    degrees: 35,
    /** Les bâtiments montent de ce facteur en vue inclinée. */
    buildingLift: 1.7,
  },

  /** Réglages d'accessibilité et de son (jalon M10, DÉFAUT Q85). */
  settings: {
    /** Taille du texte de l'interface : normale, grande, très grande. */
    textScales: [1, 1.15, 1.3],
    /** Volume par défaut (0 à 1) : bas, rien de bruyant. */
    volume: 0.3,
  },

  /**
   * Sons synthétisés dans le code (jalon M10) : aucun fichier. Chaque son est une suite de notes
   * (fréquence en Hz, début et durée en secondes, forme d'onde) ; `gain` est le niveau de crête
   * avant le volume du joueur. Sources et licence : `docs/refs/sons/SOURCES.md`.
   */
  sounds: {
    click: { gain: 0.12, notes: [{ freq: 1400, start: 0, duration: 0.03, wave: 'triangle' }] },
    validate: {
      gain: 0.16,
      notes: [
        { freq: 660, start: 0, duration: 0.07, wave: 'triangle' },
        { freq: 990, start: 0.06, duration: 0.11, wave: 'triangle' },
      ],
    },
    turn: {
      gain: 0.14,
      notes: [
        { freq: 523, start: 0, duration: 0.12, wave: 'sine' },
        { freq: 784, start: 0.1, duration: 0.18, wave: 'sine' },
      ],
    },
    contact: {
      gain: 0.18,
      notes: [
        { freq: 196, start: 0, duration: 0.09, wave: 'square' },
        { freq: 147, start: 0.08, duration: 0.14, wave: 'square' },
      ],
    },
    victory: {
      gain: 0.16,
      notes: [
        { freq: 523, start: 0, duration: 0.16, wave: 'triangle' },
        { freq: 659, start: 0.15, duration: 0.16, wave: 'triangle' },
        { freq: 784, start: 0.3, duration: 0.16, wave: 'triangle' },
        { freq: 1047, start: 0.45, duration: 0.45, wave: 'triangle' },
      ],
    },
    /** Attaque et relâchement de chaque note, en secondes. */
    attack: 0.005,
    release: 0.04,
  },

  /** QG des joueurs (lieux) et poussées d'expansion en cours (ordres). */
  markers: {
    /** QG : carré plein de la couleur du joueur, liseré sombre puis blanc cassé. */
    hqSizeCells: 0.9,
    hqBorder: 0x1e1c1b,
    hqBorderCells: 0.12,
    hqRing: 0xf2eee4,
    hqRingCells: 0.08,
    /** QG proposé pendant le placement : anneau blanc cassé. */
    candidateRadiusCells: 2.4,
    /** Poussée : pointillé blanc du bord du territoire à la cible, anneau de couleur à la cible. */
    pushTargetRadiusCells: 0.55,
    pushTargetWidthCells: 0.12,
    /** Ordre en attente du prochain tour : opacité réduite. */
    pendingAlpha: 0.55,
  },

  /** Écrans de salon (React) : panneaux sombres du HUD, accent de marque discret. */
  menus: {
    backdrop: 'rgba(24, 23, 22, 0.72)',
    field: '#2f2d2b',
    fieldBorder: '#55524e',
    danger: '#f08a7e',
  },

  /** Noms de lieux : capitales espacées, contour sombre. */
  labels: {
    fontFamily: 'Inter, "Helvetica Neue", Arial, sans-serif',
    color: 0xd6d1c6,
    stroke: 0x1e1c1b,
    strokeWidth: 3,
    hamletSizePx: 12,
    vaourSizePx: 16,
    letterSpacing: 1.6,
    vaourLetterSpacing: 2.6,
    vaourPill: 0x3c3a38,
    vaourPillAlpha: 0.94,
    vaourText: 0xeee9dc,
    /** Décalage vertical du nom au-dessus du lieu, en pixels d'écran. */
    offsetPx: 20,
    localityRing: 0xd6d1c6,
    localityRadiusPx: 3.2,
  },

  /** Bataillons : un point par homme ; ordres en pointillé blanc, cercle au milieu, flèche. */
  battalions: {
    dotSpacingCells: 0.28,
    dotRadiusCells: 0.087,
    order: 0xf2eee4,
    orderWidthCells: 0.07,
    dashCells: 0.18,
    gapCells: 0.2,
    markerRadiusCells: 0.2,
    markerDotCells: 0.06,
    arrowCells: 0.38,
    /** Au plus 20 points par rang : un bataillon de 100 hommes fait 20 × 5 (maquette M3). */
    maxColumns: 20,
    /** Écart entre les sous-blocs de types différents, en cellules. */
    groupGapCells: 0.12,
    /** Dernière position connue d'un ennemi (GDD § Couches, Brouillard : « en grisé »). */
    ghostAlpha: 0.35,
    /** Cadre du bataillon sélectionné. */
    selected: 0xf2eee4,
    selectedWidthCells: 0.06,
    selectedPaddingCells: 0.22,
    /** Point de passage d'un ordre en préparation. */
    waypointRadiusCells: 0.28,
  },

  /** Combat (jalon M6) : repères de mêlée et de siège, bataillons en déroute ou retranchés. */
  combat: {
    /** Mêlée : deux traits croisés, clairs sur un trait sombre pour se lire sur tout fond. */
    clash: 0xf2eee4,
    clashOutline: 0x232120,
    clashHalfCells: 0.42,
    clashWidthCells: 0.11,
    clashOutlineCells: 0.22,
    /** Siège : cercle en pointillé autour du lieu. */
    siege: 0xf2eee4,
    siegeRadiusCells: 1.5,
    siegeWidthCells: 0.09,
    siegeDashes: 14,
    /** Déroute : points pâlis et cadre rouge. */
    routed: 0xf08a7e,
    routedAlpha: 0.6,
    routedWidthCells: 0.06,
    /** Retranché : un trait (le talus) sous le bloc. */
    entrenched: 0xf2eee4,
    entrenchedWidthCells: 0.08,
    entrenchedGapCells: 0.2,
    /** Anéanti pendant le tour : derniers hommes qui tombent. */
    fadingAlpha: 0.5,
  },

  /**
   * Bâtiments et structures des joueurs (jalon M7) : blocs gris extrudés (mêmes teintes que les
   * bâtiments de la carte) avec liseré de la couleur du joueur ; structures en traits fins.
   */
  /** Pings des alliés (jalon M8) : deux cercles et un losange dans la couleur de l'auteur. */
  pings: {
    innerRadiusCells: 0.6,
    outerRadiusCells: 1.6,
    widthCells: 0.12,
    outline: 0x232120,
    outlineCells: 0.24,
    diamondCells: 0.35,
    /** Durée d'affichage d'un ping, en secondes. */
    lifetimeSeconds: 8,
  },

  works: {
    roof: 0xb4b0a7,
    wall: 0x5e5b56,
    shadow: 0x0c0b0b,
    shadowAlpha: 0.5,
    shadowSteps: 3,
    shadowOffset: { x: 0.9, y: 1.1 },
    /** Chaque niveau au-delà du premier rehausse les blocs de cette part. */
    heightPerLevel: 0.35,
    /** Liseré au pied : marge autour de l'emprise, épaisseur, aplat très léger. */
    rimPaddingCells: 0.16,
    rimWidthCells: 0.07,
    rimFillAlpha: 0.18,
    levelPipCells: 0.1,
    pip: 0xeee9dc,
    ruin: 0x6b6862,
    /** Chantier : pointillé de la couleur du joueur, structures pâlies. */
    dashCells: 0.16,
    siteWidthCells: 0.07,
    siteAlpha: 0.55,
    /** Ordre en attente du prochain tour. */
    pending: 0xf2eee4,
    gaugeWidthCells: 1.1,
    gaugeHeightCells: 0.13,
    gaugeTrack: 0x232120,
    gaugeFill: 0xeee9dc,
    /** Solidité entamée ou démolition en cours. */
    damage: 0xf08a7e,
    /** Structures : trait fin, mur épais. */
    lineCells: 0.07,
    wallWidthCells: 0.16,
    light: 0xeee9dc,
    dark: 0x232120,
    neutral: 0xaaa69b,
    /** Cellules où bâtir et cibles ponctuelles. */
    highlight: { color: 0xf2eee4, alpha: 0.26, edge: 0xf2eee4, edgeAlpha: 0.55, ring: 0xf2eee4 },
    /**
     * Silhouette du bâtiment qui suit le curseur pendant le placement : verte sur une cellule
     * possible, rouge sinon (avec la raison dans l'infobulle).
     */
    ghost: {
      valid: PLACE_OK,
      invalid: PLACE_BAD,
      fillAlpha: 0.38,
      blockAlpha: 0.85,
      edgeCells: 0.09,
      /** Bloc dessiné au centre de la cellule et halo autour, en cellules. */
      blockCells: 1.1,
      haloCells: 1.6,
      /** Cercle de l'écart minimal entre bâtiments (bâtiment lourd seulement). */
      spacingAlpha: 0.45,
    },
  },

  /** GDD § Couches, Brouillard : voile sombre sur ce que le joueur ne voit pas. */
  fog: {
    color: 0x141312,
    alpha: 0.5,
  },

  /** HUD (React) : variables CSS appliquées au démarrage. */
  hud: {
    fontFamily: 'Inter, "Helvetica Neue", Arial, sans-serif',
    panel: 'rgba(35, 33, 32, 0.8)',
    bar: 'rgba(45, 43, 41, 0.96)',
    button: '#42403e',
    buttonText: '#c8c4ba',
    text: '#eee9dc',
    mutedText: '#aaa69e',
    validate: '#eae6da',
    validateShade: '#969288',
    validateText: '#262423',
    unitIcon: '#82a0ff',
    gaugeTrack: '#464442',
    gaugeFill: '#eee9dc',
    /** Diplomatie (jalon M8) : alliance, pacte de non-agression, alertes de seuil. */
    alliance: '#8fd6a6',
    pact: '#a9bad8',
    alert: '#f0c060',
    /** Couleur de marque, réservée aux petits accents de menu (jamais sur la carte). */
    brand: '#ff00ff',
    /** Verdict du placement (bandeau, infobulle) : mêmes teintes que la silhouette. */
    placeOk: cssHex(PLACE_OK),
    placeBad: cssHex(PLACE_BAD),
  },
} as const;

/** Variables CSS du HUD et des menus, dérivées du thème (`fieldBorder` → `--menu-field-border`). */
export function hudCssVariables(): Record<string, string> {
  const variables: Record<string, string> = { '--hud-font': theme.hud.fontFamily };
  for (const [key, value] of Object.entries(theme.hud)) {
    if (key !== 'fontFamily') {
      variables[`--hud-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = value;
    }
  }
  for (const [key, value] of Object.entries(theme.menus)) {
    variables[`--menu-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`] = value;
  }
  return variables;
}
