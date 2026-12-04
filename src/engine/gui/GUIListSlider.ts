import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import type { GameMenu } from "@engine/gui/GameMenu";
import type { GUIControl } from "@engine/gui/GUIControl";
import { GUISlider } from "@engine/gui/GUISlider";
import { asExtentInt, listLocalFromWorldBox } from "@engine/gui/GUICoord";

/**
 * A slider inside a list row. A slider measures the mouse against its own
 * extent in panel space, but a row's controls have row-local extents and
 * scroll with the list, so this one reads the mouse in list-viewport space
 * less the offsets of the rows it sits in.
 */
export class GUIListSlider extends GUISlider {

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
  }

  getPanelLocalMouse(): { x: number; y: number } {
    let list: GUIControl | undefined = this.parent;
    let left = 0;
    let top = 0;
    while (list && !(list.objectType & GUIControlTypeMask.GUIListBox)) {
      left += asExtentInt(list.extent.left);
      top += asExtentInt(list.extent.top);
      list = list.parent;
    }
    if (!list) return super.getPanelLocalMouse();
    const ui = this.getPanelSpaceUIMouseInt();
    const box = list.getPanelSpaceBox();
    const local = listLocalFromWorldBox(ui.x, ui.y, box.min.x, box.min.y, box.max.y);
    const origin = (list as unknown as { getViewportOrigin(): { x: number; y: number } }).getViewportOrigin();
    return { x: local.x - origin.x - left, y: local.y - origin.y - top };
  }

}
