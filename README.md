# RIP

Jeu de stratégie multijoueur sur navigateur, de 2 à 8 joueurs, sur une carte réelle du village de Vaour (Tarn), d'environ 3,5 km de côté. Il combine l'expansion territoriale par clic et la manœuvre de bataillons sur les routes, en temps réel ou en tour par tour asynchrone. Le design complet est dans [`docs/GDD.md`](docs/GDD.md).

## Installation

Prérequis : Node.js 24 (voir `.nvmrc`) et pnpm, de préférence via Corepack (`corepack enable`), dont la version est fixée par le champ `packageManager` de `package.json`.

```
pnpm install
```

## Commandes

| Commande                          | Rôle                                                         |
| --------------------------------- | ------------------------------------------------------------ |
| `pnpm lint`                       | ESLint et vérification Prettier                              |
| `pnpm format`                     | Formatage Prettier                                           |
| `pnpm typecheck`                  | Vérification des types de tous les paquets                   |
| `pnpm test`                       | Tests Vitest                                                 |
| `pnpm build`                      | Build de tous les paquets                                    |
| `pnpm --filter @rip/client dev`   | Client en développement                                      |
| `pnpm --filter @rip/server start` | Serveur (après `pnpm build`), `GET /health` sur le port 3000 |
| `pnpm --filter @rip/mapgen start` | Générateur de cartes (après `pnpm build`)                    |

## Paquets

- `packages/shared` : types, configuration du jeu (`gameConfig.ts`), générateur aléatoire déterministe.
- `packages/server` : serveur Fastify.
- `packages/client` : client Vite, React et TailwindCSS.
- `packages/mapgen` : générateur de cartes.

## Données cartographiques

Les cartes seront générées à partir des données © les contributeurs d'[OpenStreetMap](https://www.openstreetmap.org/copyright), disponibles sous licence [ODbL](https://opendatacommons.org/licenses/odbl/). Toute carte distribuée devra en porter la mention.
