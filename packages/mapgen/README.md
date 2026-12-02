# @rip/mapgen : générateur de cartes

Produit les cartes du jeu au format `GameMap` de `@rip/shared`, une par configuration de `src/maps.ts` (jalon M10-bis), toutes en cellules de 25 m :

| Carte (`<carte>`) | Grille                     | Centre                                                                                                                                                                                      | Lieu clé (type `vaour`)                                                                                                                           |
| ----------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vaour`           | 140 × 140 (3,5 km)         | nœud `place=village` « Vaour », OSM [244883409](https://www.openstreetmap.org/node/244883409) (Tarn)                                                                                        | Vaour                                                                                                                                             |
| `saint-antonin`   | 80 × 80 (2 km, DÉFAUT Q88) | nœud `place=village` « Saint-Antonin-Noble-Val », OSM [395833581](https://www.openstreetmap.org/node/395833581) (Tarn-et-Garonne)                                                           | Saint-Antonin-Noble-Val                                                                                                                           |
| `gresigne`        | 80 × 80 (2 km, DÉFAUT Q88) | centroïde du chemin « Forêt domaniale de la Grésigne » (`boundary=forest`, `natural=wood`), OSM [355261764](https://www.openstreetmap.org/way/355261764) (Tarn) : 44,0273368 N, 1,7528357 E | Pont du Renard (`place=locality`, OSM [13539112276](https://www.openstreetmap.org/node/13539112276)), à 945 m à l'ouest du centroïde (DÉFAUT Q89) |

La taille de chaque grille vient de `gameConfig.maps`. Requêtes Overpass du centre (aussi dans `data/raw/<carte>/metadata.json`, champ `overpass.placeQuery`) :

```
vaour          [out:json][timeout:60];area["ISO3166-2"="FR-81"]->.tarn;node["place"]["name"="Vaour"](area.tarn);out;
saint-antonin  [out:json][timeout:60];area["ISO3166-2"="FR-82"]->.tarnetgaronne;node["place"]["name"="Saint-Antonin-Noble-Val"](area.tarnetgaronne);out;
gresigne       [out:json][timeout:90];area["ISO3166-2"="FR-81"]->.tarn;way["boundary"="forest"]["name"="Forêt domaniale de la Grésigne"](area.tarn);out geom;
```

Chaque requête doit renvoyer exactement un élément. Pour la Grésigne, le centroïde est celui de la surface du polygone (706 points, environ 35,9 km²), calculé dans une projection locale puis arrondi à 1e-7 degré (`polygonCentroid`) ; un test le recalcule à partir de `data/raw/gresigne/overpass-place.json`. Le chemin a été trouvé en cherchant `name~"Grésigne"` dans le Tarn : c'est le seul objet forestier de ce nom (les autres sont des routes, une base de loisirs, une intercommunalité, un itinéraire et la limite naturelle « Massif de la Grésigne »).

Le lieu clé tient le rôle de Vaour dans les règles (bonus, garnison, classement). Sur les cartes centrées sur un nœud `place`, c'est ce nœud ; sur la Grésigne, c'est le lieu nommé le plus proche du centroïde dans la grille (`nearestNamedPlace`) : Pont du Renard, seul lieu nommé du carré (La Barraque Basse, à 1 254 m, tombe à environ 4 m hors de la grille, côté est).

## Commandes

```
pnpm --filter mapgen fetch-data <carte>        # télécharge les données brutes dans data/raw/<carte>/ (réseau)
pnpm --filter mapgen fetch-footprints <carte>  # télécharge seulement les empreintes des bâtiments (réseau)
pnpm --filter mapgen generate [carte]          # produit maps/<carte>.json et maps/<carte>-buildings.json (sans réseau ; toutes par défaut)
pnpm --filter mapgen report [carte]            # mesures du rapport : parts de terrain, zones franchissables, capacité en QG (DÉFAUT Q90)
pnpm --filter client preview:png [carte]       # redessine docs/refs/map-preview.png (Vaour) ou docs/refs/map-preview-<carte>.png
```

Le script de téléchargement s'appelle `fetch-data` et non `fetch` : `pnpm fetch` est une commande intégrée de pnpm, qui masquerait le script.

Les scripts tournent directement sur les sources TypeScript (Node 24 retire les types à la volée, et la condition d'export `source` fait pointer `@rip/shared` vers ses sources).

## Données

Un dossier par carte, `data/raw/<carte>/` (les données de Vaour, autrefois directement dans `data/raw/`, y ont été déplacées sans changement : `vaour.json` est régénéré à l'octet près).

| Fichier                                              | Contenu                                                                                         |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `data/raw/<carte>/overpass-place.json`               | Réponse de la requête du centre (nœud `place`, ou polygone de la forêt pour la Grésigne)        |
| `data/raw/<carte>/overpass-features.json`            | Routes, forêts, cours d'eau, ponts et lieux de l'emprise (avec une marge de 250 m)              |
| `data/raw/<carte>/overpass-buildings.json`           | Bâtiments de l'emprise, réduits à leur centre (`out center`)                                    |
| `data/raw/<carte>/ign-elevation.json`                | Altitudes IGN RGE ALTI® au centre de chaque cellule, ligne par ligne depuis le nord-ouest       |
| `data/raw/<carte>/overpass-building-footprints.json` | Empreintes (contours) des bâtiments de `overpass-buildings.json`, requête `way(id:…);out geom;` |
| `data/raw/<carte>/metadata.json`                     | Date de récupération, requêtes, services, centre et paramètres de la grille                     |
| `maps/<carte>.json`                                  | Carte générée (commitée, régénérée à l'identique par `generate`)                                |
| `maps/<carte>-buildings.json`                        | Couche des bâtiments pour le rendu du client (commitée, régénérée à l'identique par `generate`) |

Données récupérées : Vaour le 28/11/2026 (bâtiments le 29/11) ; Saint-Antonin-Noble-Val et la Grésigne le 01/12/2026 (base OpenStreetMap du 01/12/2026, horodatage `osm3s` de chaque réponse). Tailles : Vaour 1,3 Mo, Saint-Antonin 2,5 Mo (1 584 bâtiments), Grésigne 0,2 Mo.

**Forêts qui englobent la carte.** La requête des objets de l'emprise demande aussi les forêts qui contiennent le centre (`is_in(lat,lon)->.containing;` puis `way(pivot.containing)["natural"="wood"]`, etc.), sans emprise globale `[bbox:…]` qui les filtrerait. Sans elles, la Grésigne sortait sans un seul arbre : le contour du polygone de la forêt domaniale reste en dehors du carré de 2,5 km, et un filtre d'emprise ne garde que les objets dont le tracé le traverse. Une forêt qui touche l'emprise sans que son contour la traverse la contient entièrement, donc contient le centre : rien d'autre ne peut manquer. Les données de Vaour ont été téléchargées avant ce changement (requête d'origine dans leur `metadata.json`) ; un nouveau téléchargement de Vaour ajouterait les forêts contenant le centre du village, s'il y en a.

Les réponses brutes sont enregistrées telles que reçues, sans espaces inutiles. La génération est déterministe : même données brutes, même fichier au caractère près, sans horodatage de génération. Un test vérifie, pour chaque carte, que `maps/<carte>.json` et `maps/<carte>-buildings.json` correspondent aux données brutes commitées.

### Sources et licences

- **OpenStreetMap** : © les contributeurs d'OpenStreetMap, données sous licence [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). `vaour.json` est une base de données dérivée, elle aussi sous ODbL, et toute carte distribuée doit porter l'attribution.
- **Relief** : IGN RGE ALTI® via le service d'altimétrie de la Géoplateforme (`ign_rge_alti_wld`), sous [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/).

Les attributions sont aussi inscrites dans `meta.sources` de chaque fichier de carte, et dans `sources` de chaque `<carte>-buildings.json` (base dérivée d'OpenStreetMap, sous ODbL elle aussi).

## Couche des bâtiments (`maps/vaour-buildings.json`)

Utilisée seulement par le rendu du client (blocs extrudés), jamais par les règles du jeu. Format `BuildingLayer` de `@rip/shared` (`src/map/buildingLayer.ts`) :

1. chaque empreinte OpenStreetMap est projetée dans la grille avec la même projection que la carte ;
2. elle est simplifiée en **rectangle orienté d'aire minimale** (enveloppe convexe, puis un côté du rectangle sur chaque côté de l'enveloppe) ;
3. les rectangles qui se chevauchent sont **fusionnés en un seul bloc** (rectangle orienté minimal de l'union des empreintes) : la paire qui se chevauche le plus d'abord (plus de 5 % de la plus petite), tant que les empreintes remplissent au moins 60 % du bloc obtenu (`MERGE_MIN_OVERLAP`, `MERGE_MIN_FILL`) ; le bloc garde le plus petit identifiant OSM. Les polygones OSM ne se chevauchent jamais, mais leurs rectangles oui (288 paires) : sans fusion, le client dessinait des blocs encastrés. Le résultat ne dépend pas de l'ordre des données ;
4. un bloc est gardé si le centre de son rectangle tombe dans la grille (469 blocs pour 713 empreintes) ;
5. chaque bloc est écrit `[osmId, centreX, centreY, largeur, longueur, angle]`, en cellules (3 décimales) et radians (4 décimales), trié par identifiant OSM, un par ligne.

Les empreintes ont été téléchargées à part (`fetch-footprints`) parce que `overpass-buildings.json` ne contient que le centre de chaque bâtiment. La génération reste sans réseau ; un test vérifie que le fichier commité correspond aux données brutes.

## Format du fichier

Le fichier est directement un objet `GameMap` (voir `packages/shared/src/map/gameMap.ts`) :

- `terrain`, `roads`, `water` : une chaîne par ligne de la grille (ligne 0 au nord), un caractère par cellule, codes `TERRAIN_CODES`, `ROAD_CODES` et `WATER_CODES` (`.` pour une cellule vide) :
  - terrain : `.` plaine, `=` route, `f` forêt, `/` pente, `~` rivière (infranchissable), `b` pont ;
  - routes : `M` principale, `S` secondaire, `p` chemin ;
  - eau : `R` rivière ou canal, `s` ruisseau, `d` fossé ou drain ;
- `altitude` : entiers en mètres, ligne par ligne ;
- `places`, `bridges`, `meta` : listes et métadonnées.

## Règles de rastérisation

1. **Projection** : équirectangulaire locale centrée sur le centre de la carte (nœud de Vaour ou de Saint-Antonin-Noble-Val, centroïde de la Grésigne ; rayon terrestre moyen), suffisante à l'échelle de 3,5 km. Aucune bibliothèque de projection.
2. **Tracés linéaires** (routes, cours d'eau) : toutes les cellules traversées par chaque segment, de proche en proche par un côté (4-connexité). Un tracé n'a donc pas de trou et ne se franchit pas en diagonale. Les routes font une cellule de large, quelle que soit leur classe (DÉFAUT Q35).
3. **Classement des routes** :
   - principale : `motorway`, `trunk`, `primary`, `secondary`, `tertiary` et leurs bretelles (`_link`) ;
   - secondaire : `unclassified`, `residential`, `service`, `living_street`, `pedestrian`, `road` ;
   - chemin : `track`, `path`, `footway`, `bridleway`, `cycleway`, `steps`.

   Les autres valeurs (`proposed`, `construction`…) sont ignorées. Sur une même cellule, la classe la plus importante l'emporte. Une cellule de route sans aucune voisine (tronçon plus court qu'une cellule) est supprimée.

4. **Cours d'eau** (Q4 et Q36, tranchées) :
   - `waterway=river` et `canal` : rivières, infranchissables sauf sur un pont, même sous une route ;
   - `stream` (et son ancien synonyme `brook`) : ruisseaux, qui sont des rivières du jeu, infranchissables sauf sur un pont ou une route. Une route sans pont qui croise un ruisseau reste une cellule de route (gué ou buse) ;
   - `ditch` et `drain` : fossés, dessinés dans la couche `water` mais franchissables ;
   - les tronçons souterrains (`tunnel=*`, buses) sont ignorés, et les plans d'eau (`natural=water`) ne sont pas repris.

   Sur une même cellule, la rivière l'emporte sur le ruisseau, et le ruisseau sur le fossé. Un tracé 4-connexe ne laisse aucun passage en diagonale à travers un cours d'eau infranchissable.

5. **Ponts** : cellules où une route marquée `bridge=*` croise une rivière ou un ruisseau. Elles deviennent du terrain `bridge` et figurent dans `bridges`. Un pont dont la cellule de route a été supprimée comme isolée est retiré.
6. **Forêts** : polygones `landuse=forest` et `natural=wood` (chemins fermés et multipolygones). Une cellule est en forêt si son centre est à l'intérieur, selon la règle pair-impair, qui exclut les trous.
7. **Pentes** : pente au centre de chaque cellule par différences centrées sur la grille d'altitude (décentrées en bordure). Une cellule est une forte pente au-delà de `gameConfig.map.steepSlopeThreshold`, soit 20 % (DÉFAUT Q34). Une pente compte comme de la forêt pour les vitesses et les coûts d'expansion (Q6, tranchée).
8. **Priorité du terrain** : pont > rivière > route > forêt > pente > plaine, sauf qu'une route passe sur un ruisseau (règle 4).
9. **Altitude** : valeur IGN au centre de la cellule, arrondie au mètre.
10. **Lieux** (Q37, tranchée, et Q38) : nœuds `place=*` nommés dans l'emprise, rangés du plus important au plus petit.
    - Le nœud du lieu clé donne `vaour` (Vaour, Saint-Antonin-Noble-Val, Pont du Renard).
    - `place=town` donne `town` (bourg), `village` donne `village` et `hamlet` donne `hamlet`.
    - `place=farm`, `isolated_dwelling`, `locality` et `neighbourhood` (Cité du Lac) donnent `locality`, un lieu-dit qui rapporte +1 Argent.
    - Un lieu-dit devient un hameau s'il est entouré d'au moins 3 bâtiments proches (`map.hamletMinBuildings`). Son groupe part du nœud du lieu et s'étend de bâtiment en bâtiment, par sauts d'au plus 50 m entre centres (`map.hamletBuildingLinkMeters`, DÉFAUT Q38).
    - Un lieu-dit dont le groupe touche celui du lieu clé en fait partie et reste un lieu-dit. Un nœud `place=hamlet` reste un hameau, même dans le groupe du lieu clé (cas de 7 hameaux de Saint-Antonin-Noble-Val).
    - Un groupe de bâtiments sans lieu nommé ne crée pas de lieu, et les lieux sans nom ne sont pas repris.

## Lieux de la carte de Vaour

Données OSM du 28/11/2026 ; `pnpm --filter mapgen generate` affiche cette liste.

| Lieu                       | Type     | `place` OSM       | Bâtiments du groupe | Cellule    |
| -------------------------- | -------- | ----------------- | ------------------- | ---------- |
| Vaour                      | Vaour    | village           | 226                 | (70, 70)   |
| Al Brétou                  | hameau   | isolated_dwelling | 16                  | (59, 89)   |
| Alic                       | hameau   | isolated_dwelling | 12                  | (12, 20)   |
| Bournac                    | hameau   | isolated_dwelling | 17                  | (14, 48)   |
| Cité du Lac                | hameau   | neighbourhood     | 59                  | (85, 77)   |
| Grèzes                     | hameau   | isolated_dwelling | 14                  | (25, 80)   |
| La Peyre                   | hameau   | isolated_dwelling | 10                  | (92, 21)   |
| Pauchou                    | hameau   | hamlet            | 6                   | (31, 128)  |
| Teulie                     | hameau   | isolated_dwelling | 5                   | (109, 134) |
| Causse de Magné            | lieu-dit | isolated_dwelling | 2                   | (13, 137)  |
| Galanti                    | lieu-dit | isolated_dwelling | 0                   | (102, 16)  |
| La Pesse Loungo et le Séga | lieu-dit | isolated_dwelling | 1                   | (124, 20)  |
| Le Combal Haut             | lieu-dit | isolated_dwelling | 2                   | (98, 16)   |
| Les Clots                  | lieu-dit | locality          | 0                   | (73, 65)   |
| Les Gourgos                | lieu-dit | locality          | 0                   | (40, 126)  |
| Pérayret                   | lieu-dit | locality          | 0                   | (106, 32)  |

## Lieux de la carte de Saint-Antonin-Noble-Val

Données OSM du 01/12/2026. Les 7 hameaux qui comptent 1 187 bâtiments sont des quartiers de la ville, balisés `place=hamlet` dans OpenStreetMap : leur groupe de bâtiments est celui du lieu clé (règle 10).

| Lieu                    | Type     | `place` OSM       | Nœud OSM    | Bâtiments du groupe | Cellule  |
| ----------------------- | -------- | ----------------- | ----------- | ------------------- | -------- |
| Saint-Antonin-Noble-Val | lieu clé | village           | 395833581   | 1 187               | (40, 40) |
| Al Fond du Pont         | hameau   | isolated_dwelling | 6255585492  | 5                   | (38, 55) |
| Condamine               | hameau   | hamlet            | 10242641233 | 1 187               | (24, 41) |
| Entre-Deux Eaux         | hameau   | hamlet            | 10242641236 | 1 187               | (40, 27) |
| Fontales                | hameau   | hamlet            | 6223590806  | 22                  | (16, 52) |
| L'Escrignol             | hameau   | hamlet            | 10242641235 | 1 188               | (35, 31) |
| La Condamine            | hameau   | hamlet            | 10242641234 | 1 187               | (29, 34) |
| Le Tour du Pré          | hameau   | hamlet            | 10242641237 | 1 187               | (43, 27) |
| Le Vallon               | hameau   | hamlet            | 10242641760 | 1 187               | (49, 50) |
| Ponget                  | hameau   | hamlet            | 6859065324  | 9                   | (43, 5)  |
| Prugnerède              | hameau   | neighbourhood     | 6255585500  | 20                  | (76, 52) |
| Saint-Bernard           | hameau   | hamlet            | 10242641238 | 1 187               | (49, 29) |
| Au Gravier              | lieu-dit | isolated_dwelling | 6255585499  | 1                   | (50, 60) |
| Liquieres-sud           | lieu-dit | locality          | 13169364480 | 0                   | (26, 4)  |
| Pech Dax                | lieu-dit | isolated_dwelling | 2730209011  | 2                   | (17, 14) |
| Popie                   | lieu-dit | isolated_dwelling | 6255585493  | 2                   | (44, 61) |
| Roudaneso               | lieu-dit | locality          | 10242641232 | 0                   | (9, 68)  |

## Lieux de la carte de la Grésigne

Données OSM du 01/12/2026 : un seul lieu nommé dans le carré.

| Lieu           | Type     | `place` OSM | Nœud OSM    | Bâtiments du groupe | Cellule |
| -------------- | -------- | ----------- | ----------- | ------------------- | ------- |
| Pont du Renard | lieu clé | locality    | 13539112276 | 0                   | (2, 38) |

## Défauts de gameplay liés à la carte

Arbitrages en attente (voir `docs/QUESTIONS.md`), appliqués tels quels par le générateur et à confirmer :

- **Q19, fermes et lieux-dits** : ce sont des lieux de type `locality`, sans garnison, qui rapportent +1 Argent à qui possède leur cellule.
- **Q22, ce qui bloque une poussée** : tout lieu ennemi dont la garnison n'est pas nulle (les `locality` n'ont pas de garnison).
- **Q24, rattachement du territoire** : village, bourg, Vaour et QG. Le hameau ne suffit pas.
- **Q27, territoire contrôlable** : toutes les cellules de la carte sauf les rivières (terrain `~`, qui comprend désormais les ruisseaux).
