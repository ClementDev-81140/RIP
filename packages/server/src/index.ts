/**
 * Démarrage du serveur. Variables d'environnement :
 * - `PORT` (3000) et `HOST` (0.0.0.0) ;
 * - `RIP_ALLOWED_ORIGINS` : origines autorisées, séparées par des virgules (défaut : le client
 *   de développement sur le port 5173) ; `https://*.exemple.fr` couvre les sous-domaines ;
 * - `RIP_TIME_SCALE` : accélère les tours et le placement (développement, tests de bout en bout) ;
 * - `RIP_PLACEMENT_TIME_SCALE` : accélère seulement le placement (défaut : `RIP_TIME_SCALE`) ;
 * - `RIP_CLOCK_SCALE` : fait passer toute l'horloge plus vite, calendrier asynchrone compris
 *   (`3600` : une heure de jeu par seconde) ;
 * - `RIP_CLOCK_ORIGIN` : instant réel (ISO 8601 ou ms) d'où part l'accélération, à reprendre
 *   tel quel au redémarrage pour garder le temps virtuel (affiché au démarrage) ;
 * - `DATABASE_URL` : base PostgreSQL (jalon M9 ; `.env` lu par `pnpm dev`). Sans elle, les parties restent en mémoire et
 *   sont perdues à l'arrêt du serveur.
 */
import { buildApp } from './app.ts';
import { scaledClock, systemClock } from './clock.ts';
import { loadMaps } from './map.ts';
import { PrismaGameStore } from './prismaStore.ts';
import { parseAllowedOrigins } from './security.ts';

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
function scale(name: string, fallback: number): number {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isFinite(value) || value < 1) {
    throw new Error(`${name} doit être un nombre supérieur ou égal à 1.`);
  }
  return value;
}
const timeScale = scale('RIP_TIME_SCALE', 1);
const placementTimeScale = scale('RIP_PLACEMENT_TIME_SCALE', timeScale);
const clockScale = scale('RIP_CLOCK_SCALE', 1);
const databaseUrl = process.env.DATABASE_URL;
function clockOrigin(raw: string | undefined): number {
  if (raw === undefined || raw === '') return Date.now();
  const value = /^\d+$/.test(raw) ? Number(raw) : Date.parse(raw);
  if (!Number.isFinite(value)) throw new Error('RIP_CLOCK_ORIGIN doit être une date ISO 8601.');
  return value;
}
const origin = clockOrigin(process.env.RIP_CLOCK_ORIGIN);

const { app } = await buildApp({
  fastify: { logger: true },
  maps: loadMaps(),
  allowedOrigins: parseAllowedOrigins(process.env.RIP_ALLOWED_ORIGINS),
  timeScale,
  placementTimeScale,
  clock: clockScale === 1 ? systemClock() : scaledClock(systemClock(), clockScale, origin),
  ...(databaseUrl ? { store: new PrismaGameStore(databaseUrl) } : {}),
});
if (!databaseUrl) app.log.warn('DATABASE_URL absente : parties en mémoire seulement.');
if (clockScale !== 1) {
  app.log.warn(
    `Horloge accélérée ×${String(clockScale)} : RIP_CLOCK_ORIGIN=${new Date(origin).toISOString()} pour la reprendre au redémarrage.`,
  );
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void app.close().then(() => process.exit(0));
  });
}

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
