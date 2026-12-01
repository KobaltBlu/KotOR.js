import { MenuEnhancedGraphics as K1_MenuEnhancedGraphics } from "@engine/games/kotor/menu/MenuEnhancedGraphics";

/**
 * MenuEnhancedGraphics class (TSL key mapper layout, TSL checkbox rows).
 *
 * @file MenuEnhancedGraphics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuEnhancedGraphics extends K1_MenuEnhancedGraphics {

  constructor(){
    super();
    this.gui_resref = 'optkeymapping_p';
    this.checkboxGui = 'optfeedback_p';
    this.arrowGui = 'optgraphicadv_p';
    this.sliderGui = 'optgraphics_p';
    this.background = '';
    this.voidFill = false;
  }

}
