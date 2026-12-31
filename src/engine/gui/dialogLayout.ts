/**
 * Where a conversation's bars, line and replies sit on screen, in pixels from
 * the top left corner.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file dialogLayout.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export interface DialogRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Text keeps this far from the sides and the top of the screen. */
export const DIALOG_SIDE_MARGIN = 48;
export const DIALOG_TOP_MARGIN = 36;
/** Height of the bottom panel at normal text size; a taller line pushes it up. */
export const DIALOG_PANEL_HEIGHT = 100;
/** Gap between the line repeated above the replies and the picture. */
const TOP_TEXT_GAP = 5;
/** Height of the picture between the bars, as a share of the screen's width. */
const PICTURE_RATIO = 0.4285715;

/** Height of each letterbox bar: the picture between them is 7:3. */
export function dialogBarHeight(viewWidth: number, viewHeight: number): number {
  return Math.trunc((viewHeight - Math.trunc(viewWidth * PICTURE_RATIO)) / 2);
}

/**
 * The bottom panel, which holds the spoken line and then the replies. A line
 * taller than the panel pushes its top up; the bottom bar starts where the
 * panel does. TSL always leaves the panel room on screen. K1 does not, but it
 * only matters on screens wider than 16:9, where its text would be lost. The
 * panel is as many times taller as the text is larger, but a line pushes it up
 * from the same height at every text size.
 */
export function dialogPanelRect(viewWidth: number, viewHeight: number, textHeight: number, isTSL: boolean, textScale: number): DialogRect {
  const panelHeight = Math.trunc(DIALOG_PANEL_HEIGHT * textScale);
  let top = viewHeight - dialogBarHeight(viewWidth, viewHeight);
  if(isTSL || viewWidth * 9 > viewHeight * 16){
    top = Math.min(top, viewHeight - panelHeight);
  }
  const extra = Math.max(0, textHeight - DIALOG_PANEL_HEIGHT);
  return {
    left: DIALOG_SIDE_MARGIN,
    top: top - extra,
    width: viewWidth - DIALOG_SIDE_MARGIN * 2,
    height: panelHeight + extra,
  };
}

/** The line repeated above the replies: at the foot of the top bar, which grows to fit it. */
export function dialogTopTextRect(viewWidth: number, viewHeight: number, textHeight: number): DialogRect {
  const room = dialogBarHeight(viewWidth, viewHeight) - DIALOG_TOP_MARGIN - TOP_TEXT_GAP;
  return {
    left: DIALOG_SIDE_MARGIN,
    top: DIALOG_TOP_MARGIN,
    width: viewWidth - DIALOG_SIDE_MARGIN * 2,
    height: Math.max(room, textHeight),
  };
}

/** The reply list grows with the text and shows whole lines of it only. */
export function dialogReplyListHeight(listHeight: number, fontHeight: number, textScale: number): number {
  const height = Math.trunc(listHeight * textScale);
  return fontHeight > 0 ? height - height % fontHeight : height;
}
