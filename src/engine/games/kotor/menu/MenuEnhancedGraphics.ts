import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { GUIListBox, GUILabel, GUIButton, GUICheckBox, GUIControl } from "@engine/gui";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import {
  cloneGuiControl, findGuiControl, getGuiControlExtent, getGuiControlsField, getMaxGuiControlId,
  setGuiControlExtent, setGuiControlId, setGuiControlTag,
} from "@engine/gui/guiLayoutEdit";
import { GUIEnhancedGraphicsSlider, type EnhancedGraphicsSliderNode } from "@engine/games/kotor/gui/GUIEnhancedGraphicsSlider";
import {
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_TABS,
  enhancedGraphicsChecks,
  enhancedGraphicsOptionAvailable,
  tabWindowOffset,
  stepTab,
  readEnhancedGraphicsValue,
  storedEnhancedGraphicsValue,
  toggleEnhancedGraphicsCheck,
  type EnhancedGraphicsCheck,
  type EnhancedGraphicsOption,
  INI_TEXTURE_UPSCALING,
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { guiTextPalette } from "@engine/gui/guiTextPalette";

export const ENHANCED_GRAPHICS_TITLE = 'Enhanced Graphics';

/** The key mapper's event list, which becomes the options list. */
const LIST_TAG = 'LST_EventList';
/** The feedback options' two columns: options on the left, the pointed-at option's description on the right. */
const OPTIONS_SOURCE_TAG = 'LB_OPTIONS';
export const DESC_TAG = 'LB_DESC';
/** The key mapper's filter tabs: the slots the menu's tabs scroll through. */
const TAB_TAGS = ['BTN_Filter_Move', 'BTN_Filter_Game', 'BTN_Filter_Mini'] as const;
/** The arrows beside the tabs, copied from the advanced graphics options' texture quality arrows. */
export const TAB_LEFT_TAG = 'BTN_TabLeft';
export const TAB_RIGHT_TAG = 'BTN_TabRight';
const ARROW_SOURCE_TAGS = { left: 'BTN_TEXQUALLEFT', right: 'BTN_TEXQUALRIGHT' } as const;
/** The graphics options' gamma slider, copied for options with levels. */
const SLIDER_SOURCE_TAG = 'SLI_GAMMA';
/** Gap between an arrow and the tab beside it. */
const ARROW_GAP = 2;

/** One option's state while the menu is open. */
export interface EnhancedGraphicsRow {
  option: EnhancedGraphicsOption;
  /** The value shown, applied on Accept. */
  value: number;
  /** The value saved in the INI when the menu opened. */
  saved: number;
}

/** The checkbox row template of a list control (the feedback options' LB_OPTIONS). */
function listProtoItem(list: GFFStruct | undefined): GFFStruct | null {
  return list?.getFieldByLabel('PROTOITEM')?.getChildStructs()[0] ?? null;
}

/** The list's scrollbar struct, if it has one. */
function listScrollbar(list: GFFStruct): GFFStruct | undefined {
  return list.getFieldByLabel('SCROLLBAR')?.getChildStructs()[0];
}

/**
 * Copy of the feedback column `source`, placed across the span the key
 * mapper's list fills: its own left and width, the list's top and height
 * (the key mapper's tabs sit lower than the feedback title in some layouts).
 */
function placeColumn(source: GFFStruct, span: GFFStruct, tag: string, id: number, parent: GFFStruct): GFFStruct {
  const column = cloneGuiControl(source);
  setGuiControlTag(column, tag);
  setGuiControlId(column, id);
  for(const label of ['Obj_Parent', 'Obj_ParentID']){
    column.getFieldByLabel(label)?.setValue(parent.getFieldByLabel(label)?.getValue());
  }
  const { top, height } = getGuiControlExtent(span);
  setGuiControlExtent(column, { top, height });
  const bar = listScrollbar(column);
  if(bar) setGuiControlExtent(bar, { top, height });
  return column;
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
 * built on the key mapper's layout: its three filter tabs show three of the
 * feature tabs at a time, with arrows either side (the advanced graphics
 * options' arrows) to step through them all. Below them sit the feedback
 * options' two columns: on the left a labelled checkbox per option (made
 * from the feedback options' checkbox rows) or a slider for options with
 * levels, and on the right the description of the option pointed at.
 * Changes apply on Accept.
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
  BTN_TabLeft: GUIButton;
  BTN_TabRight: GUIButton;
  LB_DESC: GUIListBox;

  /** The GUI whose options list supplies the checkbox rows. */
  checkboxGui = 'optfeedback';
  /** The GUI whose arrow buttons step through the tabs. */
  arrowGui = 'optgraphicsadv';
  /** The GUI whose slider the level options use. */
  sliderGui = 'optgraphics';
  /** Index into ENHANCED_GRAPHICS_TABS. */
  tab = 0;
  /** The tab shown in the first slot. */
  tabOffset = 0;
  private arrowProtos: { left: GFFStruct | null; right: GFFStruct | null } = { left: null, right: null };
  /** The feedback options' two columns, copied over the key mapper's list. */
  private columnProtos: { options: GFFStruct | null; desc: GFFStruct | null } = { options: null, desc: null };
  /** Every option's draft, kept across tab switches. */
  rows: EnhancedGraphicsRow[] = [];
  /** The open tab's boxes, with what each stands for. */
  private checks: { check: EnhancedGraphicsCheck; box: GUICheckBox }[] = [];
  /** The open tab's sliders, with the option each sets. */
  private sliders: { row: EnhancedGraphicsRow; item: GUIEnhancedGraphicsSlider }[] = [];
  private checkboxProto: GFFStruct | null = null;
  private syncing = false;

  constructor(){
    super();
    this.gui_resref = 'optkeymapping';
    this.background = '1600x1200back';
    this.voidFill = true;
  }

  /** The three tab slots. */
  get tabButtons(): GUIButton[] {
    return [this.BTN_Filter_Move, this.BTN_Filter_Game, this.BTN_Filter_Mini];
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    this.splitList(gff);
    this.placeTabArrows(gff);
  }

  /**
   * Swap the key mapper's full-width list for the feedback options' two
   * columns: the options on the left, and on the right the description of
   * the option being pointed at.
   */
  private splitList(gff: GFFObject): void {
    const controls = getGuiControlsField(gff);
    const list = findGuiControl(gff, LIST_TAG);
    const { options, desc } = this.columnProtos;
    if(!controls || !list || !options || !desc || findGuiControl(gff, DESC_TAG)) return;
    const id = list.getFieldByLabel('ID')?.getValue() ?? getMaxGuiControlId(gff) + 1;
    const left = placeColumn(options, list, LIST_TAG, id, list);
    const right = placeColumn(desc, list, DESC_TAG, getMaxGuiControlId(gff) + 1, list);
    const structs = controls.getChildStructs();
    structs[structs.indexOf(list)] = left;
    controls.addChildStruct(right);
  }

  /** Put an arrow either side of the tab slots, vertically centred on them. */
  private placeTabArrows(gff: GFFObject): void {
    const tabs = TAB_TAGS.map((tag) => findGuiControl(gff, tag));
    const controls = getGuiControlsField(gff);
    const { left, right } = this.arrowProtos;
    if(tabs.some((tab) => !tab) || !controls || !left || !right || findGuiControl(gff, TAB_LEFT_TAG)) return;
    const first = getGuiControlExtent(tabs[0]!);
    const last = getGuiControlExtent(tabs[tabs.length - 1]!);
    const place = (proto: GFFStruct, tag: string, side: 'left' | 'right') => {
      const arrow = cloneGuiControl(proto);
      setGuiControlTag(arrow, tag);
      setGuiControlId(arrow, getMaxGuiControlId(gff) + 1);
      // In its own GUI the arrow hangs off the texture quality button; here it sits on the panel, as the tabs do.
      for(const label of ['Obj_Parent', 'Obj_ParentID']){
        arrow.getFieldByLabel(label)?.setValue(tabs[0]!.getFieldByLabel(label)?.getValue());
      }
      // The left arrows carry a 32px border that would inset their art to nothing (the advanced options clear it too).
      for(const label of ['BORDER', 'HILIGHT']){
        arrow.getFieldByLabel(label)?.getChildStructs()[0]?.getFieldByLabel('DIMENSION')?.setValue(0);
      }
      const size = getGuiControlExtent(arrow);
      setGuiControlExtent(arrow, {
        left: side === 'left' ? first.left - ARROW_GAP - size.width : last.left + last.width + ARROW_GAP,
        top: Math.round(first.top + (first.height - size.height) / 2),
      });
      controls.addChildStruct(arrow);
    };
    place(left, TAB_LEFT_TAG, 'left');
    place(right, TAB_RIGHT_TAG, 'right');
  }

  async loadMenu(): Promise<GameMenu> {
    try{
      const feedback = new GFFObject(await ResourceLoader.loadResource(ResourceTypes.gui, this.checkboxGui));
      const options = findGuiControl(feedback, OPTIONS_SOURCE_TAG) ?? null;
      this.columnProtos = { options, desc: findGuiControl(feedback, DESC_TAG) ?? null };
      this.checkboxProto = listProtoItem(options ?? undefined);
      if(this.checkboxProto) alignProtoTextLeft(this.checkboxProto);
    }catch(e){
      console.error(e);
    }
    try{
      const sliders = new GFFObject(await ResourceLoader.loadResource(ResourceTypes.gui, this.sliderGui));
      GUIEnhancedGraphicsSlider.sliderProto = findGuiControl(sliders, SLIDER_SOURCE_TAG) ?? null;
    }catch(e){
      console.error(e);
    }
    try{
      const arrows = new GFFObject(await ResourceLoader.loadResource(ResourceTypes.gui, this.arrowGui));
      this.arrowProtos = {
        left: findGuiControl(arrows, ARROW_SOURCE_TAGS.left) ?? null,
        right: findGuiControl(arrows, ARROW_SOURCE_TAGS.right) ?? null,
      };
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

    this.tabButtons.forEach((button, slot) => {
      if(!button) return;
      button.addEventListener('click', (e) => {
        e.stopPropagation();
        const tab = this.tabOffset + slot;
        if(tab < ENHANCED_GRAPHICS_TABS.length) this.setTab(tab);
      });
    });
    const step = (by: number) => {
      const next = stepTab(this.tab, by, ENHANCED_GRAPHICS_TABS.length);
      if(next === this.tab) return;
      this.setTab(next);
      GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    };
    this.BTN_TabLeft?.addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
    this.BTN_TabRight?.addEventListener('click', (e) => { e.stopPropagation(); step(1); });

    const list = this.LST_EventList;
    if(this.checkboxProto){
      const proto = this.factory.FromStruct(this.checkboxProto, this, list, list.scale) as GUIControl;
      const inner = list.extent.width - 2 * (list.border.inneroffset | 0);
      proto.setExtentWidth(Math.max(proto.extent.width, inner - 20));
      list.protoItem = proto;
    }
    list.GUIProtoItemClass = undefined;
    // Slider rows are taller than checkbox rows.
    list.setVariableItemHeight(true);
    list.setLooping(false);
  }

  show(): void {
    super.show();
    // Only what the current game has (K1 has no fury, nor the clairvoyance warp).
    const table = GameState.TwoDAManager?.datatables?.get('videoeffects');
    const videoEffects = Object.values(table?.rows ?? {}) as Record<string, unknown>[];
    this.rows = ENHANCED_GRAPHICS_OPTIONS.filter((option) => enhancedGraphicsOptionAvailable(option, videoEffects)).map((option) => {
      const saved = readEnhancedGraphicsValue(GameState.iniConfig, option);
      return { option, value: saved, saved };
    });
    this.tab = 0;
    this.tabOffset = 0;
    this.applyTabColors();
    this.updateList();
  }

  setTab(tab: number){
    this.tab = tab;
    this.tabOffset = tabWindowOffset(tab, this.tabOffset, ENHANCED_GRAPHICS_TABS.length, this.tabButtons.length);
    this.applyTabColors();
    this.updateList();
  }

  /** Name each slot after the tab it shows, the open one in yellow. */
  applyTabColors(){
    this.tabButtons.forEach((button, slot) => {
      if(!button) return;
      const tab = this.tabOffset + slot;
      const name = ENHANCED_GRAPHICS_TABS[tab];
      if(!name){
        button.hide();
        return;
      }
      button.show();
      button.setText(name);
      if(!button.setTextColor) return;
      const c = tab === this.tab ? guiTextPalette().highlight : guiTextPalette().standard;
      button.setTextColor(c.r, c.g, c.b);
      button.defaultColor?.setRGB(c.r, c.g, c.b);
    });
    this.applyTabArrows();
  }

  /** Hide the left arrow on the first tab and the right arrow on the last: the tabs don't wrap. */
  applyTabArrows(){
    const last = ENHANCED_GRAPHICS_TABS.length - 1;
    const arrows: [GUIButton | undefined, boolean][] = [
      [this.BTN_TabLeft, this.tab > 0],
      [this.BTN_TabRight, this.tab < last],
    ];
    for(const [arrow, usable] of arrows){
      if(!arrow) continue;
      arrow.disableSelection = !usable;
      if(usable) arrow.show();
      else arrow.hide();
    }
  }

  rowFor(option: EnhancedGraphicsOption): EnhancedGraphicsRow | undefined {
    return this.rows.find((row) => row.option === option);
  }

  updateList(){
    const list = this.LST_EventList;
    this.checks = [];
    this.sliders = [];
    list.clearSelection();
    list.mutate((tx) => {
      tx.clear();
      for(const row of this.rows){
        if(row.option.tab !== this.tab) continue;
        if(row.option.slider){
          const node: EnhancedGraphicsSliderNode = {
            label: row.option.label,
            values: row.option.values,
            description: row.option.description,
            value: row.value,
            onChange: (value) => { row.value = value; },
            onHover: () => this.describe(row.option),
          };
          // Rows take the list's row class as they are added: this one alone is a slider.
          list.GUIProtoItemClass = GUIEnhancedGraphicsSlider;
          try{
            const item = tx.add(node) as GUIEnhancedGraphicsSlider;
            if(item) this.sliders.push({ row, item });
          }finally{
            list.GUIProtoItemClass = undefined;
          }
          continue;
        }
        for(const check of enhancedGraphicsChecks(row.option)){
          const box = tx.add(check.label) as GUICheckBox;
          if(!box) continue;
          box.addEventListener('hover', () => this.describe(row.option));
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
    const first = this.rows.find((row) => row.option.tab === this.tab);
    this.describe(first?.option);
  }

  /** Show what an option does in the description column. */
  describe(option: EnhancedGraphicsOption | undefined){
    this.LB_DESC?.setItem(option?.description ?? '');
  }

  /** Tick each box whose option holds its value, and move each slider to its option's. */
  syncChecks(){
    this.syncing = true;
    try{
      for(const { check, box } of this.checks){
        const on = this.rowFor(check.option)?.value === check.value;
        if(!!box.value !== on) box.setValue(on);
      }
      for(const { row, item } of this.sliders){
        if(item.node.value !== row.value) item.setLevel(row.value);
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
    let reloadTextures = false;
    for(const row of this.rows){
      if(row.value === row.saved) continue;
      GameState.iniConfig.setProperty(row.option.key, storedEnhancedGraphicsValue(row.option, row.value));
      row.saved = row.value;
      if(row.option.key === INI_TEXTURE_UPSCALING) reloadTextures = true;
    }
    void GameState.iniConfig.save();
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.close();
    // Every texture loads again (upscaled or not) behind the load screen.
    if(reloadTextures) void ModuleLoadCoordinator.ReloadTextures();
  }

}
