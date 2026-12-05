# V2 — Avancement (mission : refonte en damier de zones)

Branche : `v2-damier` (off `origin/main`, qui contient la relecture M10 #26).
Source de vérité : `docs/GDD-v2.md`. Prompt de mission : `docs/prompts/V2.md`.
Règles : travail seul, pas de validation intermédiaire, un seul PR final vers `main`,
`docs/V2-AVANCEMENT.md` tenu, poussées régulières. Toute ambiguïté → `docs/QUESTIONS.md` +
valeur `DÉFAUT Qn` dans `gameConfig.ts`, jamais une invention. Décisions V1–V10 adoptées.

## État global

- [x] Branch `v2-damier` créée sur `origin/main` (`5b4b9ae`).
- [x] Lecture de la source de vérité et du code v1 (architecture comprise).
- [x] **Socle partagé** : types de zone (`types.ts`) + section `v2` de `gameConfig.ts` (zones, terrain,
  mouvement, bataillons, bataille, conquête, économie, bâtiments, victoire, positions).
- [x] **Générateur de cartes** : `prepareZoneMap` découpe la carte en zones de 100 m (4 × 4 cellules),
  dérive le type de chaque zone selon l'ordre du GDD v2, calcule les positions de départ prédéfinies
  équilibrées (**placement en anneau, indépendant des lieux nommés**). Tests `packages/mapgen/src/zoneMap.test.ts`
  : **15 tests passent** sur la vraie carte de Vaour (découpage 35 × 35, types dérivés, garanties :
  part bloquée ≤ 25 %, connexité, positions, éloignement).
- [x] **Simulation V2** : `state.ts` (état à zones, ordres, rapports, diplomatie), `battalions.ts`
  (mécaniques de bataillons/terrain), `createGame.ts` (création, placement, garnisons), `pathfinding.ts`
  (Dijkstra zone par zone), `sim.ts` (`applyOrder` + `advanceTurn` : chantiers, recrues, Argent,
  déplacement pas par pas, artillerie, batailles par zone disputée Attaquer/Tenir/Fuir, conquête au
  tour suivant, ravitaillement/territoire coupé, victoire). Tests `packages/shared/src/sim/sim.test.ts`
  : **11 tests passent** (création, déplacement, conquête, bataille, victoire). `tsc --noEmit` et
  `eslint` passent sur `packages/shared` et `packages/mapgen`.
- [x] **Réseau et serveur V2** : `net/protocol.ts` (salon et options conservés de v1, `GameView`
  adapté au damier, ordres V2, `CLIENT_EVENT_`/`SERVER_EVENT_`), `net/view.ts` (`viewFor` :
  brouillard de zones, pas de micro-ticks), `net/validate.ts` (`parseClientMessage`), `server/rooms.ts`
  (`RoomManager` : salon, placement par positions prédéfinies, ordres `applyOrder`, résolution
  `advanceTurn`, bots, persistance), `server/store.ts` (`GameStore` + `MemoryGameStore`),
  `server/map.ts` (`loadMaps`), `server/sockets.ts` (`attachSockets`), `server/app.ts` (`buildApp`),
  `server/bots/brain.ts` (`decide` : cerveau réécrit pour le damier). Tests `rooms.test.ts` :
  **5 tests passent** (salon, placement, départ, ordre, résolution du tour). `tsc` et `eslint`
  passent sur `shared` et `server`.
- [x] **Bots V2** : `server/bots/brain.ts` (`decide` : cerveau réécrit pour le damier — opportunist /
  warmonger / strategist + rôle `guardian` pour les déconnectés). Tests `brain.test.ts` :
  **4 tests passent** (conquête de zones, choix de bataille, recrutement, gardien).
- [x] **Client V2** : `client/src/scene/zoneLayers.ts` (rendu pur et testable du damier : couleurs de zones,
  voisins, frontières, brouillard) + `client/src/scene/ZoneScene.ts` (PixiJS : zones, frontières, bataillons,
  brouillard de guerre, brouillard partiel), `client/src/net/transport.ts` (Socket.io V2),
  `client/src/net/useRoomClient.ts` (hook React : session, salon, placement, ordres, chat). Tests
  `zoneLayers.test.ts` : **6 tests passent**. `tsc` et `eslint` passent sur le client V2.
  Le client V2 est un **prototype de rendu minimal** : l'UI v1 complète (placement par clic, expansion,
  tableau des scores, daltonisme, rendu de carte v1) n'est pas portée (voir point 1).
- [x] **Tests numérotés V2** : `sim/v2-integration.test.ts` — **11 tests** numérotés par section du
  GDD v2 : Économie (2), Bâtiments (2), Bataillons/fusion (1), Tour (1), Victoire (1), **Zones disputées (1),
  Limite par zone (1), Diplomatie (1), Brouillard (1)**. **Correction d'un bug** : `areHostile` (un joueur
  n'est jamais hostile à lui-même, nécessaire pour la limite de 3 bataillons par zone). **162 tests passent**
  (v1 + v2 intacts).
- [x] **Réconciliation remote** : contenu V2 remote (freeze fix) intégré, suffixe `V2` retiré des modules
  (`state.ts`, `sim.ts`, `battalions.ts`, `createGame.ts`, `pathfinding.ts`, `protocol.ts`, `view.ts`,
  `validate.ts`, `rooms.ts`, `store.ts`, `map.ts`, `sockets.ts`, `app.ts`, `brain.ts`, `transport.ts`,
  `useRoomClient.ts`, `ZoneScene.ts`, `roomProtocol.ts`), helpers restaurés, auto-références circulaires
  corrigées. Commit `e0648e6`, poussé.
- [x] **Point 2 — Positions de départ** : `computeStartPositions` réécrit (placement en anneau indépendant
  des lieux nommés) + `gameConfig.v2.positions` (`startCount: 8`, `minStartCount: 4`,
  `minPositionSeparationZones: 3`, `minPlaceDistanceZones` retiré). **≥ 4 positions garanties sur chaque
  carte** (Vaour 8, Grésigne 6, Saint-Antonin 8). Commit `f4e84e4`, poussé.
- [x] **Point 3 — Tests numérotés** : 4 règles GDD v2 sans test couvertes (zones disputées, limite par zone,
  diplomatie/pactes, brouillard/vision). Commit `71123ca`, poussé.
- [x] **Point 1 — Fonctionnalités conservées** : audit GDD v2 « À conserver » — serveur V2 conserve
  salon/options/async/persistance/solo ; client V2 = prototype de rendu minimal. 3 e2e v1
  (`capture.ts`, `e2e-huit.ts`, `mapPreview.ts`) dépendent de modules v1 intentionnellement supprimés
  (`theme.ts`, `a11y/colorVision.ts`, `map/renderMap.ts`) → exclus du typecheck scripts (fichiers
  conservés, adaptation nécessite la portée de l'UI V2). Commit `484d64c`, poussé.
- [ ] **PR finale vers `main`** : résumé, `docs/AUTONOMIE.md` (existant), liste des tests par règle GDD v2.

## Correctif A — bug de double application des ordres (2026-12-04)

- **Branche de travail** : `arena/9e13370b-rip`, repartie de `origin/v2-damier` (`77fa5da`) par
  *fast-forward* (pas de `git reset --hard`, pas de bascule de branche). La branche contient donc
  tout le socle V2 + ce correctif.
- **Bug (signalé)** : dans `packages/server/src/rooms.ts`, `order()` et la boucle des bots autour de
  `applyOrder` écrivaient `room.state = applyOrder(map, room.state, order)` **puis** stockaient l'ordre
  dans `pending`. `resolveTurn` appelle ensuite `advanceTurn(map, room.state, allOrders)` qui
  **ré-applique** chaque ordre en attente : coût d'un recrutement prélevé deux fois, recrue dupliquée,
  déplacement appliqué deux fois.
- **Correctif** : `order()` et la boucle des bots valident désormais l'ordre sur un **état prévisionnel**
  (`previewState`, qui applique les ordres déjà en attente du joueur) **sans jamais écrire `room.state`** ;
  seul `advanceTurn` modifie l'état. La boucle des bots valide ses propres ordres successifs les uns
  par rapport aux autres (cumul dans `working`). Aucun log de debug ajouté.
- **Tests de non-régression** (nouveau `packages/server/src/rooms.orders.test.ts`, 3 tests, tous verts) :
  un recrutement coûte son prix **une seule fois** et la recrue apparaît à la résolution (témoin sans
  ordre pour isoler le revenu) ; deux recrutements dépassant l'argent voient le **second refusé** ;
  un déplacement n'est **appliqué qu'une fois** (bataillon présent, non dupliqué, et bien déplacé).
- **Gate (sandbox hors-ligne)** : `eslint` + `prettier --check` **OK** sur les fichiers modifiés ;
  `pnpm test` serveur = 22 verts (seule `store.pg.test.ts` échoue, à l'import de `prismaStore`, car
  `prisma generate` est impossible sans réseau — sans rapport avec le correctif) ; shared = 67 verts.
  `pnpm lint` / `pnpm typecheck` / `pnpm build` du serveur échouent **uniquement** sur
  `prismaStore.ts` (client Prisma non généré, pas de réseau vers `binaries.prisma.sh`) ; c'est
  préexistant et indépendant du correctif. La CI de `7162eb1` a échoué sur `pnpm lint` ; ses
  journaux détaillés ne sont pas accessibles depuis le sandbox. Un défaut Prettier dans le test
  du correctif a été reproduit localement et corrigé. La CI du commit `2e19121` est verte :
  installation, lint, typecheck, tests et build.

## Client B — morceau 1 : accueil, salon et options

- Ajout d'un routeur d'écrans, d'un accueil de création ou de rejoindre un salon, des options
  de partie, du salon et du choix de position de départ ; affichage initial de la partie V2.
- Vérifications locales : typecheck et ESLint client et shared, Prettier, 7 tests Vitest client
  et build client réussis. Le sandbox utilise Node 22 malgré Node 24 requis ; le gate complet,
  notamment Prisma et le serveur, est vérifié en CI. La CI de `870a7ad` est verte. Le build
  avertit d'un gros fichier JS.
- À faire : damier et fiches interactifs, bataille, diplomatie et journal, réglages et
  accessibilité, solo hors ligne, tests de bout en bout jusqu'à la victoire. Ce morceau ne
  constitue pas encore une partie jouable complète.

## Client B — préparation du morceau 2 : affichage du damier

- Le canevas Pixi est inséré dans la page et le damier est cadré dans la surface disponible,
  y compris après redimensionnement. Le démontage pendant l'initialisation asynchrone est pris
  en compte et une erreur de rendu est affichée au joueur. Test unitaire du cadrage ajouté.
- La CI de `b79f650` est verte. Le cadrage seul ne rendait pas le client jouable.

## Client B — morceau 2 : interactions et fiches

- Correction du rendu qui utilisait le nombre total de zones au lieu de la largeur du damier.
  Les cases sont sélectionnables ; les propriétaires publics, bataillons visibles et l'itinéraire
  confirmé par le serveur sont dessinés. La fiche affiche terrain, propriétaire, lieux et bâtiments
  connus, et la liste permet de sélectionner ses bataillons et consulter leur composition et état.
  Un ordre de déplacement est envoyé vers la case choisie, avec retour du serveur et estimation
  de durée fondée sur le calcul partagé. Aucun ennemi invisible n'est ajouté par le client.
- Vérifications locales : typecheck et ESLint client/shared, Prettier, 11 tests client et build
  client ; test de fiche sur la vraie carte et tests de repérage des cases. Node 22 au lieu de 24.
  Le gate complet, dont Prisma et le serveur, a réussi en CI sur `e89bdcc`.
- Limites : clic sur une case puis sélection par la liste, plutôt que clic direct sur le jeton ;
  boutons de recrutement/construction, zoom, formes et effectifs sur jetons, fiche de zone complète
  et représentation exacte de la visibilité restent à adapter. Les interactions réelles en
  navigateur n'ont pas été vérifiées ici.

## Client B — morceau 3 : panneau de bataille

- La vue serveur indique si chacun de ses bataillons est engagé. Un panneau présente Attaquer,
  Tenir et Fuir, envoie le choix et montre le choix en attente ainsi que ses pertes au dernier tour.
  Les forces adverses sont une fourchette des seuls bataillons aperçus, avec avertissement sur
  les garnisons et unités non visibles : ce n'est pas une prédiction complète de la bataille.
- Correction nécessaire découverte pendant ce morceau : certains ordres utilisaient l'identifiant
  du bataillon comme indice du tableau, invalide après disparition ou fusion. Recherche par
  identifiant pour le déplacement, le choix de bataille, la fusion et le suivi des mouvements ;
  tests de non-régression sur déplacement et choix avec identifiants non consécutifs.
- Vérification locale : typecheck et ESLint client/shared, 12 tests client, tests de simulation
  concernés et build client. Le parcours de bataille en navigateur n'a pas été vérifié. Le gate
  complet est vert sur `5067f54` ; morceaux 4 à 6, tests de victoire et limites ci-dessus restent
  à traiter avant de déclarer la PR prête.

## Client B — morceau 4 : socle diplomatie et communications

- Les propositions de PNA et d'alliance restent privées aux deux joueurs et ne créent un pacte
  qu'après acceptation ; refus, expiration après trois tours, délai entre propositions et trahison
  unilatérale sont testés (D1–D3). Les anciennes sauvegardes sans ces tableaux sont initialisées
  à vide à la lecture. La trahison conserve ses malus, actifs pendant le combat du tour.
- Le serveur route désormais les trois ordres diplomatiques ; messages, réactions et pings restent
  relayés immédiatement, sans simulation, et limités par joueur (tests S1–S4, y compris quota
  asynchrone et pings aux seuls alliés). Réparation d'une minuterie de placement qui pouvait
  recommencer une partie déjà lancée et effacer sa progression (test S1 sur plusieurs tours).
- Node 24 installé localement depuis npm ; typecheck et ESLint client/shared, ESLint serveur ciblé,
  Prettier, 97 tests ciblés et build client réussissent. Le gate monorepo dépend encore de Prisma
  et la CI est verte sur `4ac0fae`.

### Interface et vérification navigateur

- Ajout des panneaux repliables de diplomatie, messages prédéfinis/réactions et journal public ;
  propositions reçues acceptables ou refusables, actions de proposition et trahison, ping vers la
  zone sélectionnée. Les boutons de messages sont classés par catégorie, pas encore disposés en
  roue graphique. Les actions attendent la résolution de tour, les messages sont instantanés.
- Playwright avec Chromium, serveur Socket.io réel en mémoire et deux pages : création du salon,
  placement, sélection de deux bataillons, déplacement sur la carte jusqu'à la même zone et
  bataille ; Attaquer, Tenir puis Fuir ont chacun reçu `order: accepted` du serveur. Une seconde
  partie a vérifié la proposition d'alliance, son acceptation, le message « Merci ! » et sa
  présence dans le journal. Tests manuels automatisés en local, non ajoutés à la CI.
- Ce parcours a révélé puis corrigé l'erreur de correspondance entre identifiant de carte de
  simulation et identifiant du catalogue qui rendait la partie vide ; test des trois cartes ajouté.
  Typecheck et ESLint client/shared, Prettier, 14 tests client et build client réussissent en local.
  CI du présent push à confirmer. La partie reste incomplète : réglages, accessibilité, solo hors
  ligne, parcours de victoire et limites de rendu déjà signalées sont à traiter.

## Décisions techniques prises

- **Découpage** : une zone de 100 m = bloc 4 × 4 de cellules de 25 m. Vaour 140/4 = 35 zones,
  les cartes de 2 km 80/4 = 20 zones. Correspond exactement aux grilles du GDD v2.
- **Dérivation du type** : ordre pont > rivière > lieu > bâti dense > escarpé > forêt > colline >
  route > plaine. Une zone de bâti dense ou escarpée traversée par une route garde son type (défense)
  mais devient franchissable (classe `plain`).
- **Positions de départ** : anneau de rayon `ringRadiusRatio × rayon max`, zones franchissables de
  type plaine/route, avec un lieu à ≤ 4 zones, séparation minimale entre positions (DÉFAUT Q106).
- **Node 24** : `/tmp` n'est pas persistant ; le binaire est installé en `/home/user/.node24`.
  **Réinstallation** (si le binaire disparaît, `Map.groupBy` est absent sous Node 20) :
  ```bash
  cd /tmp && curl -fsSL https://nodejs.org/dist/v24.11.0/node-v24.11.0-linux-x64.tar.xz -o node24.tar.xz \
    && rm -rf /home/user/.node24 && mkdir -p /home/user/.node24 \
    && tar -xJf node24.tar.xz -C /home/user/.node24 --strip-components=1
  ```
  Ensuite, toujours `export PATH="/home/user/.node24/bin:$PATH"` avant `tsc`/`vitest`/`eslint`.
- Aucune valeur de jeu en dur hors `gameConfig.ts` ; tous les groupes citent le GDD v2.

## Points de vigilance (PR finale)

- **Résolution de la cohabitation v1/v2 (réglée)** : les modules V2 ont été **renommés sans suffixe**
  lors de la réconciliation (commit `e0648e6`) : `state.ts`, `sim.ts`, `battalions.ts`, `createGame.ts`,
  `pathfinding.ts`, `protocol.ts`, `view.ts`, `validate.ts`, `rooms.ts`, `store.ts`, `map.ts`,
  `sockets.ts`, `app.ts`, `brain.ts`, `transport.ts`, `useRoomClient.ts`, `ZoneScene.ts`,
  `roomProtocol.ts`. Les exports/imports correspondants ont été remplacés. La **PR finale** doit :
  1. **Supprimer la v1 listée dans « À supprimer » du GDD v2** : expansion par clic, réserve de
     troupes, micro-ticks, seuil dégressif, 36 tours — non encore effectuées (hors scope de la
     refonte du damier ; la v1 reste cohabitante jusqu'à la PR finale).
  2. **Adapter les e2e v1** (`capture.ts`, `e2e-huit.ts`, `mapPreview.ts`) : ils dépendent de modules
     v1 supprimés et sont exclus du typecheck scripts ; leur adaptation nécessite la portée de
     l'UI V2 (prototype de rendu minimal, pas encore complet).
  3. **Vérifier les tests v1** : ceux qui testent des fonctionnalités « À supprimer » devront être
     supprimés ou convertis lors de la PR finale.
- **Remote / pousse** : le remote `origin` est `https://github.com/ClementDev-81140/RIP.git`. Un
  token GitHub fourni par la session permet de pousser : la branche `v2-damier` est poussée sur
  `origin` via `https://x-access-token:<token>@github.com/ClementDev-81140/RIP.git`. La branche est
  poussée à chaque étape terminée. Aucun bundle ni contournement n'est utilisé. Le `stash@{0}`
  (« nettoyage-final-v2 ») est conservé.

### Revue demandée : durée des pactes (première étape)

- Le GDD ne fixe ni durée de pacte ni renouvellement ; le propriétaire a choisi une durée fixe,
  avec expiration et sans reconduction. Q93 documente le défaut numérique provisoire de 12 tours,
  configurable, à confirmer. Les 3 tours concernent seulement la proposition.
- Expiration avant la résolution qui suit les 12 tours protégés, sans pénalité, avec événement
  public et échéance affichée. Test numéroté D4 : durée, expiration, absence de renouvellement et
  publicité. Les anciens pactes de cette branche pouvaient contenir une échéance calculée à tort
  sur 3 tours : leur échéance persistée n'est pas migrée par cette étape.
- Local : typecheck client/shared, ESLint client/shared, Prettier, 91 tests ciblés et build client
  réussis. Vérification complète monorepo uniquement en CI. Sorties loyales, préavis et reconduite
  des bataillons restent à implémenter et tester avant de démarrer le morceau 5.

### Revue demandée : préavis de PNA (deuxième étape)

- CI `47371274779` verte sur `ce8244a`. Le préavis unilatéral de PNA est désormais transmis par
  le protocole et le serveur ; il protège deux résolutions, est public et prend fin sans malus.
  Le client affiche son échéance et distingue le bouton loyal de la trahison. D5 teste la durée
  et S5 le parcours serveur. L'expiration normale peut intervenir plus tôt que le préavis.
- Local : typecheck client/shared, ESLint client/shared et serveur ciblé, Prettier, 93 tests ciblés
  et build client réussis ; CI du présent push à vérifier. Reste le passage unilatéral d'alliance
  en PNA, avec délai et reconduite des bataillons, avant les morceaux suivants.

### Revue demandée : durée des effets de trahison

- CI `47371796946` verte sur `daa01a2`. Le bonus de défense de la victime expire désormais
  indépendamment du malus du traître : deux tours pour la victime, contre deux (PNA) ou trois
  (alliance) pour le traître. D6 teste les deux durées ; les anciens états sans compteur distinct
  gardent leur durée restante historique. Local : typecheck, ESLint, Prettier, 95 tests ciblés et
  build client réussis ; CI du présent push à vérifier. Les batailles contre garnison et le cumul
  de plusieurs trahisons restent à examiner séparément.

### Revue demandée : sortie d'alliance et reconduite

- CI `47372165524` verte sur `0a90f10`. Un joueur peut transformer unilatéralement l'alliance en
  PNA sans malus ; la vision partagée cesse, le délai de sortie de deux tours est conservé dans
  l'état, puis les bataillons restés chez l'autre sont reconduits sans combat vers une zone sûre
  accessible. L'entrée chez un partenaire de PNA est refusée, mais une troupe déjà sur place peut
  en sortir. Si aucune zone sûre n'est accessible, la reconduite est retentée aux tours suivants.
  D7 couvre le cas ordinaire et S6 le chemin serveur ; pas encore de vérification navigateur.
- Limites à traiter : séparation immédiate de bataillons en combat lors de la signature d'un PNA,
  sortie d'un pacte avec un joueur inactif, cas difficiles de reconduite et cumul de trahisons.
  Le passage automatique par PNA pour ces cas n'est pas déclaré complet. Les morceaux 5 et 6 ne
  sont pas commencés. Local : typecheck client/shared, ESLint client/shared et serveur ciblé,
  Prettier, 97 tests ciblés et build client réussis ; CI du présent push à vérifier.

## Morceau 5 — premier palier solo contre bots

- CI `47372973783` verte sur `30cacb9`. Q93 confirme le défaut de 12 tours accepté ; Q94 reporte
  explicitement cessez-le-feu et sortie pour inactivité, avec les défauts Q70/Q79 non implémentés.
- Solo en ligne : identifiants et couleurs uniques pour le joueur et les bots, début dès que le
  joueur a choisi sa position, attribution des positions restantes et respect de la capacité de
  chaque carte. L'interface limite le nombre de bots et traduit les difficultés.
- Bots : décident à partir de leur vue `viewFor` seulement, proposent des déplacements distincts
  et des choix de bataille ; le gardien n'attaque ni ne conquiert. SO1 vérifie démarrage et
  conquête, et un test vérifie qu'une unité ennemie cachée n'influence pas les décisions. Ce cerveau
  est volontairement minimal : pas encore de recrutement, construction ni vraie différenciation
  de difficulté, et la qualité stratégique et une victoire complète ne sont pas garanties.
- Playwright local avec Chromium et serveur réel accéléré : création solo à trois bots, placement,
  damier affiché, tour 1 et changement public de zones appartenant aux bots. Ce contrôle ponctuel
  n'est pas encore un e2e de victoire ni un test CI. Typecheck client/shared, ESLint client/shared
  et serveur ciblé, 20 tests client/bots/solo, Prettier et build client réussis ; la gate complète
  monorepo reste vérifiée en CI. CI du présent push à confirmer.
- À poursuivre : solo hors ligne, paramètres et accessibilité, Mes parties, bots plus complets,
  tests des quatre conditions et e2e de victoire sur les trois cartes. La PR reste en brouillon.

### Solo local — premier palier

- CI `47411026992` verte sur `bb40c76`. Le navigateur peut exécuter le même `RoomManager` et le
  même moteur de bots sans serveur de jeu, avec son horloge, pause, bouton « Finir le tour » et
  sauvegarde V2 locale. Une seule sauvegarde locale est conservée ; confirmation avant remplacement.
  Les clés V2 sont distinctes des anciennes sauvegardes V1. L'accueil permet de reprendre la partie.
- La persistance des ordres en attente est rétablie au redémarrage ; la file d'écriture attend
  désormais les promesses du stockage, et la minuterie de placement ou de tour est restaurée.
  HL1 teste création, tour, sauvegarde, reprise et ordre en attente. Playwright avec WebSocket et
  requêtes Socket.io bloqués : démarrage, damier, pause, tour 1, retour accueil, reprise et tour 2.
- Limite importante : le client et son module local doivent actuellement pouvoir être chargés
  depuis le site ; aucun cache de service worker n'est encore prévu pour ouvrir le site sans
  connexion réseau après fermeture. Une partie locale n'est donc pas encore un mode intégralement
  hors ligne installable. Réglages, liste complète « Mes parties », robots plus complets et victoire
  restent à faire. Local : typecheck client/shared, ESLint client/shared et serveur ciblé, 21 tests
  ciblés et build client réussis ; CI du présent push à confirmer.

### Mes parties

- CI `47411988889` verte sur `d579e14`. L'accueil liste les salons en ligne mémorisés dans le
  navigateur (huit au plus), permet de les reprendre ou de les oublier, et présente la reprise du
  solo local. Retour à l'accueil sans abandonner la partie ; MP1 couvre mémorisation et oubli.
  Playwright a repris une partie solo en ligne après rechargement, avec damier affiché. Les salons
  en mémoire sur un serveur sans base restent perdus si ce serveur redémarre ; supprimer de la
  liste n'abandonne pas le salon. Local : typecheck/ESLint client et shared, Prettier, 17 tests
  ciblés et build client réussis ; CI du présent push à confirmer.
- Les numéros des questions diplomatiques passent de Q88/Q89 à Q93/Q94 pour éviter la collision
  avec les références existantes aux cartes dans le code ; les valeurs et décisions sont inchangées.

### Réglages et accessibilité — premier palier

- CI `47412507626` verte sur `c80f69d`. Réglages persistants accessibles depuis l'accueil et la
  partie : taille du texte, animations réduites, volume, coupure du son et motifs distincts pour
  les huit couleurs sur territoires et jetons. Le rendu utilise maintenant la couleur réellement
  choisie dans le salon. Sons synthétisés pour clic, ordre accepté, tour, contact et victoire.
- A1 vérifie les bornes des réglages ; A2 les huit géométries distinctes. Playwright a vérifié
  les réglages en partie, l'application de la taille et leur persistance après rechargement. Les
  captures automatisées du canevas avec Chromium logiciel ont expiré : l'apparence et le contraste
  réels des motifs, ainsi que les sons audibles, restent à vérifier sur un appareil utilisateur.
  La caméra inclinée et l'évaluation complète d'accessibilité ne sont pas encore rétablies.
- Typecheck/ESLint client et shared, 18 tests client, Prettier et build client réussis localement ;
  CI du présent push à confirmer. Solo jusqu'à la victoire et cache réseau hors ligne restent à faire.

### Réouverture du solo sans réseau

- CI `47413713481` verte sur `aafd32b`. Le build de production génère un service worker qui met
  en cache la page, les cartes intégrées et tous les modules, dont le moteur solo chargé à la
  demande ; il ne met pas les échanges Socket.io en cache. Il faut d'abord visiter le site en
  HTTPS (ou localhost) et attendre l'installation du cache ; le navigateur peut aussi refuser ou
  effacer ce stockage. Les mises à jour attendent la fermeture des anciens onglets contrôlés.
- HL2 (`pnpm --filter @rip/client e2e:cache` contre le build servi) : après installation en ligne,
  Chromium ferme la page, coupe tout réseau, rouvre le site, crée une partie locale, termine un
  tour, ferme la page, la rouvre toujours hors ligne, reprend et termine un autre tour. Ce test a
  réussi ; il ne démontre pas une victoire complète ni la compatibilité de tous les navigateurs.
  En développement Vite, aucun service worker n'est installé. Les remarques plus haut sur l'absence
  de cache décrivent les versions précédentes et sont remplacées par cette étape.
- Local : typecheck/ESLint client et shared, 18 tests client, build client, Prettier et HL2 réussis.
  CI du présent push à confirmer. Les quatre victoires et les trois parcours solo restent à tester.

### Victoire — domination

- CI `47414695370` verte sur `d4b6ef1`. Correction GDD v2 « Victoire et fin de partie » :
  60 % des zones franchissables pendant 12 résolutions consécutives ; le compteur est remis à zéro
  sous le seuil, conservé dans l'état et initialisé à zéro pour une ancienne sauvegarde. V2-DOM1
  vérifie le seuil arrondi, l'interruption, la sérialisation, onze tours sans victoire et le douzième
  gagnant. Pas de changement des valeurs de calibrage.
- Local : typecheck et ESLint client/shared, 97 tests client/shared, build client, Prettier réussis.
  CI de ce push à confirmer. Les points cumulés, simulations des quatre victoires et parcours solo
  jusqu'à victoire restent à faire ; l'ancien test d'intégration qui accepte une limite de 200 tours
  sans issue ne démontre pas une victoire.

### Victoire — points cumulés

- CI `47419421896` verte sur `2e30700`. GDD v2 « Points de victoire » : à chaque résolution,
  les lieux et QG adverses tenus et reliés rapportent les valeurs de `gameConfig.v2.victory` ;
  la cible vaut 25 fois le total des lieux, sans QG. V2-PTS1 vérifie les quatre types de lieux,
  le QG adverse, le lieu isolé, le cumul sauvegardé, la cible 400 et la victoire au vingtième
  tour dans un état de test préparé. V2-PTS2 couvre l'absence d'ancien compteur et une carte sans
  lieu (pas de victoire automatique à zéro). Sur une ancienne sauvegarde, les points antérieurs
  ne peuvent pas être reconstruits : le cumul démarre à zéro après la mise à jour.
- Les points figurent dans le classement transmis ; le classement par limite de tours n'est pas
  encore départagé selon tous les critères du GDD. Typecheck/ESLint client/shared, 98 tests
  client/shared, build client et Prettier réussis ; V2-PTS2 réussit aussi séparément. CI de ce
  push à confirmer. Les simulations de bout en bout et parcours solo restent à faire.

### Premières simulations complètes de victoire

- CI `47419981468` verte sur `5e7dffa`. Sur une carte fabriquée, V2-FIN3 crée une partie,
  émet et résout des ordres de conquête, maintient le seuil douze tours et vérifie l'issue par
  domination. V2-FIN4 crée une partie où chaque joueur tient un village : 2 points chacun par
  tour, cible 100, victoire aux points au tour 50 ; aucun ordre n'est nécessaire dans ce scénario.
  Ce sont des simulations du moteur, pas des parcours navigateur ni des parties avec bots.
- Les cas « tous les QG » et « dernier en jeu » restent à construire depuis la création réelle.
  La lecture du moteur a révélé des obstacles : une zone ennemie non défendue n'est pas capturée
  par simple présence ; l'élimination et le dernier souffle ne sont pas encore mis à jour. Les
  anciens tests qui modifient artificiellement un propriétaire ne prouvent pas un parcours complet.
  Les trois parcours solo et le calibrage avec bots restent donc ouverts.
- Local : typecheck/ESLint client et shared, 101 tests client/shared, build client et Prettier
  réussis ; CI de ce push à confirmer.

### Conquête d'une zone ennemie vide

- CI `47420554161` verte sur `49ce82d`. Pour débloquer les scénarios joués de fin, un bataillon
  seul peut maintenant conquérir une zone ennemie sans défense ni garnison vivante ; il ne prend
  pas celle d'un partenaire. V2-CONQ1 vérifie un véritable ordre de déplacement et le cas allié.
  Les garnisons neutres et les batailles ne sont pas encore conformes au GDD ; notamment une
  milice neutre ne livre pas encore bataille et peut toujours être ignorée. Les prises directes
  ne sont pas encore ajoutées au rapport de capture ni aux transferts de bâtiments.
- Local : typecheck/ESLint client et shared, 102 tests client/shared, build client et Prettier
  réussis ; CI de ce push à confirmer. La simulation des QG et celle du dernier en jeu restent à
  faire, ainsi que les parcours solo et la mesure du calibrage avec bots.

### Dernier souffle et élimination

- CI `47420950231` verte sur `62c510a`. Sans zone, un joueur avec des bataillons entre en dernier
  souffle : reprise d'une zone l'annule, sinon élimination à la fin de la troisième résolution sans
  zone ; sans bataillon vivant, élimination immédiate. L'éliminé devient spectateur et ses unités,
  déplacements et recrutements sont retirés. Le dernier en jeu est compté parmi les joueurs non
  éliminés, et un joueur éliminé ne peut gagner par les QG. V2-ELIM1/2/3 couvrent expiration,
  spectateur, reprise et élimination immédiate à partir d'états préparés.
- Local : typecheck/ESLint client et shared, 105 tests client/shared, build client et Prettier
  réussis ; CI de ce push à confirmer. Il reste à prouver les victoires QG et dernier en jeu depuis
  une création normale, puis les trois parties solo et leurs durées avec bots. La simulation de
  garnisons et de batailles reste incomplète et peut entraver ces scénarios.

### Bataille — pertes simultanées (premier palier)

- CI `47421406837` verte sur `66af317`. La défense est désormais la moyenne pondérée des types,
  sans multiplier une seconde fois par l'effectif : pour 100 fantassins contre 100 en plaine,
  Attaquer contre Attaquer donne 35 pertes par camp (V2-BAT1), Attaquer contre Tenir donne 20 et
  22 hommes après arrondi (V2-BAT2 ; 21,5 théoriques). Les puissances sont prises avant toute
  perte pour les deux camps et la garnison ; l'ordre des bataillons ne change pas le résultat.
  Les constantes de calibrage n'ont pas été modifiées.
- Ce palier **ne corrige pas encore la bataille complète** : milice neutre, propriété disputée,
  choix par tour, fuite, poursuite et résolution des garnisons restent en cours. La largeur de
  front par camp, le cumul des pertes fractionnaires et les autres situations spéciales restent à
  vérifier. Ne pas interpréter les simulations précédentes comme des tests de ces règles.
- Local : typecheck et ESLint client/shared, 108 tests ciblés, build client, Prettier réussis ;
  CI de ce push à confirmer. Les deux scénarios de victoire restants et le solo restent après.

### V5 — milices neutres et zones disputées (palier)

- CI `47423393317` verte sur `6f827b2`. Les garnisons vivantes, y compris neutres, arrêtent les
  déplacements et combattent en Tenir ; les pertes des deux côtés sont calculées sur les effectifs
  de début de tour. La zone reste neutre et disputée tant que la milice et l'attaquant survivent,
  puis n'est attribuée qu'à l'issue du combat. Les garnisons présentes dans une même zone sont
  toutes prises en compte et ne combattent que les ennemis de leur propriétaire. Les unités
  détruites et leurs ordres de déplacement sont retirés.
- V2-MIL1 joue un véritable ordre traversant un village neutre : arrêt, pertes mutuelles sur
  plusieurs tours, absence de capture prématurée, puis prise après défaite de la milice. V2-MIL2
  vérifie deux garnisons et leur camp. Le filtre excluant les lieux du scénario V2-FIN3 a été retiré.
- Ce n'est **pas encore la conformité complète des batailles** : les garnisons de QG ne sont pas
  encore créées, la fuite et la poursuite ne déplacent pas encore les bataillons, les choix par
  défaut et leur durée doivent être corrigés, ainsi que largeur de front et situations spéciales.
  Les coalitions et la répartition des pertes à plusieurs bataillons restent à vérifier ; les
  scénarios complets de victoire et les parties de bots attendent ces corrections.
- Local : typecheck/ESLint client et shared, 110 tests ciblés, build client et Prettier réussis ;
  CI de ce push à confirmer.

### V4 — choix de bataille par résolution

- CI `47424175468` verte sur `e0d484e`. Le choix d'un bataillon est réservé pour la prochaine
  résolution et n'est pas réutilisé aux tours suivants ; sans ordre : Tenir chez soi, Attaquer
  ailleurs. Le dernier choix résolu reste disponible dans la vue propre, le prochain choix reste
  privé. Le bonus de Tenir utilise les tours précédents, dans la limite de `gameConfig`, et
  l'effectif initial est relevé à l'entrée effective dans la bataille.
- V2-BAT3 couvre deux ordres effectivement soumis puis le retour aux choix par défaut ; V2-BAT4
  vérifie le bonus défensif. Anciennes sauvegardes sans `nextChoice` : repli sur le défaut.
  La fuite reste incomplète : elle ne déplace pas encore le bataillon, malgré le choix enregistré.
- Local : typecheck/ESLint client et shared, 112 tests ciblés, build client et Prettier réussis ;
  CI de ce push à confirmer. Le repli, la poursuite, les QG, puis les scénarios restent prioritaires.

### Bataille — fuite volontaire

- CI `47424733471` verte sur `dc02555`. Fuir n'attaque pas et déplace désormais le bataillon en
  fin de tour vers une zone voisine franchissable libre d'ennemi, en privilégiant son territoire ;
  un ordre encerclé est refusé. Poursuite selon les coefficients configurés, annulée dans la forêt,
  si la troupe est plus rapide ou si elle ne contient que des éclaireurs. Les destinations sont
  réservées pour respecter la capacité lors de replis simultanés.
- V2-FUI1/2/3/4 couvrent déplacement, pertes 4 sur 100 contre infanterie, forêt, vitesse,
  encerclement et 7 pertes contre cavalerie selon la puissance actuelle. Les pertes restent
  calculées simultanément. Les replis automatiques et de déroute, la charge spécifique de
  cavalerie et plusieurs situations spéciales ne sont pas encore implémentés ; ne pas considérer
  l'ensemble de la bataille conforme. Les garnisons de QG restent à ajouter.
- Local : typecheck/ESLint client et shared, 116 tests ciblés, build client et Prettier réussis ;
  CI `47425285820` verte. Scénarios de fin et parcours solo toujours en attente.

### Garnisons de QG et reconstitution

- Chaque nouvelle partie crée une garnison de 200 hommes par QG ; elle combat en défense avec
  le multiplicateur de QG. Les garnisons de lieux détenus se reconstituent de 10 % de leur
  maximum par tour, si le lieu est ravitaillé et hors bataille. Une infanterie seule ne peut pas
  capturer un QG ; la présence d'un autre type permet sa prise après disparition de la garnison.
- V2-QG1/2/3/4 couvrent l'initialisation, la reconstitution hors combat, le refus d'infanterie
  seule, la défense effective et l'absence de régénération au combat, ainsi qu'un ordre de
  déplacement de cavalerie vers un QG préalablement vidé. Ce dernier n'est pas une simulation
  complète de conquête des QG ; les sauvegardes antérieures ne sont pas migrées.
- Bataille encore incomplète, notamment déroute, retraite automatique, largeur de front partagée,
  coalitions et pertes multi-bataillons. Les étapes de fin de partie, parcours solo et mesure de
  durée des bots ne sont donc pas validées. CI de ce push à confirmer.

### Front et replis simples

- CI `47426011273` verte sur `f7e1816`. Une retraite automatique commence après le seuil de pertes
  de l'ordre et suit un plus court chemin sans ennemis vers une zone personnelle ou alliée. La
  déroute à 25 % bloque les ordres et essaie de quitter le combat ; encerclée, elle reste et combat
  avec attaque réduite. Les bataillons d'un camp et ses alliés directs partagent le front et les
  pertes au prorata de leurs effectifs (cas simple).
- V2-FRONT1/2, V2-REPLI1/2/3 couvrent le partage numérique, le repli, la déroute bloquée puis libérée
  et un chemin sur plusieurs tours. Les cas fins et leurs défauts sont reportés à Q95, notamment
  poursuite d'un repli automatique, arbitrages de coalitions non transitives et situations spéciales.
  CI `47483140658` verte sur `db18611`.

### Parcours solo et durée des bots

- V2-FIN1 : depuis `createGame`, conquêtes et recrutements effectifs, puis siège de la garnison
  de QG initiale de 200 hommes sur plusieurs tours ; victoire « tous les QG » au tour 55 après
  correction des identifiants (premier essai : 71, invalide car il réutilisait des IDs). V2-FIN2
  part aussi de `createGame`, fait combattre les bataillons adverses, conquiert leurs zones et
  leur QG protégé : au tour 149, dernière élimination et tous les QG sont simultanés. L'ordre
  existant affiche « tous les QG » (Q96) ; un test sur état préparé vérifie « dernier en jeu » seul,
  mais une partie complète dans ce cas exclusif n'est pas démontrée.
- Un écran de fin indique désormais le gagnant, la condition et le tour ; le classement détaillé
  reste incorrect : rangs selon l'ordre des joueurs et nombre de QG fixé à zéro. Playwright avec un bot belliqueux normal, actions du joueur automatisées
  par l'interface et tours accélérés avec « Finir le tour » : Vaour tour 228 (bot, 878 ordres),
  Saint-Antonin tour 128 (joueur, 216 ordres), Grésigne tour 76 (bot, 249 ordres). Ces parcours
  ont été répétés après le correctif d'identifiants et la restauration du départage. Ce sont des
  parcours jusqu'à l'issue, pas trois victoires humaines ni une vérification exhaustive. Un essai
  passif Grésigne n'avait pas d'issue après 1 500 tours. Reproduction sur Vite en cours :
  `MAP=gresigne pnpm --filter @rip/client e2e:v2-solo` (Chromium Playwright nécessaire).
- Mesure reproductible : `pnpm --filter @rip/server measure:bots`, deux bots belliqueux normaux,
  positions 0 et 1, graines 1/42/99, aléatoire par défaut, observation limitée à 1 000 tours.
  Vaour : 402/402/402 tours (points) ; Saint-Antonin : 244/226/225 tours (points) ; Grésigne :
  aucune issue à 1 000 tours pour les trois graines. Zéro ordre rejeté. À 30 s/tour sans pause,
  cela représente respectivement 201/201/201 minutes, 122/113/112,5 minutes et plus de 500
  minutes. Aucun résultat sous 30 tours ; aucun calibrage modifié. Échantillon de trois parties par
  carte, et non estimation statistique. Les mêmes chiffres figurent dans la PR.

### Identifiants et départage des victoires

- V2-ID1/ID2 : les recrutements et constructions successifs reçoivent des IDs distincts après
  sérialisation. Les compteurs anciens périmés sont remontés au-delà des IDs déjà présents ; les
  doublons déjà enregistrés dans une ancienne partie ne sont pas réparés automatiquement.
- Q96 documente l'ordre de départage existant, non précisé par le GDD : tous les QG avant dernier
  en jeu. Le test V2-FIN2 ne prouve pas un cas « dernier en jeu » exclusif en partie complète.
  CI `47484966284` verte sur `32a90f5` (avant restauration de cet ordre).
