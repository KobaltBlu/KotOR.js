import { GameState } from "@engine/runtime/GameState";
import { GameMenu, commitGuiTransform } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";

/** The help text for Quick Character and Custom Character. */
const TLK_QUICK_HELP = 241;
const TLK_CUSTOM_HELP = 242;

/**
 * CharGenQuickOrCustom class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file CharGenQuickOrCustom.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class CharGenQuickOrCustom extends GameMenu {

  LBL_DECORATION: GUILabel;
  BTN_BACK: GUIButton;
  LBL_RBG: GUILabel;
  LB_DESC: GUIListBox;
  QUICK_CHAR_BTN: GUIButton;
  CUST_CHAR_BTN: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'qorcpnl';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.QUICK_CHAR_BTN.addEventListener('click', (e) => {
      e.stopPropagation();
      try{
        GameState.CharGenManager.resetChargenProgress();
        GameState.CharGenManager.doQuickStats();
        this.showPanel(this.manager.CharGenQuickPanel);
      }catch(e){
        console.error(e);
      }
    });

    this.CUST_CHAR_BTN.addEventListener('click', (e) => {
      e.stopPropagation();
      GameState.CharGenManager.resetChargenProgress();
      this.manager.CharGenAbilities.setCreature(GameState.CharGenManager.selectedCreature);
      this.manager.CharGenAbilities.reset();
      this.manager.CharGenSkills.reset();
      this.showPanel(this.manager.CharGenCustomPanel);
    });

    this.BTN_BACK.addEventListener('click', (e) => {
      e.stopPropagation();
      try{
        GameState.CharGenManager.selectedCreature.model.removeFromParent();
      }catch(e){}
      this.manager.CharGenMain.close();
    });

    this.QUICK_CHAR_BTN.addEventListener('hover', () => this.setDescription(TLK_QUICK_HELP));
    this.CUST_CHAR_BTN.addEventListener('hover', () => this.setDescription(TLK_CUSTOM_HELP));

    this.placePanel();
  }

  /** Where this panel sits on the character screen. */
  protected placePanel() {
    this.tGuiPanel.offset.x = -180;
    this.tGuiPanel.offset.y = 100;
    this.recalculatePosition();
  }

  /** Swap this panel for the Quick or Custom one, at step 1. */
  protected showPanel(panel: GameMenu & { setState(step: number): void }) {
    this.manager.CharGenMain.close();
    this.manager.CharGenMain.childMenu = panel;
    this.placeChildPanel(panel);
    panel.setState(0);
    this.manager.CharGenMain.open();
  }

  protected placeChildPanel(panel: GameMenu) {
    panel.tGuiPanel.widget.position.x = 142.5;
    panel.tGuiPanel.widget.position.y = 0;
    commitGuiTransform(panel.tGuiPanel.widget);
  }

  /** Show a choice's help text in the description box. */
  setDescription(strref: number) {
    const text = GameState.TLKManager.GetStringById(strref)?.Value ?? '';
    this.LB_DESC?.setItem(text);
  }

  show() {
    super.show();
    // Quick Character starts selected.
    this.setDescription(TLK_QUICK_HELP);
  }

}
