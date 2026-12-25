import type { GFFObject } from "@core/resource/GFFObject";
import {
  cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, getGuiControlExtent, setGuiControlExtent,
  setGuiControlId, setGuiControlTag, setGuiControlText,
} from "@engine/gui/guiLayoutEdit";

export const MULTIPLAYER_BUTTON_TAG = 'BTN_MULTIPLAYER';

/** Adds a Multiplayer button to the in-game options: a copy of Close, under the buttons on the left. */
export function addMultiplayerButton(gff: GFFObject): void {
  const close = findGuiControl(gff, 'BTN_EXIT');
  const quit = findGuiControl(gff, 'BTN_QUIT');
  if(!close || !quit || findGuiControl(gff, MULTIPLAYER_BUTTON_TAG)) return;
  const button = cloneGuiControl(close);
  setGuiControlTag(button, MULTIPLAYER_BUTTON_TAG);
  setGuiControlId(button, getMaxGuiControlId(gff) + 1);
  setGuiControlText(button, 'Multiplayer');
  const column = getGuiControlExtent(quit);
  setGuiControlExtent(button, { left: Math.round(column.left + (column.width - getGuiControlExtent(close).width) / 2) });
  getGuiControlsField(gff)?.addChildStruct(button);
}
