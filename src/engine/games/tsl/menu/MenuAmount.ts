import { MenuAmount as K1_MenuAmount } from "@engine/games/kotor/menu/MenuAmount";

/**
 * MenuAmount class (TSL box).
 *
 * @file MenuAmount.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuAmount extends K1_MenuAmount {
  constructor(){
    super();
    this.gui_resref = 'pazaakwager_p';
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    // The box is see-through, which is hard to read over a list.
    this.LBL_BG.setFillTextureName('blackfill');
  }
}
