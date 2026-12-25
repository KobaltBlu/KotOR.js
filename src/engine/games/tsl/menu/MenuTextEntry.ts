import { MenuTextEntry as K1_MenuTextEntry } from "@engine/games/kotor/menu/MenuTextEntry";

/**
 * MenuTextEntry class (TSL save name box).
 *
 * @file MenuTextEntry.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTextEntry extends K1_MenuTextEntry {
  constructor(){
    super();
    this.isOverlayGUI = true;
    this.gui_resref = 'savename_p';
  }
}
