import type { OrderErrorCode } from '@rip/shared';

/** Raisons de refus affichées au joueur, sans exposer les identifiants internes. */
export function orderErrorText(code: OrderErrorCode): string {
  const texts: Partial<Record<OrderErrorCode, string>> = {
    blockedZone: 'Cette zone est infranchissable.',
    noPath: 'Aucun chemin praticable vers cette zone.',
    invalidDestination: 'Destination invalide.',
    tooManyPerZone: 'La limite de bataillons dans cette zone est atteinte.',
    routed: 'Ce bataillon est en déroute.',
    noMoney: 'Argent insuffisant.',
    notInBattle: 'Ce bataillon ne participe pas à une bataille.',
    gameOver: 'La partie est terminée.',
    unknownBattalion: 'Ce bataillon ne se trouve plus dans la partie.',
    notYourBattalion: 'Ce bataillon ne vous appartient pas.',
  };
  return texts[code] ?? 'Cet ordre a été refusé par le serveur.';
}
