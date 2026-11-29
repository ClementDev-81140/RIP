# RIP

Jeu de stratégie multijoueur sur navigateur, de 2 à 8 joueurs, sur une carte réelle du village de Vaour (Tarn), d'environ 3,5 km de côté. Il combine l'expansion territoriale par clic et la manœuvre de bataillons sur les routes, en temps réel ou en tour par tour asynchrone. Le design complet est dans [`docs/GDD.md`](docs/GDD.md).

## Installation

Prérequis : Node.js 24 (voir `.nvmrc`) et pnpm, de préférence via Corepack (`corepack enable`), dont la version est fixée par le champ `packageManager` de `package.json`.

```
pnpm install
```

## Commandes

| Commande                                | Rôle                                                                              |
| --------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm lint`                             | ESLint et vérification Prettier                                                   |
| `pnpm format`                           | Formatage Prettier                                                                |
| `pnpm typecheck`                        | Vérification des types de tous les paquets                                        |
| `pnpm test`                             | Tests Vitest                                                                      |
| `pnpm build`                            | Build de tous les paquets                                                         |
| `pnpm --filter @rip/client dev`         | Client en développement : la carte de Vaour en PixiJS et le HUD                   |
| `pnpm --filter @rip/client capture`     | Captures `docs/refs/rendu/client-*.png` (Playwright, Chromium)                    |
| `pnpm --filter @rip/server dev`         | Serveur de jeu sur les sources (port 3000) : salons, placement, parties           |
| `pnpm --filter @rip/server start`       | Serveur compilé (après `pnpm build`)                                              |
| `pnpm --filter mapgen fetch-data`       | Télécharge les données brutes de la carte (réseau)                                |
| `pnpm --filter mapgen generate`         | Régénère `packages/mapgen/maps/vaour.json` et `vaour-buildings.json`, sans réseau |
| `pnpm --filter @rip/client preview:png` | Redessine `docs/refs/map-preview.png`                                             |

## Paquets

- `packages/shared` : types, configuration du jeu (`gameConfig.ts`), format de carte `GameMap` et sa validation, générateur aléatoire déterministe, et la simulation de base (`src/sim/` : territoire, production de troupes et d'Argent, expansion par clic, territoire coupé, outil de rejeu).
- `packages/server` : serveur Fastify et Socket.io. Salons privés en mémoire, rejoints par un lien aléatoire ; placement secret des QG ; un tour toutes les 30 s ; classement après 36 tours. Variables : `PORT` et `HOST` (3000, 0.0.0.0), `RIP_ALLOWED_ORIGINS` (origines autorisées séparées par des virgules, `https://*.exemple.fr` pour les sous-domaines ; défaut : `http://localhost:5173,http://127.0.0.1:5173`), `RIP_TIME_SCALE` (accélère tours et placement, développement) et `RIP_PLACEMENT_TIME_SCALE` (placement seul). Le client de jeu arrive dans la PR suivante du jalon M4.
- `packages/client` : client Vite, React, TailwindCSS et PixiJS. La page principale affiche la carte de Vaour (PixiJS, couches dans l'ordre du GDD) avec des territoires et des bataillons de démonstration, et le HUD de base (React). Molette ou pincement pour zoomer, glisser pour se déplacer ; `?vue=complete` ouvre la carte entière. Les valeurs de style sont dans `src/theme.ts`. La page `/map.html` reste l'aperçu de débogage de la grille.
- `packages/mapgen` : générateur de cartes, voir son [README](packages/mapgen/README.md).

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
