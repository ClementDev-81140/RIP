/**
 * Solo hors ligne (relecture de M10) : le `RoomManager` du serveur exécuté dans le navigateur,
 * avec ses bots, sur une horloge locale et une sauvegarde `localStorage`. Le client lui parle par
 * les mêmes messages qu'au serveur, validés de la même façon (`parseClientMessage`) : aucune règle
 * n'est dupliquée, et la reprise d'une sauvegarde passe par `restore`, comme après un redémarrage
 * du serveur.
 */
import { parseClientMessage, type MapId, type ServerMessage, type SimZoneMap } from '@rip/shared';
import { RoomManager, type RoomSecurity } from '../../../server/src/rooms.ts';
import type { MapRegistry } from '../../../server/src/map.ts';
import { LocalClock, browserHost, type ClockHost } from './localClock.ts';
import {
  LocalGameStore,
  clearLocalSave,
  loadLocalClock,
  type KeyValueStorage,
} from './localStore.ts';

/** Base64url sans remplissage, comme `Buffer.toString('base64url')`. */
function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * Hasard du navigateur. Pas d'empreinte : le jeton ne quitte pas l'appareil et la sauvegarde
 * le contient de toute façon (une seule personne joue).
 */
export const browserSecurity: RoomSecurity = {
  randomId: (bytes) => base64url(crypto.getRandomValues(new Uint8Array(bytes))),
  randomSeed: () => (crypto.getRandomValues(new Uint32Array(1))[0] ?? 1) % 2 ** 31,
  tokenDigest: (token) => token,
  tokenMatches: (token, digest) => digest !== null && token === digest,
  roomLabel: () => 'solo',
};

export const LOCAL_CONNECTION = 'local';

export interface LocalServerOptions {
  /** Identifiant de la carte (`MapId`), qui indexe le registre du `RoomManager`. */
  readonly mapId: MapId;
  readonly map: SimZoneMap;
  readonly storage: KeyValueStorage;
  readonly onMessage: (message: ServerMessage) => void;
  /** Sauvegarde impossible (stockage plein ou refusé). */
  readonly onStoreError?: () => void;
  readonly host?: ClockHost;
  /** Heure de départ d'une nouvelle partie (`Date.now()` par défaut). */
  readonly start?: number;
}

export class LocalServer {
  readonly clock: LocalClock;
  private readonly rooms: RoomManager;
  private readonly store: LocalGameStore;
  private readonly storage: KeyValueStorage;
  private readonly onMessage: (message: ServerMessage) => void;

  constructor(options: LocalServerOptions) {
    this.storage = options.storage;
    this.onMessage = options.onMessage;
    const start = loadLocalClock(options.storage) ?? options.start ?? Date.now();
    this.clock = new LocalClock(start, options.host ?? browserHost);
    this.store = new LocalGameStore(options.storage, () => this.clock.now());
    this.rooms = new RoomManager({
      // Registre à une carte, indexée par son `MapId` (comme le stocke un salon).
      maps: { [options.mapId]: options.map } as MapRegistry,
      clock: this.clock,
      security: browserSecurity,
      store: this.store,
      send: (connection, message) => {
        if (connection === LOCAL_CONNECTION) options.onMessage(message);
      },
      log: (event) => {
        if (event === 'storeError') options.onStoreError?.();
      },
    });
  }

  /** Relit la sauvegarde (s'il y en a une), puis ouvre la connexion du joueur. */
  async start(): Promise<void> {
    this.rooms.restore(await this.store.loadRooms());
    this.rooms.connect(LOCAL_CONNECTION);
  }

  /** Un message du client, validé comme sur le réseau. */
  send(raw: unknown): void {
    const message = parseClientMessage(raw);
    if (message === null) {
      this.onMessage({ type: 'error', code: 'malformed' });
      return;
    }
    this.rooms.handle(LOCAL_CONNECTION, message);
  }

  get paused(): boolean {
    return this.clock.paused;
  }

  pause(): void {
    this.clock.pause();
    this.store.saveClock();
    this.rooms.resend(LOCAL_CONNECTION);
  }

  resume(): void {
    this.clock.resume();
    this.rooms.resend(LOCAL_CONNECTION);
  }

  /** « Finir le tour » : la prochaine échéance (tour, fin du placement) tombe tout de suite. */
  skip(): void {
    if (!this.clock.skip()) return;
    this.store.saveClock();
  }

  /** Garde l'heure de jeu (page fermée, retour à l'accueil). */
  saveClock(): void {
    this.store.saveClock();
  }

  /** Attend la fin des écritures (tests). */
  flush(): Promise<void> {
    return this.rooms.flush();
  }

  /**
   * Partie quittée ou finie : tout s'arrête et la sauvegarde est effacée, après les dernières
   * écritures (sinon elles la recréeraient).
   */
  async discard(): Promise<void> {
    this.rooms.dispose();
    this.clock.dispose();
    await this.rooms.flush();
    clearLocalSave(this.storage);
  }

  /** Arrête la partie en mémoire ; la sauvegarde reste. */
  dispose(): void {
    this.store.saveClock();
    this.rooms.dispose();
    this.clock.dispose();
  }
}
