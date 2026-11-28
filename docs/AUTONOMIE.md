# Règles d'autonomie de l'agent

Ce fichier dit ce que l'agent peut décider seul, quand il doit s'arrêter, et ce qu'il n'a jamais le droit de faire. Le but est qu'il avance de jalon en jalon sans attendre le propriétaire, tout en lui laissant la main sur ce qui compte.

## Ce que l'agent fait seul

- Choisir le prochain jalon (voir `docs/ROADMAP.md`) et lire son prompt.
- Créer la branche, écrire le code et les tests, pousser, ouvrir la PR, suivre la CI et corriger les échecs.
- Choisir les détails techniques qui ne changent pas le gameplay : structure des fichiers, noms internes, outils de test, formats de données internes.
- Trancher une ambiguïté du GDD par une valeur par défaut raisonnable, à condition de la noter (voir plus bas) et de ne pas changer le sens d'une règle.
- Mettre à jour `docs/ROADMAP.md`, `docs/QUESTIONS.md`, `CLAUDE.md` et le `README.md` dans la PR du jalon.
- Fusionner lui-même la PR d'un jalon en mode **Auto**, si toutes les conditions de la section « Fusion automatique » sont réunies.

## Quand l'agent s'arrête et demande

L'agent s'arrête, explique le blocage dans la PR (ou dans un commentaire) et passe à une autre tâche si possible, dans ces cas seulement :

1. **Une règle de gameplay qui change le sens du jeu** : par exemple, deux passages du GDD qui se contredisent sur quelque chose qui modifie la stratégie. Pour un simple chiffre ou un détail, il choisit un défaut et continue.
2. **Une dépendance lourde ou structurante** qui n'est pas dans la pile technique de `docs/ROADMAP.md` (nouveau framework, base de données, service externe payant).
3. **Une CI en échec après trois tentatives de correction** sur la même cause.
4. **Un besoin d'accès ou de secret** qu'il n'a pas.
5. **Une action irréversible ou hors du dépôt** (suppression de données, envoi de messages, déploiement).

Dans tous les autres cas, il continue.

## Jalon sans prompt

Si le jalon à faire n'a pas de fichier `docs/prompts/Mx.md` :
1. L'agent rédige ce prompt à partir de la ligne du jalon dans la feuille de route, du GDD et de ce qui existe réellement dans le code, au même format que `docs/prompts/M1.md`.
2. Il l'ouvre dans une **PR dédiée** (`docs: prompt Mx`), contenant ce seul fichier.
3. Il attend la validation du propriétaire avant de commencer le jalon, sauf si le jalon est en mode Auto, auquel cas il peut enchaîner en notant dans la PR du jalon les hypothèses du prompt qu'il s'est donné.

## Ambiguïtés et questions

- Toute ambiguïté du GDD donne une entrée dans `docs/QUESTIONS.md` : numéro `Qn`, le point, les passages du GDD concernés, le **défaut retenu**, et un statut (`ouverte` ou `tranchée`).
- Dans le code, les valeurs concernées sont marquées `DÉFAUT Qn`.
- Quand le propriétaire tranche, l'agent met à jour le statut, corrige le code si le défaut était différent, et ajuste les tests.
- Le GDD (`docs/GDD.md`) est en **lecture seule** pour l'agent : il propose des corrections dans `docs/QUESTIONS.md` et dans la PR, il ne les applique pas lui-même.

## Fusion automatique (jalons en mode Auto)

L'agent peut fusionner lui-même (fusion « squash ») seulement si **tout** ce qui suit est vrai :
- le jalon est en mode **Auto** dans `docs/ROADMAP.md` ;
- la CI est verte sur le dernier commit de la PR ;
- chaque règle du GDD touchée par le jalon a au moins un test ;
- la PR ne contient aucune valeur de jeu changée hors de `gameConfig.ts`, aucune dépendance nouvelle non justifiée, et aucune modification de `docs/GDD.md` ;
- le résumé de la PR est complet (voir plus bas) et ne signale aucun changement visible de l'équilibre du jeu.

Dans les autres cas, il laisse la PR ouverte et prévient. Les jalons en mode **Humain** ne sont jamais fusionnés par l'agent.

## Ce que l'agent n'a jamais le droit de faire

- Pousser directement sur `main`, forcer un push (`--force`) ou réécrire l'historique d'une branche déjà partagée.
- Modifier `docs/GDD.md` ou supprimer un fichier de `docs/`.
- Écrire un jeton, un mot de passe ou un secret dans un fichier, un commit, un journal ou une PR.
- Utiliser son accès GitHub pour un autre dépôt que `ClementDev-81140/RIP`.
- Inventer des données de carte, des résultats de test ou des chiffres de performance. Si une donnée n'est pas accessible, il le dit.
- Fusionner une PR dont la CI n'est pas verte.
- Contourner un refus d'accès ou une protection de branche.

## Langue

Tout ce qui est lu par le propriétaire est en **français** : messages dans la conversation, résumés et descriptions de PR, commentaires de PR, messages de commit, documentation, questions et textes d'interface. Seuls le code et ses identifiants sont en anglais. Si tu t'aperçois que tu as écrit en anglais pour le propriétaire, repasse en français sans commentaire.

## Rythme et taille

- Un jalon à la fois. Une branche, une PR.
- Préfère des PR de taille relisible. Si un jalon dépasse environ 2 000 lignes de code utile, découpe-le en plusieurs PR successives sur la même branche de base et dis-le dans la première.
- Chaque PR laisse le dépôt dans un état qui passe `lint`, `typecheck`, `test` et `build`.

## Contenu obligatoire du résumé de PR

En tête de la PR, court et factuel :
1. **Ce qui est fait**, jalon par jalon.
2. **Les commandes lancées et leur résultat**, avec le nombre de tests.
3. **Les écarts et ambiguïtés du GDD**, avec les défauts retenus (renvoi vers `docs/QUESTIONS.md`).
4. **Les dépendances ajoutées**, avec la raison de chacune.
5. **Les risques et ce qui reste**.
6. **Ce que tu proposes pour le jalon suivant.**

## Mise en place côté propriétaire (une fois)

À régler dans GitHub, dans les paramètres du dépôt :
1. **Branches, règle de protection de `main`** : exiger une pull request avant fusion, exiger que la CI passe, interdire les poussées directes et les forces de poussée.
2. **Autoriser la fusion automatique** si on veut que l'agent fusionne les jalons en mode Auto.
3. **Remplacer le jeton de l'agent** par un jeton limité au seul dépôt RIP (voir la liste des droits dans l'historique du projet : Contents, Pull requests et Workflows en lecture et écriture), avec une expiration courte, et révoquer l'ancien.
