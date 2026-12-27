import type { GameMenu, MenuOverlayOwner } from "@engine/gui/GameMenu";
import type { GUIControl } from "@engine/gui/GUIControl";
import { GUIButton } from "@engine/gui/GUIButton";
import { GUIListBox } from "@engine/gui/GUIListBox";
import { GUIProtoItem } from "@engine/gui/GUIProtoItem";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import type { GUISolidQuad, GUISprite } from "@engine/gui/GUIDrawState";
import { GUIGroup, GUINode } from "@engine/gui/GUINode";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { asExtentInt } from "@engine/gui/GUICoord";
import { GameState } from "@engine/runtime/GameState";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { TextureLoader } from "@engine/loaders";
import { createGuiBorderStruct, createGuiControlStruct, createGuiTextStruct, isTslGuiGame } from "@engine/gui/guiControlSchema";
import { cloneGuiControl } from "@engine/gui/guiLayoutEdit";
import { trapPadDirection, type PadDirection } from "@engine/gui/padNavigation";
import {
  resolveDropDownChrome,
  type DropDownBorderSpec,
  type DropDownChrome,
  type DropDownRgb,
} from "@engine/gui/dropdown/dropDownDefaults";
import { CARET_GAP, caretSize, chevronBars } from "@engine/gui/dropdown/dropDownCaret";
import { jumpIndex, placePopup, typeAheadIndex } from "@engine/gui/dropdown/dropDownPopup";
import { fontForSize } from "@engine/gui/interfaceOptions";

/** One choice in a drop-down. */
export interface GUIDropDownItem<T = unknown> {
  label: string;
  value?: T;
  /** Lines a menu can show while the item is lit (its description list). */
  description?: string[];
}

/** Keeps the popup clear of the screen's edges, in panel pixels. */
const VIEW_MARGIN = 4;
/** Space between a popup row's edge and its text. */
const ROW_TEXT_INSET = 8;

/** A row of the open list: fixed height, its text from the item's label. */
export class GUIDropDownRow extends GUIProtoItem {
  declare node: { label: string; index: number };

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.listRowAlignExtentToWrappedText = false;
  }

  createControl(){
    const widget = super.createControl();
    this.setText(this.node?.label ?? '');
    return widget;
  }

  /** Row text lines up with the closed control's value, not the row's edge. */
  placeText(){
    super.placeText();
    const inset = (this.list as GUIDropDownList | undefined)?.rowTextInset;
    if(inset === undefined) return;
    this.text.mesh.position.x = -Math.trunc(asExtentInt(this.extent.width) / 2) + inset;
    commitGuiTransform(this.text.mesh);
  }
}

/** The open list: a list box with a solid backing so the menu does not show through. */
export class GUIDropDownList extends GUIListBox {
  backing: GUINode | undefined;
  /** Distance from a row's left edge to its text. */
  rowTextInset: number | undefined;

  /** Put a solid colour under the list's frame and rows. */
  setBacking(color: DropDownRgb, opacity: number){
    if(!this.backing){
      this.backing = new GUINode();
      this.backing.name = 'DropDownBacking';
      this.widget.add(this.backing);
    }
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    this.backing.userData.guiSolid = {
      color: { ...color }, opacity,
      minX: -w / 2, maxX: w / 2, minY: -h / 2, maxY: h / 2,
    } satisfies GUISolidQuad;
    this.backing.position.z = this.zOffset - 0.5;
    commitGuiTransform(this.backing);
    this.refreshBackingOrder();
  }

  private refreshBackingOrder(){
    if(this.backing) this.backing.renderOrder = this.getRenderOrder(4);
  }

  refreshRenderOrder(){
    super.refreshRenderOrder();
    this.refreshBackingOrder();
  }
}

/**
 * GUIDropDown class.
 *
 * A button showing the chosen item and a caret; clicking it (or A, Enter,
 * Space) opens a list of the items over the menu. The list is the GUI's own
 * list box, framed and lit like each game's option lists, about eight rows
 * tall before it scrolls, and it opens upward when there is no room below.
 * A click outside, B or Escape closes it unchanged; a row click, A or Enter
 * picks. While open, the pad and arrow keys stay inside the list, letters
 * jump to the next item starting with them and the wheel scrolls it.
 *
 * Only KotOR.js's own menus use it (CONTROLTYPE 13, which no original .gui
 * has). The BORDER, HILIGHT, SELECTED, TEXT, CARET, LISTBORDER, PROTOITEM,
 * SCROLLBAR and MAXROWS fields it reads all fall back to the game's option
 * menu parts when left out (see dropDownDefaults).
 *
 * @file GUIDropDown.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIDropDown extends GUIButton implements MenuOverlayOwner {

  /** What the struct and the game supply, defaults filled in (set while the base class reads the struct). */
  declare dropDownChrome: DropDownChrome;
  items: GUIDropDownItem[] = [];
  /** The chosen item, or -1 for none (the placeholder shows). */
  selectedIndex: number = -1;
  /** Shown while nothing is chosen. */
  placeholder: string = '';
  /** Text before the chosen item's label ("Preset: "). */
  prefix: string = '';
  /** A new item was chosen by the player (not by setSelectedIndex without `fire`). */
  onChange?: (index: number, item: GUIDropDownItem) => void;
  /** The lit item in the open list changed, or the list closed back on the chosen one. */
  onItemHover?: (index: number, item: GUIDropDownItem | undefined) => void;

  isOpen: boolean = false;
  /** The lit row while open. */
  highlightIndex: number = -1;
  popup: GUIDropDownList | undefined;
  caretNode: GUIGroup | undefined;
  private caretParts: GUINode[] = [];
  private pressed: boolean = false;
  private caretImageFailed: boolean = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.objectType |= GUIControlTypeMask.GUIDropDown;
    this.setControlType(GUIControlType.DropDown);
    this.eventListeners.change = this.eventListeners.change ?? [];
    this.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      if(this.isOpen) this.close(false);
      else this.open();
    });
    this.addEventListener('mouseDown', () => this.setPressed(true));
    this.addEventListener('mouseUp', () => this.setPressed(false));
    this.onKeyDown = (e: KeyboardEvent) => this.handleKey(e);
    this.loadCaretImage();
  }

  /** The struct's fields, then the game's option menu parts for whatever it leaves out. */
  initProperties(){
    super.initProperties();
    const chrome = resolveDropDownChrome(this.control, GameState.GameKey);
    this.dropDownChrome = chrome;
    this.applyBorder(this.border, chrome.border);
    this.applyBorder(this.highlight, chrome.highlight);
    this.hasBorder = true;
    this.hasHighlight = true;
    const uniforms = this.chrome.material.uniforms;
    uniforms.diffuse.value.copy(this.border.color);
    uniforms.fillDiffuse.value.copy(this.border.color);
    uniforms.highlightDiffuse.value.copy(this.highlight.color);

    this.hasText = true;
    this.text.font = fontForSize(chrome.text.font);
    this.text.alignment = chrome.text.alignment;
    this.text.color.setRGB(chrome.text.color.r, chrome.text.color.g, chrome.text.color.b);
    this.defaultColor.setRGB(chrome.text.color.r, chrome.text.color.g, chrome.text.color.b);
  }

  private applyBorder(target: GUIControl['border'], spec: DropDownBorderSpec){
    target.corner = spec.corner;
    target.edge = spec.edge;
    target.fill.texture = spec.fill;
    target.fillstyle = spec.fillStyle;
    target.dimension = spec.dimension;
    target.inneroffset = spec.innerOffset;
    target.inneroffsety = spec.innerOffsetY;
    target.pulsing = spec.pulsing;
    target.color.setRGB(spec.color.r, spec.color.g, spec.color.b);
  }

  // ---------------------------------------------------------------------------
  // Items
  // ---------------------------------------------------------------------------

  setItems(items: readonly GUIDropDownItem[], selectedIndex: number = this.selectedIndex){
    if(this.isOpen) this.close(false);
    this.items = items.map((item) => ({ ...item }));
    this.selectedIndex = selectedIndex >= 0 && selectedIndex < this.items.length ? selectedIndex : -1;
    this.refreshText();
  }

  /** Choose an item; `fire` runs onChange and the change listeners as a player's choice would. */
  setSelectedIndex(index: number, fire: boolean = false){
    const next = index >= 0 && index < this.items.length ? index : -1;
    const changed = next !== this.selectedIndex;
    this.selectedIndex = next;
    this.refreshText();
    if(fire && changed && next >= 0){
      const item = this.items[next];
      this.onChange?.(next, item);
      this.processEventListener('change', [next, item]);
    }
  }

  get selectedItem(): GUIDropDownItem | undefined {
    return this.items[this.selectedIndex];
  }

  /** The closed control's text: the prefix and the chosen label, or the placeholder. */
  displayText(): string {
    const item = this.items[this.selectedIndex];
    return item ? `${this.prefix}${item.label}` : `${this.prefix}${this.placeholder}`;
  }

  refreshText(){
    this.setText(this.displayText());
  }

  // ---------------------------------------------------------------------------
  // Drawing
  // ---------------------------------------------------------------------------

  /**
   * Space between the control's edge and the value text, and between the
   * caret and the right edge. INNEROFFSET widens a button's text box past
   * its frame, which centred text hides; left-aligned text would sit on the
   * frame, so here it pads inward instead.
   */
  private framePadding(): number {
    return this.getBorderSize() + asExtentInt(this.border.inneroffset || 0);
  }

  /** The value text sits inside the frame and stops short of the caret. */
  getInnerSize(){
    const inner = super.getInnerSize();
    const caret = this.getCaretSize();
    const width = asExtentInt(this.extent.width) - 2 * this.framePadding() - caret.width - CARET_GAP;
    return { width: Math.max(1, width), height: inner.height };
  }

  /** The value starts one frame padding in from the left edge. */
  placeText(){
    super.placeText();
    this.text.mesh.position.x = -Math.trunc(asExtentInt(this.extent.width) / 2) + this.framePadding();
    commitGuiTransform(this.text.mesh);
  }

  /** Sized from the control's height, so both games' frames get the same caret. */
  getCaretSize(){
    return caretSize(asExtentInt(this.extent.height), this.dropDownChrome?.caret ?? { width: 0, height: 0, image: '' });
  }

  createControl(){
    const widget = super.createControl();
    this.buildCaret();
    this.refreshText();
    return widget;
  }

  resizeControl(){
    super.resizeControl();
    this.buildCaret();
  }

  /** The caret's art: an image when CARET names one that loads, else the generated chevron. */
  private caretImage(): string {
    const image = this.dropDownChrome?.caret.image || '';
    return image && !this.caretImageFailed ? image : '';
  }

  private loadCaretImage(){
    const image = this.dropDownChrome?.caret.image;
    if(!image) return;
    Promise.resolve(TextureLoader.Load?.(image)).then((texture) => {
      if(texture) return;
      console.warn(`GUIDropDown ${this.name}: caret image "${image}" did not load; using the generated caret.`);
      this.caretImageFailed = true;
      this.buildCaret();
    }).catch(() => {
      this.caretImageFailed = true;
      this.buildCaret();
    });
  }

  buildCaret(){
    if(!this.widget) return;
    if(!this.caretNode){
      this.caretNode = new GUIGroup();
      this.caretNode.name = 'DropDownCaret';
      this.widget.add(this.caretNode);
    }
    for(const part of this.caretParts) this.caretNode.remove(part);
    this.caretParts = [];

    const { width, height } = this.getCaretSize();
    const image = this.caretImage();
    if(image){
      const sprite = new GUINode();
      sprite.userData.guiSprite = {
        texture: image, color: { r: 1, g: 1, b: 1 }, opacity: 1,
        minX: -width / 2, maxX: width / 2, minY: -height / 2, maxY: height / 2,
      } satisfies GUISprite;
      const flip = this.dropDownChrome.caret.flipStyle | 0;
      sprite.scale.set(flip & 1 ? -1 : 1, flip & 2 ? -1 : 1, 1);
      commitGuiTransform(sprite);
      this.caretParts.push(sprite);
    }else{
      for(const bar of chevronBars(width, height)){
        const node = new GUINode();
        node.userData.guiSolid = {
          color: { r: 1, g: 1, b: 1 }, opacity: 1,
          minX: -bar.length / 2, maxX: bar.length / 2, minY: -bar.thickness / 2, maxY: bar.thickness / 2,
        } satisfies GUISolidQuad;
        node.position.set(bar.x, bar.y, 0);
        node.rotation.z = bar.angle;
        commitGuiTransform(node);
        this.caretParts.push(node);
      }
    }
    for(const part of this.caretParts) this.caretNode.add(part);
    this.placeCaret();
    this.refreshCaretLook();
  }

  /** Against the inner right edge, vertically centred; turned over while open. */
  private placeCaret(){
    if(!this.caretNode) return;
    const { width } = this.getCaretSize();
    const ew = asExtentInt(this.extent.width);
    const right = ew / 2 - this.framePadding();
    this.caretNode.position.set(Math.round(right - width / 2), 0, this.zOffset + 0.5);
    const rotate = (this.dropDownChrome?.caret.rotate || 0) * Math.PI / 180;
    this.caretNode.rotation.z = rotate + (this.isOpen ? Math.PI : 0);
    commitGuiTransform(this.caretNode);
    this.refreshCaretOrder();
  }

  private refreshCaretOrder(){
    for(const part of this.caretParts) part.renderOrder = this.getRenderOrder(6);
  }

  refreshRenderOrder(){
    super.refreshRenderOrder();
    this.refreshCaretOrder();
  }

  /** The caret follows the text: its colour at rest, the highlight's when lit or open. */
  private refreshCaretLook(){
    const lit = this.isOpen || this.pressed || this.hover;
    const fixed = this.dropDownChrome?.caret.color;
    const c = fixed ?? (lit ? this.defaultHighlightColor : this.defaultColor);
    const opacity = this.disableSelection ? 0.5 : 1;
    for(const part of this.caretParts){
      const look = (part.userData.guiSolid ?? part.userData.guiSprite) as { color: DropDownRgb; opacity: number } | undefined;
      if(!look) continue;
      look.color = { r: c.r, g: c.g, b: c.b };
      look.opacity = opacity;
    }
  }

  /** Lit chrome: SELECTED while open or held, HILIGHT on hover. */
  private applyLitLook(){
    const chrome = this.dropDownChrome;
    if(!chrome) return;
    const spec = this.isOpen || this.pressed ? chrome.selected : chrome.highlight;
    const art = (b: { corner: string; edge: string; fill: { texture: string } }) => `${b.corner}|${b.edge}|${b.fill.texture}`;
    const before = art(this.highlight);
    this.applyBorder(this.highlight, spec);
    if(art(this.highlight) !== before){
      // SELECTED names its own art: bind it in the highlight slots.
      this.highlightEnabled = !!(this.highlight.edge || this.highlight.corner);
      this.highlightFillEnabled = !!this.highlight.fill.texture;
      this.initTextures();
    }
    this.chrome.material.uniforms.highlightDiffuse.value.copy(this.highlight.color);
    const lit = this.isOpen || this.pressed;
    if(lit){
      this.applyChromeHoverState(true);
      this.setTextColor(this.defaultHighlightColor.r, this.defaultHighlightColor.g, this.defaultHighlightColor.b);
    }else if(!this.hover){
      this.applyChromeHoverState(false);
      this.setTextColor(this.defaultColor.r, this.defaultColor.g, this.defaultColor.b);
    }
    this.chrome.material.uniformsNeedUpdate = true;
    this.refreshCaretLook();
  }

  private setPressed(pressed: boolean){
    if(this.pressed === pressed || this.disableSelection) return;
    this.pressed = pressed;
    this.applyLitLook();
  }

  onHoverIn(){
    super.onHoverIn();
    this.refreshCaretLook();
  }

  onHoverOut(){
    super.onHoverOut();
    this.pressed = false;
    // Open stays lit with the cursor elsewhere.
    if(this.isOpen) this.applyLitLook();
    this.refreshCaretLook();
  }

  update(delta: number){
    super.update(delta);
    // The caret dims with the rest of a disabled control.
    const dim = this.disableSelection ? 0.5 : 1;
    const part = this.caretParts[0];
    const look = (part?.userData.guiSolid ?? part?.userData.guiSprite) as { opacity: number } | undefined;
    if(look && look.opacity !== dim) this.refreshCaretLook();
  }

  // ---------------------------------------------------------------------------
  // Open list
  // ---------------------------------------------------------------------------

  /** Panel pixels on screen, top to bottom. */
  private visiblePanelRows(): { top: number; bottom: number } {
    const panel = this.menu?.tGuiPanel;
    const panelHeight = asExtentInt(panel?.extent?.height ?? this.menu?.height ?? 480);
    const scale = this.menu?.scale || 1;
    const viewHeight = ResolutionManager.getViewportHeight() / scale;
    return {
      top: (panelHeight - viewHeight) / 2 + VIEW_MARGIN,
      bottom: (panelHeight + viewHeight) / 2 - VIEW_MARGIN,
    };
  }

  open(){
    if(this.isOpen || this.disableSelection || !this.items.length || !this.menu?.tGuiPanel) return;
    let list: GUIDropDownList | undefined;
    try{
      list = this.buildPopup();
    }catch(e){
      console.error(e);
    }
    if(!list) return;
    this.popup = list;
    this.isOpen = true;
    this.highlightIndex = this.selectedIndex;
    this.menu.openOverlay(this, [list]);
    this.applyLitLook();
    this.placeCaret();
  }

  /** Close the list; `commit` takes the lit row as the new choice. */
  close(commit: boolean){
    if(!this.isOpen) return;
    const index = this.highlightIndex;
    this.isOpen = false;
    this.pressed = false;
    this.popup = undefined;
    if(this.menu?.overlay?.owner === this) this.menu.closeOverlay();
    this.applyLitLook();
    this.placeCaret();
    if(this.menu?.manager) this.menu.manager.activeGUIElement = this;
    if(commit && index >= 0 && index !== this.selectedIndex){
      this.setSelectedIndex(index, true);
    }else{
      // The description goes back to the choice that stands.
      this.onItemHover?.(this.selectedIndex, this.items[this.selectedIndex]);
    }
  }

  cancelOverlay(){
    this.close(false);
  }

  overlayAccept(){
    this.close(true);
  }

  overlayNavigate(dir: PadDirection){
    const next = trapPadDirection(true, this.highlightIndex, this.items.length, dir);
    this.highlightRow(next.index);
  }

  overlayPage(by: number){
    const next = jumpIndex(by < 0 ? 'PageUp' : 'PageDown', this.highlightIndex, this.items.length, this.popupRows());
    if(next !== undefined) this.highlightRow(next);
  }

  private popupRows(): number {
    return this.popup?.itemsPerPage || this.dropDownChrome.maxRows;
  }

  /** Light row `index` in the open list, scrolling it into view. */
  highlightRow(index: number){
    if(!this.isOpen || index < 0 || index >= this.items.length) return;
    if(index === this.highlightIndex && this.popup?.selectionIndex === index) return;
    if(this.popup) this.popup.setSelectedControl(index, true);
    else this.setHighlightIndex(index);
  }

  private setHighlightIndex(index: number){
    if(this.highlightIndex === index) return;
    this.highlightIndex = index;
    this.onItemHover?.(index, this.items[index]);
  }

  private handleKey(e: KeyboardEvent){
    if(this.disableSelection) return;
    const key = e.key;
    if(!this.isOpen){
      if(key === 'Enter' || key === ' ' || (e.altKey && key === 'ArrowDown')){
        this.open();
        e.preventDefault?.();
      }
      return;
    }
    if(key === 'Enter'){
      this.close(true);
      e.preventDefault?.();
      return;
    }
    const jump = jumpIndex(key, this.highlightIndex, this.items.length, this.popupRows());
    if(jump !== undefined){
      this.highlightRow(jump);
      e.preventDefault?.();
      return;
    }
    if(key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey){
      const index = typeAheadIndex(this.items.map((item) => item.label), this.highlightIndex, key);
      if(index >= 0) this.highlightRow(index);
      e.preventDefault?.();
    }
  }

  // ---------------------------------------------------------------------------
  // Popup struct
  // ---------------------------------------------------------------------------

  private buildPopup(): GUIDropDownList | undefined {
    const chrome = this.dropDownChrome;
    const tsl = isTslGuiGame(GameState.GameKey);
    const rowHeight = Math.max(1, asExtentInt(this.extent.height));
    const frame = chrome.listBorder;
    const inset = frame.dimension + frame.innerOffset;
    const insetY = frame.dimension + frame.innerOffsetY;
    const view = this.visiblePanelRows();
    const place = placePopup({
      anchorTop: asExtentInt(this.extent.top),
      anchorHeight: rowHeight,
      rowHeight,
      count: this.items.length,
      maxRows: chrome.maxRows,
      frame: 2 * insetY,
      viewTop: view.top,
      viewBottom: view.bottom,
    });
    const width = asExtentInt(this.extent.width);
    const scrolls = this.items.length > place.rows;

    const struct = createGuiControlStruct({
      type: GUIControlType.Listbox,
      tag: `${this.name}_LIST`,
      parentTag: this.menu.tGuiPanel.name,
      left: asExtentInt(this.extent.left),
      top: place.top,
      width,
      height: place.height,
      includeInnerOffsetY: tsl,
      includeTypeNests: false,
    });
    setBorderNest(struct, 'BORDER', frame);
    struct.addField(new GFFField(GFFDataType.BYTE, 'LEFTSCROLLBAR', 0));
    struct.addField(new GFFField(GFFDataType.BYTE, 'LOOPING', 0));

    const ownProto = this.control.getFieldByLabel('PROTOITEM')?.getChildStructs()[0];
    const scrollbarWidth = scrolls ? (this.ownScrollbarWidth() ?? chrome.scrollbar.width) : 0;
    const proto = ownProto ? cloneGuiControl(ownProto) : this.buildRowStruct(width - 2 * inset - scrollbarWidth, rowHeight, tsl);
    addStruct(struct, 'PROTOITEM', proto);
    if(scrolls) addStruct(struct, 'SCROLLBAR', this.buildScrollbarStruct(place.height, tsl));

    const list = new GUIDropDownList(this.menu, struct, this.menu.tGuiPanel, this.scale);
    list.GUIProtoItemClass = GUIDropDownRow;
    // Rows start the frame size less its inner offset in from the list's edge;
    // their text then starts where the closed value's does.
    const rowMargin = chrome.listBorder.dimension - chrome.listBorder.innerOffset;
    list.rowTextInset = Math.max(0, this.framePadding() - rowMargin);
    list.setLooping(false);
    list.createControl();
    if(chrome.listBackground) list.setBacking(chrome.listBackground.color, chrome.listBackground.opacity);
    list.onSelected = (_node, _control, index) => this.setHighlightIndex(index);
    list.onClicked = (_node, _control, index) => {
      if(index < 0) return;
      this.highlightIndex = index;
      this.close(true);
    };
    list.setItems(this.items.map((item, index) => ({ label: item.label, index })), { selectIndex: this.selectedIndex });
    return list;
  }

  private ownScrollbarWidth(): number | undefined {
    const bar = this.control.getFieldByLabel('SCROLLBAR')?.getChildStructs()[0];
    const extent = bar?.getFieldByLabel('EXTENT')?.getChildStructs()[0];
    const width = extent?.getFieldByLabel('WIDTH')?.getValue();
    return typeof width === 'number' && width > 0 ? width : undefined;
  }

  /** A row: no idle frame, the hover frame when lit, the value's font and colour. */
  private buildRowStruct(width: number, height: number, tsl: boolean): GFFStruct {
    const chrome = this.dropDownChrome;
    const row = createGuiControlStruct({
      type: GUIControlType.ProtoItem,
      tag: 'PROTOITEM',
      width: Math.max(1, width),
      height,
      includeInnerOffsetY: tsl,
      includeTypeNests: false,
    });
    setBorderNest(row, 'BORDER', {
      corner: '', edge: '', fill: '', fillStyle: 0, dimension: 0,
      innerOffset: ROW_TEXT_INSET, innerOffsetY: 0, color: { r: 1, g: 1, b: 1 }, pulsing: 0,
    });
    // TSL's 16px corners would swallow a button-height row: keep the lit frame to a third of it.
    const lit = chrome.highlight;
    setBorderNest(row, 'HILIGHT', {
      ...lit,
      dimension: Math.min(lit.dimension, Math.floor(height / 3)),
      innerOffset: ROW_TEXT_INSET,
      innerOffsetY: 0,
    });
    row.removeFieldByLabel('TEXT');
    addStruct(row, 'TEXT', createGuiTextStruct({
      font: chrome.text.font,
      color: { x: chrome.text.color.r, y: chrome.text.color.g, z: chrome.text.color.b },
      alignment: GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter,
    }));
    return row;
  }

  private buildScrollbarStruct(height: number, tsl: boolean): GFFStruct {
    const own = this.control.getFieldByLabel('SCROLLBAR')?.getChildStructs()[0];
    if(own) return cloneGuiControl(own);
    const spec = this.dropDownChrome.scrollbar;
    const bar = createGuiControlStruct({
      type: GUIControlType.ScrollBar,
      tag: 'SCROLLBAR',
      width: spec.width,
      height,
      includeInnerOffsetY: tsl,
      includeTypeNests: true,
    });
    setBorderNest(bar, 'BORDER', spec.border);
    bar.getFieldByLabel('DIR')?.getChildStructs()[0]?.getFieldByLabel('IMAGE')?.setValue(spec.arrow);
    bar.getFieldByLabel('THUMB')?.getChildStructs()[0]?.getFieldByLabel('IMAGE')?.setValue(spec.thumb);
    bar.addField(new GFFField(GFFDataType.INT, 'MAXVALUE', 99));
    bar.addField(new GFFField(GFFDataType.INT, 'VISIBLEVALUE', 1));
    bar.addField(new GFFField(GFFDataType.INT, 'CURVALUE', 0));
    bar.addField(new GFFField(GFFDataType.BYTE, 'DRAWMODE', 0));
    return bar;
  }

}

function addStruct(parent: GFFStruct, label: string, child: GFFStruct){
  const field = new GFFField(GFFDataType.STRUCT, label);
  field.addChildStruct(child);
  parent.addField(field);
}

/** Replace `label` on `parent` with a border nest holding `spec`. */
function setBorderNest(parent: GFFStruct, label: string, spec: DropDownBorderSpec){
  parent.removeFieldByLabel(label);
  const nest = createGuiBorderStruct({ color: { x: spec.color.r, y: spec.color.g, z: spec.color.b }, includeInnerOffsetY: true });
  nest.getFieldByLabel('CORNER')?.setValue(spec.corner);
  nest.getFieldByLabel('EDGE')?.setValue(spec.edge);
  nest.getFieldByLabel('FILL')?.setValue(spec.fill);
  nest.getFieldByLabel('FILLSTYLE')?.setValue(spec.fillStyle);
  nest.getFieldByLabel('DIMENSION')?.setValue(spec.dimension);
  nest.getFieldByLabel('INNEROFFSET')?.setValue(spec.innerOffset);
  nest.getFieldByLabel('INNEROFFSETY')?.setValue(spec.innerOffsetY);
  nest.getFieldByLabel('PULSING')?.setValue(spec.pulsing);
  addStruct(parent, label, nest);
}
