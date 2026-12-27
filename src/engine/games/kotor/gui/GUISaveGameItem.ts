import type { SaveGame } from "@engine/save/SaveGame";
import { GUIProtoItem } from "@engine/gui";
import type { GameMenu, GUIControl } from "@engine/gui";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { GFFStruct } from "@core/resource/GFFStruct";

/**
 * GUISaveGameItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUISaveGameItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUISaveGameItem extends GUIProtoItem {

  declare node: SaveGame;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    // Fixed-pitch row: do not grow the extent to wrapped text.
    this.listRowAlignExtentToWrappedText = false;
  }

  /**
   * base row extent — K1 PopulateGameList pushes a stack extent
   * {left 0, top 0, width 0, height 0x2a} and passes it into Initialize
   *. Row height is 42; width 0 is resolved to viewport-2*padding in
   * OrganizeControls. The PROTOITEM GFF height (50) is never used for the row.
   */
  getProtoBaseExtent(_list: GUIListBox): ProtoRowExtent {
    return { left: 0, top: 0, width: 0, height: 42 };
  }

  createControl(){
    try{
      super.createControl();
      // The layout's frame is white; KotOR draws it in the menu's blue, and yellow when selected.
      this.setBorderColor(this.defaultColor.r, this.defaultColor.g, this.defaultColor.b);
      this.setHighlightColor(this.defaultHighlightColor.r, this.defaultHighlightColor.g, this.defaultHighlightColor.b);
      this.setText(this.node.getFullName());
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

}
