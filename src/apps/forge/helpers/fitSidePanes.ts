/**
 * @file fitSidePanes.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

/** Share of the width the middle keeps while the side panes can still give way. */
const CENTER_SHARE = 0.45;
const NARROWEST_PANE = 170;

/**
 * Widths to draw the west and east panes at. In a narrow window both give up
 * space in proportion, so what is being edited stays large enough to work in.
 */
export function fitSidePanes(total: number, west: number, east: number): [number, number] {
  const room = total * (1 - CENTER_SHARE);
  if (west + east <= room) return [west, east];
  const scale = room / (west + east);
  const fit = (size: number) => Math.max(Math.min(size, NARROWEST_PANE), Math.floor(size * scale));
  return [fit(west), fit(east)];
}
