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

/** A new release is installed but other KotOR.js pages still use the old one. */
export interface WebAppUpdateWaiting {
  /** Pages besides this one that are still open. */
  otherPages: number;
}

type UpdateListener = (update: WebAppUpdateWaiting | null) => void;

export class WebAppOffline {

  static readonly WORKER_URL = '/sw.js';

  static #updateListeners = new Set<UpdateListener>();
  static #updateWaiting: WebAppUpdateWaiting | null = null;

  /** True when this build ships the offline worker. */
  static get enabled(): boolean {
    return process.env.OFFLINE_WORKER === 'true';
  }

  static get supported(): boolean {
    return typeof navigator !== 'undefined' && 'serviceWorker' in navigator && window.isSecureContext;
  }

  /** The update waiting for other pages to close, if any. */
  static get updateWaiting(): WebAppUpdateWaiting | null {
    return WebAppOffline.#updateWaiting;
  }

  /** Calls `listener` whenever the waiting-update state changes. Returns an unsubscribe. */
  static onUpdateWaiting(listener: UpdateListener): () => void {
    WebAppOffline.#updateListeners.add(listener);
    return () => WebAppOffline.#updateListeners.delete(listener);
  }

  /**
   * Registers the worker. `applyUpdates` is for the launcher only: when a new
   * release is waiting and the launcher is the only page open, it switches to
   * the new release and reloads; otherwise it reports the waiting update so the
   * launcher can say so. Game and Forge pages never reload mid-session.
   */
  static async register(options: { applyUpdates?: boolean } = {}): Promise<void> {
    if (!WebAppOffline.supported) return;
    if (!WebAppOffline.enabled) {
      await WebAppOffline.unregisterStale();
      return;
    }
    WebAppOffline.requestPersistentStorage();
    try {
      const registration = await navigator.serviceWorker.register(WebAppOffline.WORKER_URL, { scope: '/' });
      if (options.applyUpdates) WebAppOffline.watchForUpdates(registration);
    } catch (e) {
      console.warn('Offline support is unavailable:', e);
    }
  }

  /**
   * Asks the browser not to clear this site's storage when disk space runs
   * low: Forge projects and settings kept in the browser, and the offline
   * copy of the site. Installed apps are usually granted this without a prompt.
   */
  static async requestPersistentStorage(): Promise<boolean> {
    try {
      if (!navigator.storage?.persist) return false;
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    } catch (e) {
      return false;
    }
  }

  private static setUpdateWaiting(update: WebAppUpdateWaiting | null): void {
    WebAppOffline.#updateWaiting = update;
    for (const listener of WebAppOffline.#updateListeners) listener(update);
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

    navigator.serviceWorker.addEventListener('message', (event) => {
      const data = event.data || {};
      if (data.type === 'update-waiting') {
        WebAppOffline.setUpdateWaiting({ otherPages: Number(data.otherPages) || 0 });
      }
    });

    const askToActivate = () => {
      const worker = registration.waiting;
      if (worker && navigator.serviceWorker.controller) worker.postMessage({ type: 'activate-if-alone' });
    };
    askToActivate();
    registration.addEventListener('updatefound', () => {
      const worker = registration.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') askToActivate();
      });
    });
    // Another KotOR.js window may have closed while this one was in the back.
    window.addEventListener('focus', askToActivate);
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
