/**
 * Open a page of the project's in the user's own browser.
 *
 * @file openProjectUrl.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export function openProjectUrl(url: string): void {
  if (typeof window.electron?.openExternal === "function") window.electron.openExternal(url);
  else window.open(url, "_blank", "noopener,noreferrer");
}
