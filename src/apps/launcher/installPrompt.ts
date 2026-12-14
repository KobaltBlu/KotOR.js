/**
 * Keeps the browser's "install this app" prompt so the launcher can offer its
 * own Install button. The browser fires the event once, early, and only while
 * the site is not installed; this module is imported first so it is never
 * missed.
 */

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

type Listener = (available: boolean) => void;

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<Listener>();

function notify(): void {
  for (const listener of listeners) listener(!!deferred);
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (event) => {
    // Stop the browser's own mini-infobar; the launcher shows its button instead.
    event.preventDefault();
    deferred = event as BeforeInstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    notify();
  });
}

export const InstallPrompt = {
  get available(): boolean {
    return !!deferred;
  },

  subscribe(listener: Listener): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  /** Shows the browser's install dialog. Must run from a click. */
  async show(): Promise<boolean> {
    const event = deferred;
    if (!event) return false;
    deferred = null;
    notify();
    await event.prompt();
    const { outcome } = await event.userChoice;
    return outcome === 'accepted';
  },
};
