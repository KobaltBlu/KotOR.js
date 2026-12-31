import { GUIOptions as K1_GUIOptions } from "@engine/games/kotor/menu/GUIOptions";
import type { GUICheckBox } from "@engine/gui";
import { findGuiControl, getGuiControlExtent, setGuiControlExtent } from "@engine/gui/guiLayoutEdit";
import type { GFFObject } from "@core/resource/GFFObject";
import { MENU_EDGE_FADE_DEFAULT, getMenuEdgeFade, setMenuEdgeFade } from "@engine/gui/menuEdgeFadeOption";

const EDGE_FADE_TEXT = 'Fade Menu Edges';
const DESC_EDGE_FADE = 'Fades the sides of the 4:3 main menu and loading screen into the background. '
  + 'When off, they end in a hard edge as in the original.';

/**
 * GUIOptions class.
 *
 * Code-only menu derived from the TSL graphics options layout, adding a
 * checkbox to fade the edges of TSL's 4:3 menu art.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUIOptions.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIOptions extends K1_GUIOptions {

  CB_EDGEFADE: GUICheckBox;

  constructor(){
    super();
    this.gui_resref = 'optgraphics_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  /** Keep the decorative divider bars that frame the TSL options panel. */
  protected keepControl(tag: string): boolean {
    return super.keepControl(tag) || /^LBL_BAR\d+$/.test(tag);
  }

  protected extraCheckboxes(): [string, string][] {
    return [['CB_EDGEFADE', EDGE_FADE_TEXT]];
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    super.onMenuGFFLoaded(gff);
    // The frame round the options is too short for this many: make it as tall as the description's.
    const frame = findGuiControl(gff, 'LBL_BAR4');
    const description = findGuiControl(gff, 'LB_DESC');
    if(frame && description) setGuiControlExtent(frame, { height: getGuiControlExtent(description).height });
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(skipInit);
    if(skipInit || !this.CB_EDGEFADE) return;
    this.CB_EDGEFADE.onValueChanged = (value: number) => setMenuEdgeFade(!!value);
    this.CB_EDGEFADE.addEventListener('hover', () => this.setDescription(DESC_EDGE_FADE));
    this.BTN_DEFAULT.addEventListener('click', () => this.CB_EDGEFADE.setValue(MENU_EDGE_FADE_DEFAULT ? 1 : 0));
  }

  show() {
    super.show();
    this.CB_EDGEFADE?.setValue(getMenuEdgeFade() ? 1 : 0);
  }

}
