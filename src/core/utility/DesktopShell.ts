/**
 * Which desktop shell, if any, the app's pages are running in.
 *
 * The Electron shell loads the pages from `file:` URLs. The Tauri shell
 * serves them from its own origin and announces itself with
 * `window.__KOTOR_DESKTOP__` before any page script runs. Both give the
 * pages the same desktop bridge (`window.fs`, `window.dialog`,
 * `window.electron`), so the rest of the app only needs to know whether it
 * is in a desktop shell at all.
 */
export type DesktopShellKind = 'electron' | 'tauri';

export function desktopShell(): DesktopShellKind | null {
  if (typeof window === 'undefined') return null;
  if (window.__KOTOR_DESKTOP__?.shell === 'tauri') return 'tauri';
  if (window.location?.origin === 'file://') return 'electron';
  return null;
}

/** Whether the pages run in a desktop shell rather than a browser. */
export function isDesktopShell(): boolean {
  return desktopShell() !== null;
}
