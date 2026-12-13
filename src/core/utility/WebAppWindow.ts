/**
 * WebAppWindow
 *
 * How the browser build moves between the launcher, the games and Forge.
 *
 * - Regular browser tab: each app opens in its own tab, and exiting closes the
 *   tab when the launcher opened it.
 * - Installed web app (standalone window): everything stays in the one app
 *   window. Launching navigates the window, and exiting goes back to the
 *   launcher, since a new window would land in the plain browser instead.
 *
 * Electron has its own window handling and does not use this.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file WebAppWindow.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class WebAppWindow {

  static readonly LAUNCHER_PATH = '/launcher/';

  /** True when running as an installed web app rather than a browser tab. */
  static isInstalled(): boolean {
    if (typeof window === 'undefined') return false;
    const modes = ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'];
    if (typeof window.matchMedia === 'function') {
      for (const mode of modes) {
        if (window.matchMedia(`(display-mode: ${mode})`).matches) return true;
      }
    }
    return (window.navigator as any).standalone === true;
  }

  /** Builds the in-site URL for an app path and profile key. */
  static appUrl(path: string, key: string): string {
    const cleanPath = String(path || '').replace(/^\/+/, '');
    return `/${cleanPath}?key=${encodeURIComponent(key)}`;
  }

  /** Opens an app: same window when installed, a new tab otherwise. */
  static launch(path: string, key: string): void {
    const url = WebAppWindow.appUrl(path, key);
    if (WebAppWindow.isInstalled()) {
      window.location.assign(url);
    } else {
      window.open(url, '_blank');
    }
  }

  /** Replaces the current page with the launcher. */
  static returnToLauncher(): void {
    window.location.replace(WebAppWindow.LAUNCHER_PATH);
  }

  /**
   * Leaves the current app. Installed: back to the launcher. Browser tab: close
   * it when script opened it, otherwise report false so the caller can tell
   * the player how to leave.
   */
  static exit(): boolean {
    if (WebAppWindow.isInstalled()) {
      WebAppWindow.returnToLauncher();
      return true;
    }
    if (window.opener) {
      window.close();
      return true;
    }
    return false;
  }
}
