/**
 * @file twoDAColumnWidth.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import type { TwoDALike } from "@apps/forge/helpers/twoDAIndexOptions";

/** Cells are set in a fixed-width font, so the longest text decides. */
const CELL_CHAR = 7;
const HEADER_CHAR = 8;
const CELL_PADDING = 18;
/** The sort mark and the resize handle. */
const HEADER_PADDING = 34;
const NARROWEST = 60;

/** The width in pixels at which every row of a column can be read in full. */
export function twoDAColumnWidth(table: TwoDALike, column: string): number {
  const title = column === "__rowlabel" ? "ID" : column;
  let longest = 0;
  for (const row of Object.values(table.rows ?? {})) {
    longest = Math.max(longest, String(row?.[column] ?? "").length);
  }
  return Math.max(NARROWEST, title.length * HEADER_CHAR + HEADER_PADDING, longest * CELL_CHAR + CELL_PADDING);
}
