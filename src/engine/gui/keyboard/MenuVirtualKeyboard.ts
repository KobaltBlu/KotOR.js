/**
 * On-screen keyboard for typing into an edit box with a pad or by touch.
 * Drawn in the game canvas from the save-name dialog's own art: its frame
 * for the panel, its OK button for each key and its edit box for the line
 * being typed.
 *
 * Pad: d-pad / left stick move between keys, A types, X deletes, Y gives a
 * random name where the screen has one (otherwise a space), LB is shift,
 * RB changes page, Start is Done and B closes the keyboard.
 *
 * @file MenuVirtualKeyboard.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { GameState } from "@engine/runtime/GameState";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { cloneGffStruct } from "@engine/gui/keyboard/cloneGffStruct";
import { GameMenu, type PadControlGlyph } from "@engine/gui/GameMenu";
import { GUIButton } from "@engine/gui/GUIButton";
import type { GUIControl } from "@engine/gui/GUIControl";
import type { GUIEditBox } from "@engine/gui/GUIEditBox";
import type { GUILabel } from "@engine/gui/GUILabel";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { fontGlyphCoverage } from "@engine/gui/keyboard/fontGlyphCoverage";
import {
  VK_ROW_UNITS,
  vkBackspace,
  vkInitialFocus,
  vkKeyChar,
  vkNavigate,
  vkPageAvailable,
  vkRowWidth,
  vkRows,
  vkType,
  type VkFocus,
  type VkKey,
  type VkPage,
} from "@engine/gui/keyboard/virtualKeyboardLayout";

/** What the screen that owns the edit box wants from the keyboard. */
export interface VirtualKeyboardRequest {
  target: GUIEditBox;
  /** Done: the screen's own accept (Done / OK). */
  onDone?: () => void;
  /** Y: a random name, where the screen has one. */
  onRandom?: () => string;
}

/** Key pitch and size in GUI units. */
const KEY_PITCH = 42;
const KEY_GAP = 4;
const ROW_PITCH = 30;
const KEY_HEIGHT = 26;
const MARGIN = 20;
const PREVIEW_HEIGHT = 29;
const PREVIEW_GAP = 10;
/** Gap between the keyboard and the bottom of the 480-high screen. */
const BOTTOM_GAP = 8;
/** Enough buttons for the busiest page. */
const POOL_SIZE = 52;

const PAGE_ORDER: VkPage[] = ['letters', 'symbols', 'accents'];

interface PlacedKey { key: VkKey; control: GUIButton; }

export class MenuVirtualKeyboard extends GameMenu {

  BTN_OK: GUIButton;
  BTN_CANCEL: GUIButton;
  EDITBOX: GUIEditBox;
  LBL_TITLE: GUILabel;

  request: VirtualKeyboardRequest | undefined;
  page: VkPage = 'letters';
  shift = false;
  /** Last key was a random name: the next character starts over. */
  replaceNext = false;
  focus: VkFocus = { row: 0, col: 0 };

  rows: VkKey[][] = [];
  placed: PlacedKey[][] = [];
  pool: GUIButton[] = [];
  supported: Set<number> = new Set();

  constructor(){
    super();
    this.isOverlayGUI = true;
    this.gui_resref = GameState.GameKey == GameEngineType.TSL ? 'savename_p' : 'savename';
    this.background = '';
    this.voidFill = false;
  }

  async menuControlInitializer(skipInit: boolean = false) {
    await super.menuControlInitializer();
    if(skipInit) return;
    // The dialog's own buttons and title make way for the keys.
    this.BTN_OK?.hide();
    this.BTN_CANCEL?.hide();
    this.LBL_TITLE?.hide();
    if(this.EDITBOX){
      this.EDITBOX.setMaxLength(64);
      this.EDITBOX.disableSelection = true;
    }
    this.buildPool();
  }

  /** Buttons the pages are laid out with, cloned from the dialog's OK button. */
  buildPool(){
    const template = this.BTN_OK?.control;
    const panel = this.tGuiPanel;
    if(!template || !panel) return;
    for(let i = 0; i < POOL_SIZE; i++){
      const struct = cloneGffStruct(template);
      struct.getFieldByLabel('TAG')?.setValue('VK_KEY' + i);
      struct.getFieldByLabel('ID')?.setValue(1000 + i);
      const text = struct.getFieldByLabel('TEXT')?.getChildStructs()?.[0];
      text?.getFieldByLabel('STRREF')?.setValue(0xffffffff);
      if(text && !text.hasField('TEXT')) text.addField(new GFFField(GFFDataType.CEXOSTRING, 'TEXT', ''));
      text?.getFieldByLabel('TEXT')?.setValue('');
      struct.removeFieldByLabel('MOVETO');

      const control = new GUIButton(this, struct, panel, panel.scale);
      control.zIndex = panel.zIndex + 1;
      panel.children.push(control);
      const widget = control.createControl();
      widget.position.z = control.zIndex;
      commitGuiTransform(widget);
      panel.widget.add(widget);
      control.hide();
      const index = i;
      control.addEventListener('click', (e) => {
        e.stopPropagation();
        this.pressPooled(index);
      });
      this.pool.push(control);
    }
  }

  /** Open over the current screen for `request.target`. */
  openFor(request: VirtualKeyboardRequest){
    this.request = request;
    this.supported = fontGlyphCoverage(request.target.guiFont);
    this.page = 'letters';
    this.replaceNext = false;
    this.shift = this.text().length === 0;
    this.layoutPage(true);
    this.open();
    this.coverTarget();
    this.manager.activeGUIElement = request.target;
  }

  /** The box's screen panel, while hidden behind the keyboard. */
  private covered: GUIControl | undefined;

  /**
   * Hide the box's screen while the keyboard overlaps it (TSL's save name
   * box sits low on the save screen). The keyboard's preview line shows
   * the text instead.
   */
  private coverTarget(){
    const panel = this.request?.target?.menu?.tGuiPanel;
    const own = this.tGuiPanel;
    if(!panel || !own || panel === own) return;
    panel.updateBounds?.();
    own.updateBounds?.();
    const a = panel.box, b = own.box;
    const overlaps = a.min.x < b.max.x && a.max.x > b.min.x && a.min.y < b.max.y && a.max.y > b.min.y;
    if(overlaps && panel.widget.visible){
      panel.hide();
      this.covered = panel;
    }
  }

  private uncoverTarget(){
    this.covered?.show();
    this.covered = undefined;
  }

  isOpenFor(target: GUIEditBox): boolean {
    return this.bVisible && this.request?.target === target;
  }

  text(): string {
    return String(this.request?.target?.getValue?.() ?? '');
  }

  maxLength(): number {
    return this.request?.target?.maxLength ?? 16;
  }

  setText(text: string){
    this.request?.target?.setText(text);
    this.updatePreview();
  }

  supports = (code: number) => this.supported.has(code);

  /** Lay out the current page; `resetFocus` puts focus on its first letter. */
  layoutPage(resetFocus: boolean){
    this.rows = vkRows(this.page, this.supports);
    this.placed = [];
    const rowCount = this.rows.length;
    const width = VK_ROW_UNITS * KEY_PITCH - KEY_GAP + MARGIN * 2;
    const height = MARGIN + PREVIEW_HEIGHT + PREVIEW_GAP + rowCount * ROW_PITCH + MARGIN - (ROW_PITCH - KEY_HEIGHT);

    const panel = this.tGuiPanel;
    if(panel){
      panel.extent.width = width;
      panel.extent.height = height;
      // Children are placed against the menu's size.
      this.width = width;
      this.height = height;
      panel.resizeControl();
      this.placePanel();
    }

    if(this.EDITBOX){
      const e = this.EDITBOX.extent;
      e.left = MARGIN;
      e.top = MARGIN - 6;
      e.width = width - MARGIN * 2;
      e.height = PREVIEW_HEIGHT;
      this.EDITBOX.resizeControl();
      this.EDITBOX.recalculate();
    }

    let next = 0;
    const top0 = MARGIN - 6 + PREVIEW_HEIGHT + PREVIEW_GAP;
    for(let r = 0; r < rowCount; r++){
      const row = this.rows[r];
      const placedRow: PlacedKey[] = [];
      let x = MARGIN + ((VK_ROW_UNITS - vkRowWidth(row)) / 2) * KEY_PITCH;
      for(const key of row){
        const control = this.pool[next++];
        if(!control) break;
        const e = control.extent;
        const w = Math.round(key.width * KEY_PITCH - KEY_GAP);
        const resized = e.width !== w || e.height !== KEY_HEIGHT;
        e.left = Math.round(x);
        e.top = top0 + r * ROW_PITCH;
        e.width = w;
        e.height = KEY_HEIGHT;
        if(resized) control.resizeControl();
        control.recalculate();
        control.show();
        placedRow.push({ key, control });
        x += key.width * KEY_PITCH;
      }
      this.placed.push(placedRow);
    }
    for(; next < this.pool.length; next++) this.pool[next].hide();

    if(resetFocus){
      this.focus = vkInitialFocus(this.rows);
    }else{
      const row = Math.min(this.focus.row, this.rows.length - 1);
      this.focus = { row, col: Math.min(this.focus.col, this.rows[row].length - 1) };
    }
    this.relabel();
    this.updatePreview();
    this.applyFocus();
  }

  /**
   * Centre the panel across the screen and sit it at the bottom. The root
   * panel is placed from the screen centre, in GUI units.
   */
  placePanel(){
    const panel = this.tGuiPanel;
    if(!panel) return;
    const screenHeight = ResolutionManager.getViewportHeight() / (this.scale || 1);
    panel.extent.left = 0;
    panel.extent.top = Math.max(0, Math.trunc(screenHeight / 2 - this.height / 2 - BOTTOM_GAP));
    panel.recalculate();
  }

  recalculatePosition(){
    if(this.request) this.placePanel();
    else super.recalculatePosition();
  }

  /** Key labels for the current shift state. */
  relabel(){
    for(const row of this.placed){
      for(const { key, control } of row){
        const label = key.action === 'char' ? vkKeyChar(key, this.shift) : key.label ?? '';
        control.setText(label);
        // Shift shows it is on in the highlight colour.
        const color = key.action === 'shift' && this.shift ? control.defaultHighlightColor : control.defaultColor;
        if(color) control.setTextColor(color.r, color.g, color.b);
      }
    }
  }

  updatePreview(){
    this.EDITBOX?.setText(this.text() + '_');
  }

  focusedKey(): PlacedKey | undefined {
    return this.placed[this.focus.row]?.[this.focus.col];
  }

  applyFocus(){
    const focused = this.focusedKey()?.control;
    for(const row of this.placed){
      for(const { control } of row){
        this.setWidgetHoverActive(control, control === focused);
      }
    }
    this.selectedControl = focused;
  }

  pressPooled(index: number){
    for(let r = 0; r < this.placed.length; r++){
      const c = this.placed[r].findIndex((p) => this.pool.indexOf(p.control) === index);
      if(c >= 0){
        this.focus = { row: r, col: c };
        this.applyFocus();
        this.press(this.placed[r][c].key);
        break;
      }
    }
    // A click makes the key the active element; typing belongs to the box.
    if(this.request) this.manager.activeGUIElement = this.request.target;
  }

  press(key: VkKey){
    switch(key.action){
      case 'char': this.typeChar(vkKeyChar(key, this.shift)); break;
      case 'space': this.typeChar(' '); break;
      case 'backspace': this.backspace(); break;
      case 'shift': this.toggleShift(); break;
      case 'page': if(key.page) this.setPage(key.page); break;
      case 'done': this.done(); break;
    }
  }

  typeChar(ch: string){
    const result = vkType({ text: this.text(), maxLength: this.maxLength(), replaceNext: this.replaceNext }, ch);
    this.replaceNext = false;
    if(result.full) return;
    this.setText(result.text);
    // Shift holds for one letter.
    if(this.shift && ch !== ' '){
      this.shift = false;
      this.relabel();
    }
  }

  backspace(){
    this.replaceNext = false;
    this.setText(vkBackspace({ text: this.text(), maxLength: this.maxLength() }));
    // Shift is on only at the start of the text.
    const shift = this.text().length === 0;
    if(shift !== this.shift){
      this.shift = shift;
      this.relabel();
    }
  }

  toggleShift(){
    this.shift = !this.shift;
    this.relabel();
  }

  setPage(page: VkPage){
    if(page === this.page) return;
    this.page = page;
    this.layoutPage(true);
  }

  nextPage(){
    const start = PAGE_ORDER.indexOf(this.page);
    for(let i = 1; i <= PAGE_ORDER.length; i++){
      const page = PAGE_ORDER[(start + i) % PAGE_ORDER.length];
      if(vkPageAvailable(page, this.supports)){
        this.setPage(page);
        return;
      }
    }
  }

  random(){
    const onRandom = this.request?.onRandom;
    if(!onRandom){
      this.typeChar(' ');
      return;
    }
    this.setText(onRandom());
    // The next letter starts a new name, so it is a capital.
    this.replaceNext = true;
    this.shift = true;
    this.relabel();
  }

  done(){
    const target = this.request?.target;
    const onDone = this.request?.onDone;
    this.closeKeyboard();
    onDone?.();
    // Done usually closes the screen; its box keeps no focus after that.
    if(target && !target.menu?.isVisible?.() && this.manager.activeGUIElement === target){
      this.manager.activeGUIElement = undefined;
    }
  }

  closeKeyboard(){
    const target = this.request?.target;
    this.uncoverTarget();
    this.close();
    this.request = undefined;
    // Typing goes back to the box while its screen is still up.
    if(target && target.menu?.isVisible?.()) this.manager.activeGUIElement = target;
    else if(this.manager.activeGUIElement === target) this.manager.activeGUIElement = undefined;
  }

  update(delta: number = 0){
    super.update(delta);
    if(!this.bVisible || !this.request) return;
    // Keep typing going to the box after a tap anywhere else.
    const active = this.manager.activeGUIElement as GUIControl | undefined;
    if(!active || active.menu === this) this.manager.activeGUIElement = this.request.target;
    // A physical keyboard can still type into the box.
    const shown = this.text() + '_';
    if(this.EDITBOX && this.EDITBOX.getValue() !== shown) this.updatePreview();
  }

  // Pad -----------------------------------------------------------------

  padTarget(): GameMenu {
    return this;
  }

  private move(dir: 'up' | 'down' | 'left' | 'right'){
    this.focus = vkNavigate(this.rows, this.focus, dir);
    this.applyFocus();
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
  }

  triggerControllerDUpPress(){ this.move('up'); }
  triggerControllerDDownPress(){ this.move('down'); }
  triggerControllerDLeftPress(){ this.move('left'); }
  triggerControllerDRightPress(){ this.move('right'); }

  triggerControllerAPress(){
    const key = this.focusedKey();
    if(key){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
      this.press(key.key);
    }
  }
  triggerControllerBPress(){ this.closeKeyboard(); }
  triggerControllerBackPress(){ this.closeKeyboard(); }
  triggerControllerXPress(){ this.backspace(); }
  triggerControllerYPress(){ this.random(); }
  triggerControllerStartPress(){ this.done(); }
  triggerControllerBumperLPress(){ this.toggleShift(); }
  triggerControllerBumperRPress(){ this.nextPage(); }

  triggerEscapePress(){
    this.closeKeyboard();
  }

  private findKey(action: VkKey['action']): GUIControl | undefined {
    for(const row of this.placed){
      for(const p of row) if(p.key.action === action) return p.control;
    }
    return undefined;
  }

  getPadButtonGlyphs(): PadControlGlyph[] {
    const glyphs: PadControlGlyph[] = [];
    this.addPadGlyph(glyphs, 'x', this.findKey('backspace'));
    if(!this.request?.onRandom) this.addPadGlyph(glyphs, 'y', this.findKey('space'));
    this.addPadGlyph(glyphs, 'lb', this.findKey('shift'));
    this.addPadGlyph(glyphs, 'rb', this.findKey('page'));
    this.addPadGlyph(glyphs, 'start', this.findKey('done'));
    // Keys sit edge to edge; a symbol above one would cover the row above.
    for(const g of glyphs) g.inside = true;
    return glyphs;
  }

}
