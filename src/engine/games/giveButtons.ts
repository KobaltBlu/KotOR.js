import type { GFFObject } from "@core/resource/GFFObject";
import {
  cloneGuiControl, findGuiControl, getGuiControlsField, getMaxGuiControlId, setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiControlText,
} from "@engine/gui/guiLayoutEdit";
import { otherPlayers } from "@engine/multiplayer/multiplayerRole";

/** Two for each other player there can be: one for the chosen item, one for credits. */
export const GIVE_BUTTONS = ['BTN_GIVE1', 'BTN_GIVE2', 'BTN_GIVE3', 'BTN_GIVE4'] as const;

/** Letters of a name that fit on a button. */
const LONGEST_NAME = 12;

interface Place { left: number; top: number; width: number; height: number; }

export interface GiveChoice {
  player: number;
  isCredits: boolean;
  text: string;
}

/** What one button takes from the description's height. */
export const GIVE_ROW = 28;

/** Adds the buttons to the inventory's layout, looking like `model`, upwards from `lowest`. */
export function addGiveButtons(gff: GFFObject, model: string, lowest: Place): void {
  const button = findGuiControl(gff, model);
  if(!button) return;
  GIVE_BUTTONS.forEach((tag, i) => {
    const extra = cloneGuiControl(button);
    setGuiControlId(extra, getMaxGuiControlId(gff) + 1);
    setGuiControlTag(extra, tag);
    setGuiControlText(extra, '');
    setGuiControlExtent(extra, { ...lowest, top: lowest.top - i * GIVE_ROW });
    getGuiControlsField(gff)?.addChildStruct(extra);
  });
}

/** What the buttons do, first to last. Empty when playing alone. */
export function giveChoices(): GiveChoice[] {
  return otherPlayers().slice(0, GIVE_BUTTONS.length / 2).flatMap(({ id, name }) => {
    const short = [...name].slice(0, LONGEST_NAME).join('').trim();
    return [{ player: id, isCredits: false, text: `Give to ${short}` }, { player: id, isCredits: true, text: `Credits to ${short}` }];
  });
}
