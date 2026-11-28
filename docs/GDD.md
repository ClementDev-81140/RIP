# RIP : document de design

28 novembre 2026

## Vision et identité

RIP est un jeu de stratégie en ligne sur navigateur, pour 2 à 8 joueurs, où l'on conquiert le territoire autour de Vaour (Tarn) en combinant l'expansion organique d'OpenFront et la manœuvre de bataillons de War March One. Tous les chiffres de ce document sont des points de départ à régler en test.

| Élément | Décision |
| --- | --- |
| **Joueurs** | 2 à 8, plus des bots (remplissage et mode solo/entraînement) |
| **Carte** | Vaour seul, environ 3,5 km × 3,5 km, données OpenStreetMap et relief réels |
| **Position de Vaour** | Au centre de la carte, gros pôle économique et enjeu de la partie |
| **Ton** | Abstrait et contemporain, indépendant de l'époque (voir packs d'époque) |
| **Victoire** | Un seul gagnant, même avec des alliances |
| **Public** | Parties entre amis ou salons privés d'abord, aucune option de partie au départ |

### Deux couches qui se complètent

| | Expansion (clic) | Bataillons |
| --- | --- | --- |
| Rôle | Masse, croissance, tenir le terrain | Précision, vitesse, coups décisifs |
| Mouvement | Le front avance de proche en proche | Libre sur les routes, peut partir loin |
| Coût | Troupes de la réserve | Troupes + Argent, plus un entretien |
| Spécialité | Absorber le terrain neutre | Couper une route, assiéger, encercler, faire des raids |

Le front d'expansion ne peut pas franchir un village ennemi tenu ni une rivière sans pont, alors qu'un bataillon peut assiéger ce village. Aucune unité ne franchit une rivière sans pont (bataillons comme poussées d'expansion). Il faut donc les deux pour gagner.

## Horloge et modes de jeu

Les deux modes partagent exactement les mêmes règles : tout est exprimé en tours, seule l'horloge change. Une partie dure 36 tours.

| | Temps réel | Tour par tour asynchrone |
| --- | --- | --- |
| 1 tour | environ 30 secondes | 1 heure, de 8h à 22h |
| Durée d'une partie | environ 18 minutes | environ 2,5 jours (nuit gelée de 22h à 8h) |
| Résolution | Simulation serveur continue | Tous les joueurs planifient, résolution simultanée à l'heure pile |
| Ordres | Modifiables en direct (posture, itinéraire) | Préparés à l'avance, durables : un ordre continue tant qu'on ne le change pas |
| Après une absence | Bot gardien après 60 s | Bot gardien après 3 tours sans connexion |

### Résolution d'un tour

- Le tour est découpé en 60 micro-ticks. Les bataillons bougent en même temps, et un contact se déclenche quand deux ennemis sont à 1 cellule l'un de l'autre.
- Les changements de pacte s'appliquent avant les combats du tour.
- En asynchrone, le joueur voit en se connectant un rejeu accéléré des 60 micro-ticks du tour écoulé.
- Un joueur n'est jamais obligé d'agir à chaque tour : ses ordres en cours continuent.
- Une option de hasard (±10 % sur les pertes d'un tour) est active par défaut et désactivable pour un mode tournoi.

## Départ, économie et expansion par clic

Chaque joueur place un QG où il veut autour de Vaour, en secret et simultanément, à au moins 800 m à 1 km d'un autre QG. Le QG ne se construit qu'une fois et se capture ensuite chez les autres.

### Départ d'un joueur

| Ressource | Valeur |
| --- | --- |
| Troupes en réserve | 150 |
| Argent | 200 |
| Territoire | environ 60 cellules autour du QG |
| Poussées d'expansion simultanées | 2 |

La grille fait des cellules d'environ 25 m, soit environ 140 × 140 = 19 600 cellules sur la carte.

### Troupes

- Production par tour = 0,04 par cellule, plus le bonus des lieux, plus celui du QG.
- Bonus des lieux : hameau +3, village +6, bourg +12, **Vaour +25**, QG +10.
- Plafond de réserve = 200 + 2 par cellule + 50 par lieu. La production est multipliée par (1 − réserve ÷ plafond) : elle ralentit près du plafond et pousse à dépenser.
- Chaque lieu a sa propre **garnison** (hameau 20, village 40, bourg 80, Vaour 150, QG 200), qui se reconstitue de 10 % par tour tant qu'il est ravitaillé et hors contact.

### Argent

| Source | Revenu par tour |
| --- | --- |
| QG | +5 |
| Hameau / village / bourg | +2 / +4 / +8 |
| **Vaour** | +20 |
| Ferme ou lieu-dit réel | +1 |
| Route reliant deux de tes lieux | +0,15 par cellule de route |

L'Argent paie les bâtiments, le recrutement et l'entretien des bataillons. Sans Argent, les bataillons s'affaiblissent progressivement (moral et effectif).

### Expansion par clic

- Le joueur clique sur un secteur voisin de son territoire (neutre ou ennemi) et règle le **pourcentage de sa réserve** à engager (10 / 25 / 50 / 100 %). Ces troupes ne défendent plus.
- Coût en troupes par cellule neutre : route 0,5, plaine 1, forêt ou forte pente 2, rivière impossible sans pont.
- Une cellule ennemie coûte 2 fois plus, plus les troupes qui la défendent.
- Une poussée capture 40 cellules par tour au maximum. Le joueur a 2 poussées simultanées au départ, et 4 avec deux postes de commandement.
- Une poussée ne franchit pas un village ennemi tenu, une rivière sans pont, ni le territoire d'un allié.
- Les troupes d'une poussée forment une levée : attaque et défense à ×0,6 face aux bataillons.
- Un territoire sans bataillon se défend avec sa densité de troupes : coût de capture = 2 × le coût du terrain + la densité locale de défense.

## Bâtiments et structures légères

On construit où l'on veut sur son propre territoire. Trois freins évitent l'empilement : un espacement minimum de 6 cellules (150 m) entre bâtiments, un coût multiplié par 1,5 à chaque exemplaire du même type, et une durée de construction. Il n'y a pas de mairie : la diplomatie est ouverte dès le début.

### Bâtiments lourds (construction classique)

Le joueur choisit l'emplacement et le chantier avance tout seul. Les coûts sont ceux du premier exemplaire.

| Bâtiment | Coût (Argent) | Durée (tours) | Effet |
| --- | --- | --- | --- |
| Marché | 80 | 3 | +6 Argent/tour, +3 par marché relié par route (max +9) |
| Ferme | 70 | 2 | +4 troupes/tour, plafond de réserve +40 |
| Dépôt | 100 | 3 | Entretien des bataillons proches −30 %, étend le ravitaillement |
| Camp de troupes | 150 | 3 | Permet de recruter, −20 % de coût de recrutement, niveau 2 : bataillons de 150 hommes au maximum |
| Atelier | 220 | 4 | Débloque génie et artillerie |
| Poste de commandement | 200 | 4 | +1 poussée simultanée (maximum 2 postes) |

### Structures légères (construites par le génie)

Le génie les construit sur place, sans passer par un village, sur terrain neutre ou sur son propre territoire, jamais sur un territoire ennemi tenu. Il reste sur place pendant toute la construction. La vitesse est proportionnelle à sa part dans le bataillon, et les durées ci-dessous sont celles d'un bataillon de génie pur de 100 hommes. L'Argent est dépensé au lancement.

| Structure | Coût (Argent) | Durée (tours) | Effet |
| --- | --- | --- | --- |
| Poste fortifié | 90 | 2 | +50 % de défense dans un rayon de 3 cellules |
| Barrage routier | 40 | 1 | −60 % de vitesse sur la route |
| Mur en bois | 60 par segment | 2 | +40 % de défense au siège, fragile face à l'artillerie |
| **Pont** | 120 | 3 | Rend une rivière franchissable (si les deux rives sont accessibles) |

Un chantier attaqué s'interrompt. Les ponts réels de Vaour existent déjà sur la carte. Un pont tenu relie deux zones et évite qu'une poche soit coupée. Un pont sans garde peut être pris par un simple éclaireur.

### Destruction et terre brûlée

- **Indestructibles** : le QG. Les lieux se capturent mais ne disparaissent jamais.
- **Bâtiments lourds** : on perd 1 niveau (sur 3) tous les 2 tours de démolition. La démolition est interruptible si l'ennemi reprend le lieu. À zéro, le bâtiment devient une ruine, reconstruite à moitié prix.
- **Structures légères** : elles tombent en 1 à 2 tours.
- Un lieu capturé change de main avec ses bâtiments à un niveau en moins, sauf si le propriétaire les a rasés avant de partir. On ne peut pas tout raser en un tour : il faut décider tôt de ce qu'on sacrifie.

### Solidité des structures

| Structure | Solidité |
| --- | --- |
| Barrage routier | 60 |
| Mur en bois (par segment) | 100 |
| Poste fortifié | 150 |
| Pont | 200 |
| Bâtiment lourd | 200 par niveau |

## Bataillons, vision et ravitaillement

Un bataillon compte 100 hommes au maximum (150 avec un camp de niveau 2). Sa composition se règle par curseurs entre cinq types. Il avance à la vitesse de son composant le plus lent, sauf si le joueur détache un sous-groupe. Le recrutement se fait par boutons +/− par type, à maintenir pour ajouter en rafale, avec une jauge de troupes engagées.

### Types et coûts (par homme)

| Type | Troupes | Argent | Entretien/tour | Vitesse route / plaine / forêt (cellules/tour) | Vision (cellules) |
| --- | --- | --- | --- | --- | --- |
| Infanterie | 1 | 0,5 | 0,1 | 20 / 10 / 5 | 4 |
| Cavalerie | 1 | 2 | 0,3 | 35 / 18 / 6 | 5 |
| Éclaireurs | 1 | 1,5 | 0,2 | 30 / 20 / 10 | 8 |
| Génie | 1 | 1,5 | 0,2 | 15 / 8 / 4 | 3 |
| Artillerie | 1 | 4 | 0,4 | 8 / 3 / ne passe pas en forêt ni sur pente | 3 |

Le génie et l'artillerie sont verrouillés tant qu'il n'y a pas d'atelier. L'infanterie traverse la carte en route en environ 7 tours : les premiers contacts arrivent vers le tour 5 à 8.

### Vision

- On voit uniquement par ses troupes et par celles de ses alliés (partage permanent). Pas de bâtiment de vision, pas de rayon passif autour du territoire.
- Plus une position est haute, plus elle voit loin, en continu avec l'altitude (jusqu'à +100 % de portée).
- Les forêts divisent par deux la vision ennemie.
- Un secteur sans troupes est aveugle : garder un éclaireur ou une petite garnison aux points sensibles est une vraie dépense.

### Territoire coupé

Une cellule qui n'est plus reliée à un de tes lieux (village, bourg ou QG) par du territoire contigu ou une route tenue perd 10 % de sa production par tour, puis bascule en neutre au bout de 5 tours. C'est ce qui rend les ponts, les carrefours et les encerclements importants.

### Capture par les bataillons

Un bataillon qui tient une zone ennemie pendant un tour entier la capture sur un rayon de 2 cellules, si elle n'a ni garnison ni bataillon adverse. Ces cellules sont coupées du ravitaillement et reviennent en neutre après 5 tours, sauf si l'expansion les relie. C'est ce qui donne un rôle aux raids de cavalerie.

### Ravitaillement et renforts

- Hors ravitaillement (loin du territoire relié ou d'un dépôt, ou sans Argent pour l'entretien) : désorganisation, jusqu'à −30 % d'attaque et de défense, pas de renforts.
- À moins de 3 cellules d'un camp de troupes, un bataillon récupère 20 hommes par tour (troupes plus Argent).
- Deux bataillons sur la même cellule peuvent fusionner, dans la limite de 100 ou 150 hommes. L'expérience est alors perdue de moitié (moyenne pondérée moins 50 %).

## Combat

Le combat est lisible et peu aléatoire : le joueur peut estimer qui gagne, mais le résultat n'est pas écrit d'avance (±10 % sur les pertes d'un tour, désactivable). Le temps réel et le tour par tour utilisent la même simulation.

### Résolution

- Un contact se déclenche à 1 cellule d'écart. Le combat continue chaque tour tant que les deux camps restent au contact.
- Pertes du camp A par tour = 0,20 × Puissance de B ÷ Défense de A.

```latex
\text{Pertes}_A = 0{,}20 \times \frac{\text{Puissance}_B}{\text{Défense}_A}
```

- Puissance = somme (hommes × attaque du type × modificateurs). Défense = moyenne pondérée de la composition × modificateurs.
- La supériorité numérique compte beaucoup : 2 contre 1 gagne en 2 tours en perdant environ 15 %, alors que 100 contre 100 se détruisent mutuellement (environ 20 % par tour de chaque côté). Cela pousse à concentrer ses forces.

### Caractéristiques par type (par homme)

| Type | Attaque | Défense | Particularité |
| --- | --- | --- | --- |
| Infanterie | 1,0 | 1,0 | Référence, bonus de défense en forêt et en position tenue |
| Cavalerie | 1,5 à la charge, 0,8 ensuite | 0,7 | Attaque ×0,6 en forêt, poursuit très bien |
| Éclaireurs | 0,5 | 0,5 | Se désengagent sans pertes |
| Génie | 0,4 | 0,6 | Dégâts élevés contre les structures (voir Sièges) |
| Artillerie | 2,0 | 0,3 | Portée 3 cellules, doit voir sa cible, dégâts élevés contre les structures |

Trois contres : la cavalerie écrase l'artillerie et les éclaireurs, l'infanterie retranchée résiste à la cavalerie, l'artillerie punit les unités qui tiennent une position (×1,5).

### Postures

| Posture | Attaque | Défense | Effet |
| --- | --- | --- | --- |
| Marche (en mouvement) | ×0,8 | ×0,8 | Une colonne en route est vulnérable |
| Charge | ×1,4 le 1er tour de contact, ×1,1 ensuite | ×0,8 | Bonus perdu contre une cible retranchée |
| Tenir | ×0,8 | ×1,3, +10 % par tour tenu (max +30 %) | Le bataillon ne bouge pas |
| Retraite | 0 | ×1,0 | Rompt le contact vers un lieu choisi |

- **Retraite** : tir de poursuite à 15 % des pertes normales, doublé face à de la cavalerie, annulé si le bataillon est plus rapide ou en forêt. Impossible si encerclé ou face à une rivière sans pont.
- **Seuil de repli** réglable (40 % par défaut). **Déroute** à 25 % d'effectif : ordres bloqués, repli automatique vers le lieu ami le plus proche, attaque ×0,5.
- **Échec de charge** : une charge contre une cible retranchée (forêt, poste fortifié, position tenue depuis 2 tours ou plus) subit ×2 de pertes pour la cavalerie et ×1,5 pour l'infanterie. Un avertissement s'affiche avant de valider l'ordre, mais seulement si l'ennemi est visible.

### Terrain et largeur de front

| Terrain | Défense | Largeur de front (hommes qui combattent) |
| --- | --- | --- |
| Plaine | ×1,0 | 120 |
| Route | ×1,0 | 60 |
| Forêt | ×1,4 (vision ennemie réduite de moitié) | 70 |
| Crête / pente | ×1,3 | 90 |
| Lieu bâti | ×1,3 | 80 |
| Pont | ×1,0 | 30 |
| Poste fortifié (rayon 3) | ×1,5 en plus | |

La largeur de front fait des ponts des goulets : seuls 30 hommes par camp combattent. Les alliés qui partagent une cellule partagent aussi cette largeur.

### Situations spéciales

- **Flanc** : attaqué depuis au moins deux directions, le bataillon subit ×1,3 de pertes.
- **Embuscade** : attaquer sans avoir été vu donne ×1,5 d'attaque au premier contact.
- **Expérience** : une victoire donne +5 % d'attaque au bataillon (maximum +20 %).
- **Pas de prisonniers** : les soldats en déroute sont tués.

### Artillerie

- Portée de 3 cellules, aucune riposte tant que personne n'atteint sa position.
- Il lui faut une cible visible par elle ou par un allié. Un tir sans cible vue fait 30 % des dégâts.
- Escortée par au moins 30 % d'autres types, elle ne reçoit que 40 % des pertes de sa part. Seule, elle en reçoit 150 % : très vulnérable.
- Elle ne se déplace que sur route et en plaine (3 cellules par tour en plaine), jamais en forêt ni sur pente.

### Sièges

1. Amener des troupes sur la cellule du lieu.
2. Détruire la garnison.
3. Tenir la cellule un tour : le lieu change de main avec ses bâtiments à un niveau en moins, et les cellules autour (rayon 4) passent au vainqueur si elles ne sont pas défendues.

Le mur en bois ajoute ×1,4 à la défense du lieu tant qu'il tient. Le QG (garnison 200, défense ×1,5) ne peut pas être pris par de l'infanterie seule : pas de rush de QG au début.

Dégâts par homme et par tour contre les structures : génie 1,0, artillerie 2,5, infanterie 0,3, cavalerie 0,1, éclaireurs 0,05. Cela fait 2 tours pour démolir un pont avec 100 génie.

### Ordres du joueur

Un ordre contient un itinéraire, une posture à l'arrivée, une condition de repli (rapport de force ou pertes) et un lieu de repli. L'interface affiche une estimation du rapport de force calculée uniquement sur ce que le joueur voit : sans vision, l'estimation est floue.

## Diplomatie

Les alliances sont libres et ouvertes dès le début, sans limite de nombre. Un pacte est facile à signer et coûteux à rompre : comme il n'y a qu'un gagnant, toute alliance est provisoire, et c'est le moteur du jeu. Les pactes sont publics.

### Trois états entre deux joueurs

| État | Attaque possible | Vision | Passage et ravitaillement |
| --- | --- | --- | --- |
| Sans pacte (défaut) | Oui, sans malus | Non | Non |
| Pacte de non-agression (PNA) | Non | Non | Non |
| Alliance | Non | Partagée en permanence | Oui |

Les pactes sont bilatéraux et non transitifs : l'allié de mon allié n'est pas mon allié. Une proposition est simplement « PNA » ou « Alliance », acceptée ou refusée par un bouton. Les changements de pacte s'appliquent avant les combats du tour.

### Sortir d'un pacte

| Sortie | Délai | Coût |
| --- | --- | --- |
| Alliance vers PNA | Immédiat : la vision est coupée, et les troupes alliées sur ton territoire ont 2 tours pour partir | Aucun |
| PNA vers sans pacte | Préavis de 2 tours sans attaque | Aucun |
| Rupture brutale (trahison) | Attaque possible dès ce tour | Malus ci-dessous |

### Malus de trahison (provisoires)

- Trahison d'un PNA : −15 % d'attaque et de défense pendant 2 tours.
- Trahison d'une alliance : −25 % pendant 3 tours.
- La victime gagne +15 % de défense pendant 2 tours, et tout le monde voit un événement public.
- Un badge « traître » (compteur) s'affiche à côté du nom du joueur.
- Impossible de refaire un pacte avec la même personne pendant 6 tours.

### Ce qui se partage entre alliés

- **Vision** en permanence, non transitive.
- **Libre passage** : traversée du territoire allié sans combat, avec ses routes et ses ponts.
- **Ravitaillement** dans le réseau allié. Pas de renforts dans un camp allié, et le territoire n'est pas relié par du territoire allié : une trahison peut faire s'effondrer une poche qui en dépendait.
- **Empilement** : des bataillons alliés peuvent partager une cellule. Ils défendent ensemble, les pertes se répartissent au prorata, et ils partagent la largeur de front.
- On ne peut ni capturer ni construire sur le territoire d'un allié, et ses lieux et son QG sont intouchables tant que l'alliance dure.
- **Échanges** : Argent avec 10 % de frais (plafond de 50 % du solde par tour), troupes de réserve avec 20 % de frais (plafond de 30 % de la réserve par tour). Pas de tribut ni de dons de bataillons au départ.

### Cas limites

- **Capture à plusieurs** : un lieu pris par des attaquants alliés revient à celui dont le bataillon occupe la cellule à la fin, avec le plus gros effectif. En cas d'égalité, c'est celui qui a infligé le plus de dégâts. Pas de cession de territoire entre joueurs.
- **Deux poussées vers la même cellule neutre** : le premier arrivé au micro-tick l'emporte.
- **Artillerie** : elle ne tire jamais sur un allié, et la relation du tour s'applique d'abord.
- **Cessez-le-feu en plein combat** : si deux joueurs en contact signent un PNA, leurs bataillons se séparent d'une cellule, sans tir de poursuite.
- **Seuil de victoire** : seuls ton territoire et tes QG comptent, le territoire d'un allié ne t'aide pas à gagner.

### Communication

Pas de chat texte, comme dans OpenFront : uniquement des emojis et des phrases préenregistrées, ce qui supprime la modération.

| Catégorie | Exemples |
| --- | --- |
| Diplomatie | « Alliance ? », « Pacte de non-agression ? », « Merci », « Désolé », « Trêve » |
| Ordres | « Attaque ici », « Défends ici », « Rejoins-moi », « Replie-toi » |
| Alertes | « Il est trop fort, unissons-nous », « Je me fais attaquer », « Il va gagner » |
| Économie | « Envoie de l'Argent », « Envoie des troupes », « Je t'envoie des ressources » |
| Réactions | 👍 👎 😂 😡 🤝 🗡️ ⏳ |

Les pings sur la carte sont visibles des alliés seulement, limités à 1 toutes les 5 secondes en temps réel ou 3 par tour en asynchrone. En asynchrone, une proposition de pacte reste valable 3 tours, avec une seule proposition par cible tous les 2 tours.

### Information publique

- Matrice des relations (qui est en pacte avec qui) avec le compteur de trahisons.
- Journal d'événements public : alliances formées ou rompues, lieu capturé, QG pris.
- Alerte quand un joueur atteint 85 % puis 95 % du seuil de victoire en cours.
- Prochain palier de victoire et temps restant toujours affichés.

### Inactifs et bots

- Un joueur déconnecté est remplacé par un **bot gardien** (60 s en temps réel, 3 tours en asynchrone). Il exécute les ordres en cours, défend, honore les pactes, n'attaque jamais et ne trahit jamais. Le joueur reprend la main en revenant.
- Le partenaire d'un inactif peut sortir du pacte sans préavis et sans malus.
- **Bots de jeu** (solo, entraînement, remplissage), signalés comme tels, avec quatre personnalités : pacifiste, opportuniste (trahit près d'un seuil de victoire), belliqueux, stratège (forme des coalitions contre le leader). La difficulté règle la qualité du jeu militaire, pas leur honnêteté.

## Victoire et fin de partie

Il n'y a qu'un seul gagnant. Le seuil de territoire à contrôler baisse au fil de la partie, pour éviter les blocages, et un classement départage les parties qui vont à leur terme.

### Seuil dégressif

Les seuils sont calés sur la durée de la partie, donc identiques dans les deux modes. Pour 36 tours :

| Période | Territoire contrôlable à posséder | Tours |
| --- | --- | --- |
| 0 à 50 % de la partie | 75 % | 1 à 18 |
| 50 à 75 % | 60 % | 19 à 27 |
| 75 à 100 % | 50 % | 28 à 36 |
| Fin | Classement : territoire, QG tenus, villages, Vaour | |

Posséder tous les QG gagne à tout moment. Seuls le territoire et les QG du joueur comptent, jamais ceux d'un allié.

### Élimination

- Un joueur est éliminé quand il n'a plus de territoire. Perdre son QG n'élimine pas : le QG est un trophée, qui donne à son propriétaire un bonus permanent de production et de recrutement, et se transfère à celui qui le capture.
- **Dernier souffle** : sans territoire, le joueur reste en jeu tant qu'il a au moins un bataillon vivant, et peut reprendre son QG ou un autre lieu. Cet état dure 3 tours au maximum, même sous la protection d'un allié.
- Un joueur éliminé voit la partie en spectateur.

## Rendu visuel et interface

Le rendu s'inspire de War March One : fond sombre, plat et très épuré, presque sans texte, avec une seule couleur d'accent claire. Vue de dessus en 2D, avec une légère inclinaison optionnelle de la caméra pour faire ressortir le relief et le volume des bâtiments, sans mode « vol ». Les routes et le relief ci-dessous sont des hypothèses faute de capture de la carte de campagne. Les captures de référence sont dans `docs/refs/`.

### Couches, de bas en haut

| Couche | Rendu |
| --- | --- |
| Fond | Anthracite (autour de #232120), masses grises en bordure avec contour sombre et légère ombre portée |
| Relief | Ombrage doux et courbes de niveau très discrètes, les crêtes doivent se lire d'un coup d'œil |
| Forêts | Nuage de points vert-gris désaturés, sans aplat (la Grésigne se lit tout de suite) |
| Rivières et ponts | Rivières en ligne bleu-gris sobre, ponts en trait clair |
| Routes | Traits clairs en trois épaisseurs (principale, secondaire, chemin), plus lumineux que le terrain : c'est le héros visuel |
| Territoires | Zones plates semi-transparentes à la couleur du joueur, contour net. Hachures pour les cellules coupées du ravitaillement pendant leurs 5 tours |
| Lieux et bâtiments | Blocs gris extrudés avec ombre portée, silhouette propre à chaque bâtiment, liseré de la couleur du joueur à la base |
| Structures légères | Traits fins : mur en bois en ligne épaisse formant un enclos, barrage barré, poste fortifié en petit bloc entouré, pont en trait clair |
| Bataillons | Blocs de points, un point par homme |
| Ordres | Courbes en pointillé blanc avec flèche, marqueur circulaire aux points de passage, marqueur de posture à l'arrivée |
| Brouillard | Voile sombre sur ce que ni le joueur ni ses alliés ne voient, dernières positions connues en grisé, halo plus large sur les hauteurs |

### Bataillons : un point par homme

Un bataillon de 100 hommes est un bloc de 100 points. La composition se voit directement, avec des sous-blocs par type, et les points disparaissent au fil des pertes : on voit la bataille se vider, sans barre de vie. L'expérience peut se montrer par un fin liseré. En vue stratégique, les blocs sont remplacés par une icône pour ne pas surcharger l'écran.

Types d'unités en formes géométriques : infanterie rond, cavalerie triangle, éclaireurs losange, génie hexagone, artillerie carré.

### Couleurs des joueurs

Les couleurs des joueurs sont très saturées et lumineuses, donc toujours plus vives que n'importe quel élément du décor. Les forêts restent dans des tons ternes et sombres, pour qu'aucun joueur ne soit confondu avec elles.

| Joueur | Couleur | Remarque |
| --- | --- | --- |
| 1 | Rouge vif | Comme la capture |
| 2 | Bleu vif | Comme la capture |
| 3 | Jaune | Bien visible sur fond sombre |
| 4 | Orange | À distinguer du rouge et du jaune par le motif |
| 5 | Violet | |
| 6 | Cyan | À distinguer du bleu par le motif |
| 7 | Menthe / turquoise (autour de #2EE6A6) | Distinct du cyan et du vert citron |
| 8 | Vert citron lumineux | Jamais le vert des forêts |

Pour les daltoniens, la couleur est doublée d'une variation de forme des points (rond plein, carré, anneau, losange) ou d'un liseré sur les bords du territoire. Les couleurs des joueurs sont indépendantes du pack d'époque.

### Couleur de marque et logo

Le magenta `#FF00FF` est la couleur de marque de RIP. Il est réservé à la marque et n'est jamais une couleur de joueur. On l'utilise avec parcimonie dans les menus (petits accents, soulignements, état actif), jamais sur la carte de jeu. La couleur d'accent principale de l'interface reste le blanc cassé du bouton de validation du tour.

Le logo retenu est l'idée n°2 des pistes (cercle, losange au sommet, village sur ses champs, lettres « RIP » en blanc cassé), avec le losange en magenta à la place du rouge. Les pistes sont dans `docs/refs/branding/`. Une version vectorielle (SVG) reste à produire, avec une variante compacte pour le favicon.

### Interface

Carte plein écran avec un HUD minimal et des panneaux à la demande, dans le style de la barre basse de War March One (boutons arrondis gris foncé, pictogramme et libellé en capitales condensées, un seul style de typographie).

- **En haut à gauche** : le tour ou le chrono. **En haut à droite** : le menu. Les points de victoire (score de territoire) s'affichent à côté du chrono.
- **En haut** : troupes, Argent et seuil de victoire en cours avec le temps restant.
- **À gauche** : liste des bataillons. **À droite** : diplomatie (matrice des relations, roue de messages).
- **Barre basse** : outils à gauche, types de bataillon au centre avec un compteur par type (grisés et cadenassés sans atelier), actions à droite.
- **Gros bouton blanc cassé** : valide le tour en asynchrone, sur le modèle du bouton FIGHT.
- **Jauge de troupes** en bas à droite : réserve, plafond et part engagée en expansion, avec coche de validation.
- **Recrutement** : panneau avec une ligne par type, effectif, coût Troupes + Argent et boutons +/− à maintenir pour ajouter en rafale.
- **Au survol d'un ennemi visible** : estimation du rapport de force.
- **Pas d'arbre d'améliorations**, mais la place est laissée dans l'interface si on en ajoute un plus tard.

### Packs d'époque

Les règles sont écrites en rôles fixes (l'infanterie est polyvalente, le génie construit et démolit, le marché produit de l'Argent). Un pack d'époque est interchangeable : il contient les noms, les icônes, la palette de décor, de petits modificateurs de statistiques et la version évoluée de chaque bâtiment. Un seul pack contemporain au départ, mais la structure est prévue dès maintenant.

## Valeurs à régler en test et questions ouvertes

Rien de ce document n'a été testé : les chiffres donnent la forme de la partie, pas son équilibre. Les paramètres doivent rester des valeurs modifiables (hasard, seuils, coûts, durées), pour ne pas fermer la porte à des options de partie plus tard.

### Valeurs à régler en priorité

| Sujet | Ce qu'il faut vérifier |
| --- | --- |
| Durée d'une partie | 36 tours : trop court sur 3,5 km, ou bien ? En temps réel, 30 secondes par tour est-il jouable ? |
| Vaour | +25 troupes et +20 Argent par tour : zone de roi trop forte ? |
| Vitesse de l'expansion | 40 cellules par tour au maximum, 2 poussées au départ |
| Formule de combat | 0,20 × Puissance ÷ Défense : les parties sont-elles décidées trop vite ? |
| Largeur de front des ponts | 30 hommes par camp : goulets trop forts ? |
| Vision partagée entre alliés | Alliance précoce trop avantageuse ? |
| Malus de trahison | −15 % / −25 %, sursaut du trahi +15 %, rancune de 6 tours (à voir) |
| Coûts de construction | Facteur 1,5 par exemplaire, espacement de 6 cellules |
| Entretien des bataillons | Une armée trop chère freine-t-elle trop le jeu ? |
| Hasard | ±10 % sur les pertes d'un tour, désactivable |

### Hypothèses faites sans confirmation

- Un bataillon plafonné à 100 hommes (150 avec un camp de niveau 2), ce qui peut faire beaucoup de bataillons en fin de partie.
- Un joueur éliminé devient spectateur.
- Le bonus du QG (production de troupes et vitesse de recrutement) n'est pas chiffré : à définir.
- Les routes et le relief du rendu sont des hypothèses, en attente d'une capture de la carte de campagne de War March One.
- La liste précise des lieux de la carte (hameaux, fermes, ponts réels autour de Vaour) reste à tirer d'OpenStreetMap.

### Questions ouvertes

- Le bonus permanent du QG capturé : quelle forme, et quelle valeur ?
- Les points de victoire (le second compteur de l'interface) : comment sont-ils calculés (territoire seul, ou aussi lieux et QG) ?
- Les quatre bots : quel niveau de difficulté par défaut pour le mode solo ?
- Les parties publiques avec matchmaking, ou seulement des salons privés par lien ?
- Un deuxième pack d'époque : lequel, et quand ?

### Options écartées pour l'instant

Brouilleur, tour de guet, radio, infirmerie, mairie, centre de négociation, ponts fortifiés ou piégés, tribut, dons de bataillons, ordres partagés, arbre d'améliorations, chat texte, objectifs neutres, victoire d'équipe, limite d'alliés. Aucune option de partie n'est active au départ.
