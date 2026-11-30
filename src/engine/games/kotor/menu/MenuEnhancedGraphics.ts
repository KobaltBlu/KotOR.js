import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox, GUIControl } from "@engine/gui";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import {
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_TABS,
  enhancedGraphicsChecks,
  readEnhancedGraphicsValue,
  storedEnhancedGraphicsValue,
  toggleEnhancedGraphicsCheck,
  type EnhancedGraphicsCheck,
  type EnhancedGraphicsOption,
} from "@engine/render/gpu/enhancedGraphicsOptions";

/** colorYellow — the open tab. */
const TAB_YELLOW = { r: 0.980392, g: 1, b: 0 };
/** colorStandardBlue — the other tabs. */
const TAB_BLUE = { r: 0, g: 0.658824, b: 0.980392 };

export const ENHANCED_GRAPHICS_TITLE = 'Enhanced Graphics';

/** One option's state while the menu is open. */
export interface EnhancedGraphicsRow {
  option: EnhancedGraphicsOption;
  /** The value shown, applied on Accept. */
  value: number;
  /** The value saved in the INI when the menu opened. */
  saved: number;
}

/** The checkbox row template of a GUI's options list (the feedback options' LB_OPTIONS). */
function findListProtoItem(gff: GFFObject, listTag: string): GFFStruct | null {
  const controls = gff.RootNode.getFieldByLabel('CONTROLS')?.getChildStructs() ?? [];
  for (const control of controls) {
    if (control.getFieldByLabel('TAG')?.getValue() !== listTag) continue;
    return control.getFieldByLabel('PROTOITEM')?.getChildStructs()[0] ?? null;
  }
  return null;
}

/** Labels sit beside their box: the rows are wider than the options list's, so centred text would drift away from it. */
function alignProtoTextLeft(proto: GFFStruct): void {
  const text = proto.getFieldByLabel('TEXT')?.getChildStructs()[0];
  text?.getFieldByLabel('ALIGNMENT')?.setValue(GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter);
}

/**
 * MenuEnhancedGraphics class.
 *
 * Code-only menu for the graphics features the original game does not have
 * (and the touch HUD),
 * built on the key mapper's layout: its filter tabs become the feature tabs,
 * and its event list holds a labelled checkbox per option, made from the
 * feedback options' checkbox rows. Changes apply on Accept.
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

  /** The GUI whose options list supplies the checkbox rows. */
  checkboxGui = 'optfeedback';
  /** Index into ENHANCED_GRAPHICS_TABS. */
  tab = 0;
  /** Every option's draft, kept across tab switches. */
  rows: EnhancedGraphicsRow[] = [];
  /** The open tab's boxes, with what each stands for. */
  private checks: { check: EnhancedGraphicsCheck; box: GUICheckBox }[] = [];
  private checkboxProto: GFFStruct | null = null;
  private syncing = false;

  constructor(){
    super();
    this.gui_resref = 'optkeymapping';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  get tabButtons(): GUIButton[] {
    return [this.BTN_Filter_Move, this.BTN_Filter_Game, this.BTN_Filter_Mini];
  }

  async loadMenu(): Promise<GameMenu> {
    try{
      const buffer = await ResourceLoader.loadResource(ResourceTypes.gui, this.checkboxGui);
      this.checkboxProto = findListProtoItem(new GFFObject(buffer), 'LB_OPTIONS');
      if(this.checkboxProto) alignProtoTextLeft(this.checkboxProto);
    }catch(e){
      console.error(e);
    }
    return super.loadMenu();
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

    const list = this.LST_EventList;
    if(this.checkboxProto){
      const proto = this.factory.FromStruct(this.checkboxProto, this, list, list.scale) as GUIControl;
      const inner = list.extent.width - 2 * (list.border.inneroffset | 0);
      proto.setExtentWidth(Math.max(proto.extent.width, inner - 20));
      list.protoItem = proto;
    }
    list.GUIProtoItemClass = undefined;
    list.setVariableItemHeight(false);
    list.setLooping(false);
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

  rowFor(option: EnhancedGraphicsOption): EnhancedGraphicsRow | undefined {
    return this.rows.find((row) => row.option === option);
  }

  updateList(){
    const list = this.LST_EventList;
    this.checks = [];
    list.clearSelection();
    list.mutate((tx) => {
      tx.clear();
      for(const row of this.rows){
        if(row.option.tab !== this.tab) continue;
        for(const check of enhancedGraphicsChecks(row.option)){
          const box = tx.add(check.label) as GUICheckBox;
          if(!box) continue;
          box.setTooltipText(row.option.description);
          box.onValueChanged = (value: number) => {
            if(this.syncing) return;
            row.value = toggleEnhancedGraphicsCheck(row.value, check, !!value);
            this.syncChecks();
          };
          this.checks.push({ check, box });
        }
      }
    });
    this.syncChecks();
  }

  /** Tick each box whose option holds its value. */
  syncChecks(){
    this.syncing = true;
    try{
      for(const { check, box } of this.checks){
        const on = this.rowFor(check.option)?.value === check.value;
        if(!!box.value !== on) box.setValue(on);
      }
    }finally{
      this.syncing = false;
    }
  }

  /** Every option back to the original look (shown, applied on Accept). */
  resetToDefaults(){
    for(const row of this.rows) row.value = row.option.defaultValue;
    this.syncChecks();
  }

  acceptAndClose(){
    for(const row of this.rows){
      if(row.value === row.saved) continue;
      GameState.iniConfig.setProperty(row.option.key, storedEnhancedGraphicsValue(row.option, row.value));
      row.saved = row.value;
    }
    void GameState.iniConfig.save();
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.close();
  }

}
