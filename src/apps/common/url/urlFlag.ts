/**
 * One-time URL flags (`?name` or `?name=1`): an action asked for by a link,
 * done once and then taken out of the address, so a reload or a bookmark
 * doesn't repeat it.
 *
 * @file urlFlag.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export function hasUrlFlag(name: string, href: string = window.location.href): boolean {
  return new URL(href).searchParams.has(name);
}

/** The address without the flag; other parameters and the hash stay. */
export function withoutUrlFlag(name: string, href: string): string {
  const url = new URL(href);
  url.searchParams.delete(name);
  return url.toString();
}

/** Take the flag out of the address bar without reloading or adding a history entry. */
export function removeUrlFlag(name: string): void {
  window.history.replaceState(window.history.state, '', withoutUrlFlag(name, window.location.href));
}
