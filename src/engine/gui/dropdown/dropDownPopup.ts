/**
 * Where the drop-down's list opens and which row a typed letter picks.
 * Pure, in the menu panel's own pixels (y grows downward).
 *
 * @file dropDownPopup.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

export interface PopupPlacementInput {
  /** The closed control's top and height. */
  anchorTop: number;
  anchorHeight: number;
  rowHeight: number;
  count: number;
  maxRows: number;
  /** The list's frame, top and bottom together. */
  frame: number;
  /** The part of the panel on screen. */
  viewTop: number;
  viewBottom: number;
}

export interface PopupPlacement {
  top: number;
  height: number;
  /** Rows shown; the rest scroll. */
  rows: number;
  /** Opens above the control. */
  upward: boolean;
}

/**
 * Opens below the control when the list fits there, else above when it fits
 * there, else on whichever side has more room, with fewer rows (never under one).
 */
export function placePopup(input: PopupPlacementInput): PopupPlacement {
  const { anchorTop, anchorHeight, rowHeight, frame, viewTop, viewBottom } = input;
  const wanted = Math.max(1, Math.min(Math.max(0, input.count | 0), Math.max(1, input.maxRows | 0)));
  const need = (rows: number) => rows * rowHeight + frame;
  const below = viewBottom - (anchorTop + anchorHeight);
  const above = anchorTop - viewTop;
  const upward = need(wanted) > below && (need(wanted) <= above || above > below);
  const space = upward ? above : below;
  const fits = rowHeight > 0 ? Math.floor((space - frame) / rowHeight) : wanted;
  const rows = Math.max(1, Math.min(wanted, fits));
  const height = need(rows);
  return {
    top: upward ? anchorTop - height : anchorTop + anchorHeight,
    height,
    rows,
    upward,
  };
}

/**
 * The next item after `start` whose label starts with `char`, round from the
 * top, ignoring case; -1 when none does.
 */
export function typeAheadIndex(labels: readonly string[], start: number, char: string): number {
  const wanted = String(char || '').toLowerCase();
  if(wanted.length !== 1 || !labels.length) return -1;
  const n = labels.length;
  const from = start >= 0 && start < n ? start : -1;
  for(let step = 1; step <= n; step++){
    const i = (from + step + n) % n;
    if(String(labels[i] ?? '').trim().toLowerCase().startsWith(wanted)) return i;
  }
  return -1;
}

/** The highlight after Home, End, Page Up or Page Down; undefined for other keys. */
export function jumpIndex(key: string, index: number, count: number, page: number): number | undefined {
  if(count <= 0) return undefined;
  const at = index < 0 ? 0 : index;
  switch(key){
    case 'Home': return 0;
    case 'End': return count - 1;
    case 'PageUp': return Math.max(0, at - Math.max(1, page));
    case 'PageDown': return Math.min(count - 1, (index < 0 ? -1 : at) + Math.max(1, page));
    default: return undefined;
  }
}
