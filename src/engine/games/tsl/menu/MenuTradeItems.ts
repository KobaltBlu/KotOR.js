import { MenuTradeItems as K1_MenuTradeItems } from "@engine/games/kotor/menu/MenuTradeItems";

/**
 * MenuTradeItems class (TSL window).
 *
 * @file MenuTradeItems.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTradeItems extends K1_MenuTradeItems {
  constructor(){
    super();
    this.gui_resref = 'container_p';
  }
}
