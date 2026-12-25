import type { GFFObject } from "@core/resource/GFFObject";
import {
  cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, getGuiControlExtent, setGuiControlExtent,
  setGuiControlId, setGuiControlTag, setGuiControlText,
} from "@engine/gui/guiLayoutEdit";

export const MULTIPLAYER_BUTTON_TAG = 'BTN_MULTIPLAYER';

/** Adds a Multiplayer button to the in-game options: under the buttons on the left, or one more of them when Close is in the way. */
export function addMultiplayerButton(gff: GFFObject): void {
  const close = findGuiControl(gff, 'BTN_EXIT');
  const quit = findGuiControl(gff, 'BTN_QUIT');
  if(!close || !quit || findGuiControl(gff, MULTIPLAYER_BUTTON_TAG)) return;
  const column = getGuiControlExtent(quit);
  const small = getGuiControlExtent(close);
  const left = Math.round(column.left + (column.width - small.width) / 2);
  const above = findGuiControl(gff, 'BTN_SOUND');
  const inColumn = !!above && Math.abs(left - small.left) < small.width;
  const button = cloneGuiControl(inColumn ? quit : close);
  setGuiControlTag(button, MULTIPLAYER_BUTTON_TAG);
  setGuiControlId(button, getMaxGuiControlId(gff) + 1);
  setGuiControlText(button, 'Multiplayer');
  setGuiControlExtent(button, inColumn ? { top: 2 * column.top - getGuiControlExtent(above).top } : { left });
  getGuiControlsField(gff)?.addChildStruct(button);
}
