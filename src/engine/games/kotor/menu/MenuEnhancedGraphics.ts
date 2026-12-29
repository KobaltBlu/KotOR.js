import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUIListBox, GUILabel, GUIButton, GUIControl, GUIDropDown } from "@engine/gui";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { GUI_MOVETO_NONE_ID, ensureGuiTypeNests, isTslGuiGame } from "@engine/gui/guiControlSchema";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import {
  cloneGuiControl, filterGuiControls, findGuiControl, getGuiControlExtent, getGuiControlsField,
  getMaxGuiControlId, setGuiControlExtent, setGuiControlId, setGuiControlTag, setGuiMoveTo,
} from "@engine/gui/guiLayoutEdit";
import { GUIEnhancedGraphicsRow, type EnhancedGraphicsRowNode } from "@engine/games/kotor/gui/GUIEnhancedGraphicsRow";
import {
  ENHANCED_GRAPHICS_CATEGORIES,
  ENHANCED_GRAPHICS_OPTIONS,
  ENHANCED_GRAPHICS_PRESETS,
  enhancedGraphicsDetails,
  enhancedGraphicsOptionAvailable,
  isSelectorOption,
  matchingPreset,
  readEnhancedGraphicsValue,
  stepOptionValue,
  storedEnhancedGraphicsValue,
  type EnhancedGraphicsOption,
} from "@engine/render/gpu/enhancedGraphicsOptions";
import { frameBufferEffectsEnabled } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { ModuleLoadCoordinator } from "@engine/runtime/ModuleLoadCoordinator";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { getMenuViewportScale } from "@engine/gui/menuViewportScale";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { commitGuiTransform } from "@engine/gui/guiMatrix";

export const ENHANCED_GRAPHICS_TITLE = 'Enhanced Graphics';

export const OPTIONS_TAG = 'LB_OPTIONS';
export const DESC_TAG = 'LB_DESC';
/** The advanced options' texture quality button becomes the category drop-down. */
const CATEGORY_SOURCE = 'BTN_TEXQUAL';
export const CATEGORY_TAG = 'DD_CATEGORY';
/** Its anti-aliasing button becomes the preset drop-down. */
const PRESET_SOURCE = 'BTN_ANTIALIAS';
export const PRESET_TAG = 'DD_PRESET';

/** Controls kept from the advanced graphics options layout (the selector arrows are copied for the rows first). */
const KEEP_CONTROLS = new Set([
  'LBL_TITLE', DESC_TAG, 'BTN_DEFAULT', 'BTN_CANCEL', 'BTN_BACK',
  CATEGORY_SOURCE, PRESET_SOURCE,
]);

/** Where the menu's parts go, in the layout's own pixels. */
export interface EnhancedGraphicsLayout {
  /** The options column. */
  options: { left: number; width: number };
  /** The details column; left where the layout has it when unset (K1's is framed by the panel art). */
  details?: { left: number; width: number };
  /** Top of both columns; the bottom stays where the layout's description list ends. */
  contentTop: number;
  /** Vertical centre of the category and preset drop-downs. */
  stripCentre: number;
  /** Height of an option row. */
  rowHeight: number;
}

/** Text a row dims to while it cannot be changed. */
const DISABLED_DIM = 0.45;
/** A changed row's text: the key mapper's colour for a binding not yet kept. */
const CHANGED_COLOR = { r: 0.95, g: 0, b: 0.85 };
/** Height of the category and preset drop-downs. */
const STRIP_BUTTON_HEIGHT = 28;
/** Gap kept between the category drop-down and the preset drop-down. */
const STRIP_INSET = 8;

/** One option's state while the menu is open. */
export interface EnhancedGraphicsRow {
  option: EnhancedGraphicsOption;
  /** The value shown. */
  value: number;
  /** The value when the menu opened. */
  original: number;
  /** The INI's raw value when the menu opened, put back on Cancel. */
  raw: unknown;
}

/** The checkbox row template of a list control (the feedback options' LB_OPTIONS). */
function listProtoItem(list: GFFStruct | undefined): GFFStruct | null {
  return list?.getFieldByLabel('PROTOITEM')?.getChildStructs()[0] ?? null;
}

function listScrollbar(list: GFFStruct): GFFStruct | undefined {
  return list.getFieldByLabel('SCROLLBAR')?.getChildStructs()[0];
}

/** Move and resize a list, carrying its scrollbar along its right edge. */
function placeList(list: GFFStruct, extent: { left: number; top: number; width: number; height: number }): void {
  const before = getGuiControlExtent(list);
  setGuiControlExtent(list, extent);
  const bar = listScrollbar(list);
  if(!bar) return;
  const barExtent = getGuiControlExtent(bar);
  const shift = (extent.left + extent.width) - (before.left + before.width);
  setGuiControlExtent(bar, { left: barExtent.left + shift, top: extent.top, height: extent.height });
}

/**
 * MenuEnhancedGraphics class.
 *
 * Code-only menu for the graphics features the original game does not have,
 * and a switch for each of the original's screen effects. Built on the
 * advanced graphics options it opens from: drop-downs made from their
 * texture quality and anti-aliasing buttons pick the category and a preset,
 * across the top; below, the options as checkbox rows (the feedback options' rows) selector
 * rows (the advanced options' arrows) or slider rows (the graphics options'
 * slider), and beside them what the
 * pointed-at option does, what the original game used and what it costs.
 *
 * Changes show at once, except those that reload textures; OK keeps them
 * and Cancel puts everything back.
 *
 * @file MenuEnhancedGraphics.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class MenuEnhancedGraphics extends GameMenu {

  LBL_TITLE: GUILabel;
  LB_OPTIONS: GUIListBox;
  LB_DESC: GUIListBox;
  BTN_DEFAULT: GUIButton;
  BTN_CANCEL: GUIButton;
  BTN_BACK: GUIButton;
  DD_CATEGORY: GUIDropDown;
  DD_PRESET: GUIDropDown;

  /** The GUI whose options list supplies the list and its checkbox rows. */
  checkboxGui = 'optfeedback';
  /** The GUI whose brightness slider the strength rows are made from. */
  sliderGui = 'optgraphics';
  /** Index into ENHANCED_GRAPHICS_CATEGORIES. */
  category = 0;
  /** Every listed option's draft, kept across category switches. */
  rows: EnhancedGraphicsRow[] = [];
  /** The open category's rows, in list order, with the control showing each. */
  private shown: { row: EnhancedGraphicsRow; control: GUIEnhancedGraphicsRow }[] = [];
  private optionsProto: GFFStruct | null = null;
  private checkboxProto: GFFStruct | null = null;
  private sliderProto: GFFStruct | null = null;
  private frameBufferOn = true;
  private committed = false;

  constructor(){
    super();
    this.gui_resref = 'optgraphicsadv';
    this.background = '1600x1200back';
    this.voidFill = true;
    // Fill the screen as the TSL menus do, rather than a 640x480 panel in the middle of it.
    this.scaleToViewport = true;
  }

  /** The menu's layout in the base GUI's pixels. */
  protected getLayout(gff: GFFObject): EnhancedGraphicsLayout {
    const title = findGuiControl(gff, 'LBL_TITLE');
    const desc = findGuiControl(gff, DESC_TAG);
    const titleExtent = title ? getGuiControlExtent(title) : { top: 40, height: 21 };
    const contentTop = desc ? getGuiControlExtent(desc).top : 90;
    // The description box is drawn into the panel art: the details stay in it, the options fill the rest.
    return {
      options: { left: 56, width: 270 },
      contentTop,
      stripCentre: Math.round((titleExtent.top + titleExtent.height + contentTop) / 2),
      rowHeight: 36,
    };
  }

  /** Extra layout controls a subclass keeps (TSL's divider bars). */
  protected keepControl(tag: string): boolean {
    return KEEP_CONTROLS.has(tag);
  }

  protected onMenuGFFLoaded(gff: GFFObject): void {
    const controls = getGuiControlsField(gff);
    if(!controls || findGuiControl(gff, OPTIONS_TAG)) return;
    const layout = this.getLayout(gff);

    const arrowLeft = findGuiControl(gff, `${CATEGORY_SOURCE}LEFT`);
    const arrowRight = findGuiControl(gff, `${CATEGORY_SOURCE}RIGHT`);
    GUIEnhancedGraphicsRow.arrowProtos = {
      left: arrowLeft ? cloneGuiControl(arrowLeft) : null,
      right: arrowRight ? cloneGuiControl(arrowRight) : null,
    };
    GUIEnhancedGraphicsRow.checkboxProto = this.checkboxProto;
    GUIEnhancedGraphicsRow.sliderProto = this.sliderProto;
    GUIEnhancedGraphicsRow.rowHeight = layout.rowHeight;

    filterGuiControls(gff, (tag) => this.keepControl(tag));

    const desc = findGuiControl(gff, DESC_TAG);
    const descExtent = desc ? getGuiControlExtent(desc) : { top: layout.contentTop, height: 290 };
    const bottom = descExtent.top + descExtent.height;
    const height = bottom - layout.contentTop;

    // The top strip: category over the options, preset over the details.
    this.placeDropDown(gff, CATEGORY_SOURCE, CATEGORY_TAG, { left: layout.options.left, width: layout.options.width - STRIP_INSET }, layout.stripCentre);
    const details = layout.details ?? (desc ? getGuiControlExtent(desc) : { left: 330, width: 256 });
    this.placeDropDown(gff, PRESET_SOURCE, PRESET_TAG, { left: details.left + STRIP_INSET, width: details.width - 2 * STRIP_INSET }, layout.stripCentre);

    if(desc) placeList(desc, { left: details.left, width: details.width, top: layout.contentTop, height });

    // The feedback options' list, over the options column.
    if(this.optionsProto && desc){
      const list = cloneGuiControl(this.optionsProto);
      setGuiControlTag(list, OPTIONS_TAG);
      setGuiControlId(list, getMaxGuiControlId(gff) + 1);
      for(const label of ['Obj_Parent', 'Obj_ParentID']){
        list.getFieldByLabel(label)?.setValue(desc.getFieldByLabel(label)?.getValue());
      }
      placeList(list, { ...layout.options, top: layout.contentTop, height });
      controls.addChildStruct(list);
    }

    // Pad focus moves by position: the base layout's links point at controls that are gone.
    for(const control of controls.getChildStructs()){
      for(const dir of ['UP', 'DOWN', 'LEFT', 'RIGHT'] as const) setGuiMoveTo(control, dir, GUI_MOVETO_NONE_ID);
    }
  }

  /**
   * Turn the `source` button into a drop-down across `span`, centred on
   * `centre`. Its border is empty in both games (the panel art frames it), so
   * the drop-down takes the game's option button border.
   */
  private placeDropDown(gff: GFFObject, source: string, tag: string, span: { left: number; width: number }, centre: number): void {
    const button = findGuiControl(gff, source);
    if(!button) return;
    setGuiControlTag(button, tag);
    button.getFieldByLabel('CONTROLTYPE')?.setValue(GUIControlType.DropDown);
    ensureGuiTypeNests(button, GUIControlType.DropDown, { includeInnerOffsetY: isTslGuiGame(GameState.GameKey) });
    button.getFieldByLabel('TEXT')?.getChildStructs()[0]?.getFieldByLabel('ALIGNMENT')
      ?.setValue(GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter);
    setGuiControlExtent(button, {
      left: span.left,
      width: span.width,
      top: Math.round(centre - STRIP_BUTTON_HEIGHT / 2),
      height: STRIP_BUTTON_HEIGHT,
    });
  }

  async loadMenu(): Promise<GameMenu> {
    try{
      const feedback = new GFFObject(await ResourceLoader.loadResource(ResourceTypes.gui, this.checkboxGui));
      this.optionsProto = findGuiControl(feedback, 'LB_OPTIONS') ?? null;
      this.checkboxProto = listProtoItem(this.optionsProto ?? undefined);
      const text = this.checkboxProto?.getFieldByLabel('TEXT')?.getChildStructs()[0];
      // Labels sit beside their box: the rows are wider than the feedback list's, so centred text would drift away from it.
      text?.getFieldByLabel('ALIGNMENT')?.setValue(GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter);
      const graphics = new GFFObject(await ResourceLoader.loadResource(ResourceTypes.gui, this.sliderGui));
      this.sliderProto = findGuiControl(graphics, 'SLI_GAMMA') ?? null;
    }catch(e){
      console.error(e);
    }
    return super.loadMenu();
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;

    this.BTN_CANCEL.addEventListener('click', (e) => {
      e.stopPropagation();
      this.close();
    });
    this._button_b = this.BTN_CANCEL;

    this.BTN_BACK.addEventListener('click', (e) => {
      e.stopPropagation();
      this.acceptAndClose();
    });

    this.BTN_DEFAULT.addEventListener('click', (e) => {
      e.stopPropagation();
      this.resetCategory();
    });
    this.BTN_DEFAULT.addEventListener('hover', () => this.describeText(
      'Default',
      [`Puts every option under ${ENHANCED_GRAPHICS_CATEGORIES[this.category]} back to how the original game looks.`],
    ));
    this.BTN_BACK.addEventListener('hover', () => this.describeText('OK', ['Keeps the changes.']));
    this.BTN_CANCEL.addEventListener('hover', () => this.describeText('Cancel', ['Puts every option back as it was when this menu opened.']));

    const category = this.DD_CATEGORY;
    if(category){
      category.setItems(ENHANCED_GRAPHICS_CATEGORIES.map((label) => ({ label })), this.category);
      category.onChange = (index) => this.setCategory(index);
      category.onItemHover = (index) => this.describeCategory(index);
      category.addEventListener('hover', () => { if(!category.isOpen) this.describeCategory(this.category); });
    }

    const preset = this.DD_PRESET;
    if(preset){
      preset.prefix = 'Preset: ';
      preset.placeholder = 'Custom';
      preset.setItems(ENHANCED_GRAPHICS_PRESETS.map((p) => ({ label: p.name, description: [p.description] })), this.currentPreset());
      preset.onChange = (index) => this.applyPreset(index);
      preset.onItemHover = (index) => this.describePreset(index);
      preset.addEventListener('hover', () => { if(!preset.isOpen) this.describePreset(); });
    }

    const list = this.LB_OPTIONS;
    if(list){
      if(this.checkboxProto){
        const proto = this.factory.FromStruct(this.checkboxProto, this, list, list.scale) as GUIControl;
        proto.setExtentHeight(GUIEnhancedGraphicsRow.rowHeight || proto.extent.height);
        list.protoItem = proto;
      }
      list.GUIProtoItemClass = GUIEnhancedGraphicsRow;
      list.setLooping(false);
      // The pad and the keys select rows without pointing at them.
      list.onSelected = (node: EnhancedGraphicsRowNode) => node?.onHover?.();
      list.addEventListener('hover', () => (list.selectedItem?.node as EnhancedGraphicsRowNode | undefined)?.onHover?.());
    }
  }

  /** Scale the background art with the panel, so its frame stays around the menu. */
  applyViewportScale(): boolean {
    const changed = super.applyViewportScale();
    if(this.backgroundSprite && this.shouldScaleToViewport()){
      const scale = getMenuViewportScale(ResolutionManager.getViewportWidth(), ResolutionManager.getViewportHeight());
      if(this.backgroundSprite.scale.x !== scale){
        this.backgroundSprite.scale.set(scale, scale, 1);
        commitGuiTransform(this.backgroundSprite);
      }
    }
    return changed;
  }

  show(): void {
    super.show();
    this.committed = false;
    const ini = GameState.iniConfig;
    const advanced = this.manager?.MenuGraphicsAdvanced as { draftFrameBuffer?: number } | undefined;
    // Advanced Graphics holds its Frame Buffer Effects box as a draft until its own OK.
    this.frameBufferOn = typeof advanced?.draftFrameBuffer === 'number'
      ? !!advanced.draftFrameBuffer
      : frameBufferEffectsEnabled(ini);
    // Only what the current game has (K1 has no fury, nor the clairvoyance warp).
    const table = GameState.TwoDAManager?.datatables?.get('videoeffects');
    const videoEffects = Object.values(table?.rows ?? {}) as Record<string, unknown>[];
    this.rows = ENHANCED_GRAPHICS_OPTIONS.filter((option) => enhancedGraphicsOptionAvailable(option, videoEffects)).map((option) => {
      const original = readEnhancedGraphicsValue(ini, option);
      return { option, value: original, original, raw: ini?.getProperty(option.key) };
    });
    this.category = 0;
    this.updateList();
  }

  /** Whether a row can be changed now. */
  rowEnabled(row: EnhancedGraphicsRow): boolean {
    return (!row.option.needsFrameBuffer || this.frameBufferOn) && this.needsMet(row);
  }

  /** Whether the option this one is about is on. */
  private needsMet({ option }: EnhancedGraphicsRow): boolean {
    return !option.needs || (this.rows.find((row) => row.option.key === option.needs)?.value ?? 0) > 0;
  }

  changeCount(): number {
    return this.rows.filter((row) => row.value !== row.original).length;
  }

  stepCategory(by: number){
    this.setCategory(stepOptionValue(this.category, by, ENHANCED_GRAPHICS_CATEGORIES.length));
  }

  setCategory(index: number){
    if(index === this.category || index < 0 || index >= ENHANCED_GRAPHICS_CATEGORIES.length) return;
    this.category = index;
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.updateList();
  }

  /** The preset the current values match, or -1 for Custom. */
  currentPreset(): number {
    return matchingPreset((option) => this.rows.find((row) => row.option === option)?.value ?? option.defaultValue);
  }

  /** Set every option the preset has a value for (not the Screen Effects) to it. */
  applyPreset(index: number){
    const preset = ENHANCED_GRAPHICS_PRESETS[index];
    if(!preset) return;
    for(const row of this.rows){
      const value = preset.values[row.option.key];
      if(value !== undefined) this.setRowValue(row, value, false);
    }
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.refresh();
    this.describePreset();
  }

  /** Change a row's value and show it at once, unless it reloads textures (that waits for OK). */
  setRowValue(row: EnhancedGraphicsRow, value: number, refresh = true){
    if(row.value === value) return;
    row.value = value;
    if(!row.option.reloadsTextures) this.preview(row);
    if(refresh) this.refresh();
  }

  /** Put the row's value in the INI (in memory: saved on OK), or the original back. */
  private preview(row: EnhancedGraphicsRow){
    const ini = GameState.iniConfig;
    if(!ini) return;
    if(row.value === row.original) this.restoreRaw(row);
    else ini.setProperty(row.option.key, storedEnhancedGraphicsValue(row.option, row.value));
  }

  private restoreRaw(row: EnhancedGraphicsRow){
    const ini = GameState.iniConfig;
    if(!ini) return;
    if(row.raw === undefined || row.raw === null || row.raw === '') ini.deleteProperty(row.option.key);
    else ini.setProperty(row.option.key, row.raw);
  }

  updateList(){
    const list = this.LB_OPTIONS;
    if(!list) return;
    this.shown = [];
    list.clearSelection();
    list.GUIProtoItemClass = GUIEnhancedGraphicsRow;
    list.mutate((tx) => {
      tx.clear();
      for(const row of this.rows){
        if(row.option.category !== this.category) continue;
        const node: EnhancedGraphicsRowNode = {
          label: row.option.label,
          values: row.option.values,
          selector: isSelectorOption(row.option),
          slider: !!row.option.slider,
          value: row.value,
          onSet: (value) => {
            this.setRowValue(row, value);
            // A slider being dragged would click at every stop.
            if(!row.option.slider) GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
          },
          onHover: () => this.describe(row),
        };
        const control = tx.add(node) as GUIEnhancedGraphicsRow;
        if(control) this.shown.push({ row, control });
      }
    });
    this.refresh();
    this.describe(this.shown[0]?.row);
  }

  /** Bring every shown control, the title and the strip up to date with the drafts. */
  refresh(){
    const standard = guiTextPalette().standard;
    for(const { row, control } of this.shown){
      const enabled = this.rowEnabled(row);
      const changed = row.value !== row.original;
      const dim = enabled ? 1 : DISABLED_DIM;
      const base = changed ? CHANGED_COLOR : standard;
      Object.assign(control.node, {
        value: row.value,
        disabled: !enabled,
        color: { r: base.r * dim, g: base.g * dim, b: base.b * dim },
      });
      control.refresh();
    }
    const count = this.changeCount();
    this.LBL_TITLE?.setText(count ? `${ENHANCED_GRAPHICS_TITLE} (${count} ${count === 1 ? 'change' : 'changes'})` : ENHANCED_GRAPHICS_TITLE);
    this.DD_CATEGORY?.setSelectedIndex(this.category);
    // No preset matches a mix of settings: the drop-down reads "Preset: Custom".
    this.DD_PRESET?.setSelectedIndex(this.currentPreset());
  }

  /** What the option does, its original setting, its cost and any caveat. */
  describe(row: EnhancedGraphicsRow | undefined){
    if(!row){
      this.describeText('', []);
      return;
    }
    this.describeText(row.option.name ?? row.option.label, enhancedGraphicsDetails(row.option, this.frameBufferOn, this.needsMet(row)));
  }

  describeCategory(index: number = this.category){
    this.describeText(
      ENHANCED_GRAPHICS_CATEGORIES[index] ?? '',
      ['The group of options listed below. Pick one here, or step through them with the bumpers.'],
    );
  }

  /** A preset's description: the one lit in the open list, else the one the settings match. */
  describePreset(index: number = this.currentPreset()){
    const preset = ENHANCED_GRAPHICS_PRESETS[index];
    this.describeText(
      `Preset: ${preset?.name ?? 'Custom'}`,
      [
        preset?.description ?? 'Your own mix of settings.',
        '',
        'Choosing one sets every option at once, except the Screen Effects, Film Grain, Film Glow, Chromatic Aberration and the strength sliders: Original, Performance, Balanced, High or Ultra.',
      ],
    );
  }

  /** The details column: a heading in the highlight colour, then the lines. */
  describeText(heading: string, lines: readonly string[]){
    const desc = this.LB_DESC;
    if(!desc) return;
    const body = lines.join('\n');
    desc.mutate((tx) => {
      tx.clear();
      if(heading){
        const title = tx.add(heading);
        const c = guiTextPalette().highlight;
        title?.setTextColor?.(c.r, c.g, c.b);
      }
      if(body) tx.add(body);
    });
  }

  /** Every option in the open category back to the original look. */
  resetCategory(){
    for(const row of this.rows){
      if(row.option.category === this.category) this.setRowValue(row, row.option.defaultValue, false);
    }
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.refresh();
  }

  /** The selected row of the options list, when the list has pad focus. */
  private focusedRow(){
    const list = this.LB_OPTIONS;
    if(!list || this.getPadFocus() !== list) return undefined;
    const control = list.selectedItem;
    return this.shown.find((entry) => entry.control === control);
  }

  /** Left and right step the selected selector or slider row; elsewhere they move focus. */
  padNavigate(dir: Parameters<GameMenu['padNavigate']>[0]){
    const entry = (dir === 'left' || dir === 'right') ? this.focusedRow() : undefined;
    if(entry){
      if(entry.control.node.selector || entry.control.node.slider) entry.control.step(dir === 'right' ? 1 : -1);
      return;
    }
    super.padNavigate(dir);
  }

  /** A flips a checkbox row, and steps a selector row on, round to the first value after the last (sliders take left and right). */
  activatePadControl(control: GUIControl){
    const entry = control === this.LB_OPTIONS ? this.focusedRow() : undefined;
    if(entry){
      const { row } = entry;
      if(!this.rowEnabled(row) || row.option.slider) return;
      this.setRowValue(row, stepOptionValue(row.value, 1, row.option.values.length, true));
      GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
      return;
    }
    super.activatePadControl(control);
  }

  triggerControllerBumperLPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperLPress(); return; }
    if(this.pageOverlay(-1)) return;
    this.stepCategory(-1);
  }

  triggerControllerBumperRPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperRPress(); return; }
    if(this.pageOverlay(1)) return;
    this.stepCategory(1);
  }

  /** LB and RB badge the category drop-down they step through. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    if(this.padTarget() !== this || this.overlay) return glyphs;
    // Corner badges, like the tab bar's: the drop-down sits between the title and the list.
    this.addPadGlyph(glyphs, 'lb', this.DD_CATEGORY);
    this.addPadGlyph(glyphs, 'rb', this.DD_CATEGORY);
    for(const glyph of glyphs){
      if(glyph.button === 'lb' || glyph.button === 'rb') glyph.inside = true;
    }
    return glyphs;
  }

  acceptAndClose(){
    const ini = GameState.iniConfig;
    let reloadTextures = false;
    for(const row of this.rows){
      if(row.value === row.original){
        this.restoreRaw(row);
        continue;
      }
      ini?.setProperty(row.option.key, storedEnhancedGraphicsValue(row.option, row.value));
      if(row.option.reloadsTextures) reloadTextures = true;
    }
    void ini?.save();
    this.committed = true;
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.close();
    // Every texture loads again (upscaled or not) behind the load screen.
    if(reloadTextures) void ModuleLoadCoordinator.ReloadTextures();
  }

  /** Closing without OK puts every previewed option back. */
  close(){
    if(!this.committed){
      for(const row of this.rows) this.restoreRaw(row);
      this.committed = true;
    }
    super.close();
  }

}
