import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { truncDiv } from "@engine/gui/GUICoord";

/** The lines of a text that are drawn, and where the first of them starts below the top of the box. */
export interface TextLineRange {
  first: number;
  /** One past the last line drawn. */
  end: number;
  top: number;
}

/**
 * Which lines of a text taller than its box are drawn; null when it fits.
 * Centred and bottom-aligned text loses whole lines from the top until the
 * rest fits, and a line that would start below the box is left out. One line
 * always stays, so a box a little lower than its font still shows its text.
 */
export function visibleTextLines(lineCount: number, lineHeight: number, boxHeight: number, vertical: number): TextLineRange | null {
  if(lineCount < 1 || lineHeight <= 0 || boxHeight <= 0 || lineCount * lineHeight <= boxHeight) return null;

  let first = 0;
  let top = 0;
  if(vertical === GUIControlAlignment.VerticalCenter){
    top = truncDiv(boxHeight - lineCount * lineHeight, 2);
    while(top < 0 && first < lineCount - 1){
      top += lineHeight;
      first++;
    }
    if(top < 0 || top > boxHeight) top = truncDiv(boxHeight - lineHeight, 2);
  }else if(vertical === GUIControlAlignment.VerticalBottom){
    while((lineCount - first) * lineHeight > boxHeight && first < lineCount - 1) first++;
    top = boxHeight - (lineCount - first) * lineHeight;
  }

  const end = Math.min(lineCount, first + Math.max(1, Math.floor((boxHeight - top) / lineHeight) + 1));
  return { first, end, top };
}
