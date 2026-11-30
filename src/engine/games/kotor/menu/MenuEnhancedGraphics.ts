import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton } from "@engine/gui";
import { GUIEnhancedGraphicsItem, type EnhancedGraphicsRow } from "@engine/games/kotor/gui/GUIEnhancedGraphicsItem";
import {
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_TABS,
  readEnhancedGraphicsValue,
} from "@engine/render/gpu/enhancedGraphicsOptions";

/** colorYellow — the open tab. */
const TAB_YELLOW = { r: 0.980392, g: 1, b: 0 };
/** colorStandardBlue — the other tabs. */
const TAB_BLUE = { r: 0, g: 0.658824, b: 0.980392 };

export const ENHANCED_GRAPHICS_TITLE = 'Enhanced Graphics';

/**
 * MenuEnhancedGraphics class.
 *
 * Code-only menu for the graphics features the original game does not have,
 * built on the key mapper's layout: its filter tabs become the feature tabs
 * and its event list the options. Changes apply on Accept.
 *
 * @file MenuEnhancedGraphics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuEnhancedGraphics extends GameMenu {

  LST_EventList: GUIListBox;
  BTN_Default: GUIButton;
  BTN_Accept: GUIButton;
  BTN_Cancel: GUIButton;
  LBL_Title: GUILabel;
  BTN_Filter_Move: GUIButton;
  BTN_Filter_Game: GUIButton;
  BTN_Filter_Mini: GUIButton;

  /** Index into ENHANCED_GRAPHICS_TABS. */
  tab = 0;
  /** Every option's draft, kept across tab switches. */
  rows: EnhancedGraphicsRow[] = [];

  constructor(){
    super();
    this.gui_resref = 'optkeymapping';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  get tabButtons(): GUIButton[] {
    return [this.BTN_Filter_Move, this.BTN_Filter_Game, this.BTN_Filter_Mini];
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    this.LBL_Title?.setText(ENHANCED_GRAPHICS_TITLE);

    this.BTN_Cancel.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    this._button_b = this.BTN_Cancel;

    this.BTN_Accept.addEventListener('click', (e) => {
      e.stopPropagation();
      this.acceptAndClose();
    });

    this.BTN_Default.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetToDefaults();
    });

    this.tabButtons.forEach((button, index) => {
      if(!button) return;
      const name = ENHANCED_GRAPHICS_TABS[index];
      if(!name){
        button.hide();
        return;
      }
      button.setText(name);
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        this.setTab(index);
      });
    });

    this.LST_EventList.setProtoBuilder(GUIEnhancedGraphicsItem);
    this.LST_EventList.border.inneroffset = 5;
    this.LST_EventList.border.inneroffsety = 5;
  }

  show(): void {
    super.show();
    this.rows = ENHANCED_GRAPHICS_OPTIONS.map((option) => {
      const saved = readEnhancedGraphicsValue(GameState.iniConfig, option);
      return { option, value: saved, saved };
    });
    this.tab = 0;
    this.applyTabColors();
    this.updateList();
  }

  setTab(tab: number){
    this.tab = tab;
    this.applyTabColors();
    this.updateList();
  }

  applyTabColors(){
    this.tabButtons.forEach((button, index) => {
      if(!button?.setTextColor) return;
      const c = index === this.tab ? TAB_YELLOW : TAB_BLUE;
      button.setTextColor(c.r, c.g, c.b);
      button.defaultColor?.setRGB(c.r, c.g, c.b);
    });
  }

  updateList(){
    this.LST_EventList.clearSelection();
    this.LST_EventList.setItems(this.rows.filter((row) => row.option.tab === this.tab));
  }

  /** Every option back to the original look (shown, applied on Accept). */
  resetToDefaults(){
    for(const row of this.rows) row.value = row.option.defaultValue;
    this.updateList();
  }

  acceptAndClose(){
    for(const row of this.rows){
      if(row.value === row.saved) continue;
      GameState.iniConfig.setProperty(row.option.key, row.value);
      row.saved = row.value;
    }
    void GameState.iniConfig.save();
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.close();
  }

}
