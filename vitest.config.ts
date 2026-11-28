import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Les tests utilisent les sources TypeScript de @rip/shared (voir son champ exports).
  resolve: { conditions: ['source'] },
  ssr: { resolve: { conditions: ['source'] } },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'packages/*/scripts/**/*.test.ts'],
  },
});
