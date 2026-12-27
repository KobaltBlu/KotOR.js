import { MenuTrade as K1_MenuTrade } from "@engine/games/kotor/menu/MenuTrade";

/**
 * MenuTrade class (TSL window).
 *
 * @file MenuTrade.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTrade extends K1_MenuTrade {
  constructor(){
    super();
    this.background = 'blackfill';
    this.voidFill = true;
  }
}
