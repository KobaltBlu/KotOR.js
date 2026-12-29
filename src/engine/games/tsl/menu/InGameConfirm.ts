import type { GUIListBox, GUIButton } from "@engine/gui";
import { InGameConfirm as K1_InGameConfirm } from "@engine/games/kotor/menu/InGameConfirm";
import { guiTextPalette, rgbArgs, type GUIRGB } from "@engine/gui/guiTextPalette";

/**
 * InGameConfirm class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameConfirm.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameConfirm extends K1_InGameConfirm {

  declare LB_MESSAGE: GUIListBox;
  declare BTN_OK: GUIButton;
  declare BTN_CANCEL: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'confirm_p';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.defaultExtent.width = this.tGuiPanel.extent.width;
      this.defaultExtent.height = this.tGuiPanel.extent.height;
      this.defaultExtent.top = this.tGuiPanel.extent.top;
      this.defaultExtent.left = this.tGuiPanel.extent.left;

      this.BTN_OK.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pressOk();
      });
      this._button_a = this.BTN_OK;

      this.BTN_CANCEL.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pressCancel();
      });

      this.tGuiPanel.extent.top = 0;
      this.tGuiPanel.extent.left = 0;
      resolve();
    });
  }

  /** The frame's colour. Undefined until a box has closed: the first one has the layout's colours. */
  private frameColor?: GUIRGB;

  setMessageColors(border: GUIRGB){
    this.frameColor = border;
  }

  resizeModal(message: string){
    super.resizeModal(message);
    if(!this.frameColor) return;
    const frame = rgbArgs(this.frameColor);
    const text = rgbArgs(guiTextPalette().highlight);
    this.tGuiPanel.setBorderColor(...frame);
    for(const button of [this.BTN_OK, this.BTN_CANCEL, this.BTN_OTHER]){
      if(!button) continue;
      button.setBorderColor(...frame);
      button.defaultColor.setRGB(...text);
      button.setTextColor(...text);
    }
    for(const row of this.LB_MESSAGE.children) row.setTextColor(...text);
  }

  close(){
    super.close();
    this.frameColor = guiTextPalette().selectBorder;
  }

  update(delta: number) {
    super.update(delta);
  }
  
}
