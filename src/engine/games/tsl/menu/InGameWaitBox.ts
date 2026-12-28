import { InGameWaitBox as K1_InGameWaitBox } from "@engine/games/kotor/menu/InGameWaitBox";

/**
 * InGameWaitBox class (TSL message box).
 *
 * @file InGameWaitBox.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameWaitBox extends K1_InGameWaitBox {
  constructor(){
    super();
    this.gui_resref = 'confirm_p';
  }
}
