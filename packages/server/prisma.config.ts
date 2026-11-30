/// <reference types="node" />
/**
 * Configuration de Prisma (jalon M9). La chaîne de connexion vient de `DATABASE_URL` ; une valeur
 * factice suffit pour `prisma generate`, qui ne se connecte pas.
 */
import { existsSync } from 'node:fs';
import { defineConfig } from 'prisma/config';

// Même fichier `.env` que `pnpm dev` (facultatif).
if (existsSync('.env')) process.loadEnvFile('.env');

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: { path: 'prisma/migrations' },
  datasource: {
    url: process.env.DATABASE_URL ?? 'postgresql://rip@localhost:5432/rip',
  },
});
