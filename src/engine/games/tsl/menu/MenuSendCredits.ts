import { MenuSendCredits as K1_MenuSendCredits } from "@engine/games/kotor/menu/MenuSendCredits";

/**
 * MenuSendCredits class (TSL box).
 *
 * @file MenuSendCredits.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSendCredits extends K1_MenuSendCredits {
  constructor(){
    super();
    this.gui_resref = 'pazaakwager_p';
  }
}
