# CLAUDE.md

RIP : jeu de stratégie multijoueur sur navigateur (2 à 8 joueurs) sur la carte de Vaour (Tarn). La source de vérité est `docs/GDD.md` : la lire avant tout travail. Pour savoir quoi faire ensuite et comment, lire `docs/AUTONOMIE.md` (règles de l'agent) et `docs/ROADMAP.md` (jalons et état), puis le prompt du jalon dans `docs/prompts/`.

## Structure

```
docs/GDD.md            document de design (source de vérité)
docs/QUESTIONS.md      points flous du GDD et valeurs par défaut retenues
docs/ROADMAP.md        jalons, dépendances, état et mode de revue
docs/AUTONOMIE.md      règles d'autonomie de l'agent
docs/prompts/          un prompt par jalon (Mx.md)
docs/refs/             brief initial, captures War March One, pistes de logo (branding/)
packages/shared        types, gameConfig.ts, utilitaires (rng), puis la simulation
packages/server        serveur Fastify (GET /health)
packages/client        Vite + React + TailwindCSS
packages/mapgen        générateur de cartes (affiche son usage pour l'instant)
.github/workflows/     CI : lint, typecheck, test et build sur chaque pull request
.github/pull_request_template.md   modèle de résumé de PR
```

## Commandes

Node 24 (`.nvmrc`) et pnpm (version fixée par `packageManager`).

```
pnpm install
pnpm lint         # ESLint puis Prettier --check
pnpm format       # Prettier --write
pnpm typecheck    # tsc --noEmit dans chaque paquet
pnpm test         # Vitest (packages/*/src/**/*.test.ts)
pnpm build        # build de chaque paquet
pnpm --filter @rip/client dev
pnpm --filter @rip/server start    # après build
pnpm --filter @rip/mapgen start    # après build
```

## Règles

1. Le serveur est la seule autorité : le client n'envoie que des ordres.
2. La simulation est du code pur et déterministe dans `packages/shared`, sans accès à l'horloge, au réseau ni à `Math.random` (utiliser `createRng`). ESLint l'impose dans `packages/shared/src`.
3. Aucune valeur de jeu en dur hors de `packages/shared/src/gameConfig.ts`. Chaque groupe de valeurs cite sa section du GDD.
4. Chaque règle du GDD a un test.
5. Une règle floue donne une entrée dans `docs/QUESTIONS.md` (avec une valeur par défaut marquée « DÉFAUT Qn » dans la configuration), jamais une invention.
6. Code et identifiants en anglais, textes d'interface et documentation en français.
7. Une branche et une pull request par jalon. Ne jamais pousser sur `main`.
