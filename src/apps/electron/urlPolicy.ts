import * as path from "path";
import { fileURLToPath } from "url";

/**
 * Which URLs the desktop app treats as its own. Only the app's bundled pages
 * get the file-system bridge and the main-process IPC; everything else (a
 * page a link or an embed tries to navigate to) is opened in the user's
 * browser or refused.
 */

/** Schemes handed to the operating system when a page asks to open a link. */
const EXTERNAL_PROTOCOLS = new Set(["https:", "http:", "mailto:"]);

function isInside(root: string, target: string): boolean {
  const relative = path.relative(root, target);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
}

/** Whether `url` is a `file:` URL for a file inside the app's renderer folder. */
export function isAppUrl(url: string | undefined | null, rendererRoot: string): boolean {
  if (!url) return false;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  if (parsed.protocol !== "file:") return false;
  let filePath: string;
  try {
    filePath = fileURLToPath(parsed);
  } catch {
    return false;
  }
  return isInside(path.resolve(rendererRoot), path.resolve(filePath));
}

/** Whether a link may be passed to the operating system to open. */
export function isSafeExternalUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    return EXTERNAL_PROTOCOLS.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

/**
 * The absolute path of an app page named relative to the renderer folder
 * (a launcher profile's `launch.path`, say), or null when it would point
 * outside that folder.
 */
export function resolveAppPage(rendererRoot: string, page: string | undefined | null): string | null {
  if (typeof page !== "string" || !page.trim()) return null;
  const root = path.resolve(rendererRoot);
  const resolved = path.resolve(root, page);
  return isInside(root, resolved) ? resolved : null;
}

/**
 * Permissions any frame may have. Fullscreen is here so store and video
 * embeds can go fullscreen; everything else is only granted to the app's
 * own pages.
 */
const PERMISSIONS_FOR_ANY_FRAME = new Set(["fullscreen", "clipboard-sanitized-write"]);

/** Whether a permission request from `requestingUrl` should be granted. */
export function isPermissionAllowed(permission: string, requestingUrl: string | undefined | null, rendererRoot: string): boolean {
  if (PERMISSIONS_FOR_ANY_FRAME.has(permission)) return true;
  return isAppUrl(requestingUrl, rendererRoot);
}
