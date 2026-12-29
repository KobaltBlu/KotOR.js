import type { GUILabel, GUIListBox, GUICheckBox, GUIButton } from "@engine/gui";
import { MenuSoundAdvanced as K1_MenuSoundAdvanced } from "@engine/games/kotor/menu/MenuSoundAdvanced";

/** sound advanced options description TLKs (TSL). */
const TLK_DESC_FORCESOFTWARE = 48718;
const TLK_DESC_EAX = 48719;
/** EAX level names: Disabled, EAX, EAX 2, EAX 3 (TSL). */
const TLK_EAX_LEVELS = [48746, 48747, 48748, 48749];

/**
 * MenuSoundAdvanced class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSoundAdvanced.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSoundAdvanced extends K1_MenuSoundAdvanced {

  declare LBL_BAR4: GUILabel;
  declare LBL_TITLE: GUILabel;
  declare LB_DESC: GUIListBox;
  declare CB_FORCESOFTWARE: GUICheckBox;
  declare BTN_EAX: GUIButton;
  declare BTN_EAXLEFT: GUIButton;
  declare BTN_EAXRIGHT: GUIButton;
  declare LBL_BAR1: GUILabel;
  declare LBL_BAR2: GUILabel;
  declare LBL_BAR3: GUILabel;
  declare BTN_BACK: GUIButton;
  declare BTN_CANCEL: GUIButton;
  declare BTN_DEFAULT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'optsoundadv_p';
    this.background = 'blackfill';
    this.voidFill = true;
  }

  protected descForceSoftware = TLK_DESC_FORCESOFTWARE;
  protected descEax = TLK_DESC_EAX;
  protected eaxLevelNames = TLK_EAX_LEVELS;

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer(true);
    this.BTN_DEFAULT?.growToText(3);
    if(skipInit) return;
    this.wireControls();
  }

}
