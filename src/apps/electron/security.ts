import { app, BrowserWindow, dialog, session, shell, WebContents } from "electron";
import * as path from "path";
import { isAppUrl, isPermissionAllowed, isSafeExternalUrl } from "./urlPolicy";

/**
 * The folder holding the app's pages. The main-process code is compiled
 * into `<renderer root>/electron`, both in a dev checkout (`dist/electron`)
 * and in a packaged app (`dist-electron/electron`).
 */
export const RENDERER_ROOT = path.resolve(__dirname, "..");

/** The preload script that gives the app's pages their file-system bridge. */
export const PRELOAD_PATH = path.join(__dirname, "preload.js");

/** Whether `url` is one of the app's own bundled pages. */
export function isTrustedAppUrl(url: string | undefined | null): boolean {
  return isAppUrl(url, RENDERER_ROOT);
}

/**
 * Whether an IPC message came from one of the app's own pages, in its top
 * frame. Embedded store or video frames, and any page the app was somehow
 * navigated to, can't drive the main process.
 */
export function isTrustedSender(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
  const frame = event.senderFrame;
  if (!frame || frame.parent) return false;
  return isTrustedAppUrl(frame.url);
}

/** Open a web or mail link in the user's default app; anything else is refused. */
export function openExternalSafely(url: string): boolean {
  if (!isSafeExternalUrl(url)) {
    console.warn("Refused to open external link", url);
    return false;
  }
  void shell.openExternal(url);
  return true;
}

/**
 * Keep every window on the app's own pages: navigating a window elsewhere
 * opens the link in the browser instead, and `<webview>` tags are refused.
 */
function guardWebContents(contents: WebContents): void {
  const keepOnAppPages = (event: Electron.Event, url: string) => {
    if (isTrustedAppUrl(url)) return;
    event.preventDefault();
    openExternalSafely(url);
  };
  contents.on("will-navigate", keepOnAppPages);
  contents.on("will-redirect", keepOnAppPages);
  contents.on("will-attach-webview", (event) => event.preventDefault());
  contents.on("will-prevent-unload", (event) => {
    if (leaveUnsaved(contents)) event.preventDefault();
  });
}

/**
 * Ask before a page with unsaved work or a running export closes or reloads. A browser asks by
 * itself; here the window would stay open without a word.
 */
function leaveUnsaved(contents: WebContents): boolean {
  const options: Electron.MessageBoxSyncOptions = {
    type: "warning",
    title: "KotOR.js",
    message: "Leave now?",
    detail: "Some changes are not saved, or an export is still running.",
    buttons: ["Leave Anyway", "Stay"],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  };
  const window = BrowserWindow.fromWebContents(contents);
  const choice = window ? dialog.showMessageBoxSync(window, options) : dialog.showMessageBoxSync(options);
  return choice === 0;
}

/** Install the app-wide guards. Call once, before any window opens. */
export function installSecurityGuards(): void {
  app.on("web-contents-created", (_event, contents) => guardWebContents(contents));

  app.whenReady().then(() => {
    const ses = session.defaultSession;
    ses.setPermissionRequestHandler((_contents, permission, callback, details) => {
      callback(isPermissionAllowed(permission, details.requestingUrl, RENDERER_ROOT));
    });
    ses.setPermissionCheckHandler((_contents, permission, requestingOrigin, details) => {
      return isPermissionAllowed(permission, details.requestingUrl || requestingOrigin, RENDERER_ROOT);
    });
  });
}
