import { InGameWaitScreen as K1_InGameWaitScreen } from "@engine/games/kotor/menu/InGameWaitScreen";

/**
 * InGameWaitScreen class (TSL load screen).
 *
 * @file InGameWaitScreen.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class InGameWaitScreen extends K1_InGameWaitScreen {
  constructor(){
    super();
    this.gui_resref = 'loadscreen_p';
    this.background = 'blackfill';
    this.voidFill = true;
    this.panelEdgeFade = 0.12;
  }
}
