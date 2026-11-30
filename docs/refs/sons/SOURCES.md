# Sons de l'interface : sources et licences (jalon M10)

**Aucun fichier audio n'est utilisé.** Les cinq sons sont synthétisés dans le navigateur, au moment
de les jouer, avec l'API Web Audio (`OscillatorNode` et `GainNode`). Ils n'ont donc ni auteur
extérieur ni licence tierce : ce sont quelques lignes de code et de réglages du projet, au même
régime que le reste du dépôt (qui n'a pas encore de fichier de licence : le choix revient au
propriétaire).

- Code : `packages/client/src/audio/sounds.ts` (lecture, enveloppe, volume, coupure).
- Réglages : `packages/client/src/theme.ts`, section `sounds` (notes, formes d'onde, gain).
- Déclenchement : `packages/client/src/game/soundCues.ts` (son d'un nouveau tour) et
  `packages/client/src/GameApp.tsx` (clic, validation).

| Son | Quand | Notes (Hz) | Onde | Gain crête | Durée |
| --- | --- | --- | --- | --- | --- |
| Clic | tout bouton de l'interface | 1400 | triangle | 0,12 | 0,03 s |
| Validation | ordre accepté par le serveur | 660 → 990 | triangle | 0,16 | 0,17 s |
| Début de tour | nouveau tour résolu | 523 → 784 (do → sol) | sinus | 0,14 | 0,28 s |
| Contact | combat d'un de ses bataillons | 196 → 147 | carrée | 0,18 | 0,22 s |
| Victoire | fin de partie gagnée | 523, 659, 784, 1047 (do mi sol do) | triangle | 0,16 | 0,90 s |

Chaque note a une attaque de 5 ms et un relâchement de 40 ms, pour éviter les claquements. Le
gain crête est encore multiplié par le volume choisi dans les réglages (30 % par défaut, `DÉFAUT
Q85`) ; le bouton « Couper le son » le met à zéro. Le volume et la coupure sont gardés dans le
navigateur (`localStorage`, clé `rip.settings`).

**Non vérifié à l'oreille.** L'environnement de développement n'a pas de sortie audio : les tests
contrôlent les enveloppes, les durées, les gains et le déclenchement, pas le rendu sonore. Une
écoute sur un vrai poste reste à faire avant la bêta.

Si des sons enregistrés remplacent un jour la synthèse, chaque fichier sera listé ici avec son
auteur, son adresse d'origine et sa licence (CC0 ou CC BY de préférence, l'attribution étant alors
reprise dans l'interface).
