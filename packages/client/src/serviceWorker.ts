/** Le cache de production permet de rouvrir le solo local sans réseau après une première visite. */
export function registerOfflineClient(): void {
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      void navigator.serviceWorker
        .register(`${import.meta.env.BASE_URL}offline-worker.js`)
        .catch(() => {
          // La partie reste jouable en ligne si le navigateur refuse le service worker.
        });
    });
  }
}
