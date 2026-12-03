import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // Scripts e2e v1 en attente d'adaptation au client V2 (étape 4) : ils dépendent de
  // modules v1 intentionnellement supprimés (theme.ts, a11y/colorVision.ts, map/renderMap.ts).
  {
    ignores: [
      '**/dist/',
      'docs/',
      'packages/server/src/generated/',
      'packages/client/scripts/capture.ts',
      'packages/client/scripts/e2e-huit.ts',
      'packages/client/scripts/mapPreview.ts',
    ],
  },
  js.configs.recommended,
  tseslint.configs.strictTypeChecked,
  {
    languageOptions: {
      parserOptions: {
        projectService: {
          allowDefaultProject: ['*.js', '*.ts', 'packages/server/prisma.config.ts'],
        },
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.js'],
    extends: [tseslint.configs.disableTypeChecked],
  },
  {
    // Règle (b) de CLAUDE.md : la simulation est pure et déterministe.
    files: ['packages/shared/src/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-globals': [
        'error',
        ...['Date', 'performance', 'setTimeout', 'setInterval', 'fetch', 'process', 'crypto'].map(
          (name) => ({
            name,
            message: 'La simulation ne doit dépendre ni de l’horloge ni du réseau.',
          }),
        ),
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Math',
          property: 'random',
          message: 'Utiliser createRng (packages/shared/src/rng.ts).',
        },
      ],
    },
  },
);
