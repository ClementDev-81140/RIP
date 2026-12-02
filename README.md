# RIP

Jeu de stratégie multijoueur sur navigateur, de 2 à 8 joueurs, sur une carte réelle du village de Vaour (Tarn), d'environ 3,5 km de côté. Il combine l'expansion territoriale par clic et la manœuvre de bataillons sur les routes, en temps réel ou en tour par tour asynchrone. Le design complet est dans [`docs/GDD.md`](docs/GDD.md).

## Installation

Prérequis : Node.js 24 (voir `.nvmrc`) et pnpm, de préférence via Corepack (`corepack enable`), dont la version est fixée par le champ `packageManager` de `package.json`.

```
pnpm install
```

## Commandes

| Commande                                  | Rôle                                                                               |
| ----------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm lint`                               | ESLint et vérification Prettier                                                    |
| `pnpm format`                             | Formatage Prettier                                                                 |
| `pnpm typecheck`                          | Vérification des types de tous les paquets                                         |
| `pnpm test`                               | Tests Vitest                                                                       |
| `pnpm build`                              | Build de tous les paquets                                                          |
| `pnpm --filter @rip/server dev`           | Serveur de jeu sur les sources (port 3000) : salons, placement, parties            |
| `pnpm --filter @rip/client dev`           | Client en développement (port 5173), qui relaie `/socket.io` vers le serveur       |
| `pnpm --filter @rip/client e2e`           | Test de bout en bout : deux navigateurs jouent une partie accélérée (Chromium)     |
| `pnpm --filter @rip/client e2e:solo`      | Test de bout en bout du jalon M9 : solo contre des bots, mode asynchrone accéléré  |
| `pnpm --filter @rip/client e2e:huit`      | Test de bout en bout du jalon M10 : partie à 8 joueurs, réglages d'accessibilité   |
| `pnpm --filter @rip/client e2e:horsligne` | Test de bout en bout du solo hors ligne, sans serveur de jeu                       |
| `pnpm --filter @rip/server fuzz`          | Parties au hasard (messages faux ou absurdes, absences, redémarrage) et invariants |
| `pnpm --filter @rip/client capture`       | Captures `docs/refs/rendu/client-*.png` de la démonstration (Playwright)           |
| `pnpm --filter @rip/server start`         | Serveur compilé (après `pnpm build`)                                               |
| `pnpm --filter @rip/server db:migrate`    | Crée ou met à jour les tables PostgreSQL (`DATABASE_URL`)                          |
| `pnpm --filter @rip/server db:generate`   | Régénère le client Prisma (fait aussi par `pnpm install`)                          |
| `pnpm --filter @rip/server test:pg`       | Test d'intégration sur une vraie base PostgreSQL (`DATABASE_URL`, hors CI)         |
| `pnpm --filter mapgen fetch-data`         | Télécharge les données brutes de la carte (réseau)                                 |
| `pnpm --filter mapgen generate`           | Régénère `packages/mapgen/maps/vaour.json` et `vaour-buildings.json`, sans réseau  |
| `pnpm --filter @rip/client preview:png`   | Redessine `docs/refs/map-preview.png`                                              |

## Paquets

- `packages/shared` : types, configuration du jeu (`gameConfig.ts`), format de carte `GameMap` et sa validation, générateur aléatoire déterministe, et la simulation de base (`src/sim/` : territoire, production de troupes et d'Argent, expansion par clic, territoire coupé, bataillons avec itinéraire, déplacement en 60 micro-ticks, vision et brouillard, capture et entretien, combat avec postures, terrain, largeur de front, artillerie, sièges, repli et déroute, hasard désactivable, bâtiments lourds et structures du génie avec chantiers, ponts, démolition et terre brûlée, recrutement au camp de troupes, renforts, dépôts, diplomatie à trois états avec préavis, trahison et échanges entre alliés, seuil de victoire dégressif, classement, dernier souffle et élimination, journal public, outil de rejeu).
- `packages/server` : serveur Fastify et Socket.io. Salons privés rejoints par un lien aléatoire ; placement secret des QG ; en temps réel, un tour toutes les 30 s ; classement après 36 tours. Depuis le jalon M9 : mode asynchrone (un tour à chaque heure pile de 9 h à 22 h, heure de Paris, nuit gelée, placement d'une heure, 3 pings par tour), parties gardées dans PostgreSQL avec Prisma (`DATABASE_URL`, sinon en mémoire) et reprises après un redémarrage du serveur, tours manqués rattrapés. Ordres de construction (`build`, `buildLight`, `demolish`, `cancel`) acceptés depuis le jalon M7. Depuis le jalon M8 : ordres de diplomatie (`proposePact`, `answerPact`, `breakPact`, `trade`) résolus au début du tour, phrases, emojis et pings relayés tout de suite (pings aux alliés seulement, un toutes les 5 s), fin de partie au seuil, à tous les QG, au dernier joueur en jeu ou au classement, spectateurs. Depuis le jalon M9 aussi : parties solo contre 1 à 7 bots (pacifiste, opportuniste, belliqueux ou stratège ; facile, normal ou difficile), signalés comme tels, et bot gardien qui défend un joueur absent (60 s en temps réel, 3 tours en asynchrone) ; son partenaire peut quitter le pacte sans malus.
- `packages/client` : client Vite, React, TailwindCSS et PixiJS. Accueil (créer un salon ou ouvrir un lien), salle d'attente, placement du QG, partie (clic hors de son territoire : poussée d'expansion avec la part choisie ; barre des unités : panneau de recrutement avec boutons +/− à maintenir et curseurs ; liste des bataillons à gauche ; clic sur un bataillon pour le choisir, puis clic sur la carte pour l'envoyer, Maj + clic pour un point de passage, Échap pour désélectionner ; fiche du bataillon : posture, posture à l'arrivée, condition et lieu de repli, estimation du rapport de force, détacher, fusionner ; avertissement avant une charge contre une position retranchée ; journal des combats du tour, repères de mêlée et de siège, pertes qui tombent pendant la lecture du tour, bataillons en déroute ou retranchés ; brouillard sur ce que ses troupes ne voient pas ; bouton BÂTIR : menu des bâtiments lourds avec coût, durée et effet, puis clic sur une cellule en surbrillance ; clic sur un de ses bâtiments ou une de ses structures : fiche pour améliorer, relever une ruine, raser ou annuler ; génie dans la fiche du bataillon : poste fortifié, barrage, mur, pont sur la rive marquée, démolir une cible ; choix du camp de troupes au recrutement ; bâtiments en blocs extrudés avec liseré de couleur, structures en traits fins, jauges de chantier et de solidité, ponts détruits redessinés en rivière ; limites données par les bâtiments sous la jauge de troupes ; chantiers et destructions dans le journal du tour ; bouton DIPLOMATIE : matrice publique des pactes, proposer un PNA ou une alliance, accepter ou refuser, rompre loyalement (préavis ou retour au PNA), trahir après confirmation, échanger Argent et troupes avec un allié ; bouton MESSAGES : roue de phrases prédéfinies et de réactions, à tous ou à un joueur, pings sur la carte pour ses alliés (ou Alt + clic) ; journal public, bandeau d'alertes, barre de progression vers le seuil de victoire, badge du traître ; bataillons alliés et vision partagée ; spectateur une fois éliminé), écran de fin avec l'issue et le classement détaillé. Un rechargement de la page reprend la partie. Molette ou pincement pour zoomer, glisser pour se déplacer. `?demo` affiche la démonstration du rendu du jalon M3 (`&vue=complete` pour la carte entière). Les valeurs de style sont dans `src/theme.ts`. La page `/map.html` reste l'aperçu de débogage de la grille.
- `packages/mapgen` : générateur de cartes, voir son [README](packages/mapgen/README.md).

## Jouer en local

Dans deux terminaux :

```
pnpm --filter @rip/server dev
pnpm --filter @rip/client dev
```

Ouvre http://localhost:5173, crée un salon (temps réel ou asynchrone) et envoie le lien aux autres joueurs (ou ouvre-le dans un autre onglet).

### Partie solo contre des bots

Toujours avec les deux mêmes commandes, sans rien d'autre à installer. Sur l'accueil : ton nom, « Jouer contre des bots », puis le mode et 1 à 7 bots (personnalité, difficulté), et « Lancer la partie ». Le placement commence tout de suite : pose ton QG, valide, la partie démarre. En temps réel, une partie dure 18 minutes ; pour la voir plus vite :

```
RIP_TIME_SCALE=10 pnpm --filter @rip/server dev     # tours de 3 s
```

En asynchrone, un tour tombe à chaque heure pile de 9 h à 22 h (heure de Paris). Ferme l'onglet quand tu veux : tes ordres partent quand même, et « Mes parties », sur l'accueil, te ramène dans la partie (le jeton est gardé dans ce navigateur). Pour une partie asynchrone en quelques minutes : `RIP_CLOCK_SCALE=180 pnpm --filter @rip/server dev` (une heure de jeu en 20 s). Avec une base de données (ci-dessous), la partie survit aussi à un redémarrage du serveur. Le navigateur ne parle qu'au serveur Vite, qui relaie `/socket.io` vers le serveur de jeu (`RIP_SERVER_URL`, par défaut `http://localhost:3000`).

### Solo hors ligne

Sans serveur de jeu ni connexion : `pnpm --filter @rip/client dev` suffit (ou le client construit, servi tel quel). Sur l'accueil : ton nom, « Hors ligne », 1 à 7 bots, « Lancer la partie ». Le moteur du serveur (`RoomManager` et les bots) tourne alors dans la page, chargé à la demande. Temps réel seulement (tours de 30 s), avec « Pause » et « Finir le tour » en haut de l'écran ; la partie s'arrête quand l'onglet est caché. Elle est sauvegardée dans ce navigateur (`localStorage`, une seule partie) : un rechargement la reprend au même tour, « Garder et revenir à l'accueil » (menu) la met de côté, « Reprendre la partie hors ligne » la rouvre. Rien n'est rattrapé pendant que la page est fermée. « Abandonner la partie » ou la fin de partie effacent la sauvegarde.

Variables du serveur :

| Variable                   | Rôle                                                                                                                                                     |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`, `HOST`             | Adresse d'écoute (3000, 0.0.0.0)                                                                                                                         |
| `RIP_ALLOWED_ORIGINS`      | Origines autorisées, séparées par des virgules ; `https://*.exemple.fr` couvre les sous-domaines. Défaut : `http://localhost:5173,http://127.0.0.1:5173` |
| `RIP_TIME_SCALE`           | Accélère les tours et le placement (développement) : 10 donne des tours de 3 s                                                                           |
| `RIP_PLACEMENT_TIME_SCALE` | Accélère seulement le placement (défaut : `RIP_TIME_SCALE`)                                                                                              |
| `DATABASE_URL`             | Base PostgreSQL (`postgresql://…`). Sans elle, les parties restent en mémoire et sont perdues à l'arrêt. `pnpm dev` lit aussi `packages/server/.env`     |
| `RIP_CLOCK_SCALE`          | Fait passer toute l'horloge plus vite, calendrier asynchrone compris : 3600 donne une heure de jeu par seconde                                           |
| `RIP_CLOCK_ORIGIN`         | Instant d'où part l'accélération (ISO 8601), affiché au démarrage ; le reprendre au redémarrage garde le temps de jeu                                    |

### Avec une base de données

Les parties survivent alors à un redémarrage du serveur. Avec Docker :

```
docker compose up -d
cp packages/server/.env.example packages/server/.env
pnpm --filter @rip/server db:migrate
pnpm --filter @rip/server dev
```

Sans Docker, avec un PostgreSQL local (version 15 ou plus) :

```
sudo -u postgres psql -c "CREATE ROLE rip LOGIN PASSWORD 'rip-dev-local';"
sudo -u postgres psql -c "CREATE DATABASE rip OWNER rip;"
cp packages/server/.env.example packages/server/.env
pnpm --filter @rip/server db:migrate
pnpm --filter @rip/server dev
```

Pour voir une partie asynchrone se jouer en quelques secondes : `RIP_CLOCK_SCALE=3600 pnpm --filter @rip/server dev` (une heure de jeu par seconde ; la nuit dure alors une dizaine de secondes). Pour arrêter puis reprendre une partie accélérée, relancer avec le `RIP_CLOCK_ORIGIN` affiché au premier démarrage.

### Test de bout en bout

Le test de bout en bout (`pnpm --filter @rip/client e2e`, environ 3 à 5 minutes) demande Chromium : `npx playwright install chromium` dans `packages/client`, avec ses bibliothèques système. Il ne tourne pas en CI. `--captures` écrit les captures `docs/refs/salons/m4-*.png` `docs/refs/bataillons/m5-*.png` et `docs/refs/combat/m6-*.png`. Sur une machine lente, `E2E_TIME_SCALE=5` allonge les tours (6 s au lieu de 3 s).

`pnpm --filter @rip/client e2e:solo` (environ 4 minutes) joue une partie solo contre 4 bots jusqu'au classement, puis une partie solo asynchrone avec une horloge accélérée : minuteur à l'heure de Paris, ordre durable, onglet fermé pendant la résolution, reprise par « Mes parties », rejeu du tour. `--captures` écrit `docs/refs/m9/*.png`.

`pnpm --filter @rip/client e2e:horsligne` (environ 2 minutes) lance le client seul, sans serveur de jeu, et joue un solo hors ligne : pause, « Finir le tour », rechargement de la page, retour à l'accueil et reprise, partie jusqu'au classement, sauvegarde effacée en quittant, aucune requête `/socket.io` pendant la partie. `E2E_BUILD=1` le joue sur le client construit (`pnpm build`) ; `--captures` écrit `docs/refs/m10/horsligne-*.png`.

`pnpm --filter @rip/server fuzz [parties] [graine]` joue des parties complètes où des joueurs envoient au hasard des messages plausibles, faux ou absurdes (passés par `parseClientMessage`), avec des bots, des absences, des reprises et un redémarrage du serveur au milieu ; il vérifie les invariants de l'état et des vues après chaque tour, et que la partie redémarrée finit comme celle sans redémarrage. `FUZZ_DEBUG=1` détaille un écart.

`pnpm --filter @rip/client e2e:huit` (environ 3 minutes) joue une partie à 8 joueurs (un humain et 7 bots) jusqu'au classement, en passant par les réglages : taille du texte, motifs daltoniens (8 motifs distincts), animations réduites, caméra inclinée. `--captures` écrit `docs/refs/m10/*.png` : carte et vue de jeu avec et sans motifs, vue de dessus et vue inclinée, et leurs versions simulées en protanopie, deutéranopie et tritanopie.

## Réglages et accessibilité

Le bouton « Réglages » (accueil et menu de la partie) ouvre : motifs daltoniens (un motif de remplissage et un contour par joueur), taille du texte (3 crans, interface seule), animations réduites (suit d'abord le réglage du système), caméra inclinée (vue de dessus par défaut), volume des sons (30 % par défaut) et coupure. Les réglages restent dans le navigateur. Les sons sont synthétisés dans le navigateur, sans fichier : voir [`docs/refs/sons/SOURCES.md`](docs/refs/sons/SOURCES.md).

## Données cartographiques

La carte de Vaour (140 × 140 cellules de 25 m) est produite par `packages/mapgen` :

- les données brutes sont commitées dans `packages/mapgen/data/raw/`, avec leur date de récupération dans `metadata.json` ;
- la carte générée est `packages/mapgen/maps/vaour.json`, régénérée à l'identique sans réseau ;
- l'aperçu est `docs/refs/map-preview.png`.

![Aperçu de la carte de Vaour](docs/refs/map-preview.png)

Sources et licences :

- routes, forêts, cours d'eau, ponts, lieux et bâtiments : © les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright), sous licence [ODbL](https://opendatacommons.org/licenses/odbl/). `vaour.json` est une base de données dérivée, elle aussi sous ODbL ;
- relief : IGN RGE ALTI®, via le service d'altimétrie de la Géoplateforme, sous [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).

Toute carte distribuée doit porter ces mentions.
