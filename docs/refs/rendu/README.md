# Cible visuelle du rendu (maquette)

Ces images montrent le rendu visé pour le client (jalon M3), calculé à partir de la vraie carte de Vaour (`packages/mapgen/maps/vaour.json`) et des bâtiments OpenStreetMap bruts. Elles ont été validées par le propriétaire comme point de départ du style.

- `maquette-zoom.png` : zoom sur le village, environ 56 × 56 cellules (1,4 km). C'est l'échelle de jeu courante.
- `maquette-complete.png` : la carte entière, 140 × 140 cellules (3,5 km).
- `render_mock.py` : le script qui les produit (numpy et Pillow). Les territoires, bataillons et éléments d'interface sont fictifs, ce sont des exemples de style.

## Ce qu'il faut retenir

- Fond plat anthracite `#232120`. Le relief n'est qu'une suite de terrasses de 28 m, à peine plus claires, séparées par un trait sombre.
- Forêts : nuage de petits points ternes (verts désaturés), jamais un aplat.
- Routes : traits lissés (pas d'escalier de grille), principale blanc cassé épaisse, secondaire plus grise et fine, chemin presque invisible. Les routes sont l'élément le plus lumineux de la carte.
- Ruisseaux : fin trait bleu-gris. Ponts : petit carré cerclé.
- Bâtiments : blocs gris extrudés avec ombre portée (toit clair, face sombre).
- Territoires : aplat de la couleur du joueur à faible opacité, contour net.
- Bataillons : un point par homme en bloc rectangulaire, ordre en pointillé blanc avec cercle au milieu et flèche.
- Noms de lieux : petites capitales espacées avec un contour sombre ; Vaour dans une pastille sombre.
- Interface : bandeau de tour en haut à gauche (soulignement magenta `#FF00FF`, seul usage de la couleur de marque), bouton MENU, barre du bas avec les cinq types d'unités et un grand bouton « VALIDER » blanc cassé, jauge de troupes.

## Défauts connus de la maquette (à faire mieux en M3)

- Les routes de `vaour.json` sont en escalier (tracé en grille) : le client doit les lisser (par exemple en les reconstruisant en polylignes simplifiées) plutôt que de les dessiner cellule par cellule.
- Beaucoup de chemins : n'en afficher que les plus utiles selon le zoom.
- Le dessin des bâtiments est approximatif (un bloc par centre de bâtiment, pas l'empreinte réelle).

## Captures du client

Produites par `pnpm --filter @rip/client capture` (Chromium sans fenêtre, 1400 × 1400) :

- `client-zoom.png` : vue de jeu centrée sur Vaour ;
- `client-zoom-max.png` : zoom maximal (18 cellules) sur une frontière de territoire, pour vérifier qu'aucun bord n'est en escalier ;
- `client-complete.png` : carte entière.
