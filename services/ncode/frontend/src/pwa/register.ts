/** Registers public/sw.js (K2) in the built app. Not during development, and only where browsers
 * allow it: HTTPS or localhost. Without it Ncode works the same, it just needs the connection to open. */
export function registerServiceWorker(): void {
  // The embedded app is mounted on clean MBS routes; do not register an origin-wide worker
  // that could intercept unrelated MBS pages. Kanban's offline queue remains app-managed.
  if (import.meta.env.VITE_MBS_EMBEDDED === '1') return;
  if (!import.meta.env.PROD || typeof navigator === 'undefined' || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  window.addEventListener('load', () => {
    void navigator.serviceWorker.getRegistrations().then(async (registrations) => {
      // Remove the previous Ncode worker, which used to claim the whole MBS origin.
      const obsolete = registrations.filter((registration) => {
        const worker = registration.active ?? registration.waiting ?? registration.installing;
        if (!worker) return false;
        try {
          return new URL(worker.scriptURL).pathname === '/sw.js' && new URL(registration.scope).pathname === '/';
        } catch {
          return false;
        }
      });
      await Promise.all(obsolete.map((registration) => registration.unregister()));
      await navigator.serviceWorker.register('/ncode/sw.js', { scope: '/ncode/' });
    }).catch(() => undefined); // e.g. a private window that refuses it
  });
}
