/**
 * Identifiants aléatoires, jetons de session et limites par connexion. Tout le hasard du serveur
 * vient de `node:crypto` (jamais de `Math.random`). Les jetons ne sont jamais journalisés : le
 * serveur n'en garde qu'une empreinte.
 */
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { gameConfig } from '@rip/shared';
import type { Clock } from './clock.ts';
import type { RoomSecurity } from './rooms.ts';

/** Identifiant aléatoire en base64url, sans remplissage. */
export const randomId = (bytes: number): string => randomBytes(bytes).toString('base64url');

/** Graine de partie, tirée à la création du salon. */
export const randomSeed = (): number => randomInt(0, 2 ** 31 - 1);

/** Empreinte SHA-256 d'un jeton, en hexadécimal (seule forme conservée). */
export const tokenDigest = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** Comparaison à temps constant d'un jeton reçu avec une empreinte. */
export function tokenMatches(token: string, digest: string | null): boolean {
  if (digest === null) return false;
  const expected = Buffer.from(digest, 'hex');
  const received = createHash('sha256').update(token).digest();
  return expected.length === received.length && timingSafeEqual(received, expected);
}

/** Étiquette courte d'un salon pour les journaux, qui ne révèle pas son lien. */
export const roomLabel = (roomId: string): string =>
  createHash('sha256').update(roomId).digest('hex').slice(0, 8);

/** Hasard et empreintes du serveur, par `node:crypto`. */
export const nodeSecurity: RoomSecurity = {
  randomId,
  randomSeed,
  tokenDigest,
  tokenMatches,
  roomLabel,
};

/** Seau à jetons : `burst` messages d'avance, puis `perSecond` par seconde. */
export class TokenBucket {
  private readonly clock: Clock;
  private readonly perSecond: number;
  private readonly burst: number;
  private tokens: number;
  private updatedAt: number;

  constructor(
    clock: Clock,
    perSecond: number = gameConfig.server.rateLimit.messagesPerSecond,
    burst: number = gameConfig.server.rateLimit.burst,
  ) {
    this.clock = clock;
    this.perSecond = perSecond;
    this.burst = burst;
    this.tokens = burst;
    this.updatedAt = clock.now();
  }

  /** Consomme un jeton ; `false` si le débit est dépassé. */
  take(): boolean {
    const now = this.clock.now();
    this.tokens = Math.min(
      this.burst,
      this.tokens + ((now - this.updatedAt) / 1000) * this.perSecond,
    );
    this.updatedAt = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/**
 * Origines autorisées (variable `RIP_ALLOWED_ORIGINS`, liste séparée par des virgules). Une
 * entrée peut commencer par `*.` après le schéma pour couvrir les sous-domaines :
 * `https://*.exemple.fr`.
 */
export const DEFAULT_ALLOWED_ORIGINS = 'http://localhost:5173,http://127.0.0.1:5173';

export function parseAllowedOrigins(value: string | undefined): string[] {
  return (value ?? DEFAULT_ALLOWED_ORIGINS)
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}

export function originAllowed(origin: string | undefined, allowed: readonly string[]): boolean {
  // Sans en-tête Origin : client hors navigateur, ou requête de même origine passée par le proxy.
  if (origin === undefined) return true;
  return allowed.some((pattern) => {
    const wildcard = /^(https?:\/\/)\*\.(.+)$/.exec(pattern);
    if (wildcard === null) return origin === pattern;
    const [, scheme = '', domain = ''] = wildcard;
    return (
      origin.startsWith(scheme) &&
      origin.endsWith(`.${domain}`) &&
      /^[a-z0-9.-]+$/i.test(origin.slice(scheme.length, -domain.length - 1))
    );
  });
}
