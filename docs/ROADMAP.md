# Feuille de route de RIP

Cette feuille de route est la liste de référence des jalons. L'agent la lit au début de chaque session et la met à jour dans chaque PR (colonne « État »). Le GDD (`docs/GDD.md`) reste la source de vérité des règles.

## Comment l'utiliser

1. Lis `CLAUDE.md`, `docs/AUTONOMIE.md` et ce fichier.
2. Prends le **premier jalon « À faire »** dont toutes les dépendances sont « Fait ».
3. Lis son prompt dans `docs/prompts/Mx.md` et suis-le.
4. Si le prompt n'existe pas encore, applique la règle « jalon sans prompt » de `docs/AUTONOMIE.md`.
5. Un jalon = une branche `mX-nom` = une PR. À la fin, mets à jour l'état dans ce fichier, dans la même PR.

États possibles : **À faire**, **En cours**, **En revue**, **Fait**, **Bloqué** (avec la raison dans la PR).

Modes de revue : **Humain** (le propriétaire relit et fusionne lui-même) ou **Auto** (l'agent peut fusionner seul quand la CI est verte, voir `docs/AUTONOMIE.md`).

## Jalons

| Jalon | Contenu | Dépend de | Critère de réussite | Revue | État |
| --- | --- | --- | --- | --- | --- |
| **M0 Socle** | Monorepo TypeScript, configuration de jeu centralisée, types partagés, CI, `CLAUDE.md` | | `lint`, `typecheck`, `test` et `build` passent en CI | Humain | Fait |
| **M1 Carte** | Format `GameMap` dans `shared`, génération de `vaour.json` (OpenStreetMap + relief), aperçu de la carte | M0 | Fichier de carte valide et reproductible, aperçu reconnaissable (voir `docs/prompts/M1.md`) | Humain | Fait |
| **M2 Simulation de base** | Grille, territoire, production de troupes et d'Argent, expansion par clic avec coûts de terrain, tick déterministe | M1 | Une partie à 1 joueur est reproductible à l'identique avec la même graine | Auto | Fait |
| **M3 Client** | React + PixiJS : fond sombre, relief, forêts en points, routes, territoires, HUD de base, style des captures | M1 | La carte de Vaour s'affiche et ressemble à la cible `docs/refs/rendu/` (style des captures War March One) | Humain | Fait |
| **M4 Serveur et salons** | Fastify + Socket.io, salons privés par lien, placement secret des QG, boucle temps réel | M2, M3 | 2 navigateurs jouent la même partie, l'expansion se voit des deux côtés | Auto | Fait |
| **M5 Bataillons et vision** | Recrutement, composition par curseurs, ordres, vitesses, vision (hauteurs, alliés), brouillard, blocs de points | M4 | Un bataillon traverse la carte en route en environ 7 tours, la vision suit le relief | Auto | Fait |
| **M6 Combat** | Formule, postures, terrain, largeur de front, artillerie, sièges, expérience, hasard réglable | M5 | Les cas de test du GDD (village contre bataillon, pont tenu, forêt retranchée) donnent les bons ordres de grandeur | Humain | Fait |
| **M7 Bâtiments et génie** | Bâtiments lourds, structures légères, ponts, destruction, ravitaillement, territoire coupé | M6 | Un pont se construit, se défend, se détruit ; une poche coupée s'effondre en 5 tours | Auto | Fait |
| **M8 Diplomatie et victoire** | Trois états de pacte, trahison, échanges, roue de messages, seuil dégressif, classement, élimination | M7 | Une partie à 4 joueurs peut finir par une victoire, un classement ou une élimination | Humain | Fait |
| **M9 Tour par tour et bots** | Mode asynchrone (tours d'une heure, 8h à 22h, rejeu du tour), base de données, bots gardien et de jeu | M8 | Une partie asynchrone complète sans humain connecté en continu | Auto | Fait |
| **M10 Finitions** | Inclinaison de caméra, motifs daltoniens, sons, tests de charge, réglage d'équilibre, comptes joueurs | M9 | Une partie de 8 joueurs tourne de bout en bout et reste lisible | Humain | En cours : accessibilité et rendu (a), puis comptes (b), équilibre et charge (c), déploiement (d) |
| **M10-bis Cartes et options de partie** | Cartes de Saint-Antonin-Noble-Val et de la forêt de la Grésigne (2 km × 2 km), mapgen généralisé ; choix de la carte, du nombre de joueurs, de la durée du tour et de la couleur à la création | M10 (a) | Les trois cartes se génèrent à l'identique et se jouent de bout en bout ; les options choisies s'appliquent à la partie | Humain | Livré en deux PR à relire : cartes (PR `m10-cartes`), puis options de partie (PR `m10-options-partie`) |

## Pourquoi ces modes de revue

- **Humain** : M1 (la carte doit ressembler à Vaour), M3 (le style visuel), M6 (l'équilibre se juge en jouant), M8 (la fin de partie doit être satisfaisante), M10 (le résultat final).
- **Auto** : les jalons techniques dont les critères sont vérifiables par des tests.

Si un jalon « Auto » modifie l'équilibre du jeu de façon visible, l'agent le signale dans la PR et ne fusionne pas.

## Pile technique

TypeScript partout, avec `packages/shared` pour les types, la configuration et la simulation, utilisé par le client et le serveur. Client : React, Vite, TailwindCSS, PixiJS. Serveur : Node.js, Fastify, Socket.io. Données : PostgreSQL avec Prisma, à partir de M9 seulement. Tests : Vitest.
