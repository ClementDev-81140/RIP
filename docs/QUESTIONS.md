# Questions ouvertes sur le GDD

Chaque entrée relève un point flou ou contradictoire de `docs/GDD.md`, avec la valeur par défaut retenue en attendant une décision. Dans `packages/shared/src/gameConfig.ts`, les valeurs concernées portent la mention « DÉFAUT Qn ». Une question tranchée sort de ce fichier, et le GDD est mis à jour.

Statut : **ouverte** tant que l'auteur du GDD n'a pas tranché.

## Départ et économie

### Q1. Distance minimale entre deux QG

- **GDD** (§ Départ, économie et expansion par clic) : « à au moins 800 m à 1 km d'un autre QG ».
- **Question** : quelle est la distance minimale exacte ?
- **Défaut** : 800 m, soit 32 cellules (`start.minHqDistanceMeters`).

### Q17. Reconstitution de la garnison

- **GDD** (§ Troupes) : la garnison « se reconstitue de 10 % par tour ».
- **Question** : s'agit-il de 10 % de la garnison maximale ou de la garnison restante ?
- **Défaut** : 10 % de la garnison maximale du type de lieu.

### Q18. Ce qui compte comme « lieu » dans le plafond de réserve

- **GDD** (§ Troupes) : « plafond = 200 + 2 par cellule + 50 par lieu ».
- **Question** : le QG compte-t-il ? Et les fermes ou lieux-dits réels ?
- **Défaut** : les cinq types de lieu comptent (hameau, village, bourg, Vaour, QG), mais pas les fermes ni les lieux-dits.

### Q19. Fermes et lieux-dits réels

- **GDD** (§ Argent) : « Ferme ou lieu-dit réel : +1 ». Ces sites ne figurent pas dans la liste des lieux, qui ont une garnison. Il existe aussi un bâtiment « Ferme » (+4 troupes par tour).
- **Question** : ces sites sont-ils des lieux capturables avec une garnison ? Le bâtiment Ferme rapporte-t-il aussi +1 Argent ?
- **Défaut** : ce sont de simples cellules spéciales, sans garnison, qui rapportent +1 Argent à qui les possède. Le bâtiment Ferme ne rapporte pas d'Argent.

### Q20. Plafond du marché

- **GDD** (§ Bâtiments lourds) : « +6 Argent/tour, +3 par marché relié par route (max +9) ».
- **Question** : le maximum de +9 porte-t-il sur le seul bonus de liaison (total 15) ou sur le revenu total ?
- **Défaut** : sur le seul bonus de liaison, soit 15 au total au maximum.

## Expansion et territoire

### Q21. Densité locale de défense d'un territoire

- **GDD** (§ Expansion par clic) : « coût de capture = 2 × le coût du terrain + la densité locale de défense ».
- **Question** : comment se calcule la densité locale ?
- **Défaut proposé** (à valider avant le jalon expansion) : réserve non engagée du défenseur ÷ nombre de ses cellules. Rien n'est encore dans la configuration.

### Q22. Ce qui bloque une poussée

- **GDD** (§ Vision et identité, § Expansion par clic) : une poussée ne franchit pas « un village ennemi tenu ».
- **Question** : s'agit-il uniquement des villages, ou de tout lieu ennemi (hameau, bourg, Vaour, QG) ?
- **Défaut** : tout lieu ennemi dont la garnison n'est pas nulle.

### Q23. Perte de production d'une cellule coupée

- **GDD** (§ Territoire coupé) : la cellule « perd 10 % de sa production par tour, puis bascule en neutre au bout de 5 tours ».
- **Question** : la perte est-elle cumulative ?
- **Défaut** : oui, de façon linéaire (−10 % au 1er tour, jusqu'à −50 % au 5e), puis la cellule bascule en neutre.

### Q24. Lieux de rattachement du territoire

- **GDD** (§ Territoire coupé) : la cellule doit être reliée à « un de tes lieux (village, bourg ou QG) ».
- **Question** : un hameau suffit-il ? Vaour compte-t-il ?
- **Défaut** : village, bourg, Vaour et QG. Le hameau ne suffit pas, comme c'est écrit.

### Q27. Territoire « contrôlable »

- **GDD** (§ Seuil dégressif) : le seuil porte sur le « territoire contrôlable ».
- **Question** : quelles cellules forment le dénominateur ?
- **Défaut** : toutes les cellules de la carte sauf les rivières.

## Bâtiments et structures

### Q2. Effectif maximal avec un camp de niveau 2

- **GDD** : le § Bâtiments lourds donne au camp de troupes de niveau 2 « +20 % d'effectif max » (100 → 120). Le § Bataillons, la fusion et les hypothèses parlent de 150 hommes.
- **Défaut** : 150 hommes, valeur citée trois fois (`battalions.maxStrengthWithTroopCampLevel2`). Les +20 % ne sont pas repris.

### Q3. Niveaux des bâtiments lourds

- **GDD** : les bâtiments ont 3 niveaux (§ Destruction et terre brûlée), et le camp a un « niveau 2 ». Aucun coût, aucune durée d'amélioration, aucun effet par niveau n'est donné.
- **Question** : à quel niveau un bâtiment est-il construit, et comment monte-t-il de niveau ?
- **Défaut proposé** (à valider avant le jalon bâtiments) : construction au niveau 1, chaque niveau supplémentaire coûtant le prix et la durée de base. Rien n'est encore dans la configuration, hormis `maxLevel: 3`.

### Q15. Segment de mur en bois

- **GDD** (§ Structures légères) : « 60 par segment ».
- **Question** : quelle est la longueur d'un segment ?
- **Défaut** : un segment = une cellule.

### Q16. Démolition des structures légères

- **GDD** (§ Destruction et terre brûlée) : « elles tombent en 1 à 2 tours ».
- **Défaut** : 1 tour pour le barrage routier (la structure la plus fragile), 2 tours pour les autres (`buildings.lightRazeTurns`).

### Q32. Deux façons de démolir un bâtiment lourd

- **GDD** : « 1 niveau tous les 2 tours de démolition » (§ Destruction) et « 200 par niveau » de solidité (§ Solidité).
- **Défaut** : la durée s'applique à la démolition par son propriétaire (terre brûlée), la solidité aux dégâts infligés par l'ennemi.

### Q33. Freins à l'empilement et structures légères

- **GDD** (§ Bâtiments et structures légères) : un espacement de 6 cellules et un coût ×1,5 par exemplaire. Appliqué aux murs en bois, l'espacement empêcherait tout enclos.
- **Défaut** : l'espacement et le facteur ×1,5 ne s'appliquent qu'aux bâtiments lourds.

## Bataillons et déplacement

### Q4. Les bataillons franchissent-ils une rivière sans pont ?

- **GDD** : le § Vision et identité dit que le front d'expansion ne franchit pas une rivière sans pont, « alors qu'un bataillon le peut ». Or le pont « rend une rivière franchissable », et la retraite est « impossible face à une rivière sans pont ».
- **Défaut** : non. « Le peut » ne vaut que pour le village ennemi (`movementClassByTerrain.river: null`).
- **Décision du propriétaire** (prompt M1) : conforme au défaut. Aucune unité ne franchit une rivière sans pont, ni les poussées d'expansion, ni les bataillons. Le GDD reste à mettre à jour par son auteur.

### Q5. L'artillerie hors route

- **GDD** : le tableau des types donne à l'artillerie 3 cellules par tour en plaine, mais le § Artillerie dit « Elle ne se déplace que sur route ».
- **Défaut** : la vitesse en plaine du tableau est conservée. L'artillerie est interdite en forêt et sur les pentes.

### Q6. Pentes et ponts : vitesse et coût d'expansion

- **GDD** : les vitesses ne sont données que pour la route, la plaine et la forêt. Le coût d'expansion d'un pont n'est pas donné.
- **Défaut** : une pente se traverse comme une forêt (même coût d'expansion, 2, dans le GDD), un pont comme une route (vitesse et coût 0,5).
- **Décision du propriétaire** (prompt M1) : conforme au défaut. Le GDD reste à mettre à jour par son auteur.

### Q8. Recruter sans camp de troupes

- **GDD** : le camp de troupes « permet de recruter », mais le brief parle de recruter « dans ses localités ». Au départ, on a 200 Argent et le camp en coûte 150.
- **Question** : peut-on recruter dans un lieu (ou au QG) sans camp ?
- **Défaut** : non, le camp est obligatoire et les bataillons y apparaissent.

### Q25. Ravitaillement : valeurs manquantes

- **GDD** (§ Ravitaillement et renforts, § Argent, § Bâtiments lourds) : on trouve « jusqu'à −30 % », « loin du territoire relié ou d'un dépôt », « bataillons proches » d'un dépôt et des bataillons qui « s'affaiblissent progressivement » sans Argent, sans chiffres.
- **Défaut** : la désorganisation progresse de 10 % par tour hors ravitaillement, jusqu'à 30 %. Les distances de ravitaillement, le rayon du dépôt et l'affaiblissement sans Argent restent à chiffrer avant le jalon ravitaillement.

## Combat

### Q7. Exemple « 2 contre 1 » et largeur de front

- **GDD** (§ Résolution) : « 2 contre 1 gagne en 2 tours en perdant environ 15 % ». Ce calcul n'est vrai que si les 200 hommes combattent tous. Or la largeur de front en plaine est de 120 hommes.
- **Question** : l'exemple ignore-t-il la largeur de front, ou faut-il ajuster les valeurs ?
- **Défaut** : les valeurs du GDD sont gardées telles quelles. Le point sera vérifié par un test au jalon combat.

### Q9. « ×3 contre les structures » du génie et de l'artillerie

- **GDD** : le tableau des caractéristiques donne « Démolition ×3 » au génie et « 2,0 (×3 contre structures) » à l'artillerie. Le § Sièges donne des dégâts par homme et par tour (génie 1,0, artillerie 2,5), cohérents avec « 2 tours pour démolir un pont avec 100 génie ».
- **Défaut** : seul le tableau des dégâts par homme fait foi. Les ×3 ne sont pas repris, pour éviter un double comptage.

### Q10. Charge de cavalerie et posture Charge

- **GDD** : la cavalerie a « 1,5 à la charge, 0,8 ensuite », et la posture Charge donne « ×1,4 le 1er tour, ×1,1 ensuite ».
- **Défaut** : les deux se cumulent, soit 1,5 × 1,4 = 2,1 au premier tour de contact.

### Q11. Bonus de la posture « Tenir »

- **GDD** : « ×1,3, +10 % par tour tenu (max +30 %) ».
- **Défaut** : le bonus s'ajoute au multiplicateur, de 1,3 à 1,6 au maximum.

### Q12. Particularités non chiffrées

- **GDD** : l'infanterie a un « bonus de défense en forêt et en position tenue », la cavalerie « poursuit très bien ».
- **Défaut** : aucun bonus en plus du terrain et de la posture. La poursuite de la cavalerie correspond au tir de poursuite doublé du § Postures.

### Q13. Escorte de l'artillerie entre 0 et 30 %

- **GDD** : avec au moins 30 % d'escorte, l'artillerie reçoit 40 % des pertes ; seule, 150 %.
- **Défaut** : sous 30 % d'escorte, elle reçoit 150 %.

### Q14. Défense du QG et lieu bâti

- **GDD** : le QG a une défense ×1,5 (§ Sièges) et un lieu bâti ×1,3 (§ Terrain).
- **Défaut** : le ×1,5 remplace le ×1,3 sur la cellule du QG. Le mur en bois se cumule, puisque le GDD dit qu'il « ajoute ».

### Q26. Qu'est-ce qu'une « victoire » pour l'expérience ?

- **GDD** (§ Situations spéciales) : « une victoire donne +5 % d'attaque ».
- **Défaut proposé** : un combat se termine par la déroute, la destruction ou la retraite de l'adversaire.

## Diplomatie et horloge

### Q28. Fuseau horaire du mode asynchrone

- **GDD** (§ Horloge) : « 1 heure, de 8h à 22h ».
- **Défaut** : Europe/Paris, avec des tours à l'heure pile.

### Q29. Propositions de pacte en temps réel

- **GDD** (§ Communication) : « En asynchrone, une proposition de pacte reste valable 3 tours, avec une seule proposition par cible tous les 2 tours. »
- **Défaut** : les mêmes valeurs en temps réel, puisque les règles sont exprimées en tours.

### Q30. Portée des malus de trahison

- **GDD** : « Trahison d'une alliance : −25 % pendant 3 tours » ; la victime gagne « +15 % de défense pendant 2 tours ».
- **Défaut** : les −25 % portent sur l'attaque et la défense, comme pour le PNA. Le bonus de la victime vaut pour les deux types de trahison.

### Q31. Bonus du QG

- **GDD** : « QG +10 » troupes par tour, mais le bonus permanent du QG trophée (production et recrutement) n'est pas chiffré (§ Questions ouvertes du GDD).
- **Défaut** : aucun en dehors des +10 troupes et +5 Argent. Rien n'est dans la configuration.

## Carte (M1)

### Q34. Seuil de « forte pente »

- **GDD** (§ Expansion par clic) : « forêt ou forte pente 2 ». Le § Terrain cite « Crête / pente » sans seuil.
- **Question** : à partir de quelle inclinaison une cellule est-elle une pente ?
- **Défaut** : 20 % de dénivelé, mesuré au centre de la cellule (`map.steepSlopeThreshold`). Sur Vaour, cela donne 5,5 % de cellules de pente.

### Q35. Largeur des routes

- **GDD** (§ Couches) : trois épaisseurs de route au rendu, aucune largeur en cellules.
- **Question** : une route principale occupe-t-elle plus d'une cellule ?
- **Défaut** : toutes les routes font une cellule de large (25 m). La classe reste dans la carte pour le rendu et les règles futures.

### Q36. Ponts sur les ruisseaux

- **GDD** : le pont est un goulet (§ Structures légères, § Terrain). Le prompt M1 rend les ruisseaux franchissables.
- **Question** : un pont qui enjambe un ruisseau est-il un terrain « pont » ?
- **Défaut** : non. Il figure dans la liste des ponts de la carte, mais sa cellule reste une route. Seul un pont sur une rivière ou un canal devient du terrain « pont ».
- **Constat** : l'emprise de Vaour ne contient aucune rivière ni aucun canal dans OpenStreetMap, seulement 6 ruisseaux. La carte n'a donc aucune cellule infranchissable ni aucun terrain « pont ». À trancher : faut-il reclasser certains ruisseaux en rivières, ou garder une carte sans rivière ?

### Q37. Lieux repris d'OpenStreetMap

- **GDD** (§ Argent) : « Ferme ou lieu-dit réel : +1 ».
- **Question** : quels objets OpenStreetMap comptent comme fermes ou lieux-dits ?
- **Défaut** : les nœuds nommés `place=farm` et `place=isolated_dwelling`. Les `place=locality` (noms de terrain sans habitation) et `neighbourhood` sont écartés, comme les lieux sans nom. Sur Vaour, l'emprise compte 1 hameau (Pauchou), 10 lieux-dits et aucun autre village ni bourg.

## Écarts entre le brief initial et le GDD

Le GDD fait foi. Pour mémoire : le brief donne aux forêts un bonus de défense de +30 à +50 % (GDD : ×1,4), fixe la victoire à 75 % (GDD : seuil dégressif 75/60/50 %) et cite des tours de guet (écartées par le GDD).
