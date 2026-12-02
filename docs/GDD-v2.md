# RIP v2 — Document de design (damier de zones)

2026-12-01 · Clément

## Vision et principes

La v2 remplace la simulation à cellules de 25 m par un damier de zones de 100 m : un bataillon occupe une zone, et chaque rencontre est une décision que le joueur comprend. Ce document remplace `docs/GDD.md` pour la v2. Les valeurs marquées DÉFAUT sont des propositions à régler en jouant.

Pourquoi : les essais de la bêta ont montré des unités trop rapides, une expansion par clic incompréhensible, une carte sans rapport avec l'échelle d'un bataillon, un placement au centre fatal et 36 tours trop courts pour se développer.

- **Une zone, un bataillon** : l'échelle du jeu est celle d'un bataillon.
- **Des unités chères et précieuses** : on part avec 4 bataillons, chaque perte compte.
- **Un terrain solide** : bâti dense, fortes pentes et rivières bloquent le passage ; routes et ponts passent.
- **Une conquête simple** : entrer dans une zone vide la conquiert au tour suivant.
- **Une bataille qui dure** : à chaque tour, chaque camp choisit Attaquer, Tenir ou Fuir.
- **Des parties longues, sans limite de tours** : on a le temps de construire et de s'installer.
- **Simple à jouer** : une seule ressource (l'Argent), pas de réserve de troupes, pas d'expansion par clic.

## Carte et damier

La carte réelle (OpenStreetMap et IGN) est découpée en zones carrées de 100 m, chacune avec un seul type de terrain dérivé des données réelles ; rien n'est inventé. Les 4 voisines d'une zone (nord, sud, est, ouest) sont les seules adjacentes : pas de diagonale.

| Carte | Côté | Zones | Joueurs |
|---|---|---|---|
| Vaour | 3,5 km | 35 × 35 = 1 225 | 2 à 8 |
| Saint-Antonin-Noble-Val | 2 km | 20 × 20 = 400 | 2 à 4 |
| Forêt de la Grésigne | 2 km | 20 × 20 = 400 | 2 à 4 |

### Type d'une zone

Chaque zone prend le premier type qui s'applique dans cet ordre (DÉFAUT, seuils à ajuster d'après des statistiques de la vraie carte) :

| Ordre | Type | Règle de dérivation | Passage |
|---|---|---|---|
| 1 | Pont | contient une cellule de pont réel | oui, front de 30 hommes |
| 2 | Rivière | au moins 25 % d'eau (rivière ou canal) | non, sauf par un pont |
| 3 | Lieu | contient un lieu OSM (hameau, village, bourg, lieu clé) | oui |
| 4 | Bâti dense | au moins 40 % de bâtiments | non, sauf si une route le traverse |
| 5 | Escarpé | dénivelé d'au moins 40 m dans la zone | non, sauf si une route le traverse |
| 6 | Forêt | au moins 50 % de forêt | oui |
| 7 | Colline | dénivelé de 15 à 40 m | oui |
| 8 | Route | une route principale ou secondaire la traverse | oui |
| 9 | Plaine | tout le reste | oui |

- **Les routes passent partout sauf sur l'eau** : une zone de bâti dense ou escarpée traversée par une route reste franchissable (c'est une rue ou un col). Elle garde son type pour la défense.
- **Le génie peut bâtir un pont** sur une zone de rivière qui a deux rives accessibles.
- **Un ruisseau ou un fossé ne bloque pas.**

### Garanties à vérifier par le générateur

- Chaque position de départ (voir la section Joueurs) est reliée à toutes les autres par des zones franchissables, sans pont à construire.
- Les zones infranchissables ne dépassent pas environ 25 % de la carte ; sinon le générateur le signale.
- Le rapport donne, par carte, le nombre de zones de chaque type, les lieux, les ponts et la longueur du chemin le plus court entre deux positions de départ.

### Terrain et défense

| Type | Défense | Largeur de front (hommes qui combattent) | Remarque |
|---|---|---|---|
| Plaine | ×1,0 | 120 |  |
| Route | ×1,0 | 60 |  |
| Forêt | ×1,4 | 70 | La vision ennemie y est réduite |
| Colline | ×1,3 | 90 | +1 zone de vision depuis la colline |
| Lieu | ×1,3 | 80 | Garnison, production (voir Conquête) |
| Bâti dense (traversé par une route) | ×1,3 | 60 |  |
| Escarpé (traversé par une route) | ×1,3 | 60 |  |
| Pont | ×1,0 | 30 | Goulet : seuls 30 hommes par camp combattent |

## Joueurs, départ et placement

Chaque carte a des positions de départ prédéfinies, équilibrées et réparties ; se mettre au centre n'est plus possible. Le joueur choisit une position libre dans la salle d'attente (premier arrivé, premier servi), ou la tire au sort.

- **Positions** : autant que le nombre de joueurs maximal de la carte (8 sur Vaour, 4 sur les cartes de 2 km), en anneau autour du centre, à égale distance les unes des autres, sur des types de terrain comparables (DÉFAUT : une zone de plaine ou de route, avec au moins un lieu à 4 zones ou moins). Le générateur les calcule et les contrôle.
- **Visibles de tous** : le placement n'est plus secret, puisque les positions sont connues.
- **Le QG** occupe la zone de départ ; il ne se reconstruit pas et se capture ensuite chez les autres.

### Forces de départ (DÉFAUT)

| Élément | Valeur |
|---|---|
| Territoire | la zone du QG et ses 4 voisines : 5 zones |
| Bataillons | 4, placés sur la zone du QG : 2 d'infanterie de 100 hommes, 1 de cavalerie de 50, 1 d'éclaireurs de 30 |
| Argent | 200 |
| Garnison du QG | 200 hommes, défense ×1,5 |

Un joueur qui ne bouge pas garde donc son QG et ses 4 bataillons ; il n'est plus balayé dans les premiers tours.

## Tour et rythme

Les deux modes partagent les mêmes règles : tout est exprimé en tours, seule l'horloge change, et il n'y a pas de limite de tours.

|  | Temps réel | Asynchrone |
|---|---|---|
| Durée d'un tour | 15, 30, 60 (DÉFAUT) ou 120 s, au choix à la création | 1 heure, de 9 h à 22 h (Europe/Paris), nuit gelée |
| Durée d'une partie | libre : de 1 h à plusieurs heures, avec sauvegarde et reprise | plusieurs jours |
| Ordres | modifiables en direct | préparés à l'avance, durables |
| Après une absence | bot gardien après 60 s | bot gardien après 3 tours |

### Les ordres

- Un **ordre de déplacement** donne une destination (et éventuellement des points de passage). Le serveur calcule le chemin le moins cher, zone par zone. L'ordre continue d'un tour à l'autre jusqu'à l'arrivée : un joueur n'est jamais obligé d'agir à chaque tour.
- Chaque ordre porte une **posture à l'arrivée** (Attaquer, Tenir) et une **condition de fuite automatique** (seuil de pertes, 40 % par défaut).
- Les autres ordres sont : recruter, construire, démolir, fusionner, détacher, choisir Attaquer / Tenir / Fuir dans une bataille, et les ordres de diplomatie.

### Résolution d'un tour

1. Les changements de pacte s'appliquent.
2. Les chantiers avancent, les recrues arrivent, l'Argent est encaissé.
3. Les bataillons se déplacent **pas par pas** : au pas 1, tous font leur première étape en même temps, puis au pas 2, etc. (jusqu'à 8 pas pour la cavalerie). Un bataillon qui entre dans une zone où se trouve un ennemi s'y arrête : c'est un contact.
4. L'artillerie tire.
5. Chaque zone disputée résout un tour de bataille avec les choix des deux camps.
6. Les zones passent à leur nouveau propriétaire (effet au tour suivant), le ravitaillement et le territoire coupé sont recalculés, la victoire est vérifiée.

En cas d'égalité au même pas (deux ennemis qui entrent dans la même zone vide, ou qui échangeraient leurs zones), la bataille a lieu dans la zone du plus lent ; à vitesse égale, le hasard du serveur décide. Une option de hasard (±10 % sur les pertes) est active par défaut et désactivable.

## Bataillons

Un bataillon compte au plus 100 hommes (150 avec un camp de niveau 2) et se compose par curseurs entre cinq types ; il occupe une seule zone. Il avance à la vitesse de son composant le plus lent, sauf si le joueur détache un sous-groupe. Au plus 3 bataillons d'un même joueur (ou de ses alliés) par zone.

### Types, coûts et vitesses (DÉFAUT)

| Type | Coût par homme (Argent) | Points de mouvement par tour | Vision (zones) | Attaque | Défense | Particularité |
|---|---|---|---|---|---|---|
| Infanterie | 1,5 | 4 | 2 | 1,0 | 1,0 | Référence, bonus de défense en forêt et en position tenue |
| Cavalerie | 4 | 8 | 3 | 1,5 à la charge, 0,8 ensuite | 0,7 | Attaque ×0,6 en forêt, poursuit très bien |
| Éclaireurs | 3 | 6 | 4 | 0,5 | 0,5 | Se désengagent sans pertes |
| Génie | 3 | 3 | 1 | 0,4 | 0,6 | Construit les structures légères, dégâts élevés contre les structures |
| Artillerie | 8 | 2 | 1 | 2,0 | 0,3 | Portée 2 zones, voir Bataille |

Le génie et l'artillerie sont verrouillés tant qu'il n'y a pas d'atelier. La vision d'un bataillon est celle de son type le plus visionnaire qui fait au moins 20 % de l'effectif.

### Déplacement par type et par terrain

Entrer dans une zone coûte des points de mouvement (PM) selon son type ; un bataillon enchaîne les zones tant qu'il a assez de PM, et **le premier pas est toujours permis** même s'il coûte plus que ses PM. Les PM non dépensés ne se reportent pas.

| Terrain | Coût en PM | Note |
|---|---|---|
| Route, pont | 1 |  |
| Plaine, lieu, bâti dense ou escarpé traversé par une route | 2 |  |
| Forêt, colline | 4 | Cavalerie : ×1,5 |
| Rivière, bâti dense ou escarpé sans route | infranchissable |  |

L'artillerie ne passe que sur route, pont, plaine et lieu. Résultat pour l'infanterie : 4 zones par tour sur route, 2 en plaine, 1 en forêt ou en colline. Pour traverser Vaour (35 zones), il faut environ 9 tours par la route et 17 en plaine. L'interface affiche toujours le nombre de tours qu'il reste avant l'arrivée.

### Recrutement, renforts et fusion

- **Recruter** : au QG ou dans une zone avec un camp. Le coût est payé à l'ordre, le bataillon apparaît au tour suivant. Un camp réduit le prix de 20 %. Avant le premier camp, le QG permet de recruter.
- **Renforts** : un bataillon ravitaillé, hors bataille, dans la zone d'un camp ou à côté, récupère 10 hommes par tour, au prix de recrutement du camp (DÉFAUT).
- **Fusion** : deux bataillons de la même zone fusionnent dans la limite de l'effectif maximal ; l'expérience est alors perdue de moitié.
- **Pas d'entretien** : un bataillon ne coûte rien tant qu'il vit. Son prix d'achat est sa vraie valeur.

### Vision et brouillard

- On voit les bataillons ennemis uniquement par la vision de ses propres troupes et de celles de ses alliés. Le propriétaire de chaque zone est connu de tous.
- Les forêts divisent par deux la vision portée sur un bataillon qui s'y trouve ; une colline donne +1 zone de vision.
- Les bâtiments des autres joueurs ne se voient que dans les zones visibles à la fin du tour.
- Une zone sans troupes est aveugle : garder un éclaireur aux points sensibles est une vraie dépense.

## Conquête des zones

Un bataillon qui termine un tour seul dans une zone sans ennemi ni garnison la conquiert : elle devient à son joueur au tour suivant, et il peut y construire. Un bataillon qui ne fait que traverser une zone ne la conquiert pas.

| État d'une zone | Quand | Effets |
|---|---|---|
| Neutre | personne ne l'a prise | Ne rapporte rien ; une milice garde les lieux |
| À un joueur | conquise | Production, construction, ravitaillement ; bonus de défense de +15 % pour son propriétaire (DÉFAUT) |
| Disputée | deux joueurs hostiles ou plus ont des bataillons dedans, ou un bataillon affronte une garnison | Elle ne change pas de main tant que les batailles ne sont pas résolues |

### Zone disputée

- **Zone neutre disputée** : elle reste neutre jusqu'à ce qu'il ne reste qu'un camp ; celui-ci la conquiert alors (au tour suivant).
- **Zone d'un joueur disputée** : elle reste à son propriétaire tant que la bataille dure, avec son bonus de défense. Mais ses bâtiments sont ralentis : chantiers et effets à ×0,5 (DÉFAUT), et rien ne peut y être construit.
- Si l'attaquant reste seul vainqueur, la zone passe à lui au tour suivant, avec ses bâtiments à un niveau en moins (sauf s'ils ont été rasés avant). Si le défenseur reste seul, la zone reste à lui.

### Lieux et garnisons

Les lieux (hameau, village, bourg, lieu clé) ont chacun une garnison qui défend en position Tenir, même quand leur zone est neutre : hameau 20 hommes, village 40, bourg 80, lieu clé 150, QG 200. Un lieu neutre se prend donc par une bataille contre sa milice. La garnison d'un lieu qui appartient à un joueur se reconstitue de 10 % par tour tant qu'il est ravitaillé et hors bataille. Le QG (défense ×1,5) ne peut pas être pris par de l'infanterie seule : pas de rush de QG au début.

### Production et ravitaillement

- **Territoire coupé** : une zone qui n'est plus reliée à un de tes lieux ou à ton QG par une chaîne de tes zones voisines (ou par un pont ou une route que tu tiens) ne produit plus ; au bout de 5 tours elle redevient neutre. C'est ce qui rend les ponts, les carrefours et les encerclements importants, et les raids de cavalerie utiles.
- **Hors ravitaillement** : un bataillon qui n'est ni sur une zone reliée à ton réseau, ni à 3 zones ou moins d'un dépôt, est désorganisé (jusqu'à −30 % d'attaque et de défense) et ne reçoit pas de renforts.
- **Alliés** : on ne conquiert ni ne construit sur la zone d'un allié, et on est ravitaillé dans son réseau.
- **Propriétaires publics** : la couleur de chaque zone est connue de tous, même sous le brouillard.

## Bataille

Une bataille s'ouvre quand des bataillons de joueurs hostiles se trouvent dans la même zone, ou qu'un bataillon affronte une garnison. Elle dure plusieurs tours : à chaque tour, chaque camp choisit en secret et en même temps **Attaquer**, **Tenir la zone** ou **Fuir**, jusqu'à ce qu'il ne reste qu'un camp.

### Les trois choix

| Choix | Attaque | Défense | Effet |
|---|---|---|---|
| Attaquer | ×1,4 (cavalerie : 1,5 au premier tour de la bataille, 0,8 ensuite) | ×0,8 | Frappe fort, s'expose |
| Tenir la zone | ×0,8 | ×1,3, +10 % par tour tenu (maximum +30 %) | Garde la zone, use l'attaquant |
| Fuir | 0 | ×1,0 | Le bataillon quitte la zone en fin de tour vers une voisine libre de tout ennemi (de préférence la sienne) |

- **Poursuite** : un bataillon qui fuit subit 15 % des pertes normales (30 % face à la cavalerie), annulées s'il est plus rapide que ses poursuivants ou s'il fuit vers une forêt. Fuir est impossible s'il est encerclé (aucune voisine libre) ou si sa seule sortie est une rivière.
- **Sans choix du joueur** (absent, ordres durables) : Tenir dans une zone qui lui appartient, Attaquer sinon, avec la condition de fuite automatique de l'ordre.
- **Fuite automatique** : réglable par ordre, 40 % de pertes par défaut. **Déroute** à 25 % d'effectif : ordres bloqués, fuite vers le lieu ami le plus proche, attaque ×0,5. Pas de prisonniers : les soldats en déroute sont tués.
- **Zone d'un joueur** : son propriétaire défend avec son bonus de zone (+15 %).

### Pertes

Les pertes en hommes du camp A sur un tour sont :

```
\text{Pertes}_A = 0{,}20 \times \frac{\text{Puissance}_B}{\text{Défense}_A}
```

Puissance = hommes × attaque du type × modificateurs (choix, expérience, flanc, embuscade). Défense = moyenne pondérée de la composition × choix × terrain × bonus de zone. Les hommes engagés ne dépassent pas la largeur de front du terrain (section Carte). Exemples pour 100 fantassins contre 100 en plaine, sans bonus de zone ni hasard :

| Camp A | Camp B | Pertes de A | Pertes de B |
|---|---|---|---|
| Attaquer | Attaquer | 35 | 35 |
| Attaquer | Tenir | 20 | 21,5 |
| Tenir | Tenir | 12,3 | 12,3 |
| Attaquer | Fuir | 0 | 4,2 |
| Tenir | Fuir | 0 | 2,4 |
| Fuir | Fuir | 0 | 0 |

La supériorité numérique compte beaucoup : 2 contre 1 doit gagner en 2 tours en perdant environ 15 % (ordre de grandeur de la v1, à valider par un test). Cela pousse à concentrer ses forces, dans la limite de 3 bataillons par zone.

### Situations spéciales

- **Flanc** : un bataillon attaqué dans le même tour par des ennemis venus d'au moins deux zones différentes subit ×1,3 de pertes.
- **Embuscade** : attaquer sans avoir été vu donne ×1,5 d'attaque au premier tour de la bataille.
- **Trois contres** : la cavalerie écrase l'artillerie et les éclaireurs ; l'infanterie retranchée résiste à la cavalerie ; l'artillerie punit les unités qui tiennent (×1,5).
- **Échec de charge** : la cavalerie qui attaque une position retranchée (forêt, poste fortifié, bataillon qui tient depuis 2 tours ou plus) subit ×2 de pertes, l'infanterie ×1,5. Un avertissement s'affiche avant de valider l'ordre, seulement si l'ennemi est visible.
- **Expérience** : une victoire (le camp adverse fuit ou est anéanti) donne +5 % d'attaque, jusqu'à +20 %.

### Artillerie

- Portée de 2 zones (distance en zones, sans diagonale). Elle tire sur une zone ennemie qu'elle ou un allié voit ; un tir sans cible vue fait 30 % des dégâts. Aucune riposte tant que personne n'atteint sa zone.
- Escortée par au moins 30 % d'autres types, elle ne reçoit que 40 % des pertes qui la visent ; seule, elle en reçoit 150 %.

### Estimation du rapport de force

Avant de choisir, l'interface affiche une fourchette du rapport de force, calculée uniquement sur ce que le joueur voit : sans vision de l'ennemi, l'estimation est floue.

## Économie

L'Argent est l'unique ressource : on le gagne avec ses zones, ses lieux et ses bâtiments, et on le dépense en bataillons entiers et en constructions. Il n'y a ni réserve de troupes, ni entretien, ni poussée d'expansion : un bataillon vaut son prix d'achat.

### Revenus par tour (DÉFAUT)

| Source | Revenu |
|---|---|
| Chaque zone à soi et reliée à son réseau | +0,1 |
| QG | +5 |
| Hameau / village / bourg | +2 / +4 / +8 |
| Lieu clé (par défaut Vaour sur la carte de Vaour) | +20 |
| Ferme ou lieu-dit réel | +1 |
| Marché, ferme construite | voir Bâtiments |

Les zones désorganisées (territoire coupé) et les zones disputées ne rapportent rien ou rapportent moitié (voir Conquête).

### Dépenses

- **Bataillons** : prix par homme du tableau des types (infanterie 1,5, cavalerie 4, éclaireurs 3, génie 3, artillerie 8). Un bataillon d'infanterie de 100 hommes coûte 150, un bataillon de cavalerie de 100 en coûte 400.
- **Bâtiments et structures** : voir la section suivante.
- **Renforts** : 10 hommes par tour au prix du camp.

### Rythme visé (à mesurer)

Au départ, un joueur gagne environ 6 par tour : un bataillon d'infanterie complet tous les 25 tours. Avec 60 zones, trois lieux et deux marchés, il gagne environ 40 par tour : un bataillon tous les 4 tours. L'équilibre se règle en jouant, avec les tournois de bots, sans changer les règles.

## Bâtiments et génie

On construit sur une zone à soi, ni disputée ni coupée de son réseau, avec au plus un bâtiment lourd par zone ; le chantier avance tout seul. Deux freins : un coût multiplié par 1,5 à chaque exemplaire du même type, et la durée de construction. Il n'y a pas de mairie : la diplomatie est ouverte dès le début.

### Bâtiments lourds (DÉFAUT)

| Bâtiment | Coût (Argent) | Durée (tours) | Effet |
|---|---|---|---|
| Marché | 120 | 3 | +8 Argent par tour, +2 par autre marché relié par route (maximum +6) |
| Ferme | 70 | 2 | +4 Argent par tour |
| Dépôt | 100 | 3 | Ravitaille les bataillons à 3 zones ou moins, même si la zone est coupée |
| Camp de troupes | 150 | 3 | Permet de recruter, −20 % de prix, renforts de 10 hommes par tour ; niveau 2 : bataillons de 150 hommes |
| Atelier | 220 | 4 | Débloque génie et artillerie |
| Poste de commandement | 200 | 4 | Bataillons à 2 zones ou moins : +10 % d'attaque et de défense, +1 zone de vision (maximum 2 postes) |

Un bâtiment posé est visible de tous les joueurs qui voient sa zone à la fin d'un tour.

### Structures légères (génie)

Le génie les construit dans sa zone, sur terrain neutre ou à soi, jamais dans une zone ennemie tenue ; il y reste pendant tout le chantier. Une structure s'ajoute au bâtiment lourd de la zone (une structure légère par zone). Les durées sont celles d'un bataillon de génie pur de 100 hommes ; elles sont proportionnelles à la part du génie dans le bataillon. L'Argent est dépensé au lancement. Un chantier attaqué s'interrompt.

| Structure | Coût (Argent) | Durée (tours) | Effet |
|---|---|---|---|
| Poste fortifié | 90 | 2 | +50 % de défense dans sa zone et ses 4 voisines |
| Barrage routier | 40 | 1 | Entrer dans la zone coûte ×2,5 de PM |
| Mur en bois | 60 | 2 | +40 % de défense au siège, fragile face à l'artillerie |
| Pont | 120 | 3 | Rend franchissable une zone de rivière dont deux rives (zones opposées) sont accessibles |

Les ponts réels de la carte existent déjà. Un pont tenu relie deux zones et évite qu'une poche soit coupée. Un pont sans garde peut être pris par un simple éclaireur.

### Destruction et solidité

- **Indestructibles** : le QG. Les lieux se capturent mais ne disparaissent jamais.
- **Bâtiments lourds** : on perd 1 niveau (sur 3) tous les 2 tours de démolition, interruptible si l'ennemi reprend le lieu ; à zéro, ruine reconstruite à moitié prix. **Structures légères** : elles tombent en 1 à 2 tours.
- Une zone prise change de main avec ses bâtiments à un niveau en moins, sauf s'ils ont été rasés avant. On ne peut pas tout raser en un tour.
- Dégâts par homme et par tour contre les structures : génie 1,0, artillerie 2,5, infanterie 0,3, cavalerie 0,1, éclaireurs 0,05. Deux tours pour démolir un pont avec 100 hommes de génie.

| Structure | Solidité |
|---|---|
| Barrage routier | 60 |
| Mur en bois | 100 |
| Poste fortifié | 150 |
| Pont | 200 |
| Bâtiment lourd | 200 par niveau |

## Diplomatie et trahison

La diplomatie de la v1 reste, adaptée aux zones : les alliances sont libres et ouvertes dès le début, un pacte est facile à signer et coûteux à rompre, et comme il n'y a qu'un gagnant, toute alliance est provisoire. Les pactes sont publics.

| État | Attaque | Vision | Passage et ravitaillement |
|---|---|---|---|
| Sans pacte (défaut) | Oui, sans malus | Non | Non |
| Pacte de non-agression (PNA) | Non | Non | Non, et la zone du partenaire est fermée |
| Alliance | Non | Partagée en permanence | Oui |

Les pactes sont bilatéraux et non transitifs. Une proposition est simplement « PNA » ou « Alliance », acceptée ou refusée par un bouton, valable 3 tours, une seule par cible tous les 2 tours. Les changements de pacte s'appliquent avant tout le reste du tour.

### Sortir d'un pacte

| Sortie | Délai | Coût |
|---|---|---|
| Alliance vers PNA | Immédiat : vision coupée, les bataillons chez l'ex-allié ont 2 tours pour sortir, puis sont reconduits | Aucun |
| PNA vers sans pacte | Préavis de 2 tours sans attaque | Aucun |
| Trahison (rupture brutale) | Attaque possible dès ce tour | Malus ci-dessous |

- **Malus de trahison** (DÉFAUT) : −15 % d'attaque et de défense pendant 2 tours (PNA), −25 % pendant 3 tours (alliance). La victime gagne +15 % de défense pendant 2 tours. Événement public, badge « traître » avec compteur, aucun nouveau pacte entre eux pendant 6 tours.
- **PNA signé en pleine bataille** : les bataillons se séparent, chacun vers une zone voisine de son côté, sans tir de poursuite.

### Ce qui se partage entre alliés

- **Vision** permanente, non transitive.
- **Libre passage** : traverser les zones alliées sans bataille, avec leurs routes et leurs ponts. On ne conquiert ni ne construit sur la zone d'un allié, et ses lieux et son QG sont intouchables tant que l'alliance dure.
- **Ravitaillement** dans le réseau allié. Pas de renforts dans un camp allié, et une zone n'est pas reliée par du territoire allié : une trahison peut faire s'effondrer une poche qui en dépendait.
- **Empilement** : des bataillons alliés peuvent partager une zone (3 bataillons au plus au total), défendent ensemble, se répartissent les pertes au prorata et partagent la largeur de front.
- **Échanges d'Argent** : 10 % de frais, plafond de 50 % du solde par tour. Plus d'échange de troupes de réserve, puisqu'il n'y en a plus.
- **Cas limite** : une zone prise par des attaquants alliés revient à celui qui a le plus gros effectif dans la zone, puis à celui qui a infligé le plus de dégâts.

### Communication et information publique

- Pas de chat texte : uniquement des phrases préenregistrées (diplomatie, ordres, alertes, économie) et 7 réactions. Pings sur la carte visibles des alliés seulement, 1 toutes les 5 s en temps réel ou 3 par tour en asynchrone.
- Matrice des relations avec le compteur de trahisons, journal d'événements public (pactes, zones clés et QG pris), alertes aux paliers de victoire.

### Inactifs et bots

- Un joueur déconnecté est remplacé par un **bot gardien** (60 s en temps réel, 3 tours en asynchrone) : il exécute les ordres en cours, défend, n'attaque jamais et ne trahit jamais. Le partenaire d'un inactif peut quitter le pacte sans préavis et sans malus.
- **Bots de jeu** (solo, entraînement, remplissage), signalés comme tels, avec quatre personnalités : pacifiste, opportuniste, belliqueux, stratège. La difficulté règle la qualité du jeu militaire, pas leur honnêteté. Ils ne lisent que leur propre vue : ils ne trichent pas.

## Victoire et fin de partie

Il n'y a qu'un gagnant, et la partie s'arrête au premier des quatre cas suivants ; il n'y a plus de limite de tours ni de seuil qui baisse. Seules les zones, QG et points du joueur comptent, jamais ceux d'un allié.

| Condition | Règle (DÉFAUT) |
|---|---|
| Tous les QG | Un joueur tient tous les QG adverses : victoire immédiate |
| Dernier en jeu | Tous les autres sont éliminés |
| Domination | Un joueur tient au moins 60 % des zones franchissables pendant 12 tours consécutifs |
| Points de victoire | Un joueur atteint le total cible |

### Points de victoire

Chaque zone clé (lieu ou QG ennemi) rapporte des points par tour tant qu'on la tient et qu'elle est reliée à son réseau : hameau 1, village 2, bourg 4, lieu clé 8, QG adverse 5. Le total cible est 25 fois la somme des points par tour de tous les lieux de la carte : un joueur qui tient la moitié des lieux met donc environ 50 tours à gagner. Le générateur calcule la cible de chaque carte.

### Élimination

- Un joueur est éliminé quand il n'a plus aucune zone. Perdre son QG n'élimine pas : le QG est un trophée (+10 % de revenu par QG adverse tenu, plafonné à +30 %) qui se transfère à celui qui le capture.
- **Dernier souffle** : sans zone, il reste en jeu tant qu'il a un bataillon vivant, 3 tours au maximum, et reprendre une zone annule l'élimination. Un joueur éliminé voit la partie en spectateur.

### Options de fin

- **Limite de tours** : désactivée par défaut. Le créateur peut en fixer une ; à son terme, le classement départè : points de victoire, puis zones tenues, puis QG tenus.
- **Alertes** publiques quand un joueur atteint 85 % puis 95 % du total de points ou 85 % du seuil de domination, avec le temps restant.
- Une partie en temps réel se met en pause, se sauvegarde et se reprend : elle ne s'arrête pas parce qu'un joueur est parti.

## Interface et rendu

Le joueur doit voir d'un coup d'œil où sont les zones, qui les tient, et ce qui bloque le passage ; on garde le style des menus actuels, jugé réussi. La carte réelle reste le fond, mais elle doit se sentir : relief ombré, bâtiments en volume, obstacles visibles.

### La carte

| Couche, de bas en haut | Contenu |
|---|---|
| Relief | Ombrage du relief réel (altitudes IGN), sans caméra 3D |
| Fond de carte | Terrain, forêts, eaux, routes de la carte réelle |
| Obstacles | Zones infranchissables marquées : bâti dense en blocs pleins, escarpements hachurés, rivières |
| Bâtiments | Bâtiments réels en blocs extrudés avec ombres douces ; bâtiments lourds des joueurs avec leur silhouette |
| Damier | Quadrillage discret des zones, qui s'accentue au zoom |
| Territoire | Teinte et motif daltonien de chaque propriétaire, contour de la couleur du joueur, zones en conquête et disputées marquées |
| Brouillard | Zones hors vision grisaillées |
| Bataillons et ordres | Jetons, chemins, flèches, repères de bataille |
| Interface | Menus, panneaux, journaux |

Le magenta #FF00FF reste réservé aux petits accents de menu, jamais sur la carte.

### Bataillons

- **Un jeton par bataillon**, dans la couleur du joueur, avec la forme de son type dominant (rond, triangle, losange, hexagone, carré), son nombre d'hommes et un anneau d'état (marche, tient, fuit, désorganisé). Fini les points par homme.
- Un clic le sélectionne ; un clic sur une zone donne l'ordre. Le chemin s'affiche zone par zone avec le nombre de tours avant l'arrivée ; un obstacle refuse le clic avec sa raison (« Bâti dense : infranchissable »).
- **Panneau de bataille** quand un bataillon est dans une zone disputée : trois gros boutons Attaquer, Tenir, Fuir, l'estimation du rapport de force, les pertes du dernier tour.

### Zones

Un clic sur une zone ouvre sa fiche : type de terrain, propriétaire, lieu, bâtiment, revenu, défense. Si la zone est à soi, le menu Bâtir y propose les bâtiments possibles, avec le prix et la durée ; la pose se fait sur la carte avec une silhouette verte ou rouge (et la raison du refus), comme dans la version actuelle.

### Conservé de la v1

Menus repliables et fermables, réglages d'accessibilité (motifs daltoniens, taille du texte, animations réduites, caméra inclinée en option), sons synthétisés, mentions OpenStreetMap et IGN toujours visibles, panneau de diplomatie, roue de messages, journal public, couleurs des joueurs du GDD.

## Modes et options

On garde tous les modes de la v1, adaptés au damier : multijoueur en temps réel, asynchrone, solo contre des bots, solo hors ligne dans le navigateur, et les trois cartes avec leurs options de création.

| Option à la création | Valeurs |
|---|---|
| Carte | Vaour, Saint-Antonin-Noble-Val, Forêt de la Grésigne |
| Joueurs au plus | de 2 à la capacité de la carte (8 ou 4), bots compris |
| Mode | Temps réel ou asynchrone |
| Durée du tour (temps réel) | 15, 30, 60 (DÉFAUT) ou 120 s |
| Position de départ | Choisie parmi les positions libres, ou au hasard |
| Couleur | Les 8 couleurs du GDD, unique dans le salon |
| Limite de tours | Aucune par défaut ; optionnelle |
| Hasard des pertes | ±10 %, désactivable (mode tournoi) |

### Solo et bots

- Un bot est un joueur sans connexion qui n'utilise que sa vue (le brouillard compris) et envoie des ordres validés comme ceux d'un humain.
- Le bot gardien défend sans jamais attaquer ni toucher aux pactes. Les quatre personnalités (pacifiste, opportuniste, belliqueux, stratège) et les trois difficultés restent, à réécrire pour le damier : un bot doit conquérir des zones, construire, choisir Attaquer, Tenir ou Fuir, et ne jamais dépasser sa vision.
- Le solo hors ligne fait tourner le vrai moteur dans la page, sans serveur, en temps réel seulement, avec pause et sauvegarde dans le navigateur.

### Asynchrone

Un tour par heure de 9 h à 22 h, heure de Paris, nuit gelée, rejeu du dernier tour à la connexion (les pas de mouvement, le fil des batailles), ordres durables, notifications de tour. Une partie asynchrone dure plusieurs jours : c'est le mode naturel de Vaour et de ses 1 225 zones.

### Persistance

Le serveur sauvegarde chaque tour (PostgreSQL ou mémoire) et reprend les parties après un redémarrage, en rattrapant les tours manqués en asynchrone.

## Valeurs à régler et questions ouvertes

Tous les chiffres de ce document sont des défauts à régler en jouant ; ils vivent dans la configuration du jeu, jamais en dur dans le code. Les décisions prises par défaut sont numérotées V1 à V10 (v pour v2, pour ne pas les confondre avec les Q de la v1).

### Valeurs à régler en priorité

| Valeur | Défaut | Ce qu'on observe |
|---|---|---|
| Points de mouvement par type et coûts de terrain | Infanterie 4, cavalerie 8 ; route 1, plaine 2, forêt et colline 4 | Durée d'une traversée de carte, lisibilité |
| Seuils de dérivation des zones | 25 % d'eau, 40 % de bâti, 40 m de dénivelé | Part de zones bloquées (cible ≤ 25 %), connexité |
| Prix des unités et revenus | Infanterie 1,5 par homme ; zone +0,1 | Un bataillon est-il vraiment précieux |
| Forces de départ | 4 bataillons, 200 Argent | Un joueur passif tient-il ses premiers tours |
| Choix de bataille | Attaquer ×1,4/×0,8, Tenir ×0,8/×1,3 | Aucun choix dominant |
| Bonus de zone et zone disputée | +15 % ; bâtiments ×0,5 | Fait-on vraiment payer l'attaque d'une zone bâtie |
| Garnisons des lieux | 20, 40, 80, 150, 200 | Un lieu neutre se prend-il avec un bataillon |
| Conditions de victoire | 60 % pendant 12 tours ; cible = 25 × points des lieux | Durée réelle des parties |

### Décisions par défaut à confirmer

1. **V1 : adjacence.** 4 voisines, pas de diagonale (une zone de plus de chemin, mais un damier lisible).
2. **V2 : conquête.** Seule la zone où un bataillon termine son tour est conquise ; traverser ne conquiert pas. Pas de délai de maintien au-delà du tour suivant.
3. **V3 : croisement.** Deux ennemis qui échangeraient leurs zones se battent dans la zone du plus lent.
4. **V4 : choix de bataille.** Secrets et simultanés ; en asynchrone, le choix par défaut s'applique à qui n'a pas répondu.
5. **V5 : lieux neutres.** Chaque lieu a une milice qui se bat, y compris sans propriétaire.
6. **V6 : limite par zone.** 3 bataillons au plus par joueur (ou alliés ensemble).
7. **V7 : pas d'entretien.** Risque d'armoires pleines de bataillons ; remède possible si besoin : un plafond d'armée lié au nombre de zones et de camps.
8. **V8 : positions de départ visibles** de tous, puisque prédéfinies.
9. **V9 : zones de lieux jamais bloquées** et routes franchissables partout hors de l'eau.
10. **V10 : renforts** de 10 hommes par tour près d'un camp, au prix du camp.

### Options écartées pour l'instant

Vraie 3D, diagonales, déplacement continu entre zones, réserve de troupes, entretien des bataillons, expansion par clic, compositions de bataillon à types multiples limités par camp.

## Ce qui change par rapport à la v1

La v2 refait le cœur des règles (carte, mouvement, conquête, bataille, économie, victoire) et conserve ce qui marche : menus, diplomatie, brouillard, bots, modes et cartes.

| Sujet | v1 | v2 |
|---|---|---|
| Échelle | Cellules de 25 m (19 600 sur Vaour) | Zones de 100 m (1 225 sur Vaour, 400 sur les cartes de 2 km) |
| Mouvement | Vitesses en cellules par tour, 60 micro-ticks, partout | Points de mouvement par type et par terrain, pas par pas, obstacles solides |
| Conquête | Expansion par clic avec poussées de la réserve de troupes | Entrer dans une zone vide la conquiert au tour suivant |
| Bataille | Contact à 1 cellule, postures marche, charge, tenir, retraite | Bataille qui dure : Attaquer, Tenir ou Fuir à chaque tour |
| Économie | Troupes en réserve, Argent, entretien | Argent seul, bataillons chers, aucun entretien |
| Durée | 36 tours, seuil de victoire qui baisse | Pas de limite ; quatre conditions de victoire |
| Départ | QG placé librement en secret | Positions prédéfinies et visibles |
| Rendu | Points par homme, fond de carte | Jetons, relief ombré, bâtiments en volume, damier |

### À supprimer

Expansion par clic et poussées, réserve de troupes et plafond de réserve, production de troupes, entretien des bataillons, 60 micro-ticks, seuil de victoire dégressif et 36 tours, poste de commandement qui donne des poussées (remplacé par un bonus de commandement), placement secret des QG, points par homme.

### À adapter (le code existe, les règles changent)

Simulation et règles de combat, vision et brouillard, génie et structures légères, ravitaillement et territoire coupé, diplomatie et victoire, bots (le cerveau est à réécrire), carte et générateur (découpage en zones et positions de départ), rendu (couches, jetons, damier), fiches et panneaux.

### À conserver tel quel

Menus et panneaux repliables, réglages d'accessibilité, sons, mentions OpenStreetMap et IGN, protocole de salon et options de création, asynchrone, persistance, solo hors ligne, comptes et déploiement (jalons M10 b et d, après la v2).

Le test qui impose une couche Pixi par ligne du tableau des couches suit la nouvelle liste de la section Interface.
