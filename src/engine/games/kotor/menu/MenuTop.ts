import { GameMenu } from "@engine/gui";
import type { GUIControl, GUIButton } from "@engine/gui";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { pulseInventoryMark, pulseJournalMark } from "@engine/games/journalMark";

/** The Endar Spire's script that moves Trask's lessons on as the player goes through the menus. */
const SCREEN_CHANGE_SCRIPT = 'k_pend_screenchg';
/** Works out whether the map can offer the way back to the Ebon Hawk. */
const MENU_OPEN_SCRIPT = 'k_sup_guiopen';

/** Hover help for each tab, with its hotkey. */
type TabHelp = readonly [button: string, action: KeyMapAction, strref: number];
const TAB_HELP: readonly TabHelp[] = [
  ['BTN_EQU', KeyMapAction.Equip, 48219],
  ['BTN_INV', KeyMapAction.Inventory, 48220],
  ['BTN_CHAR', KeyMapAction.Character, 48225],
  ['BTN_ABI', KeyMapAction.SkillsAndFeats, 48224],
  ['BTN_MSG', KeyMapAction.Messages, 48223],
  ['BTN_JOU', KeyMapAction.Quests, 48218],
  ['BTN_MAP', KeyMapAction.Map, 48221],
  ['BTN_OPT', KeyMapAction.Options, 48222],
];
const TSL_TAB_HELP: readonly TabHelp[] = [
  ['BTN_EQU', KeyMapAction.Equip, 31387],
  ['BTN_INV', KeyMapAction.Inventory, 48621],
  ['BTN_CHAR', KeyMapAction.Character, 48782],
  ['BTN_ABI', KeyMapAction.SkillsAndFeats, 48623],
  ['BTN_MSG', KeyMapAction.Messages, 48625],
  ['BTN_JOU', KeyMapAction.Quests, 48627],
  ['BTN_MAP', KeyMapAction.Map, 32181],
  ['BTN_OPT', KeyMapAction.Options, 1584],
];

/**
 * MenuTop class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file MenuTop.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuTop extends GameMenu {

  LBLH_ABI: GUIControl;
  LBLH_CHA: GUIControl;
  LBLH_EQU: GUIControl;
  LBLH_INV: GUIControl;
  LBLH_JOU: GUIControl;
  LBLH_MAP: GUIControl;
  LBLH_OPT: GUIControl;
  LBLH_MSG: GUIControl;
  BTN_EQU: GUIButton;
  BTN_INV: GUIButton;
  BTN_CHAR: GUIButton;
  BTN_ABI: GUIButton;
  BTN_MSG: GUIButton;
  BTN_JOU: GUIButton;
  BTN_MAP: GUIButton;
  BTN_OPT: GUIButton;

  constructor(){
    super();
    this.gui_resref = 'top';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    return new Promise<void>((resolve, reject) => {
      this.bindTab(this.BTN_MSG, () => this.manager.MenuMessages);
      this.bindTab(this.BTN_JOU, () => this.manager.MenuJournal);
      this.bindTab(this.BTN_MAP, () => this.manager.MenuMap);
      this.bindTab(this.BTN_OPT, () => this.manager.MenuOptions);
      this.bindTab(this.BTN_CHAR, () => this.manager.MenuCharacter);
      this.bindTab(this.BTN_ABI, () => this.manager.MenuAbilities);
      this.bindTab(this.BTN_INV, () => this.manager.MenuInventory);
      this.bindTab(this.BTN_EQU, () => this.manager.MenuEquipment);

      // LBLH_* are GUI overlays — decorative, not mouse targets.
      // Drive their hover chrome from the paired BTN (GetIsSelectable skips labels).
      this.bindTopHighlight(this.BTN_EQU, this.LBLH_EQU, () => this.manager.MenuEquipment);
      this.bindTopHighlight(this.BTN_INV, this.LBLH_INV, () => this.manager.MenuInventory);
      this.bindTopHighlight(this.BTN_CHAR, this.LBLH_CHA, () => this.manager.MenuCharacter);
      this.bindTopHighlight(this.BTN_ABI, this.LBLH_ABI, () => this.manager.MenuAbilities);
      this.bindTopHighlight(this.BTN_MSG, this.LBLH_MSG, () => this.manager.MenuMessages);
      this.bindTopHighlight(this.BTN_JOU, this.LBLH_JOU, () => this.manager.MenuJournal);
      this.bindTopHighlight(this.BTN_MAP, this.LBLH_MAP, () => this.manager.MenuMap);
      this.bindTopHighlight(this.BTN_OPT, this.LBLH_OPT, () => this.manager.MenuOptions);

      this.setTabHelp();
      this.tGuiPanel.offset.y = 198;
      this.recalculatePosition();
      resolve();
    });
  }

  private tabButtons: GUIButton[] = [];

  protected setTabHelp(){
    const help = GameState.GameKey === GameEngineType.TSL ? TSL_TAB_HELP : TAB_HELP;
    this.tabButtons = [];
    for(const [name, action, strref] of help){
      const button = this.getControlByName(name) as GUIButton;
      button?.setKeymapAction(action).setTooltipText(GameState.TLKManager.GetStringById(strref)?.Value ?? '');
      if(button) this.tabButtons.push(button);
    }
  }

  /** Clicking a tab brings up its screen; the tab already open stays as it is. */
  protected bindTab(btn: GUIButton, menu: () => GameMenu){
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if(this.manager.GetCurrentMenu() === menu()) return;
      this.changeTab(menu());
    });
  }

  /** The in-game menu is going from one screen to another, not opening or closing. */
  changingTab = false;

  changeTab(menu: GameMenu){
    this.changingTab = true;
    try{
      this.CloseAllOtherMenus();
      menu.open();
    }finally{
      this.changingTab = false;
    }
  }

  /** Runs each frame while one of the in-game screens is up. */
  onTabUpdate(delta: number){
    // The bar itself isn't updated with the screens, so the marks pulse here.
    pulseJournalMark(this.LBLH_JOU);
    this.LBLH_JOU?.update(delta);
    pulseInventoryMark(this.LBLH_INV);
    this.LBLH_INV?.update(delta);
    // The tabs count how long the mouse rests on them before their help shows.
    for(const button of this.tabButtons){
      if(button.isVisible()) button.update(delta);
    }
  }

  /** The in-game menu is about to come up over the game, on whichever screen. */
  onMenuOpening(){
    GameState.NWScript?.Load(MENU_OPEN_SCRIPT)?.run();
  }

  /** One of the in-game screens came up. Only the first game runs a script for it. */
  onTabOpened(){
    if(GameState.GameKey === GameEngineType.TSL) return;
    GameState.NWScript?.Load(SCREEN_CHANGE_SCRIPT)?.run();
  }

  /**
   * Show LBLH highlight while its BTN is hovered; keep it lit when that tab's
   * menu is current (menus call LBLH.onHoverIn on open).
   */
  protected bindTopHighlight(
    btn: GUIButton,
    lbl: GUIControl,
    isSelectedMenu: () => GameMenu | undefined,
  ){
    btn.addEventListener('hover', () => {
      lbl.onHoverIn();
    });
    btn.addEventListener('mouseOut', () => {
      if(this.manager.GetCurrentMenu() !== isSelectedMenu()){
        lbl.onHoverOut();
      }
    });
  }

  hide() {
    super.hide();
    for(const button of this.tabButtons){
      button.mouseOver = false;
      button.setTooltipVisible(false);
    }
  }

  show() {
    super.show();
    this.LBLH_OPT.onHoverOut();
    this.LBLH_MAP.onHoverOut();
    this.LBLH_JOU.onHoverOut();
    this.LBLH_ABI.onHoverOut();
    this.LBLH_MSG.onHoverOut();
    this.LBLH_CHA.onHoverOut();
    this.LBLH_INV.onHoverOut();
    this.LBLH_EQU.onHoverOut();
  }

  CloseAllOtherMenus() {
    let currentMenu = this.manager.GetCurrentMenu();
    if (currentMenu == this.manager.MenuAbilities || currentMenu == this.manager.MenuInventory || currentMenu == this.manager.MenuJournal || currentMenu == this.manager.MenuMap || currentMenu == this.manager.MenuMessages || currentMenu == this.manager.MenuOptions || currentMenu == this.manager.MenuCharacter || currentMenu == this.manager.MenuEquipment) {
      currentMenu.close();
    }
  }
  
}
