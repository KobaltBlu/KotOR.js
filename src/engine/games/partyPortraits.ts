import type { GFFObject } from "@core/resource/GFFObject";
import type { GameMenu } from "@engine/gui/GameMenu";
import {
  cloneGuiControl, findGuiControl, getGuiControlExtent, getGuiControlsField, getGuiControlTag, getMaxGuiControlId, setGuiControlExtent, setGuiControlId, setGuiControlTag,
} from "@engine/gui/guiLayoutEdit";

/** Portraits the games draw: the leader and two companions. */
const STOCK_PORTRAITS = 3;
/** With a hero for each guest there can be. */
export const PARTY_PORTRAITS = 5;

/** What makes up a portrait, without its number. */
const PARTS = ['LBL_BACK', 'LBL_CHAR', 'BTN_CHAR', 'PB_VIT', 'PB_FORCE', 'LBL_DEBILATATED', 'LBL_LEVELUP'];

/**
 * The number of the portrait that shows this party member. The first companion
 * has the third one; everyone after the second companion follows in order.
 */
export function portraitOf(member: number): number {
  if(member === 1) return 3;
  if(member === 2) return 2;
  return member + 1;
}

/** Carries the row of portraits on for guests' heroes: each looks like number `last` and stands one `step` further. */
export function addPartyPortraits(gff: GFFObject, last: number, step: { x: number; y: number }): void {
  const controls = getGuiControlsField(gff);
  if(!controls) return;
  const models = controls.getChildStructs().filter((control) => PARTS.some((part) => getGuiControlTag(control) === part + last));
  for(let n = STOCK_PORTRAITS + 1; n <= PARTY_PORTRAITS; n++){
    const steps = n - STOCK_PORTRAITS;
    for(const model of models){
      const tag = getGuiControlTag(model).slice(0, -1) + n;
      let part = findGuiControl(gff, tag);
      if(!part){
        part = cloneGuiControl(model);
        setGuiControlTag(part, tag);
        setGuiControlId(part, getMaxGuiControlId(gff) + 1);
        controls.addChildStruct(part);
      }
      const { left, top } = getGuiControlExtent(model);
      setGuiControlExtent(part, { left: left + step.x * steps, top: top + step.y * steps });
    }
  }
}

/** Keeps the added portraits at the same edge of the screen as the one they were made from, once they are built. */
export function dockPartyPortraits(menu: GameMenu, last: number): void {
  for(const part of PARTS){
    const model = menu.getControlByName(part + last);
    for(let n = STOCK_PORTRAITS + 1; n <= PARTY_PORTRAITS; n++){
      const added = menu.getControlByName(part + n);
      if(!model || !added) continue;
      added.anchor = model.anchor;
      added.recalculate();
    }
  }
}
