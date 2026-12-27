import type { GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { GameState } from "@engine/runtime/GameState";
import { CharGenQuickPanel as K1_CharGenQuickPanel } from "@engine/games/kotor/menu/CharGenQuickPanel";

/**
 * CharGenQuickPanel class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenQuickPanel.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenQuickPanel extends K1_CharGenQuickPanel {

  declare BTN_BACK: GUIButton;
  declare BTN_CANCEL: GUIButton;
  declare LBL_3: GUIControl;
  declare LBL_2: GUIControl;
  declare LBL_1: GUIControl;
  declare BTN_STEPNAME1: GUIButton;
  declare LBL_NUM1: GUILabel;
  declare BTN_STEPNAME2: GUIButton;
  declare LBL_NUM2: GUILabel;
  declare BTN_STEPNAME3: GUIButton;
  declare LBL_NUM3: GUILabel;

  /** "All settings for this character will be lost. Proceed?" */
  protected cancelWarning: number | undefined = 0x1ad27;

  constructor(){
    super();
    this.gui_resref = 'quickpnl_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    if(skipInit) return;
    this._button_x = this.BTN_CANCEL;
    // The TSL panel is laid out in place already.
    this.tGuiPanel.offset.x = 0;
    this.tGuiPanel.offset.y = 0;
    this.recalculatePosition();
  }

  /** Start goes on with the first two steps; on the last it cancels, as the original does. */
  triggerControllerStartPress() {
    const step = GameState.CharGenManager.quickStep;
    const steps = [this.BTN_STEPNAME1, this.BTN_STEPNAME2];
    (steps[step - 1] ?? this.BTN_CANCEL)?.click();
  }

}
