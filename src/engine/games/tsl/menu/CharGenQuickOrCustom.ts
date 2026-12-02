import type { GameMenu, GUIListBox, GUIButton } from "@engine/gui";
import { CharGenQuickOrCustom as K1_CharGenQuickOrCustom } from "@engine/games/kotor/menu/CharGenQuickOrCustom";

/**
 * CharGenQuickOrCustom class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenQuickOrCustom.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenQuickOrCustom extends K1_CharGenQuickOrCustom {

  declare BTN_BACK: GUIButton;
  declare LB_DESC: GUIListBox;
  declare QUICK_CHAR_BTN: GUIButton;
  declare CUST_CHAR_BTN: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'qorcpnl_p';
    this.background = '';
    this.voidFill = false;
  }

  /** The TSL layout already puts the panel in place. */
  protected placePanel() {
    this.recalculatePosition();
  }

  protected placeChildPanel(_panel: GameMenu) { }

}
