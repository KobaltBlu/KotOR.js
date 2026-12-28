import { GUIKeyMapItem as K1_GUIKeyMapItem } from "@engine/games/kotor/gui/GUIKeyMapItem";
import { guiTextPalette, rgbArgs, TSL_CHANGED_COLOR } from "@engine/gui/guiTextPalette";

/**
 * GUIKeyMapItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUIKeyMapItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIKeyMapItem extends K1_GUIKeyMapItem {

  /** A changed key is orange, selected or not; the others have dark teal frames. */
  protected applyChangedColors(){
    const { selectBorder, highlight } = guiTextPalette();
    for(const button of [this.buttonLabel, this.buttonKey]){
      button.setBorderColor(...rgbArgs(this.node.editDirty ? TSL_CHANGED_COLOR : selectBorder));
      button.setHighlightColor(...rgbArgs(this.node.editDirty ? TSL_CHANGED_COLOR : highlight));
    }
  }

}
