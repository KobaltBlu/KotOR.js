/**
 * WebAppOffline
 *
 * Registers the site's offline worker (/sw.js) so the launcher, the games and
 * Forge open without a network once they have been loaded. Player game files
 * are read from the player's own folder and are never cached here.
 *
 * Only the hosted web build registers it. The dev server and the desktop app
 * don't, and a dev server page removes a worker left behind by a production
 * build served on the same address, so it never serves stale files.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file WebAppOffline.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class WebAppOffline {

  static readonly WORKER_URL = '/sw.js';

  /** True when this build ships the offline worker. */
  static get enabled(): boolean {
    return process.env.OFFLINE_WORKER === 'true';
  }

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext;
  }

  /**
   * Registers the worker. `applyUpdates` is for the launcher only: when a new
   * release is waiting and the launcher is the only page open, it switches to
   * the new release and reloads. Game and Forge pages never reload mid-session;
   * they pick up the new release the next time the launcher does.
   */
  static async register(options: { applyUpdates?: boolean } = {}): Promise<void> {
    if (!WebAppOffline.supported) return;
    if (!WebAppOffline.enabled) {
      await WebAppOffline.unregisterStale();
      return;
    }
    try {
      const registration = await navigator.serviceWorker.register(WebAppOffline.WORKER_URL, { scope: '/' });
      if (options.applyUpdates) WebAppOffline.watchForUpdates(registration);
    } catch (e) {
      console.warn('Offline support is unavailable:', e);
    }
  }

  private static watchForUpdates(registration: ServiceWorkerRegistration): void {
    const hadController = !!navigator.serviceWorker.controller;
    let reloading = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      // The first install also takes control; only a release change reloads.
      if (!hadController || reloading) return;
      reloading = true;
      window.location.reload();
    });

    const askToActivate = (worker: ServiceWorker | null) => {
      if (worker && navigator.serviceWorker.controller) worker.postMessage({ type: 'activate-if-alone' });
    };
    askToActivate(registration.waiting);
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') askToActivate(worker);
      });
    });
  }

  private static async unregisterStale(): Promise<void> {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      for (const registration of registrations) {
        const script = registration.active?.scriptURL || registration.waiting?.scriptURL || registration.installing?.scriptURL || '';
        if (script && new URL(script).pathname === WebAppOffline.WORKER_URL) await registration.unregister();
      }
    } catch (e) { /* nothing to clean up */ }
  }
}
