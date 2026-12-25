import type { GFFObject } from "@core/resource/GFFObject";
import {
  cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiControlText,
} from "@engine/gui/guiLayoutEdit";
import { otherPlayers } from "@engine/multiplayer/multiplayerRole";

/** One for each other player there can be. */
export const GIVE_BUTTONS = ['BTN_GIVE1', 'BTN_GIVE2'] as const;

/** Letters of a name that fit on a button. */
const LONGEST_NAME = 12;

interface Place { left: number; top: number; width: number; height: number; }

/** Adds a button per other player to the inventory's layout, looking like `model`. */
export function addGiveButtons(gff: GFFObject, model: string, places: readonly Place[]): void {
  const button = findGuiControl(gff, model);
  if(!button) return;
  GIVE_BUTTONS.forEach((tag, i) => {
    const extra = cloneGuiControl(button);
    setGuiControlId(extra, getMaxGuiControlId(gff) + 1);
    setGuiControlTag(extra, tag);
    setGuiControlText(extra, '');
    setGuiControlExtent(extra, places[i]);
    getGuiControlsField(gff)?.addChildStruct(extra);
  });
}

/** What the buttons say, first to last. Empty when playing alone. */
export function giveButtonTexts(): string[] {
  return otherPlayers().slice(0, GIVE_BUTTONS.length).map(({ name }) => `Give to ${[...name].slice(0, LONGEST_NAME).join('').trim()}`);
}
