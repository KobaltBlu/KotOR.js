import type { GUILabel, GUIListBox, GUIButton } from "@engine/gui";
import { MenuSkillInfo as K1_MenuSkillInfo } from "@engine/games/kotor/menu/MenuSkillInfo";

/**
 * MenuSkillInfo class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuSkillInfo.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuSkillInfo extends K1_MenuSkillInfo {

  declare LBL_MESSAGE: GUILabel;
  declare LB_SKILLS: GUIListBox;
  declare BTN_OK: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'skillinfo_p';
    this.background = '';
    this.voidFill = false;
    this.isOverlayGUI = true;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    // Load skillinfo_p controls, then wire OK (do not skip K1 handler setup).
    await super.menuControlInitializer(skipInit);
  }

}
