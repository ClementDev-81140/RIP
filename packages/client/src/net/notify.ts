/**
 * Notifications de nouveau tour (jalon M9) : le joueur les active depuis le menu ; le navigateur
 * demande alors son accord. Le choix est gardé dans ce navigateur.
 */
const KEY = 'rip.notify';

/** Le navigateur sait notifier. */
export const notificationsSupported = (): boolean => typeof Notification !== 'undefined';

/** Notifications voulues et permises. */
export function notificationsWanted(): boolean {
  return (
    notificationsSupported() &&
    Notification.permission === 'granted' &&
    localStorage.getItem(KEY) === 'on'
  );
}

/** Active (après accord du navigateur) ou coupe ; rend l'état obtenu. */
export async function setNotificationsWanted(on: boolean): Promise<boolean> {
  if (!on || !notificationsSupported()) {
    localStorage.setItem(KEY, 'off');
    return false;
  }
  const permission =
    Notification.permission === 'default'
      ? await Notification.requestPermission()
      : Notification.permission;
  localStorage.setItem(KEY, permission === 'granted' ? 'on' : 'off');
  return permission === 'granted';
}
