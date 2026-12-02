# Questions ouvertes sur le GDD

Chaque entrée relève un point flou ou contradictoire de `docs/GDD.md`, avec la valeur par défaut retenue en attendant une décision. Dans `packages/shared/src/gameConfig.ts`, les valeurs concernées portent la mention « DÉFAUT Qn ».

Statut : **ouverte** tant que l'auteur du GDD n'a pas tranché. Une entrée marquée **tranchée** reste ici pour l'historique : la décision est notée, et elle est reportée dans le GDD quand c'est indiqué. Une entrée **acceptée pour l'instant** garde son défaut tant que le propriétaire n'y revient pas.

## Départ et économie

### Q1. Distance minimale entre deux QG

- **Statut** : **tranchée** (prompt M2) : au moins 32 cellules (800 m) entre deux QG.
- **GDD** (§ Départ, économie et expansion par clic) : « à au moins 800 m à 1 km d'un autre QG ».
- **Question** : quelle est la distance minimale exacte ?
- **Défaut** : 800 m, soit 32 cellules (`start.minHqDistanceMeters`).

### Q17. Reconstitution de la garnison

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Troupes) : la garnison « se reconstitue de 10 % par tour ».
- **Question** : s'agit-il de 10 % de la garnison maximale ou de la garnison restante ?
- **Défaut** : 10 % de la garnison maximale du type de lieu.

### Q18. Ce qui compte comme « lieu » dans le plafond de réserve

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Troupes) : « plafond = 200 + 2 par cellule + 50 par lieu ».
- **Question** : le QG compte-t-il ? Et les fermes ou lieux-dits réels ?
- **Défaut** : les cinq types de lieu comptent (hameau, village, bourg, Vaour, QG), mais pas les fermes ni les lieux-dits.

### Q19. Fermes et lieux-dits réels

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Argent) : « Ferme ou lieu-dit réel : +1 ». Ces sites ne figurent pas dans la liste des lieux, qui ont une garnison. Il existe aussi un bâtiment « Ferme » (+4 troupes par tour).
- **Question** : ces sites sont-ils des lieux capturables avec une garnison ? Le bâtiment Ferme rapporte-t-il aussi +1 Argent ?
- **Défaut** : ce sont de simples cellules spéciales, sans garnison, qui rapportent +1 Argent à qui les possède. Le bâtiment Ferme ne rapporte pas d'Argent.

### Q20. Plafond du marché

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Bâtiments lourds) : « +6 Argent/tour, +3 par marché relié par route (max +9) ».
- **Question** : le maximum de +9 porte-t-il sur le seul bonus de liaison (total 15) ou sur le revenu total ?
- **Défaut** : sur le seul bonus de liaison, soit 15 au total au maximum.

## Expansion et territoire

### Q21. Densité locale de défense d'un territoire

- **Statut** : **acceptée pour l'instant** (prompt M2).
- **GDD** (§ Expansion par clic) : « coût de capture = 2 × le coût du terrain + la densité locale de défense ».
- **Question** : comment se calcule la densité locale ?
- **Défaut** : réserve non engagée du défenseur ÷ nombre de ses cellules (`expansion.defenseDensityReserveShare`), recalculée à chaque cellule.

### Q22. Ce qui bloque une poussée

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Vision et identité, § Expansion par clic) : une poussée ne franchit pas « un village ennemi tenu ».
- **Question** : s'agit-il uniquement des villages, ou de tout lieu ennemi (hameau, bourg, Vaour, QG) ?
- **Défaut** : tout lieu ennemi dont la garnison n'est pas nulle.

### Q23. Perte de production d'une cellule coupée

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Territoire coupé) : la cellule « perd 10 % de sa production par tour, puis bascule en neutre au bout de 5 tours ».
- **Question** : la perte est-elle cumulative ?
- **Défaut** : oui, de façon linéaire (−10 % au 1er tour, jusqu'à −40 % au 4e) ; la cellule bascule en neutre à son 5e tour coupé (« au bout de 5 tours », corrigé au jalon M7 : elle tenait un tour de trop).

### Q24. Lieux de rattachement du territoire

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Territoire coupé) : la cellule doit être reliée à « un de tes lieux (village, bourg ou QG) ».
- **Question** : un hameau suffit-il ? Vaour compte-t-il ?
- **Défaut** : village, bourg, Vaour et QG. Le hameau ne suffit pas, comme c'est écrit.

### Q27. Territoire « contrôlable »

- **Statut** : **acceptée pour l'instant** (prompt M2 : défaut gardé).
- **GDD** (§ Seuil dégressif) : le seuil porte sur le « territoire contrôlable ».
- **Question** : quelles cellules forment le dénominateur ?
- **Défaut** : toutes les cellules de la carte sauf les rivières.

## Bâtiments et structures

### Q2. Effectif maximal avec un camp de niveau 2

- **Statut** : **tranchée**, reportée dans le GDD (commit dea368e sur `main`). Niveau 2 du camp de troupes : bataillons de 150 hommes au maximum.
- **GDD** : le § Bâtiments lourds donne au camp de troupes de niveau 2 « +20 % d'effectif max » (100 → 120). Le § Bataillons, la fusion et les hypothèses parlent de 150 hommes.
- **Défaut** : 150 hommes, valeur citée trois fois (`battalions.maxStrengthWithTroopCampLevel2`). Les +20 % ne sont pas repris.

### Q3. Niveaux des bâtiments lourds

- **GDD** : les bâtiments ont 3 niveaux (§ Destruction et terre brûlée), et le camp a un « niveau 2 ». Aucun coût, aucune durée d'amélioration, aucun effet par niveau n'est donné.
- **Question** : à quel niveau un bâtiment est-il construit, et comment monte-t-il de niveau ?
- **Défaut** (appliqué au jalon M7) : construction au niveau 1 ; chaque niveau supplémentaire (ordre `build` sur son propre bâtiment) coûte le prix et la durée de base du premier exemplaire, sans le facteur ×1,5 (`buildings.upgradeCostFactor` = 1), jusqu'au niveau 3. Seul le camp a un effet par niveau (niveau 2 : 150 hommes) ; les autres bâtiments gagnent seulement en solidité (200 par niveau) et en marge avant la ruine (perte d'un niveau à la capture). Une ruine se relève au niveau 1 à moitié prix.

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

- **Statut** : **tranchée**, reportée dans le GDD (commit dea368e sur `main`). Aucune unité ne franchit une rivière sans pont, ni les bataillons ni les poussées d'expansion.
- **GDD** : le § Vision et identité dit que le front d'expansion ne franchit pas une rivière sans pont, « alors qu'un bataillon le peut ». Or le pont « rend une rivière franchissable », et la retraite est « impossible face à une rivière sans pont ».
- **Défaut** : non. « Le peut » ne vaut que pour le village ennemi (`movementClassByTerrain.river: null`).

### Q5. L'artillerie hors route

- **Statut** : **tranchée**, reportée dans le GDD (commit dea368e sur `main`). L'artillerie se déplace sur route et en plaine (3 cellules par tour), jamais en forêt ni sur pente.
- **GDD** : le tableau des types donne à l'artillerie 3 cellules par tour en plaine, mais le § Artillerie dit « Elle ne se déplace que sur route ».
- **Défaut** : la vitesse en plaine du tableau est conservée. L'artillerie est interdite en forêt et sur les pentes.

### Q6. Pentes et ponts : vitesse et coût d'expansion

- **Statut** : **tranchée**, reportée dans le GDD (commit dea368e sur `main`). Conforme au défaut : une pente compte comme une forêt, un pont comme une route.
- **GDD** : les vitesses ne sont données que pour la route, la plaine et la forêt. Le coût d'expansion d'un pont n'est pas donné.
- **Défaut** : une pente se traverse comme une forêt (même coût d'expansion, 2, dans le GDD), un pont comme une route (vitesse et coût 0,5).

### Q8. Recruter sans camp de troupes

- **GDD** : le camp de troupes « permet de recruter », mais le brief parle de recruter « dans ses localités ». Au départ, on a 200 Argent et le camp en coûte 150.
- **Question** : peut-on recruter dans un lieu (ou au QG) sans camp ?
- **Défaut** (appliqué au jalon M7) : dès qu'un joueur a un camp de troupes en service (bâti, pas en ruine, sur une cellule qu'il tient), il ne recrute qu'à un de ses camps (`at`, ou le premier), avec −20 % sur l'Argent. Tant qu'il n'en a aucun, il recrute au QG à plein tarif (voir Q51) : sans cela, un joueur dont le camp est rasé ne pourrait plus jamais recruter. Un camp en chantier ne compte pas.

### Q25. Ravitaillement : valeurs manquantes

- **GDD** (§ Ravitaillement et renforts, § Argent, § Bâtiments lourds) : on trouve « jusqu'à −30 % », « loin du territoire relié ou d'un dépôt », « bataillons proches » d'un dépôt et des bataillons qui « s'affaiblissent progressivement » sans Argent, sans chiffres.
- **Défaut** (complété au jalon M5) :
  - la désorganisation monte de 10 % par tour hors ravitaillement ou sans Argent, jusqu'à 30 %, et redescend de 10 % par tour une fois le bataillon payé et ravitaillé ;
  - un bataillon est ravitaillé à au plus 4 cellules (pas de 1, diagonales comprises) d'une cellule de son territoire relié à un lieu de rattachement (`supply.supplyRangeCells`) ;
  - l'entretien se paie en bloc à la fin du tour, après la production : un joueur qui ne peut pas tout payer tombe à 0 Argent et tous ses bataillons se désorganisent ;
  - sans Argent, l'effectif ne baisse pas encore : seul le moral (désorganisation) est touché ;
  - deux bataillons qui fusionnent gardent la moyenne pondérée de leur désorganisation.
- Le rayon du dépôt est chiffré au jalon M7 (Q68).

### Q51. Recruter avant le camp de troupes (jalon M5)

- **Statut** : ouverte. Depuis le jalon M7, cette règle ne vaut plus que pour un joueur sans camp de troupes (voir Q8) ; le génie et l'artillerie se déverrouillent avec un atelier.
- **Arbitrage du prompt M5** : on recrute partout sur son territoire, à plein tarif, jusqu'à 100 hommes par bataillon, avec la garnison du QG comme point d'apparition.
- **Défaut** :
  - le bataillon apparaît sur la cellule du QG ;
  - si le QG n'est plus tenu, il apparaît au premier lieu tenu dans l'ordre Vaour, bourg, village (`battalions.recruitment.spawnPlaceTypes`), sinon le recrutement est refusé ;
  - le génie et l'artillerie restent verrouillés (pas d'atelier) ;
  - comme tous les ordres, le recrutement s'applique au début du tour suivant.

### Q52. Itinéraire et pas en diagonale

- **GDD** (§ Types et coûts, § Résolution d'un tour) : des vitesses en cellules par tour et 60 micro-ticks par tour, sans règle de déplacement sur la grille.
- **Défaut** :
  - huit voisines par cellule ; un pas en diagonale vaut √2 cellule, et il est interdit s'il longe une cellule infranchissable (on ne coupe pas le coin d'une rivière) ;
  - un pas prend la vitesse du terrain de la cellule où l'on entre, celle du type le plus lent du bataillon ;
  - l'itinéraire est le plus rapide (A*), avec au plus 8 points de passage ;
  - un nouvel ordre remplace l'itinéraire ; un pas commencé n'est gardé que si le nouvel itinéraire passe par la même cellule.
- **Conséquence** : sur la vraie carte, l'infanterie traverse par la route en 7,5 tours du nord au sud et en 8 tours d'ouest en est (GDD : « environ 7 tours »). Le test accepte 7 ± 1 tour.

### Q53. Portée de vision et altitude

- **GDD** (§ Vision) : « Plus une position est haute, plus elle voit loin, en continu avec l'altitude (jusqu'à +100 % de portée) ».
- **Défaut** :
  - le bonus est linéaire entre l'altitude la plus basse de la carte (+0 %) et la plus haute (+100 %) ;
  - il dépend de l'altitude du guetteur seulement, sans ligne de vue : une crête ne cache pas ce qu'il y a derrière ;
  - un bataillon voit à la portée de son meilleur type (des éclaireurs dans un bataillon d'infanterie portent sa vision à 8 cellules) ;
  - « les forêts divisent par deux la vision ennemie » : ce qui se trouve sur une cellule de forêt n'est vu qu'à demi-portée.

### Q54. Les garnisons voient-elles ?

- **GDD** (§ Vision) : « On voit uniquement par ses troupes » et « garder un éclaireur ou une petite garnison aux points sensibles ».
- **Défaut** : oui. La garnison d'un lieu tenu (QG compris) voit comme de l'infanterie (4 cellules, plus l'altitude) tant qu'elle compte au moins un homme.

### Q55. Ce qu'on voit d'un bataillon ennemi

- **GDD** (§ Bataillons : un point par homme) : la composition « se voit directement » sur ses propres blocs ; rien n'est dit des blocs ennemis.
- **Arbitrage du prompt M5** : jamais la composition exacte d'un bataillon ennemi.
- **Défaut** :
  - un bataillon ennemi vu montre une taille arrondie à 10 hommes près (au moins 10) et son type dominant ;
  - sa position est envoyée micro-tick par micro-tick, seulement aux instants où il est vu ;
  - le fantôme « dernière position connue » est un choix du client : il reste 3 tours, en grisé, puis s'efface (valeur d'affichage dans `GameApp.tsx`, pas une règle) ;
  - le voile du brouillard est dessiné par le client avec les mêmes fonctions que le serveur (`visibleCells`, à partir de ses bataillons et de ses garnisons) : il n'apprend rien que la vue ne contienne déjà.
- **Remarque** : l'identifiant du bataillon est envoyé. Les identifiants sont numérotés pour toute la partie, ce qui laisse deviner combien de bataillons ont été recrutés en tout.

### Q56. Capture par les bataillons : détails

- **GDD** (§ Capture par les bataillons) : « Un bataillon qui tient une zone ennemie pendant un tour entier la capture sur un rayon de 2 cellules, si elle n'a ni garnison ni bataillon adverse ».
- **Défaut** :
  - « tenir » : rester immobile tout un tour sur une cellule ennemie. Un bataillon qui arrive en cours de tour prend la zone à la fin du tour suivant ;
  - « zone » : les cellules ennemies à au plus 2 cellules (distance euclidienne). Une zone neutre ne se capture pas ainsi ;
  - un bataillon adverse à 2 cellules ou moins bloque toute la capture ;
  - les lieux (garnisons) ne se prennent que par un siège, au jalon combat, même si leur garnison est vide ;
  - la capture a lieu après les poussées et avant le territoire coupé. Les cellules prises comptent donc un tour de coupure dès le tour de la capture et redeviennent neutres 5 tours plus tard si rien ne les relie.

## Combat

### Q7. Exemple « 2 contre 1 » et largeur de front

- **GDD** (§ Résolution) : « 2 contre 1 gagne en 2 tours en perdant environ 15 % ». Ce calcul n'est vrai que si les 200 hommes combattent tous. Or la largeur de front en plaine est de 120 hommes.
- **Question** : l'exemple ignore-t-il la largeur de front, ou faut-il ajuster les valeurs ?
- **Défaut** : les valeurs du GDD sont gardées telles quelles.
- **Vérifié au jalon M6** (tests C2 et C3 de `sim/combat.test.ts`) : deux bataillons de 100 qui attaquent de deux côtés (flanc ×1,3) font replier le défenseur au 2e tour et perdent 17 %. Du même côté, sans flanc, la largeur de front bride les 200 hommes : il faut 3 tours.

### Q9. « ×3 contre les structures » du génie et de l'artillerie

- **Statut** : **tranchée**, reportée dans le GDD (commit dea368e sur `main`). Les « ×3 » sont retirés du tableau : seuls les dégâts par homme du § Sièges comptent.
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
- **Jalon M6** : chaque bataillon au contact d'un adversaire qui se replie, est mis en déroute ou détruit gagne une victoire (+5 %, au plus +20 %), une seule par tour.

### Q57. Contact et calcul des pertes au fil du tour (jalon M6)

- **Statut** : ouverte
- **GDD** (§ Résolution) : « Un contact se déclenche à 1 cellule d'écart » ; « Pertes du camp A par tour = 0,20 × Puissance de B ÷ Défense de A ».
- **Question** : comment mesurer « 1 cellule », et comment répartir des pertes « par tour » sur les 60 micro-ticks ?
- **Défaut** :
  - le contact se fait sur les 8 cellules voisines ou la même cellule (distance de Tchebychev ≤ 1) ;
  - un bataillon au contact s'arrête. Il ne repart qu'en se repliant (posture « retraite » ou déroute), sauf s'il est encerclé ;
  - chaque micro-tick de contact ajoute 1/60 des pertes d'un tour, calculées sur les effectifs et l'état du début du tour. Les pertes sont retirées en fin de tour, la fraction d'homme est gardée pour le tour suivant (`pendingLoss`). Un tour entier de contact donne exactement la formule du GDD ;
  - le hasard (±10 %) s'applique une fois par bataillon et par tour, sur le total, s'il est activé (`options.combatRandomness`, désactivable en mode tournoi). L'état du générateur est sauvé dans l'état de la partie ;
  - la puissance d'un bataillon se répartit entre ses cibles au prorata de leurs effectifs. Les hommes qui combattent sont bornés par la largeur de front de leur propre cellule, puis par celle de la cellule de la cible ;
  - la défense de la composition et les pertes par type suivent l'escorte de l'artillerie (Q13). Les hommes retirés le sont un par un, sur le type le plus nombreux, pondéré par cette part.

### Q58. Ordres et postures en combat

- **Statut** : ouverte
- **GDD** (§ Postures, § Ordres du joueur) : « Tenir : le bataillon ne bouge pas » ; une charge a un « bonus perdu contre une cible retranchée » ; un ordre contient « un itinéraire, une posture à l'arrivée, une condition de repli et un lieu de repli ».
- **Défaut** :
  - un ordre de déplacement met le bataillon en marche, sauf s'il est en charge. À l'arrivée, il prend la posture demandée ;
  - « tenir » efface l'itinéraire. « Retraite » trace le chemin vers le lieu de repli, refusé s'il n'y en a pas ;
  - « bonus perdu » : contre une cible retranchée, le multiplicateur de la posture Charge vaut 1, et la cavalerie attaque à 0,8 au lieu de 1,5 ;
  - en déroute, la puissance est celle de la marche × 0,5. Le bataillon refuse tout ordre (`routed`) jusqu'à son lieu de repli, où il se reprend en posture « tenir ».

### Q59. Conditions de repli réglables

- **Statut** : tranchée (le propriétaire, 30 novembre 2026) : « 40 % par défaut » veut dire 40 % de pertes, soit un seuil de 0,6 de l'effectif restant
- **GDD** : « Seuil de repli réglable (40 % par défaut) » ; condition « rapport de force ou pertes ».
- **Défaut** :
  - sur les pertes : le bataillon se replie quand il retombe à la part choisie de son effectif du début du combat, de 25 à 90 % (60 % par défaut : repli après 40 % de pertes) ;
  - sur le rapport de force : quand la puissance brute des ennemis au contact (hommes × attaque, expérience et désorganisation comprises) atteint 1 à 5 fois la sienne ;
  - la déroute (25 %) passe avant le repli ;
  - le lieu de repli est un de ses lieux, ou le lieu ami le plus proche s'il n'est pas choisi ou plus tenu.

### Q60. Retraite impossible et désengagement des éclaireurs

- **Statut** : ouverte
- **GDD** : « Impossible si encerclé ou face à une rivière sans pont » ; les éclaireurs « se désengagent sans pertes ».
- **Défaut** :
  - « encerclé » : chaque cellule voisine praticable est au contact d'un ennemi. Deux bataillons de part et d'autre suffisent ;
  - « face à une rivière sans pont » : aucun chemin vers un de ses lieux. On essaie les 6 lieux les plus proches à vol d'oiseau (`retreat.maxPlacesTried`) ;
  - un repli impossible laisse le bataillon en posture « tenir » ;
  - le tir de poursuite est réduit de la part des éclaireurs dans le bataillon : 100 éclaireurs se désengagent sans pertes ;
  - « plus rapide » : sa vitesse sur sa cellule dépasse celle de tous les poursuivants sur la leur ;
  - en déroute, aucun abattement : « pas de prisonniers », les fuyards rattrapés subissent les pertes normales.

### Q61. Flanc et embuscade

- **Statut** : ouverte
- **GDD** : « attaqué depuis au moins deux directions » ; « attaquer sans avoir été vu ».
- **Défaut** :
  - deux directions comptent si elles font au moins 90° (de l'ouest et du nord, oui ; de l'ouest et du nord-ouest, non). Un attaquant sur la même cellule ne donne pas de direction ;
  - embuscade : à un nouveau contact, un bataillon que le camp adverse ne voyait pas au début du tour (quand son joueur donnait ses ordres) frappe à ×1,5 pendant ce tour. Un bataillon déjà en combat n'en profite pas. Les deux camps peuvent en profiter s'ils ne se voyaient pas.

### Q62. Sièges et garnisons

- **Statut** : ouverte
- **GDD** (§ Sièges) : amener des troupes sur la cellule, détruire la garnison, tenir un tour ; le QG « ne peut pas être pris par de l'infanterie seule ».
- **Défaut** :
  - un siège ne vise que la garnison d'un lieu ennemi. Un lieu neutre se prend toujours par l'expansion ;
  - la garnison combat comme de l'infanterie, sans posture, avec la défense du lieu bâti (×1,3) ou du QG (×1,5) ;
  - assiégée, elle ne se reconstitue pas ;
  - l'infanterie n'inflige aucune perte à la garnison d'un QG : il faut d'autres types ;
  - le lieu est pris en fin de tour par un bataillon resté tout le tour sur sa cellule, si la garnison est détruite et qu'aucun ennemi n'est au contact. Les cellules de l'ancien propriétaire à 4 cellules au plus passent au vainqueur, sauf celles au contact d'un de ses bataillons ;
  - l'artillerie ne bombarde pas une garnison à distance : elle doit être sur la cellule (voir les déséquilibres de la PR M6).

### Q63. Journal de combat et brouillard

- **Statut** : ouverte
- **GDD** : rien sur ce qu'un joueur apprend d'un combat.
- **Défaut** : chacun voit ses pertes exactes. Pour un ennemi qui l'a combattu ou qu'il a vu pendant le tour, il voit un effectif arrondi à 10 (Q55) et des pertes arrondies à 5 (`combat.enemyLossRounding`). Les sièges sont connus des joueurs concernés ; une prise de lieu est connue de tous.

### Q64. Estimation du rapport de force

- **Statut** : ouverte
- **GDD** (§ Ordres du joueur) : « une estimation du rapport de force calculée uniquement sur ce que le joueur voit : sans vision, l'estimation est floue ».
- **Défaut** :
  - le serveur estime la puissance de chaque ennemi vu : effectif approximatif ± 5 hommes, × l'attaque de son type dominant, ± 15 % (composition inconnue). L'incertitude passe à ± 30 % s'il n'était plus vu à la fin du tour ;
  - pour chacun de ses bataillons, il donne la fourchette « puissance ennemie ÷ la sienne » contre les ennemis vus à 3 cellules au plus ; rien si aucun n'est vu ;
  - un ennemi vu retranché (forêt, ou « tenir » depuis 2 tours) est signalé, pour avertir avant une charge.

### Q65. Affichage du combat dans le client

- **Statut** : ouverte
- **GDD** (§ Ordres du joueur, § Interface) : posture à l'arrivée, condition et lieu de repli, « avertissement si le joueur charge une position retranchée » ; rien sur la forme du journal ni sur le dessin du combat.
- **Défaut** (choix d'affichage du client, pas des règles ; valeurs dans `theme.ts` et `combatView.ts`) :
  - l'avertissement s'ouvre quand l'ordre mène une charge (posture « Charge », ou posture à l'arrivée « Charge ») vers une cellule à 2 cases au plus (contact + 1) de la dernière position vue d'un ennemi retranché. Le joueur confirme ou annule. Sans vision, pas d'avertissement : c'est le prix du brouillard ;
  - la condition de repli se règle par pas de 5 % (part restante, 25 à 90 %) ou de 0,5 (rapport, 1 à 5), bornes de `combat.withdrawLimits`. Elle part au bouton « Appliquer » ; le lieu de repli part dès qu'on le choisit (ses lieux, du plus proche au plus loin) ;
  - le journal montre les combats du dernier tour : ses bataillons, puis les ennemis, puis les sièges ; 4 lignes, dépliables. Un clic centre la vue ;
  - pendant la lecture du tour, les pertes tombent régulièrement du début à la fin du tour (le serveur les retire en fin de tour, Q57). Un bataillon anéanti laisse un bloc pâli qui fond sur place ;
  - repères : deux traits croisés entre deux bataillons au contact (ou encore au contact en fin de tour) ; un cercle en pointillé autour d'un lieu assiégé. Un bataillon en déroute a des points pâlis et un cadre rouge ; un retranché a un trait sous son bloc.

### Q66. Démolition, annulation et vision des bâtiments (jalon M7)

- **Statut** : ouverte
- **GDD** (§ Destruction et terre brûlée) : « On ne peut pas tout raser en un tour », sans limite chiffrée ; rien sur l'annulation d'un chantier ni sur qui voit les bâtiments.
- **Défaut** :
  - un joueur rase au plus 2 bâtiments ou structures à la fois (`buildings.maxConcurrentRazes`) ; une démolition s'annule (ordre `cancel`) et le bâtiment garde le niveau atteint ;
  - annuler un chantier rend la moitié de l'Argent (`buildings.cancelRefundShare`) ; un premier chantier disparaît, une amélioration garde le niveau acquis ;
  - un bâtiment dont la cellule change de main (siège, poussée, capture par un bataillon, territoire coupé devenu neutre) perd un niveau ; à 0 il est en ruine ; un premier chantier pris est perdu ;
  - un chantier de bâtiment lourd n'avance que si sa cellule est tenue, reliée (pas coupée) et sans ennemi à côté ;
  - on voit toujours ses bâtiments et structures ; ceux des autres seulement quand leur cellule est vue à la fin du tour (pas de mémoire). Les ponts réels détruits sont connus de tous, comme le territoire ;
  - ordre du tour : après la capture par les bataillons et le territoire coupé viennent le passage des bâtiments, puis les structures (ponts pris, démolitions, chantiers), puis la production, l'entretien, les renforts et les garnisons.

### Q67. Ponts, murs et barrages (jalon M7)

- **Statut** : ouverte
- **GDD** (§ Structures légères) : le pont « rend une rivière franchissable si les deux rives sont accessibles » ; le mur est « fragile face à l'artillerie » ; « un pont sans garde peut être pris par un simple éclaireur ».
- **Défaut** :
  - le génie lance un pont depuis une rive, droit devant lui (4 directions), sur au plus 3 cellules de rivière d'affilée (`buildings.bridge.maxSpanCells`) ; la cellule après la rivière doit être franchissable ;
  - le génie travaille sur place (sur sa cellule, ou à côté du pont), immobile et hors combat. Il avance de génie ÷ 100 ÷ durée par tour : 100 génie font les durées du GDD, 50 les doublent ; les autres types n'aident pas. Un autre bataillon de génie du même joueur reprend un chantier sans repayer ;
  - un barrage se pose sur une route (vitesse ×0,4 en entrant dans la cellule) ; un mur couvre une cellule et protège la garnison du lieu qu'il couvre (×1,4) ; un poste fortifié protège ses bataillons et ses garnisons à 3 cellules (×1,5) ;
  - l'artillerie fait deux fois ses dégâts à un mur (`buildings.woodenWall.artilleryDamageMultiplier`) ;
  - un pont bâti est pris par un bataillon ennemi qui se tient dessus si aucun bataillon de son propriétaire (ou allié) n'est à 1 cellule ou moins (`buildings.bridge.guardRadiusCells`). Les autres structures suivent le propriétaire de leur cellule ;
  - un pont réel de la carte se démolit aussi (200 de solidité, toute la travée) ; détruit, il redevient rivière pour les déplacements, les poussées et le territoire coupé.

### Q68. Rayon du dépôt (jalon M7)

- **Statut** : ouverte
- **GDD** (§ Bâtiments lourds, § Ravitaillement) : le dépôt réduit l'entretien des « bataillons proches » et « étend le ravitaillement ».
- **Défaut** : 8 cellules (`buildings.depot.radiusCells`, distance à vol d'oiseau), le double du rayon de ravitaillement autour du territoire (4) : un bataillon à 8 cellules ou moins d'un de ses dépôts en service paie 30 % de moins et reste ravitaillé, même loin de son territoire.

### Q69. Route tenue et renforts (jalon M7)

- **Statut** : ouverte
- **GDD** (§ Territoire coupé, § Ravitaillement et renforts) : une cellule doit être reliée « par du territoire contigu ou une route tenue » ; « dans un rayon de 3 cellules d'un camp de troupes : +20 hommes par tour (coûte troupes et Argent) ».
- **Défaut** :
  - une route tenue est une cellule de route ou de pont (ponts bâtis compris) qui n'est pas à un adversaire, avec un bataillon du joueur dessus ou à côté, ou sous un de ses ponts bâtis. Elle relie le territoire qu'elle touche sans devenir territoire ; deux joueurs à la fois : elle n'est à personne ;
  - les renforts vont à un bataillon payé, ravitaillé, ni au combat ni en déroute, à 3 cellules ou moins d'un de ses camps : jusqu'à 20 hommes de son type dominant (infanterie si ce type demande un atelier qu'il n'a plus), pris sur la réserve et payés au prix du camp (−20 %), dans la limite de l'effectif maximal et de ce qu'il peut payer. Un bataillon désorganisé mais payé et ravitaillé ce tour en reçoit.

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

- **Statut** : ouverte (chiffrée au jalon M8)
- **GDD** : « QG +10 » troupes par tour, mais le bonus permanent du QG trophée (production et recrutement) n'est pas chiffré (§ Questions ouvertes du GDD).
- **Défaut** :
  - son propre QG rapporte +10 troupes et +5 Argent par tour, comme un lieu ;
  - chaque QG d'un autre joueur tenu (QG trophée) donne +10 % de troupes et d'Argent produits par tour, et rend les recrues et les renforts 10 % moins chers en Argent, réduction plafonnée à 30 % (`elimination.hqTrophy`) ;
  - le trophée est permanent tant que le QG est tenu, même si son ancien propriétaire est éliminé, et passe à qui le reprend.

### Q70. Sortie de territoire et cessez-le-feu (jalon M8)

- **Statut** : ouverte
- **GDD** (§ Sortir d'un pacte, § Cas limites) : « Alliance → PNA : immédiat (vision coupée, troupes ont 2 tours pour sortir) » ; « PNA signé en plein combat : cessez-le-feu immédiat, séparation des bataillons d'une cellule. »
- **Question** : que deviennent les troupes restées après 2 tours ? Un PNA ferme-t-il le territoire ? Qui recule au cessez-le-feu ?
- **Défaut** :
  - à la signature d'un PNA ou à la fin d'une alliance, les bataillons de chacun chez l'autre ont 2 tours ; ensuite, ils sont reconduits à la cellule franchissable la plus proche hors du territoire de l'autre, sans combat ;
  - le territoire d'un partenaire de PNA est fermé : on ne peut pas y entrer (`noPassage`), un bataillon déjà dedans peut en sortir ;
  - cessez-le-feu : chaque bataillon au contact d'un nouveau partenaire s'écarte d'une cellule (`combat.ceasefireSeparationCells`), de préférence vers son propre territoire, sans tir de poursuite. Leur compteur de contact repart à zéro.

### Q71. Égalités du classement et joueurs éliminés (jalon M8)

- **Statut** : ouverte
- **GDD** (§ Seuil dégressif, ligne « Fin ») : « Classement : territoire, QG tenus, villages, Vaour ».
- **Question** : qui gagne en cas d'égalité parfaite ? Les hameaux sont-ils des villages ? Où classer un joueur éliminé ?
- **Défaut** :
  - égalité parfaite sur les quatre critères : match nul (`winner` à -1, raison `draw`), même rang pour les ex æquo ;
  - « villages » compte les villages et les bourgs (`victory.rankingVillageTypes`) ; les hameaux ne comptent pas, Vaour a son propre critère ;
  - les éliminés passent après les joueurs en jeu, le dernier éliminé devant ;
  - un joueur au seuil gagne seul : si deux joueurs franchissent le seuil au même tour, le mieux classé l'emporte ; s'ils sont ex æquo, la partie continue.

### Q72. Débit des messages en temps réel (jalon M8)

- **Statut** : ouverte
- **GDD** (§ Communication) : « Pings limités à 1 toutes les 5 secondes, visibles par les alliés uniquement. »
- **Question** : les phrases et les emojis ont-ils une limite ?
- **Défaut** : 1 phrase ou emoji toutes les 2 secondes par joueur (`communication.realtimeMessageCooldownSeconds`), en plus de la limite générale du serveur (`server.rateLimit`). Le serveur applique aussi la limite des pings, par joueur. Les messages sont relayés tout de suite, hors des ordres du tour ; seuls des identifiants circulent, les textes français sont dans le client. Un spectateur (éliminé) ne parle plus.

### Q73. Interface de la diplomatie et des messages (jalon M8)

- **Statut** : ouverte
- **GDD** (§ Communication, § Information publique, § Interface) : « Diplomatie à droite », roue de phrases et réactions, pings visibles des alliés, matrice publique, journal, alertes à 85 % et 95 % du seuil.
- **Question** : quelle forme pour ces écrans, et faut-il confirmer une trahison ?
- **Défaut** :
  - deux boutons à droite, à côté du MENU : DIPLOMATIE (panneau : matrice, une ligne par joueur, échanges avec un allié, pastille des propositions reçues) et MESSAGES (roue à cinq secteurs, destinataire « Tous » ou un joueur) ;
  - une trahison demande une confirmation qui rappelle le malus ; les ruptures loyales partent d'un clic ;
  - ping : secteur « Ordres » de la roue puis clic sur la carte, ou Alt + clic (ping sans phrase) ; il reste 8 secondes à l'écran ;
  - les réactions sont dessinées en SVG (les emojis du système manquent dans certains navigateurs) ;
  - journal public à gauche sous le journal des combats ; bandeau d'alertes du dernier tour (trahisons, pactes qui te concernent, seuil) en haut, refermable ;
  - un joueur éliminé garde la carte entière sans brouillard, le panneau en lecture seule, et plus de roue.

## Carte (M1)

### Q34. Seuil de « forte pente »

- **Statut** : **acceptée pour l'instant** par le propriétaire (M1).
- **GDD** (§ Expansion par clic) : « forêt ou forte pente 2 ». Le § Terrain cite « Crête / pente » sans seuil.
- **Question** : à partir de quelle inclinaison une cellule est-elle une pente ?
- **Défaut** : 20 % de dénivelé, mesuré au centre de la cellule (`map.steepSlopeThreshold`). Sur Vaour, cela donne 5,5 % de cellules de pente.

### Q35. Largeur des routes

- **Statut** : **acceptée pour l'instant** par le propriétaire (M1).
- **GDD** (§ Couches) : trois épaisseurs de route au rendu, aucune largeur en cellules.
- **Question** : une route principale occupe-t-elle plus d'une cellule ?
- **Défaut** : toutes les routes font une cellule de large (25 m). La classe reste dans la carte pour le rendu et les règles futures.

### Q36. Ruisseaux et ponts sur les ruisseaux

- **Statut** : **tranchée** par le propriétaire (M1).
- **GDD** : le pont est un goulet (§ Structures légères, § Terrain). Le prompt M1 ne rendait infranchissables que les rivières et les canaux, or l'emprise de Vaour ne contient aucune rivière ni aucun canal dans OpenStreetMap, seulement 6 ruisseaux.
- **Décision** : les ruisseaux (`waterway=stream`, et son ancien synonyme `brook`) sont des rivières du jeu, infranchissables sauf sur un pont ou sur une route. Une route sans pont qui croise un ruisseau reste une cellule de route (gué ou buse). Les ponts OpenStreetMap sur ces ruisseaux deviennent du terrain « pont ». Les fossés et drains (`ditch`, `drain`) restent franchissables. Les rivières et canaux restent infranchissables sauf sur un pont, même sous une route.

### Q37. Lieux repris d'OpenStreetMap

- **Statut** : **tranchée** par le propriétaire (M1).
- **GDD** (§ Argent) : « Ferme ou lieu-dit réel : +1 ».
- **Décision** : les nœuds nommés `place=farm`, `place=isolated_dwelling` et `place=locality`, ainsi que le quartier Cité du Lac (`place=neighbourhood`), sont des lieux-dits à +1 Argent. Un lieu-dit entouré d'un groupe d'au moins 3 bâtiments proches devient un hameau (`map.hamletMinBuildings`). Les lieux sans nom ne sont pas repris.
- **Précisions retenues par l'agent** :
  - un groupe de bâtiments sans lieu nommé ne crée pas de hameau, parce qu'il faudrait lui inventer un nom ;
  - un lieu-dit dont le groupe de bâtiments touche celui de Vaour fait partie du village et reste un lieu-dit ;
  - sur Vaour, cela donne 8 hameaux (dont Cité du Lac, 59 bâtiments, séparé du bourg de Vaour) et 7 lieux-dits. La liste est dans `packages/mapgen/README.md`.

### Q38. Bâtiments « proches »

- **Statut** : ouverte
- **Décision Q37** : « groupes d'au moins 3 bâtiments proches », sans distance.
- **Question** : à quelle distance deux bâtiments sont-ils proches ?
- **Défaut** : 50 m (`map.hamletBuildingLinkMeters`). Le groupe d'un lieu part de son nœud OpenStreetMap et s'étend de bâtiment en bâtiment, par sauts de 50 m au plus, entre les centres des bâtiments. Sur Vaour, le résultat est le même de 30 à 50 m. À 75 m, Al Brétou rejoint le groupe de Vaour, et Galanti et Causse de Magné deviennent des hameaux.

## Simulation de base (M2)

### Q39. Lieux neutres et territoire de départ

- **Statut** : ouverte
- **GDD** (§ Troupes, § Expansion par clic) : chaque lieu a une garnison ; une poussée ne franchit pas « un village ennemi tenu ». Rien n'est dit des lieux neutres ni de la forme des « 60 cellules environ » de départ.
- **Question** : une poussée doit-elle vaincre la garnison d'un lieu neutre ? Un QG peut-il être posé sur un lieu ?
- **Défaut** :
  - au départ, chaque lieu neutre a sa garnison pleine (`expansion.neutralPlaceGarrisonShare`) ; la capturer coûte le terrain plus cette garnison, payés par la poussée. Le lieu change de main avec une garnison nulle, qui se reconstitue ensuite (Q17) ;
  - le territoire de départ est formé des 60 cellules franchissables les plus proches du QG, d'un seul tenant, sans les lieux à garnison ;
  - un QG ne peut pas être posé sur un lieu ni sur un lieu-dit.

### Q40. Forme et durée d'une poussée

- **Statut** : ouverte
- **GDD** (§ Expansion par clic) : le joueur clique sur « un secteur voisin de son territoire » ; 40 cellules par tour au maximum. Le § Cas limites départage deux poussées vers la même cellule « au micro-tick ».
- **Question** : qu'est-ce qu'un secteur, quelles cellules une poussée prend-elle, et quand s'arrête-t-elle ?
- **Défaut** :
  - la cible est une cellule quelconque hors du territoire du joueur : la poussée part de la frontière et avance vers elle ;
  - à chaque pas, elle prend la cellule voisine du territoire qui minimise « distance à la cible − 2 × voisines déjà possédées » (`expansion.pushNeighbourWeight`), parmi celles qu'elle peut payer ;
  - elle continue d'un tour à l'autre et s'arrête quand la cible est prise ou qu'elle ne peut plus rien payer ; ses troupes restantes reviennent à la réserve ;
  - les poussées avancent à tour de rôle, une cellule à la fois, et l'ordre des joueurs tourne à chaque tour (à la place des micro-ticks, réservés aux bataillons) ;
  - ordre d'un tour : ordres, poussées, territoire coupé, production, garnisons.

### Q41. La perte d'une cellule coûte-t-elle des troupes au défenseur ?

- **Statut** : ouverte
- **GDD** (§ Expansion par clic) : la capture d'une cellule ennemie coûte « la densité locale de défense », sans dire si le défenseur perd ces troupes.
- **Défaut** : non, la réserve du défenseur ne change pas. Rien n'est dans la configuration.

### Q42. Route « reliant deux de tes lieux »

- **Statut** : ouverte
- **GDD** (§ Argent) : « +0,15 par cellule de route reliant deux de tes lieux ».
- **Question** : quelles cellules de route comptent, et quels lieux ?
- **Défaut** : un groupe de cellules de route (ou de pont) contiguës, toutes tenues par le joueur, rapporte pour chacune de ses cellules s'il touche au moins deux lieux du joueur (les types de Q18). Un lieu touche le groupe s'il est à au plus 1 cellule d'une de ses cellules, diagonales comprises (`money.connectingRoadPlaceReachCells`).

### Q43. Ce que perd une cellule coupée

- **Statut** : ouverte
- **GDD** (§ Territoire coupé) : la cellule « perd 10 % de sa production par tour ».
- **Question** : la perte touche-t-elle aussi le bonus d'un lieu coupé et l'Argent ?
- **Défaut** : oui, tout ce que produit la cellule (troupes par cellule, bonus de lieu, Argent du lieu, du lieu-dit et des routes) est réduit du même pourcentage. La garnison d'un lieu coupé ne se reconstitue pas (« tant qu'il est ravitaillé »).

### Q44. Cellules isolées par un ruisseau

- **Statut** : ouverte
- **Constat** : sur `vaour.json`, 51 cellules franchissables (x de 136 à 139, y de 107 à 139) sont séparées du reste par un ruisseau sans pont. Personne ne peut les atteindre.
- **Question** : faut-il les retirer du territoire contrôlable (Q27) ?
- **Défaut** : non, le défaut Q27 ne le prévoit pas : elles comptent dans le dénominateur (19 441 cellules). L'effet sur les seuils de victoire est de 0,26 %.

## Serveur et salons (M4)

### Q45. Durée du placement secret des QG

- **Statut** : ouverte
- **GDD** (§ Départ, économie et expansion par clic) : chaque joueur place son QG « en secret et simultanément ». Aucune durée n'est donnée.
- **Question** : combien de temps dure la phase de placement, et que devient un joueur qui n'a rien posé ?
- **Défaut** : 60 s (`server.placementSeconds`). La phase finit plus tôt quand tous les joueurs ont validé. Un joueur sans QG valide en reçoit un tiré au sort à partir de la graine de la partie (`server.autoPlacementAttempts` = 2 000 essais, puis un balayage complet de la carte).

### Q46. Durée de vie des salons

- **Statut** : ouverte
- **GDD** : rien, hors du mode asynchrone (M9, base de données).
- **Question** : combien de temps garder un salon où plus personne n'est connecté, et combien de salons un serveur accepte-t-il ?
- **Défaut** : un salon sans joueur connecté est supprimé au bout de 10 minutes (`server.emptyRoomRetentionSeconds` = 600), partie en cours comprise. Au plus 200 salons ouverts (`server.maxRooms`). Les salons vivent en mémoire : un redémarrage du serveur les efface.

### Q47. Limites des messages des joueurs

- **Statut** : ouverte
- **GDD** : rien.
- **Question** : quelle taille et quel débit accepter pour les messages d'un joueur ?
- **Défaut** : 1 024 octets de JSON par message (`server.maxMessageBytes`). Le débit suit un seau à jetons de 8 messages par seconde, avec une rafale de 20 (`server.rateLimit`). Au-delà, le message est ignoré, et une seule alerte est envoyée par rafale.

### Q48. Nom des joueurs et identifiants

- **Statut** : ouverte
- **GDD** (§ Vision et identité) : des salons privés entre amis, sans compte avant M10.
- **Question** : quelle longueur de nom autoriser, et quelle taille donner au lien de salon et au jeton de session ?
- **Défaut** : un nom de 1 à 20 caractères (`server.playerNameMaxLength`), sans caractère de contrôle. Lien de salon de 16 octets aléatoires, soit 22 caractères. Jeton de session de 32 octets, soit 43 caractères. Les deux viennent de `node:crypto`.

### Q49. Plus aucune place pour un QG

- **Statut** : ouverte
- **Constat** : à 7 ou 8 joueurs, des QG bien étalés peuvent ne laisser aucune cellule à 800 m de tous les autres. Chaque QG interdit un disque d'environ 3 200 cellules, sur 19 600.
- **Question** : que faire d'un joueur qui ne peut plus placer son QG ?
- **Défaut** : il ne joue pas la partie et la regarde en spectateur. Le serveur le journalise. Une autre piste serait de réduire la distance minimale pour lui.
- **Remarque** : un refus de placement est toujours générique. En multipliant les essais, un joueur peut quand même deviner la zone d'un QG déjà posé. C'est inhérent à la règle « refus si trop près ».

### Q50. Critères du classement de fin de partie

- **Statut** : ouverte
- **GDD** (§ Seuil dégressif, ligne « Fin ») : « Classement : territoire, QG tenus, villages, Vaour ».
- **Question** : ces critères départagent-ils dans cet ordre, l'un après l'autre ?
- **Défaut** : oui, l'un après l'autre (jalon M8) : part du territoire contrôlable, puis QG tenus (le sien compris), puis villages et bourgs, puis Vaour. Égalités et éliminés : voir Q71.
- **Autres cartes** (jalon M10-bis) : « Vaour » se lit « lieu clé de la carte » (type `vaour` du fichier, Q89) : Vaour, Saint-Antonin-Noble-Val ou Pont du Renard. L'écran de fin le nomme.

## Tour par tour et persistance (M9)

### Q74. Placement des QG en asynchrone (jalon M9)

- **Statut** : ouverte
- **GDD** : rien ; Q45 fixe le placement en temps réel.
- **Question** : combien de temps laisser pour placer son QG dans une partie asynchrone, où les joueurs ne sont pas tous là au même moment ?
- **Défaut** : 60 minutes (`clock.async.placementMinutes`), à l'horloge réelle, de nuit comme de jour. Si tout le monde a validé avant, la partie commence aussitôt. Le premier tour se résout à l'heure pile suivante de la plage de jeu : il peut donc être plus court qu'une heure.

### Q75. Durée de vie des salons asynchrones et des parties finies (jalon M9)

- **Statut** : ouverte
- **GDD** : rien ; Q46 fixe la durée de vie en temps réel.
- **Question** : quand effacer un salon asynchrone, et combien de temps garder une partie finie ?
- **Défaut** : une salle d'attente asynchrone sans joueur connecté est gardée 24 heures (`server.asyncLobbyRetentionHours`). Une partie asynchrone en cours n'expire jamais : elle se joue sans personne de connecté. Toute partie finie, quel que soit le mode, est gardée 48 heures (`server.endedRoomRetentionHours`) pour le classement, puis effacée de la mémoire et de la base, historique compris. En temps réel, la règle de Q46 reste valable avant la fin.

### Q76. Heures des tours et nuit (jalon M9)

- **Statut** : ouverte
- **GDD** (§ Horloge) : « 1 heure, de 8h à 22h » ; « 36 tours (~2,5 jours) ».
- **Question** : à quelles heures exactes les tours se résolvent-ils, et que devient un ordre donné la nuit ?
- **Défaut** : la plage de 8 h à 22 h compte 14 tours d'une heure, résolus à l'heure pile de 9 h à 22 h, heure de Paris (Q28). Le tour de 22 h est le dernier du jour ; le suivant se résout à 9 h. La nuit est gelée : les ordres donnés la nuit attendent le tour de 9 h, et aucun ne se perd. Aux changements d'heure, la plage suit l'heure locale : la nuit dure 10 heures en mars et 12 en octobre. Une partie lancée à 10 h 20 finit le surlendemain vers 18 h : 12 + 14 + 10 tours, soit environ 2,3 jours.

### Q77. Redémarrage du serveur (jalon M9)

- **Statut** : ouverte
- **GDD** : rien.
- **Question** : que deviennent les parties quand le serveur s'arrête puis revient ?
- **Défaut** : chaque salon est écrit en base à chaque changement (joueurs, ordres en attente, phase) et chaque tour résolu y est enregistré avec son état complet. Au retour du serveur, une partie asynchrone rattrape tous les tours dont l'heure est passée, dans l'ordre et sans les sauter : l'arrêt ne change rien au calendrier. Une partie en temps réel résout le tour échu, puis repart avec un tour plein de 30 secondes : rattraper une série de tours de 30 secondes sans les joueurs n'aurait pas de sens. Les joueurs reprennent avec leur lien et leur jeton, comme après une coupure réseau. Une partie qui aurait fini pendant l'arrêt est datée de son dernier tour prévu.

### Q78. Ce que la base garde (jalon M9)

- **Statut** : ouverte
- **GDD** : rien ; le brief M9 liste salons, joueurs sans mot de passe, ordres, état sérialisé à chaque tour, journal d'évènements.
- **Question** : quelles données des joueurs garder, et sous quelle forme ?
- **Défaut** : le nom choisi et l'empreinte SHA-256 du jeton de session, jamais le jeton lui-même ; aucun compte ni mot de passe avant M10. Pour chaque tour : l'état complet (JSON), les ordres résolus et les nouveaux évènements du journal public. Les messages de la roue et les pings ne sont pas gardés, seulement le nombre de pings du tour. L'historique part avec le salon (Q75). Les clients d'avant M9, qui n'envoient pas de mode, créent un salon en temps réel.

### Q79. Bot gardien, sortie d'un pacte avec un inactif et personnalités (jalon M9)

- **Statut** : ouverte
- **GDD** : § Inactifs et bots : le gardien « exécute les ordres en cours, défend, honore les pactes, n'attaque jamais et ne trahit jamais » ; le partenaire d'un inactif sort « sans préavis et sans malus » ; quatre personnalités nommées, sans règle chiffrée.
- **Question** : quand un joueur devient-il inactif, que fait le gardien, comment se sort-on du pacte, et que veut dire chaque personnalité en ordres ?
- **Défaut** : inactif = déconnecté depuis 60 s (temps réel) ou depuis 3 résolutions (asynchrone) ; c'est public (« absent » dans la vue) et cela cesse dès qu'il revient. Le gardien garde les ordres durables en cours, met ses bataillons libres en position tenue, les envoie (sauf ceux au contact) sur un lieu à lui menacé (ennemi à 10 cellules) et, menacé, recrute jusqu'à avoir 2 bataillons ; il ne pousse pas, ne propose, n'accepte ni ne rompt aucun pacte. Son partenaire dispose d'un ordre « Quitter (joueur absent) » : le pacte (PNA ou alliance) prend fin tout de suite, sans malus, sans marque de traître, sans délai avant un nouveau pacte, et le journal public l'annonce. Personnalités : **pacifiste** : propose un PNA à chaque voisin, puis une alliance après 3 tours de PNA, accepte tout, ne vise personne ; **belliqueux** : refuse tout pacte et attaque le voisin hostile le plus faible ; **opportuniste** : PNA avec les voisins plus forts, attaque un plus faible, et trahit le partenaire à la plus longue frontière dès qu'il atteint 80 % du seuil en cours ; **stratège** : si un joueur le dépasse de 10 %, propose une alliance à tous les autres, refuse le meneur, et sort de son pacte avec lui par la voie loyale (alliance vers PNA, puis préavis), sans jamais trahir ; sinon il joue comme l'opportuniste, sans trahison. Au plus 2 propositions par tour.

### Q80. Difficulté des bots (jalon M9)

- **Statut** : ouverte
- **GDD** : « la difficulté règle la qualité du jeu militaire, pas leur honnêteté ».
- **Question** : quels paramètres changent avec la difficulté ?
- **Défaut** : trois niveaux, pour le militaire seulement (la diplomatie est la même). **Facile** : 2 bataillons au plus, infanterie seule, attaque dès 15 hommes, arrivée en charge, jamais de repli. **Normal** : 4 bataillons, 20 % de cavalerie, attaque à 40 hommes si le rapport de force connu ne dépasse pas 1,3 contre lui, arrivée en marche, repli à 50 % de pertes, évite les cellules retranchées. **Difficile** : 6 bataillons, 20 % de cavalerie et 15 % d'artillerie (si l'atelier est construit), attaque à 60 hommes et seulement en supériorité, repli si le rapport de force passe 1,5 contre lui, regroupe ses bataillons d'une même cellule. Aucun bot ne triche : il ne lit que la vue de son joueur (`viewFor`, brouillard compris) et ses ordres passent par la même validation que ceux d'un humain.

### Q81. Partie solo et valeurs des bots (jalon M9)

- **Statut** : ouverte
- **GDD** : bots « solo, entraînement, remplissage », signalés comme tels.
- **Question** : comment se crée une partie solo, et avec quelles valeurs de jeu ?
- **Défaut** : le joueur choisit le mode (temps réel ou asynchrone) et 1 à 7 bots, chacun avec sa personnalité et sa difficulté ; le placement commence aussitôt (pas de salle d'attente), les bots sont prêts et leur QG est tiré au hasard. Ils portent des noms occitans et l'étiquette « bot » dans le salon et en partie. Un bot pousse dans ses deux créneaux, avec 25 % de sa réserve (50 % au-dessus de 60 % du plafond), jamais sous 40 hommes, en visant d'abord un lieu neutre à 14 cellules, sinon une cellule à 6 pas, deux cibles écartées de 5 cellules ; il recrute avec 35 % de sa réserve, au moins 20 hommes. Un salon où il ne reste que des bots est effacé comme un salon vide. Pas de bots de remplissage dans les salons multijoueurs (M10).

### Q82. Rejeu du tour, reprise et notifications en asynchrone (jalon M9)

- **Statut** : ouverte
- **GDD** : « rejeu du tour » en asynchrone ; rien sur sa durée, sur la façon de revenir dans une partie de deux jours et demi, ni sur les notifications.
- **Question** : combien dure le rejeu, comment retrouve-t-on sa partie, et comment sait-on qu'un tour est tombé ?
- **Défaut** : les 60 micro-ticks du dernier tour se rejouent, filtrés par `viewFor` comme en temps réel, mais en 20 s au lieu de la durée du tour, dès qu'on arrive ; « Revoir le tour » les relance à la demande (dans les deux modes). Le minuteur dit l'heure de Paris du prochain tour et le temps restant (« Prochain tour demain à 9 h 00 · dans 10 h 05 »), et les ordres en attente sont listés avec leur heure de départ. Chaque partie est gardée dans le navigateur (`localStorage` : salon, jeton, nom, mode ; 8 au plus) et l'accueil propose de la reprendre (« Mes parties ») ; elle en sort quand on la quitte ou que le serveur ne la connaît plus. Pas de compte avant M10 : changer de navigateur fait perdre l'accès. Quand un tour tombe, onglet caché, le titre de l'onglet porte le numéro du tour ; une notification du navigateur s'y ajoute si le joueur l'a demandée dans le menu (« Me prévenir à chaque tour »). Pas de courriel ni de notification poussée onglet fermé (M10). Le protocole passe en v8 : temps restants en millisecondes réelles et heures du jeu (`nextTurnAt`, `phaseEndsAt`, `now`), justes aussi avec l'horloge accélérée.

### Q83. Motifs daltoniens (jalon M10)

- **Statut** : ouverte
- **GDD** : § Direction artistique : 8 couleurs de joueurs ; aide aux daltoniens par motifs, sans détail. Paires à distinguer en priorité : 4/1/3 (orange, rouge, jaune) et 6/2/7 (cyan, bleu, vert).
- **Question** : quel motif et quel contour pour chaque joueur, et où les afficher ?
- **Défaut** : réglage « Motifs daltoniens », non par défaut. Remplissage du territoire, joueurs 1 à 8 : hachures obliques (/), points, lignes horizontales, croisillons obliques, hachures obliques (\\), lignes verticales, anneaux, grille ; période 0,75 cellule, motif à 50 % d'opacité dans la couleur du joueur (encre claire sur les couleurs sombres). Contour : plein, tirets longs, pointillé, tiret-point, double trait, tirets courts, tiret-point-point, long-court. Les blocs de points des bataillons gardent leur forme (le type d'unité) et reçoivent un trait de marque au motif du joueur au-dessus du bloc. Pastilles à motif dans le tableau des joueurs, le classement et les réglages. Le magenta `#FF00FF` reste réservé aux menus. Mesures (simulation de Machado 2009, contraste WCAG du contour sur le fond) : 3 cas sous 3:1 (J1 en protanopie 2,51, J2 en vision normale 2,98 et en deutéranopie 2,91), compensés par le contour et le motif ; captures dans `docs/refs/m10/`.

### Q84. Caméra inclinée (jalon M10)

- **Statut** : ouverte
- **GDD** : « inclinaison légère de la caméra, optionnelle » ; vue de dessus par défaut.
- **Question** : quel angle, et comment le relief se voit-il ?
- **Défaut** : réglage « Caméra inclinée », non par défaut. Inclinaison de 35° simulée en écrasant l'axe nord-sud (facteur cos 35° ≈ 0,82) autour du point visé, sans vraie 3D ; les bâtiments sont montés 1,7 fois plus haut pour que leur relief ressorte. Les clics restent justes (la conversion écran → carte tient compte de l'écrasement).

### Q85. Réglages d'accessibilité et sons (jalon M10)

- **Statut** : ouverte
- **GDD** : rien sur la taille du texte, les animations ni le son.
- **Question** : quels réglages, avec quelles valeurs par défaut ?
- **Défaut** : réglages gardés dans le navigateur (`localStorage`, clé `rip.settings`), ouverts depuis l'accueil et le menu de la partie. Taille du texte : normal, grand, très grand (×1 ; ×1,15 ; ×1,3), appliquée à l'interface seule, pas à la carte. Animations réduites : suit `prefers-reduced-motion` du système au départ ; coupe le rejeu automatique du tour (« Revoir le tour » reste) et les transitions de l'interface. Sons synthétisés (Web Audio, aucun fichier, voir `docs/refs/sons/SOURCES.md`) : clic de bouton, validation d'un ordre accepté, début de tour, contact (combat d'un de ses bataillons ou lieux), victoire ; chacun sous 1 s, gain crête au plus 0,2 ; volume à 30 % par défaut, bouton « Couper le son ».

### Q88. Taille des cartes de Saint-Antonin-Noble-Val et de la Grésigne (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Vision et identité : « Vaour seul, environ 3,5 km × 3,5 km » ; § Départ d'un joueur : cellules d'environ 25 m. Les deux autres cartes sont hors GDD.
- **Question** : quelle emprise et quelle grille pour les nouvelles cartes ?
- **Défaut** : 2 km × 2 km, cellules de 25 m comme sur Vaour, soit 80 × 80 cellules (`gameConfig.maps`). Saint-Antonin-Noble-Val est centrée sur son nœud `place` (OSM 395833581), la Grésigne sur le centroïde du polygone de la forêt domaniale (chemin OSM 355261764). Conséquence : la carte fait 33 % de la surface de Vaour, et 80 cellules à 20 cellules par tour font 4 tours d'infanterie sur route en ligne droite, contre 7 sur Vaour (GDD § Types et coûts), sans que les 36 tours de la partie changent.

### Q89. Lieu clé d'une carte qui n'est pas centrée sur un lieu (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Vision et identité : « Position de Vaour : au centre de la carte, gros pôle économique et enjeu de la partie » ; Vaour a ses propres bonus (+25 troupes, +20 Argent, garnison 150) et départage le classement (Q50).
- **Question** : sur la Grésigne, centrée sur une forêt et non sur un lieu, qui tient le rôle de Vaour, et la règle « au centre » s'applique-t-elle ?
- **Défaut** : le lieu clé (type `vaour` dans le fichier, mêmes règles que Vaour) est le lieu nommé le plus proche du centroïde dans la grille : **Pont du Renard** (`place=locality`, OSM 13539112276), à 945 m à l'ouest, en bordure de carte (cellule 2, 38). C'est le seul lieu nommé du carré. La validation exige toujours un seul lieu clé ; « à moins de 5 cellules du centre » ne vaut que pour une carte centrée sur un nœud `place` (Vaour, Saint-Antonin-Noble-Val), dont ce nœud doit être le lieu clé. Une carte centrée sur le centroïde d'un chemin (`meta.center.osmType` vaut `way`) n'a pas cette exigence.

### Q90. Nombre de joueurs conseillé par carte (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Vision et identité : 2 à 8 joueurs ; § Départ : QG « à au moins 800 m à 1 km d'un autre QG » (800 m, DÉFAUT Q1), placement secret et simultané.
- **Question** : combien de joueurs une carte de 2 km peut-elle accueillir ?
- **Défaut** : l'espacement reste celui de Q1 (800 m, soit 32 cellules), sur toutes les cartes. Comme personne ne range les QG au mieux en secret, la capacité se mesure en posant les QG un à un dans un ordre tiré au sort jusqu'à ce qu'il n'y ait plus de place (2 000 essais, graine fixe, `pnpm --filter mapgen report`). Le minimum observé est la capacité « sûre » : Vaour 14 (jusqu'à 22), Saint-Antonin-Noble-Val 4 (jusqu'à 9), Grésigne 4 (jusqu'à 9). Nombre conseillé : **2 à 8 sur Vaour, 2 à 4 sur Saint-Antonin-Noble-Val et sur la Grésigne**. Au-delà de 4, une partie peut se retrouver sans place pour le dernier QG si les premiers sont mal répartis (4 essais sur 2 000 à Saint-Antonin, 5 à la Grésigne, s'arrêtent à 4 QG).

### Q91. Durée du tour en temps réel au choix (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Horloge et modes de jeu : « Temps réel : 30 secondes par tour » ; « Asynchrone : un tour toutes les heures de 8h à 22h ».
- **Question** : le créateur d'un salon peut-il choisir une autre durée de tour, et lesquelles ?
- **Défaut** : oui, en temps réel seulement : **15, 30, 60 ou 120 s** (`gameConfig.clock.realtime.turnSecondsOptions`), 30 s par défaut. Une partie de 36 tours dure alors 9 min, 18 min, 36 min ou 1 h 12. Rien d'autre ne change : 60 micro-ticks par tour, même placement des QG (60 s), même délai avant le bot gardien (60 s d'absence, et non un nombre de tours), mêmes limites de pings et de phrases. L'asynchrone garde le calendrier du GDD ; l'écran de création le rappelle à la place du choix. Toute autre valeur est refusée par le serveur.

### Q92. Choix de la carte et nombre de joueurs d'un salon (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Vision et identité : « 2 à 8 joueurs », sur la seule carte de Vaour.
- **Question** : comment le créateur choisit-il la carte et le nombre de joueurs, et jusqu'à quand ?
- **Défaut** : à la création, le créateur choisit la carte (Vaour par défaut) et un nombre de joueurs au plus, bots compris, de 2 à la capacité de la carte (`gameConfig.maps.<carte>.maxPlayers`) : le nombre conseillé de Q90, **8 sur Vaour, 4 sur Saint-Antonin-Noble-Val et sur la Grésigne**. Au-delà de 4 sur une carte de 2 km, un QG peut ne plus trouver de place (Q90) : la limite est ferme, pas un simple conseil. Le salon refuse un joueur de plus (`roomFull`) ; la partie peut toujours être lancée dès 2 joueurs. Le créateur peut changer carte, maximum et durée dans la salle d'attente jusqu'au lancement, mais pas sous le nombre de joueurs déjà présents (`invalidOptions`) ; tout est figé au lancement. En solo, le nombre de joueurs est celui des bots plus un, borné de même (7 bots sur Vaour, 3 sur les cartes de 2 km).

### Q93. Couleur des joueurs (jalon M10-bis)

- **Statut** : ouverte
- **GDD** : § Couleurs des joueurs : 8 couleurs numérotées par joueur (rouge vif, bleu vif, jaune, orange, violet, cyan, menthe, vert citron), doublées d'un motif pour les daltoniens.
- **Question** : la couleur d'un joueur est-elle imposée par sa place, ou choisie ?
- **Défaut** : choisie, parmi ces 8 seulement, chacune montrée avec son motif. Le créateur choisit la sienne à la création ; qui rejoint reçoit la première couleur libre dans l'ordre du GDD, puis en change dans la salle d'attente parmi les couleurs libres, jusqu'au lancement. Une couleur est unique dans le salon : si deux joueurs demandent la même, le serveur la laisse au premier arrivé et répond `colorTaken` au second, qui garde la sienne ; le client le lui dit. Les bots prennent les couleurs libres dans l'ordre du GDD. La couleur suit le joueur, pas sa place : un départ ne décale plus les couleurs des autres. Elle ne figure que dans la vue du salon (déjà publique), jamais dans la vue de partie : ni le brouillard ni le placement secret n'en disent plus.

## Écarts entre le brief initial et le GDD

Le GDD fait foi. Pour mémoire : le brief donne aux forêts un bonus de défense de +30 à +50 % (GDD : ×1,4), fixe la victoire à 75 % (GDD : seuil dégressif 75/60/50 %) et cite des tours de guet (écartées par le GDD).
