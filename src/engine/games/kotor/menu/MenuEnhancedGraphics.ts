import { GameState } from "@engine/runtime/GameState";
import { GameMenu } from "@engine/gui";
import type { PadControlGlyph } from "@engine/gui/GameMenu";
import type { GUIListBox, GUILabel, GUIButton, GUIControl } from "@engine/gui";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GFFObject } from "@core/resource/GFFObject";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { GUI_MOVETO_NONE_ID } from "@engine/gui/guiControlSchema";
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
  presetCovers,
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
/** The advanced options' texture quality selector becomes the category selector. */
const CATEGORY_SOURCE = 'BTN_TEXQUAL';
export const CATEGORY_TAG = 'BTN_CATEGORY';
/** Its anti-aliasing selector becomes the preset selector. */
const PRESET_SOURCE = 'BTN_ANTIALIAS';
export const PRESET_TAG = 'BTN_PRESET';

/** Controls kept from the advanced graphics options layout. */
const KEEP_CONTROLS = new Set([
  'LBL_TITLE', DESC_TAG, 'BTN_DEFAULT', 'BTN_CANCEL', 'BTN_BACK',
  CATEGORY_SOURCE, `${CATEGORY_SOURCE}LEFT`, `${CATEGORY_SOURCE}RIGHT`,
  PRESET_SOURCE, `${PRESET_SOURCE}LEFT`, `${PRESET_SOURCE}RIGHT`,
]);

/** Where the menu's parts go, in the layout's own pixels. */
export interface EnhancedGraphicsLayout {
  /** The options column. */
  options: { left: number; width: number };
  /** The details column; left where the layout has it when unset (K1's is framed by the panel art). */
  details?: { left: number; width: number };
  /** Top of both columns; the bottom stays where the layout's description list ends. */
  contentTop: number;
  /** Vertical centre of the category and preset selectors. */
  stripCentre: number;
  /** Height of an option row. */
  rowHeight: number;
}

/** Text a row dims to while it cannot be changed. */
const DISABLED_DIM = 0.45;
/** A changed row's text: the key mapper's colour for a binding not yet kept. */
const CHANGED_COLOR = { r: 0.95, g: 0, b: 0.85 };
/** Height of the text button between a selector's arrows. */
const STRIP_BUTTON_HEIGHT = 28;
/** Gap kept between the category selector's arrows and the preset selector's. */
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

/** Clear the 32px border the left arrows carry, which would inset their art to nothing. */
function clearArrowBorder(arrow: GFFStruct): void {
  for(const label of ['BORDER', 'HILIGHT']){
    arrow.getFieldByLabel(label)?.getChildStructs()[0]?.getFieldByLabel('DIMENSION')?.setValue(0);
  }
}

/**
 * MenuEnhancedGraphics class.
 *
 * Code-only menu for the graphics features the original game does not have,
 * and a switch for each of the original's screen effects. Built on the
 * advanced graphics options it opens from: their texture quality selector
 * picks the category and their anti-aliasing selector a preset, across the
 * top; below, the options as checkbox rows (the feedback options' rows) or
 * selector rows (the advanced options' arrows), and beside them what the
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
  BTN_CATEGORY: GUIButton;
  BTN_CATEGORYLEFT: GUIButton;
  BTN_CATEGORYRIGHT: GUIButton;
  BTN_PRESET: GUIButton;
  BTN_PRESETLEFT: GUIButton;
  BTN_PRESETRIGHT: GUIButton;

  /** The GUI whose options list supplies the list and its checkbox rows. */
  checkboxGui = 'optfeedback';
  /** Index into ENHANCED_GRAPHICS_CATEGORIES. */
  category = 0;
  /** Every listed option's draft, kept across category switches. */
  rows: EnhancedGraphicsRow[] = [];
  /** The open category's rows, in list order, with the control showing each. */
  private shown: { row: EnhancedGraphicsRow; control: GUIEnhancedGraphicsRow }[] = [];
  private optionsProto: GFFStruct | null = null;
  private checkboxProto: GFFStruct | null = null;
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
    GUIEnhancedGraphicsRow.rowHeight = layout.rowHeight;

    filterGuiControls(gff, (tag) => this.keepControl(tag));

    const desc = findGuiControl(gff, DESC_TAG);
    const descExtent = desc ? getGuiControlExtent(desc) : { top: layout.contentTop, height: 290 };
    const bottom = descExtent.top + descExtent.height;
    const height = bottom - layout.contentTop;

    // The top strip: category over the options, preset over the details.
    this.placeSelector(gff, CATEGORY_SOURCE, CATEGORY_TAG, { left: layout.options.left, width: layout.options.width - STRIP_INSET }, layout.stripCentre);
    const details = layout.details ?? (desc ? getGuiControlExtent(desc) : { left: 330, width: 256 });
    this.placeSelector(gff, PRESET_SOURCE, PRESET_TAG, { left: details.left + STRIP_INSET, width: details.width - 2 * STRIP_INSET }, layout.stripCentre);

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

  /** Lay a selector (text button between two arrows) across `span`, centred on `centre`. */
  private placeSelector(gff: GFFObject, source: string, tag: string, span: { left: number; width: number }, centre: number): void {
    const button = findGuiControl(gff, source);
    const left = findGuiControl(gff, `${source}LEFT`);
    const right = findGuiControl(gff, `${source}RIGHT`);
    if(!button || !left || !right) return;
    setGuiControlTag(button, tag);
    setGuiControlTag(left, `${tag}LEFT`);
    setGuiControlTag(right, `${tag}RIGHT`);
    clearArrowBorder(left);
    clearArrowBorder(right);
    // In their own GUI the arrows hang off the selector's button; here they sit on the panel beside it.
    for(const arrow of [left, right]){
      for(const label of ['Obj_Parent', 'Obj_ParentID']){
        arrow.getFieldByLabel(label)?.setValue(button.getFieldByLabel(label)?.getValue());
      }
    }
    const arrow = getGuiControlExtent(right);
    const arrowTop = Math.round(centre - arrow.height / 2);
    setGuiControlExtent(left, { left: span.left, top: arrowTop });
    setGuiControlExtent(right, { left: span.left + span.width - arrow.width, top: arrowTop });
    setGuiControlExtent(button, {
      left: span.left + arrow.width,
      width: span.width - 2 * arrow.width,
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

    const describeCategory = () => this.describeText(
      ENHANCED_GRAPHICS_CATEGORIES[this.category],
      ['The group of options listed below. The arrows (or the bumpers) step through the groups.'],
    );
    for(const control of [this.BTN_CATEGORY, this.BTN_CATEGORYLEFT, this.BTN_CATEGORYRIGHT]){
      control?.addEventListener('hover', describeCategory);
    }
    this.BTN_CATEGORYLEFT?.addEventListener('click', (e) => { e.stopPropagation(); this.stepCategory(-1); });
    this.BTN_CATEGORYRIGHT?.addEventListener('click', (e) => { e.stopPropagation(); this.stepCategory(1); });

    for(const control of [this.BTN_PRESET, this.BTN_PRESETLEFT, this.BTN_PRESETRIGHT]){
      control?.addEventListener('hover', () => this.describePreset());
    }
    this.BTN_PRESETLEFT?.addEventListener('click', (e) => { e.stopPropagation(); this.stepPreset(-1); });
    this.BTN_PRESETRIGHT?.addEventListener('click', (e) => { e.stopPropagation(); this.stepPreset(1); });

    const list = this.LB_OPTIONS;
    if(list){
      if(this.checkboxProto){
        const proto = this.factory.FromStruct(this.checkboxProto, this, list, list.scale) as GUIControl;
        proto.setExtentHeight(GUIEnhancedGraphicsRow.rowHeight || proto.extent.height);
        list.protoItem = proto;
      }
      list.GUIProtoItemClass = GUIEnhancedGraphicsRow;
      list.setLooping(false);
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
    return !row.option.needsFrameBuffer || this.frameBufferOn;
  }

  changeCount(): number {
    return this.rows.filter((row) => row.value !== row.original).length;
  }

  stepCategory(by: number){
    const next = stepOptionValue(this.category, by, ENHANCED_GRAPHICS_CATEGORIES.length);
    if(next === this.category) return;
    this.category = next;
    GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
    this.updateList();
  }

  /** The preset the current values match, or -1 for Custom. */
  currentPreset(): number {
    return matchingPreset((option) => this.rows.find((row) => row.option === option)?.value ?? option.defaultValue);
  }

  stepPreset(by: number){
    const current = this.currentPreset();
    const count = ENHANCED_GRAPHICS_PRESETS.length;
    const next = current < 0 ? (by > 0 ? 0 : count - 1) : stepOptionValue(current, by, count);
    if(next === current) return;
    const preset = ENHANCED_GRAPHICS_PRESETS[next];
    for(const row of this.rows){
      const value = preset.values[row.option.key];
      if(value !== undefined && presetCovers(row.option)) this.setRowValue(row, value, false);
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
          value: row.value,
          onSet: (value) => {
            this.setRowValue(row, value);
            GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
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
    this.BTN_CATEGORY?.setText(ENHANCED_GRAPHICS_CATEGORIES[this.category]);
    this.showArrow(this.BTN_CATEGORYLEFT, this.category > 0);
    this.showArrow(this.BTN_CATEGORYRIGHT, this.category < ENHANCED_GRAPHICS_CATEGORIES.length - 1);
    const preset = this.currentPreset();
    this.BTN_PRESET?.setText(this.presetText(preset));
    this.showArrow(this.BTN_PRESETLEFT, preset !== 0);
    this.showArrow(this.BTN_PRESETRIGHT, preset !== ENHANCED_GRAPHICS_PRESETS.length - 1);
  }

  /** The preset selector's text. */
  protected presetText(preset: number): string {
    return `Preset: ${ENHANCED_GRAPHICS_PRESETS[preset]?.name ?? 'Custom'}`;
  }

  /** The arrows hide at the ends, as the advanced options' do. */
  private showArrow(arrow: GUIButton | undefined, usable: boolean){
    if(!arrow) return;
    arrow.disableSelection = !usable;
    if(usable) arrow.show();
    else arrow.hide();
  }

  /** What the option does, its original setting, its cost and any caveat. */
  describe(row: EnhancedGraphicsRow | undefined){
    if(!row){
      this.describeText('', []);
      return;
    }
    this.describeText(row.option.name ?? row.option.label, enhancedGraphicsDetails(row.option, this.frameBufferOn));
  }

  describePreset(){
    const preset = ENHANCED_GRAPHICS_PRESETS[this.currentPreset()];
    this.describeText(
      `Preset: ${preset?.name ?? 'Custom'}`,
      [
        preset?.description ?? 'Your own mix of settings.',
        '',
        'The arrows set every option except the Screen Effects at once: Original, Performance, Balanced, High or Ultra.',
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

  /** Left and right step the selected selector row; elsewhere they move focus. */
  padNavigate(dir: Parameters<GameMenu['padNavigate']>[0]){
    const entry = (dir === 'left' || dir === 'right') ? this.focusedRow() : undefined;
    if(entry){
      if(entry.control.node.selector) entry.control.step(dir === 'right' ? 1 : -1);
      return;
    }
    super.padNavigate(dir);
  }

  /** A flips a checkbox row, and steps a selector row on, round to the first value after the last. */
  activatePadControl(control: GUIControl){
    const entry = control === this.LB_OPTIONS ? this.focusedRow() : undefined;
    if(entry){
      const { row } = entry;
      if(!this.rowEnabled(row)) return;
      this.setRowValue(row, stepOptionValue(row.value, 1, row.option.values.length, true));
      GameState.guiAudioEmitter?.playSoundFireAndForget('gui_click');
      return;
    }
    super.activatePadControl(control);
  }

  triggerControllerBumperLPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperLPress(); return; }
    this.stepCategory(-1);
  }

  triggerControllerBumperRPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperRPress(); return; }
    this.stepCategory(1);
  }

  /** LB and RB sit on the category arrows they step through. */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs = super.getPadButtonGlyphs();
    if(this.padTarget() !== this) return glyphs;
    // Corner badges, like the tab bar's: the arrows sit between the title and the list.
    this.addPadGlyph(glyphs, 'lb', this.BTN_CATEGORYLEFT);
    this.addPadGlyph(glyphs, 'rb', this.BTN_CATEGORYRIGHT);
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
