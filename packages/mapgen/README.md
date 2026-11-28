# @rip/mapgen : générateur de cartes

Produit `maps/vaour.json`, la carte de Vaour au format `GameMap` de `@rip/shared` : grille de 140 × 140 cellules de 25 m (3,5 km de côté), centrée sur le nœud `place=village` « Vaour » d'OpenStreetMap.

## Commandes

```
pnpm --filter mapgen fetch-data   # télécharge les données brutes dans data/raw/ (réseau)
pnpm --filter mapgen generate     # produit maps/vaour.json depuis data/raw/ (sans réseau)
pnpm --filter client preview:png  # redessine docs/refs/map-preview.png depuis maps/vaour.json
```

Le script de téléchargement s'appelle `fetch-data` et non `fetch` : `pnpm fetch` est une commande intégrée de pnpm, qui masquerait le script.

Les scripts tournent directement sur les sources TypeScript (Node 24 retire les types à la volée, et la condition d'export `source` fait pointer `@rip/shared` vers ses sources).

## Données

| Fichier                           | Contenu                                                                                   |
| --------------------------------- | ----------------------------------------------------------------------------------------- |
| `data/raw/overpass-place.json`    | Réponse Overpass qui localise le nœud `place` de Vaour dans le Tarn                       |
| `data/raw/overpass-features.json` | Routes, forêts, cours d'eau, ponts et lieux de l'emprise (avec une marge de 250 m)        |
| `data/raw/ign-elevation.json`     | Altitudes IGN RGE ALTI® au centre de chaque cellule, ligne par ligne depuis le nord-ouest |
| `data/raw/metadata.json`          | Date de récupération, requêtes, services et paramètres de la grille                       |
| `maps/vaour.json`                 | Carte générée (commitée, régénérée à l'identique par `generate`)                          |

Les réponses brutes sont enregistrées telles que reçues, sans espaces inutiles. La génération est déterministe : même données brutes, même fichier au caractère près, sans horodatage de génération. Un test vérifie que `maps/vaour.json` correspond aux données brutes commitées.

### Sources et licences

- **OpenStreetMap** : © les contributeurs d'OpenStreetMap, données sous licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). `vaour.json` est une base de données dérivée, elle aussi sous ODbL, et toute carte distribuée doit porter l'attribution.
- **Relief** : IGN RGE ALTI® via le service d'altimétrie de la Géoplateforme (`ign_rge_alti_wld`), sous [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).

Les attributions sont aussi inscrites dans `meta.sources` du fichier de carte.

## Format du fichier

Le fichier est directement un objet `GameMap` (voir `packages/shared/src/map/gameMap.ts`) :

- `terrain`, `roads`, `water` : une chaîne par ligne de la grille (ligne 0 au nord), un caractère par cellule, codes `TERRAIN_CODES`, `ROAD_CODES` et `WATER_CODES` (`.` pour une cellule vide) ;
- `altitude` : entiers en mètres, ligne par ligne ;
- `places`, `bridges`, `meta` : listes et métadonnées.

## Règles de rastérisation

1. **Projection** : équirectangulaire locale centrée sur Vaour (rayon terrestre moyen), suffisante à l'échelle de 3,5 km. Aucune bibliothèque de projection.
2. **Tracés linéaires** (routes, cours d'eau) : toutes les cellules traversées par chaque segment, de proche en proche par un côté (4-connexité). Un tracé n'a donc pas de trou et ne se franchit pas en diagonale. Les routes font une cellule de large, quelle que soit leur classe (DÉFAUT Q35).
3. **Classement des routes** :
   - principale : `motorway`, `trunk`, `primary`, `secondary`, `tertiary` et leurs bretelles (`_link`) ;
   - secondaire : `unclassified`, `residential`, `service`, `living_street`, `pedestrian`, `road` ;
   - chemin : `track`, `path`, `footway`, `bridleway`, `cycleway`, `steps`.

   Les autres valeurs (`proposed`, `construction`…) sont ignorées. Sur une même cellule, la classe la plus importante l'emporte. Une cellule de route sans aucune voisine (tronçon plus court qu'une cellule) est supprimée.

4. **Cours d'eau** : `waterway=river` et `canal` sont des rivières, infranchissables sans pont (Q4). `stream`, `brook`, `ditch` et `drain` sont des ruisseaux, dessinés dans la couche `water` mais franchissables. Les tronçons souterrains (`tunnel=*`, buses) sont ignorés. Les plans d'eau (`natural=water`) ne sont pas repris.
5. **Ponts** : cellules où une route marquée `bridge=*` croise un cours d'eau. Sur une rivière, la cellule devient du terrain `bridge`. Sur un ruisseau, le pont figure dans `bridges` mais la cellule reste une route, puisque le ruisseau est franchissable (DÉFAUT Q36).
6. **Forêts** : polygones `landuse=forest` et `natural=wood` (chemins fermés et multipolygones). Une cellule est en forêt si son centre est à l'intérieur, selon la règle pair-impair, qui exclut les trous.
7. **Pentes** : pente au centre de chaque cellule par différences centrées sur la grille d'altitude (décentrées en bordure). Une cellule est une forte pente au-delà de `gameConfig.map.steepSlopeThreshold`, soit 20 % (DÉFAUT Q34). Une pente compte comme de la forêt pour les vitesses et les coûts d'expansion (Q6, tranchée).
8. **Priorité du terrain** : pont > rivière > route > forêt > pente > plaine.
9. **Altitude** : valeur IGN au centre de la cellule, arrondie au mètre.
10. **Lieux** : nœuds nommés dans l'emprise.
    - Le nœud de Vaour donne `vaour`.
    - `place=town` donne `town` (bourg), `village` donne `village` et `hamlet` donne `hamlet`.
    - `place=farm` et `place=isolated_dwelling` donnent `locality` (lieu-dit qui rapporte +1 Argent).
    - `place=locality` (lieu-dit sans habitation) et `neighbourhood` ne sont pas repris, pas plus que les lieux sans nom (DÉFAUT Q37).

## Défauts de gameplay liés à la carte

Arbitrages en attente (voir `docs/QUESTIONS.md`), appliqués tels quels par le générateur et à confirmer :

- **Q19, fermes et lieux-dits** : ce sont des lieux de type `locality`, sans garnison, qui rapportent +1 Argent à qui possède leur cellule.
- **Q22, ce qui bloque une poussée** : tout lieu ennemi dont la garnison n'est pas nulle (les `locality` n'ont pas de garnison).
- **Q24, rattachement du territoire** : village, bourg, Vaour et QG. Le hameau ne suffit pas.
- **Q27, territoire contrôlable** : toutes les cellules de la carte sauf les rivières.
