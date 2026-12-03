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
  équilibrées. Tests `packages/mapgen/src/zoneMap.test.ts` : **15 tests passent** sur la vraie carte de
  Vaour (découpage 35 × 35, types dérivés, garanties : part bloquée ≤ 25 %, connexité, positions).
- [x] **Simulation V2** : `stateV2.ts` (état à zones, ordres, rapports), `battalionsV2.ts` (mécaniques
  de bataillons/terrain), `createGameV2.ts` (création, placement, garnisons), `pathfindingV2.ts`
  (Dijkstra zone par zone), `simV2.ts` (`applyOrderV2` + `advanceTurnV2` : chantiers, recrues, Argent,
  déplacement pas par pas, artillerie, batailles par zone disputée Attaquer/Tenir/Fuir, conquête au
  tour suivant, ravitaillement/territoire coupé, victoire). Tests `packages/shared/src/sim/simV2.test.ts`
  : **11 tests passent** (création, déplacement, conquête, bataille, victoire). `tsc --noEmit` et
  `eslint` passent sur `packages/shared` et `packages/mapgen`.
- [x] **Réseau et serveur V2** : `protocolV2.ts` (salon et options conservés de v1, `GameViewV2`
  adapté au damier, ordres V2, `CLIENT_EVENT_V2`/`SERVER_EVENT_V2`), `viewV2.ts` (`viewForV2` :
  brouillard de zones, pas de micro-ticks), `validateV2.ts` (`parseClientMessageV2`), `roomsV2.ts`
  (`RoomManagerV2` : salon, placement par positions prédéfinies, ordres `applyOrderV2`, résolution
  `advanceTurnV2`, bots, persistance), `storeV2.ts` (`GameStoreV2` + `MemoryGameStoreV2`),
  `mapV2.ts` (`loadMapsV2`), `socketsV2.ts` (`attachSocketsV2`), `appV2.ts` (`buildAppV2`),
  `bots/brainV2.ts` (`decideV2` : cerveau réécrit pour le damier). Tests `roomsV2.test.ts` :
  **5 tests passent** (salon, placement, départ, ordre, résolution du tour). `tsc` et `eslint`
  passent sur `shared` et `server`. Les tests v1 (101) restent intacts.
- [x] **Bots V2** : `bots/brainV2.ts` (`decideV2` : cerveau réécrit pour le damier — opportunist /
  warmonger / strategist + rôle `guardian` pour les déconnectés). Tests `brainV2.test.ts` :
  **4 tests passent** (conquête de zones, choix de bataille, recrutement, gardien).
- [x] **Client V2** : `sceneV2/zoneLayers.ts` (rendu pur et testable du damier : couleurs de zones,
  voisins, frontières, brouillard) + `sceneV2/ZoneSceneV2.ts` (PixiJS : zones, frontières, bataillons,
  brouillard de guerre, brouillard partiel), `net/transportV2.ts` (Socket.io V2),
  `net/useRoomClientV2.ts` (hook React : session, salon, placement, ordres, chat). Tests
  `zoneLayers.test.ts` : **6 tests passent**. `tsc` et `eslint` passent sur le client V2.
- [x] **Tests numérotés V2** : `sim/v2-integration.test.ts` — **7 tests** numérotés par section du
  GDD v2 (Économie, Bâtiments, Bataillons/fusion, Tour, Victoire avec partie complète jusqu'à
  l'issue). **Correction d'un bug** : `freeze` (simV2) ne synchronisait plus `players[].money` avec
  `money[]` après recrutement/construction — corrigé. 206 tests de sim passent (v1 + v2 intacts).
- [ ] Documentation finale et PR.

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

- **Cohabitation v1/v2** : les modules `*V2` (`stateV2`, `simV2`, `battalionsV2`, `createGameV2`,
  `pathfindingV2`, `zoneMap`) cohabitent avec la v1 pendant la transition. Cette cohabitation est
  acceptable **en court terme**, mais la **PR finale** doit :
  1. **Supprimer la v1 listée dans « À supprimer » du GDD v2** : expansion par clic, réserve de
     troupes, micro-ticks, seuil dégressif, 36 tours.
  2. **Renommer les modules V2 sans suffixe** (`stateV2.ts` → `state.ts`, `simV2.ts` → `sim.ts`,
     etc.) et remplacer les exports/imports correspondants.
  3. **Mettre à jour les tests v1** existants : soit les supprimer (si la fonctionnalité est
     supprimée), soit les convertir aux nouveaux modules.
  La checklist ci-dessus reste valable jusqu'à la PR finale ; la refonte de suppression/renommage
  est la dernière étape avant l'ouverture du PR.
- **Remote / pousse** : le remote `origin` est `https://github.com/ClementDev-81140/RIP.git`. Un
  token GitHub fourni par la session permet désormais de pousser : la branche `v2-damier` est
  poussée sur `origin` via `git -c http.extraHeader="Authorization: Bearer <token>" push` (ou URL
  `https://x-access-token:<token>@github.com/...`). La branche est poussée à chaque étape terminée.
  Aucun bundle ni contournement n'est utilisé.
