# CLAUDE.md

RIP : jeu de stratégie multijoueur sur navigateur (2 à 8 joueurs) sur la carte de Vaour (Tarn). La source de vérité est `docs/GDD.md` : la lire avant tout travail. Pour savoir quoi faire ensuite et comment, lire `docs/AUTONOMIE.md` (règles de l'agent) et `docs/ROADMAP.md` (jalons et état), puis le prompt du jalon dans `docs/prompts/`.

## Structure

```
docs/GDD.md            document de design (source de vérité)
docs/QUESTIONS.md      points flous du GDD et valeurs par défaut retenues
docs/ROADMAP.md        jalons, dépendances, état et mode de revue
docs/AUTONOMIE.md      règles d'autonomie de l'agent
docs/prompts/          un prompt par jalon (Mx.md)
docs/refs/             brief initial, captures War March One, pistes de logo (branding/), map-preview.png
packages/shared        types, gameConfig.ts, formats GameMap et BuildingLayer, validateGameMap (src/map/), utilitaires (rng), simulation (src/sim/)
packages/server        serveur Fastify + Socket.io : rooms.ts (salons, placement, boucle de tours, en mémoire), sockets.ts (origine, débit, taille, forme), clock.ts (horloge injectée), security.ts (jetons, identifiants)
packages/client        Vite + React + TailwindCSS + PixiJS : GameApp.tsx (écrans de salon et partie), src/net/ (connexion, session), src/screens/, src/game/ (vue → scène ; battalionScene.ts : lecture du tour, blocs, itinéraires, fantômes, guetteurs du brouillard ; combatView.ts : journal, repères de mêlée et de siège, pertes rejouées, avertissement de charge, textes de l'estimation et du repli), src/scene/ (MapScene, couches, caméra, repères, battalions.ts : points par homme, pointillés, voile du brouillard, repères de combat), src/hud/ (HUD, BattalionPanels.tsx : recrutement, liste, fiche avec posture à l'arrivée et condition de repli ; CombatLog.tsx : journal des combats ; DiplomacyPanel.tsx, MessageWheel.tsx, PublicLog.tsx, Emoji.tsx : diplomatie, roue de messages et fil, journal public et alertes, réactions en SVG), src/theme.ts (seules valeurs de style), src/fixtures/ (démo M3, `?demo`) ; src/game/asyncView.ts (jalon M9 : heure de Paris du prochain tour, rejeu de 20 s en asynchrone, ordres durables en attente, étiquettes des bots), src/screens/SoloSetup.tsx (partie solo), src/net/session.ts (« Mes parties » dans le `localStorage`), src/net/notify.ts (notifications de tour) ; jalon M10 : src/settings.ts (réglages dans `rip.settings`), src/screens/SettingsPanel.tsx, src/scene/patterns.ts et patternFill.ts (motifs daltoniens), src/audio/sounds.ts et src/game/soundCues.ts (sons Web Audio), src/a11y/colorVision.ts (simulation de daltonisme, contrastes WCAG, CIEDE2000), src/screens/MapCredits.tsx (mentions OSM et IGN) ; scripts/e2e.ts (test de bout en bout), scripts/e2e-solo.ts (solo et asynchrone, jalon M9), scripts/e2e-huit.ts (8 joueurs et réglages, jalon M10) et scripts/e2eKit.ts (outils communs) ; map.html : débogage de la grille
packages/mapgen        générateur de cartes : data/raw/ (données brutes commitées), maps/vaour.json et maps/vaour-buildings.json (générés), README.md (règles)
.github/workflows/     CI : lint, typecheck, test et build sur chaque pull request et chaque poussée sur main
.github/pull_request_template.md   modèle de résumé de PR
```

## Commandes

Node 24 (`.nvmrc`) et pnpm (version fixée par `packageManager`).

```
pnpm install
pnpm lint         # ESLint puis Prettier --check
pnpm format       # Prettier --write
pnpm typecheck    # tsc --noEmit dans chaque paquet
pnpm test         # Vitest (packages/*/src/**/*.test.ts)
pnpm build        # build de chaque paquet
pnpm --filter @rip/server dev      # serveur de jeu sur les sources (port 3000 ; RIP_TIME_SCALE=10 pour des tours de 3 s)
pnpm --filter @rip/client dev      # client (port 5173, relaie /socket.io) ; ?demo pour la démonstration M3 (&vue=complete) ; /map.html pour la grille
pnpm --filter @rip/client e2e:solo # solo contre 4 bots jusqu'au classement, puis asynchrone en horloge accélérée (Chromium, hors CI ; --captures)
pnpm --filter @rip/client e2e:horsligne # solo hors ligne sans serveur de jeu (E2E_BUILD=1 : sur le client construit ; --captures)
pnpm --filter @rip/server fuzz [parties] [graine]   # parties au hasard, invariants, redémarrage au milieu (FUZZ_DEBUG=1)
pnpm --filter @rip/client e2e:huit # 8 joueurs jusqu'au classement, réglages d'accessibilité, captures daltoniennes (Chromium, hors CI ; --captures)
pnpm --filter @rip/client e2e      # deux navigateurs jouent une partie accélérée, puis une seconde pour la diplomatie (Chromium, hors CI ; --captures, --diplomatie : la seconde seule ; E2E_TIME_SCALE=3 sur une machine lente)
pnpm --filter @rip/server start    # après build
pnpm --filter @rip/server db:migrate   # tables PostgreSQL (DATABASE_URL ; docker compose up -d pour une base locale)
pnpm --filter @rip/server test:pg      # intégration sur une vraie base (DATABASE_URL, hors CI ; sautée sans la variable)
pnpm --filter mapgen fetch-data    # télécharge OSM et le relief IGN dans packages/mapgen/data/raw/ (réseau)
pnpm --filter mapgen fetch-footprints  # télécharge seulement les empreintes des bâtiments (réseau)
pnpm --filter mapgen generate      # régénère maps/vaour.json et maps/vaour-buildings.json, sans réseau, à l'identique
pnpm --filter @rip/client capture  # captures docs/refs/rendu/client-zoom.png, client-zoom-max.png et client-complete.png (Playwright)
pnpm --filter @rip/client capture --fps   # images par seconde en déplacement (SwiftShader ; --gpu pour le vrai GPU)
pnpm --filter @rip/client preview:png   # redessine docs/refs/map-preview.png
```

## Simulation (`packages/shared/src/sim/`)

- `prepareMap(gameMap)` dérive une fois la carte de simulation (`SimMap`, lecture seule, hors de l'état).
- `createGame(map, players, seed)`, `applyOrder(map, state, order)` et `advanceTurn(map, state, orders)` sont purs : ils renvoient un nouvel état ou une erreur typée, sans exception pour une donnée de joueur invalide et sans jamais modifier l'état reçu.
- `GameState` est sérialisable en JSON (objets, tableaux, nombres). Les cellules sont repérées par leur index `y × width + x` ; `owner[i]` vaut 0 (neutre) ou l'indice du joueur + 1.
- `runGame(map, setup, script)` (`replay.ts`) joue 36 tours et donne un condensé par tour, pour comparer deux exécutions.
- Bataillons (jalon M5) : `battalions.ts` (effectif, coûts, vitesse du type le plus lent, portée), `pathfinding.ts` (A* sur 8 voisines, coût en tours), `battalionOrders.ts` (recrutement, déplacement, détachement, fusion, posture), `battalionTurn.ts` (60 micro-ticks, capture, entretien et ravitaillement ; `areHostile(a, b)` pour toute règle entre deux camps), `vision.ts` (guetteurs, altitude, forêt). `advanceTurn` renvoie aussi `tracks` : la cellule de chaque bataillon à chaque micro-tick.
- Combat (jalon M6) : `combat.ts` (`startCombat` relève les contacts à chaque micro-tick et accumule les pertes sur les effectifs du début du tour ; `finishCombat` les retire, avec le hasard de `createRng` si `state.options.combatRandomness`, puis décide déroutes, replis et expérience ; `captureSieges` prend les lieux), `retreat.ts` (conditions et chemin de repli). `advanceTurn` renvoie `combats` : un rapport par bataillon engagé et par siège. Tests chiffrés numérotés (C1…, R1…) dans `combat.test.ts`, repris dans la PR.
- Bâtiments (jalon M7) : `buildings.ts` (effets des bâtiments, carte vivante `liveMap` — ponts bâtis, ponts réels détruits, barrages —, étape `advanceStructures` et passage des bâtiments `transferBuildings`), `buildingOrders.ts` (ordres `build`, `buildLight`, `demolish`, `cancel` ; `buildQuote` donne le prix et la durée d'un bâtiment, aussi pour le client). Pendant le tour, `world.map` est la carte vivante : déplacements, combat et ravitaillement voient les ponts. `advanceTurn` renvoie aussi `structures` (chantiers finis, prises, dégâts, destructions). Tests dans `buildings.test.ts`. Côté client : `game/buildingView.ts` (menu, cellules où bâtir, rives d'un pont, données de dessin, journal ; tests `buildingView.test.ts`), `scene/works.ts` (dessin), `hud/BuildPanels.tsx` (menu BÂTIR, fiche, outils du génie).
- Diplomatie et victoire (jalon M8) : `diplomacy.ts` (ordres `proposePact`, `answerPact`, `breakPact`, `trade` résolus au début du tour, avant les combats ; préavis, cessez-le-feu, reconduite des troupes, malus de trahison ; `relationOf`, `alliesOf`, `mayEnter`), `world.hostile`/`world.friendly` et `areHostile(diplomacy, a, b)` pour toute règle entre deux camps, `victory.ts` (`concludeTurn` en fin de résolution : lieux pris au journal, dernier souffle, élimination, alertes, issue ; `ranking`, `isGameOver`). `GameState` porte `diplomacy`, `log` (journal public) et `outcome`. Tests numérotés D1… (`diplomacy.test.ts`, terrain `testing/diplomacyArena.ts`) et V1… (`victory.test.ts`, les trois scénarios de fin à 4 joueurs).
- Tests unitaires sur de petites cartes fabriquées (`src/sim/testing/`, exclu du build) ; tests sur la vraie carte dans `packages/mapgen/src/vaourSim.test.ts` (`shared` n'a pas accès à Node pour lire le fichier).

Playwright demande Chromium : `npx playwright install chromium` dans `packages/client` (et ses bibliothèques système). Les scripts Node (`mapgen`, `preview:png`, `capture`) tournent directement sur les sources TypeScript : imports relatifs en `.ts`, condition d'export `source` pour `@rip/shared`.

## Réseau (`packages/shared/src/net/`, `packages/server`)

- Messages typés dans `net/protocol.ts` : un évènement Socket.io par sens (`CLIENT_EVENT`, `SERVER_EVENT`), charge discriminée par `type`. `parseClientMessage` valide la forme de tout message reçu ; le serveur contrôle aussi le débit et la taille (`gameConfig.server`).
- Tout état de partie envoyé à un joueur passe par `viewFor(map, state, playerId, tracks, combats, structureEvents)` (`net/view.ts`), seul endroit qui décide de ce qu'un joueur voit. Brouillard : un bataillon ennemi n'y figure qu'aux micro-ticks où une troupe du joueur le voit, avec une taille approximative et son type dominant. Le territoire reste connu de tous. Les propriétaires sont codés par plages (`encodeRuns`). Combat : estimation du rapport de force en fourchette (ennemis vus seulement), journal filtré (pertes ennemies arrondies à 5). Bâtiments : les siens toujours, ceux des autres vus à la fin du tour ; `own.limits` (effectif maximal, poussées, types verrouillés, démolitions).
- Diplomatie (jalon M8) : les pactes, le badge de traître, les malus et le journal sont publics dans la vue ; les propositions ne sont vues que par leurs deux joueurs. Un allié partage sa vision (`allies` : ses bataillons en clair) ; un joueur éliminé devient spectateur (`spectator`, tout visible). Les messages (`say`, `emoji`, `ping`) ne passent pas par la simulation : `RoomManager.chat` les relaie aussitôt (`{type:'chat'}`), avec ses délais par joueur ; seuls les identifiants de `net/phrases.ts` circulent.
- Placement secret : `canPlaceHq` et `autoPlaceHqs` (`sim/placement.ts`) ; un refus est toujours générique et ne révèle rien des autres QG.
- Le serveur ne lit l'heure que par l'interface `Clock` (`ManualClock` dans les tests). Le hasard et les empreintes de jeton arrivent par `RoomManagerOptions.security` (`nodeSecurity` de `security.ts`, sur `node:crypto`) : `rooms.ts`, `bots/`, `schedule.ts`, `store.ts` et `clock.ts` n'importent rien de Node, car le solo hors ligne les exécute dans le navigateur (`packages/client/src/local/`, import relatif `../../../server/src/rooms.ts`). Une exception dans un message ou une minuterie est attrapée (`internalError` dans le journal, `internal` au client) ; les jetons de session ne sont jamais journalisés (le serveur n'en garde que l'empreinte), les salons apparaissent dans les journaux par une étiquette courte.
- Mode asynchrone et persistance (jalon M9) : `schedule.ts` donne les heures de résolution (heure pile de 9 h à 22 h, Europe/Paris, nuit gelée) ; c'est le seul code qui connaisse le calendrier, la simulation n'en sait rien. `Clock.now()` est l'heure réelle (époque Unix) ; `scaledClock` accélère tout (`RIP_CLOCK_SCALE`). `RoomManager` écrit chaque changement dans un `GameStore` (`store.ts`) : `MemoryGameStore` pour les tests et sans base, `PrismaGameStore` (`prismaStore.ts`, PostgreSQL) en production. Les écritures sont enchaînées dans l'ordre ; `flush()` les attend (à faire avant de relire la base dans un test). `restore()` reprend les salons au démarrage et rattrape les tours dont l'heure est passée. La base ne garde que l'empreinte des jetons. Le client Prisma (`src/generated/`) est généré par `pnpm install`, pas versionné ; après un changement de `prisma/schema.prisma`, ajouter une migration dans `prisma/migrations/`. Tests du banc `testing/harness.ts` (salons sans réseau), contrat commun des stockages dans `testing/storeContract.ts`.
- Bots (jalon M9) : `bots/brain.ts` est pur : `decide(map, view, role)` ne lit que la vue du joueur (`viewFor`) et rend des ordres ordinaires, que `RoomManager` passe par la même validation que ceux d'un humain (`submit`). `runBots` joue après chaque résolution et après le placement : bots de jeu (`Player.bot`, personnalité et difficulté) et bot gardien des joueurs absents (`absent()` : 60 s en temps réel, 3 résolutions en asynchrone ; `setInactive` rend l'absence publique). Valeurs dans `gameConfig.bots` (DÉFAUT Q79-Q81). Tests de comportement sur des positions fabriquées : `testing/botArena.ts` (carte réelle, territoires pondérés, pactes et bataillons posés à la main).
- Client des bataillons : le trajet du dernier tour (`track`, 61 cellules) est rejoué pendant le tour en cours, si bien que chaque bataillon arrive à sa position de fin de tour quand le tour suivant se résout. Le brouillard affiché vient de `visibleCells` (shared) sur ses propres guetteurs ; jamais d'information absente de la vue.
- Client du combat : le journal, les repères et les pertes qui tombent pendant la lecture viennent de `view.combats` ; la déroute, le retranchement et l'estimation viennent de la vue. L'avertissement de charge contre une position retranchée ne fait que lire `seen[].entrenched` : le serveur reste seul juge de l'issue.
- Client de la diplomatie (jalon M8) : `game/diplomacyView.ts` ne fait que lire la vue (lignes du panneau et boutons grisés, matrice, textes du journal public et des alertes, barre de progression, issue) ; le serveur reste seul juge d'un ordre de pacte. Les messages reçus (`useRoomClient().chats`) donnent le fil et les pings (`scene/pings.ts`, durée dans `theme.pings`). Tests `diplomacyView.test.ts`.
- Tests de salon sur `RoomManager` sans réseau (`rooms.test.ts`), tests du transport avec `socket.io-client` (`sockets.test.ts`). Fuzzing : `pnpm --filter @rip/server fuzz` (`testing/fuzz.ts`).
- Solo hors ligne (relecture de M10, DÉFAUT Q87) : `useRoomClient(mode)` parle à un `Transport` (`net/transport.ts`) : Socket.io, ou `local/localTransport.ts`, qui charge à la demande `local/localServer.ts` (le vrai `RoomManager` avec `LocalClock`, pausable, et `LocalGameStore` dans le `localStorage`). La reprise d'une sauvegarde passe par `restore`, comme un redémarrage du serveur ; l'horloge repart de l'heure de jeu sauvegardée. `GameApp` remonte tout le client quand on passe de l'un à l'autre.

## Règles

1. Le serveur est la seule autorité : le client n'envoie que des ordres.
2. La simulation est du code pur et déterministe dans `packages/shared`, sans accès à l'horloge, au réseau ni à `Math.random` (utiliser `createRng`). ESLint l'impose dans `packages/shared/src`.
3. Aucune valeur de jeu en dur hors de `packages/shared/src/gameConfig.ts`. Chaque groupe de valeurs cite sa section du GDD.
4. Chaque règle du GDD a un test.
5. Une règle floue donne une entrée dans `docs/QUESTIONS.md` (avec une valeur par défaut marquée « DÉFAUT Qn » dans la configuration), jamais une invention.
6. Code et identifiants en anglais, textes d'interface et documentation en français.
7. Une branche et une pull request par jalon. Ne jamais pousser sur `main`.
8. Ne jamais inventer de données cartographiques : la carte vient uniquement de `packages/mapgen/data/raw/`. Toute carte distribuée porte les attributions OpenStreetMap (ODbL) et IGN (Licence Ouverte Etalab 2.0), présentes dans `meta.sources`.
9. Client : aucune règle de jeu ; les couleurs et tailles viennent de `packages/client/src/theme.ts` (couleurs des joueurs du GDD). Le magenta `#FF00FF` ne sert qu'aux petits accents de menu, jamais sur la carte. Une couche Pixi par ligne du tableau « Couches » du GDD, dans le même ordre (testé).
