import type { GUILabel } from "@engine/gui";
import {
  InGameAreaTransition as K1_InGameAreaTransition,
  type TransitionPromptColours,
} from "@engine/games/kotor/menu/InGameAreaTransition";

const DISABLED: TransitionPromptColours = {
  icon: { r: 0.35, g: 0.35, b: 0.35 },
  text: { r: 0.4, g: 0.4, b: 0.3 },
};

/**
 * InGameAreaTransition class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file InGameAreaTransition.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameAreaTransition extends K1_InGameAreaTransition {

  declare LBL_ICON: GUILabel;
  declare LBL_TEXTBG: GUILabel;
  declare LBL_DESCRIPTION: GUILabel;

  constructor(){
    super();
    this.gui_resref = 'areatrans_p';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      const { r, g, b } = this.LBL_ICON.border.color;
      const text = this.LBL_DESCRIPTION.text.color;
      this.guiColours = { icon: { r, g, b }, text: { r: text.r, g: text.g, b: text.b } };
      resolve();
    });
  }

  /** The colours the GUI file gives the prompt, which TSL keeps while the party can travel. */
  private guiColours: TransitionPromptColours;

  protected promptColours(canTravel: boolean): TransitionPromptColours {
    return canTravel ? this.guiColours : DISABLED;
  }
  
}
