import { MenuEnhancedGraphics as K1_MenuEnhancedGraphics, type EnhancedGraphicsLayout } from "@engine/games/kotor/menu/MenuEnhancedGraphics";
import type { GFFObject } from "@core/resource/GFFObject";
import { findGuiControl, getGuiControlExtent } from "@engine/gui/guiLayoutEdit";

/**
 * MenuEnhancedGraphics class (TSL advanced graphics layout, TSL checkbox rows).
 *
 * The category and preset selectors sit in the band between the divider bars
 * under the title, where TSL's other options menus put their tabs.
 *
 * @file MenuEnhancedGraphics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuEnhancedGraphics extends K1_MenuEnhancedGraphics {

  constructor(){
    super();
    this.gui_resref = 'optgraphicadv_p';
    this.checkboxGui = 'optfeedback_p';
    this.sliderGui = 'optgraphics_p';
    this.background = 'blackfill';
    this.voidFill = true;
    this.scaleToViewport = null;
  }

  protected getLayout(gff: GFFObject): EnhancedGraphicsLayout {
    const bar1 = findGuiControl(gff, 'LBL_BAR1');
    const bar2 = findGuiControl(gff, 'LBL_BAR2');
    const desc = findGuiControl(gff, 'LB_DESC');
    // Each bar draws its line along its top edge: the band is between the two lines.
    const top = bar1 ? getGuiControlExtent(bar1).top : 105;
    const bottom = bar2 ? getGuiControlExtent(bar2).top : 125;
    return {
      options: { left: 78, width: 352 },
      details: { left: 444, width: 279 },
      contentTop: desc ? getGuiControlExtent(desc).top : 134,
      stripCentre: Math.round((top + bottom) / 2),
      rowHeight: 40,
    };
  }

  /** Keep the divider bars, not the frame that sat behind the old options column (the list has its own). */
  protected keepControl(tag: string): boolean {
    return super.keepControl(tag) || /^LBL_BAR[123]$/.test(tag);
  }

}
