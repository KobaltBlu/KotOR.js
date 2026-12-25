import { MenuMultiplayer as K1_MenuMultiplayer } from "@engine/games/kotor/menu/MenuMultiplayer";

/**
 * MenuMultiplayer class (TSL feedback options and movie rows).
 *
 * @file MenuMultiplayer.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuMultiplayer extends K1_MenuMultiplayer {
  constructor(){
    super();
    this.gui_resref = 'optfeedback_p';
    this.rowsGui = 'titlemovie_p';
    this.background = 'blackfill';
  }
}
