/** Textes d'interface des codes renvoyés par le serveur. */
import type { OrderErrorCode, ServerErrorCode } from '@rip/shared';

export const serverErrorText: Record<ServerErrorCode, string> = {
  malformed: 'Message refusé par le serveur.',
  tooLarge: 'Message trop long.',
  rateLimited: 'Trop de clics : patiente un instant.',
  serverFull: 'Le serveur est plein, réessaie plus tard.',
  roomNotFound: 'Ce salon n’existe pas ou a été fermé.',
  roomFull: 'Ce salon est complet (8 joueurs).',
  roomStarted: 'La partie de ce salon a déjà commencé.',
  notInRoom: 'Tu n’es dans aucun salon.',
  alreadyInRoom: 'Tu es déjà dans un salon.',
  notCreator: 'Seul le créateur du salon peut lancer la partie.',
  notEnoughPlayers: 'Il faut au moins deux joueurs pour lancer la partie.',
  wrongPhase: 'Action impossible à ce moment de la partie.',
  badSession: 'Impossible de reprendre ta place dans ce salon.',
  noHq: 'Pose d’abord ton QG sur la carte.',
  replaced: 'La partie est ouverte dans un autre onglet.',
};

export const orderErrorText: Record<OrderErrorCode, string> = {
  wrongMap: 'Carte différente de celle de la partie.',
  gameOver: 'La partie est terminée.',
  unknownPlayer: 'Tu ne joues pas dans cette partie.',
  invalidShare: 'Part de réserve invalide.',
  targetOutsideMap: 'Cible hors de la carte.',
  targetOwned: 'Cette cellule est déjà à toi.',
  tooManyPushes: 'Déjà deux poussées en cours.',
  noTroops: 'Aucune troupe en réserve.',
  noFrontier: 'Aucune cellule à prendre au bord de ton territoire.',
};
