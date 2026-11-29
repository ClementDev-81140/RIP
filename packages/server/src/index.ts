/**
 * Démarrage du serveur. Variables d'environnement :
 * - `PORT` (3000) et `HOST` (0.0.0.0) ;
 * - `RIP_ALLOWED_ORIGINS` : origines autorisées, séparées par des virgules (défaut : le client
 *   de développement sur le port 5173) ; `https://*.exemple.fr` couvre les sous-domaines ;
 * - `RIP_TIME_SCALE` : accélère les tours et le placement (développement, tests de bout en bout) ;
 * - `RIP_PLACEMENT_TIME_SCALE` : accélère seulement le placement (défaut : `RIP_TIME_SCALE`).
 */
import { buildApp } from './app.ts';
import { loadMap } from './map.ts';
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

const { app } = buildApp({
  fastify: { logger: true },
  map: loadMap(),
  allowedOrigins: parseAllowedOrigins(process.env.RIP_ALLOWED_ORIGINS),
  timeScale,
  placementTimeScale,
});

try {
  await app.listen({ port, host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
