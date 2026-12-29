import { GameMenu, GUIButton, GUICheckBox, GUIControl, GUILabel, GUIProtoItem } from "@engine/gui";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import { GUIListSlider } from "@engine/gui/GUIListSlider";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { cloneGuiControl, getGuiControlExtent, setGuiControlText } from "@engine/gui/guiLayoutEdit";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import type { GFFStruct } from "@core/resource/GFFStruct";

/** What a row shows and changes. */
export interface EnhancedGraphicsRowNode {
  label: string;
  /** Value names: Off / On for a checkbox row, more for a selector row. */
  values: readonly string[];
  /** A selector (arrows either side of the value) rather than a checkbox. */
  selector: boolean;
  /** A slider with the values as its stops, and the chosen one's name beside it. */
  slider?: boolean;
  /** The value shown. */
  value: number;
  /** Greyed out: the row cannot be changed. */
  disabled?: boolean;
  /** The row's text colour, when not selected. */
  color?: { r: number; g: number; b: number };
  /** Asks for a new value; the menu applies it and calls refresh. */
  onSet(value: number): void;
  /** Called when the row or one of its controls is pointed at. */
  onHover?(): void;
}

/** Space either side of the widest value name between the arrows. */
const VALUE_PADDING = 4;
/** Gap from the controls to the row's right edge. */
const ROW_MARGIN = 2;
/** The options checkbox glyph (25px), in a box a little wider so it is not clipped. */
const CHECKBOX_WIDTH = 25;
/** Length of a slider, as a share of the row, and the gap between it and the value. */
const SLIDER_SHARE = 0.3;
const SLIDER_GAP = 6;
/** Opacity of a greyed-out row's controls. */
const DISABLED_ALPHA = 0.4;

/** The value name between the arrows: text only, no chrome; the row takes the pointer. */
class RowValueLabel extends GUILabel {
  buildChrome(){}
  hitCheckMouse(): boolean { return false; }
}

/** The row's checkbox: drawn only, the row takes the pointer (so the label toggles it too). */
class RowCheckBox extends GUICheckBox {
  hitCheckMouse(): boolean { return false; }
}

/**
 * GUIEnhancedGraphicsRow class.
 *
 * A row of the Enhanced Graphics menu: the option's name on the left, and
 * its control on the right, so every row's control lines up. An On/Off
 * option gets the options checkbox; one with more values gets the advanced
 * graphics options' arrows either side of the value, hidden at the first and
 * last value as theirs are; a strength gets the graphics options' slider.
 *
 * @file GUIEnhancedGraphicsRow.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIEnhancedGraphicsRow extends GUIProtoItem {

  /** The arrow buttons selector rows are made from, set by the menu. */
  static arrowProtos: { left: GFFStruct | null; right: GFFStruct | null } = { left: null, right: null };
  /** The options checkbox checkbox rows are made from, set by the menu. */
  static checkboxProto: GFFStruct | null = null;
  /** The slider slider rows are made from, set by the menu. */
  static sliderProto: GFFStruct | null = null;
  /** Row height. */
  static rowHeight = 0;

  declare node: EnhancedGraphicsRowNode;
  leftArrow: GUIButton | null = null;
  rightArrow: GUIButton | null = null;
  valueLabel: GUILabel | null = null;
  checkbox: GUICheckBox | null = null;
  slider: GUIListSlider | null = null;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.listRowAlignExtentToWrappedText = false;
    // Lists keep hover from custom rows made from a checkbox; this one describes itself on it.
    this.listRowSuppressGameMenuHover = false;
  }

  /** No row art: the checkbox or arrows are the control. */
  buildChrome(){}

  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    const base = super.getProtoBaseExtent(list);
    return { ...base, height: GUIEnhancedGraphicsRow.rowHeight || asExtentInt(base.height) };
  }

  alignText(){
    this.setTextAlignment(GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter);
    super.alignText();
  }

  createControl(){
    const widget = super.createControl();
    try{
      this.addEventListener('hover', () => this.node.onHover?.());
      const rowWidth = asExtentInt(this.extent.width);
      const right = rowWidth - ROW_MARGIN;
      if(this.node.slider){
        const valueWidth = this.widestValue() + 2 * VALUE_PADDING;
        const sliderWidth = Math.round(rowWidth * SLIDER_SHARE);
        this.valueLabel = this.addValueLabel(right - valueWidth, valueWidth);
        this.slider = this.addSlider(right - valueWidth - SLIDER_GAP - sliderWidth, sliderWidth);
      }else if(this.node.selector){
        const { left: leftProto, right: rightProto } = GUIEnhancedGraphicsRow.arrowProtos;
        if(leftProto && rightProto){
          const arrowWidth = getGuiControlExtent(rightProto).width;
          const valueWidth = this.widestValue() + 2 * VALUE_PADDING;
          this.leftArrow = this.addArrow(leftProto, right - 2 * arrowWidth - valueWidth, -1);
          this.valueLabel = this.addValueLabel(right - arrowWidth - valueWidth, valueWidth);
          this.rightArrow = this.addArrow(rightProto, right - arrowWidth, 1);
        }
      }else{
        this.checkbox = this.addCheckbox(right - CHECKBOX_WIDTH);
        // The whole row toggles, label included, as the options checkboxes do.
        this.addEventListener('click', () => this.toggle());
      }
      this.refresh();
    }catch(e){
      console.error(e);
    }
    return widget;
  }

  /** Place a child control `left` pixels into the row, vertically centred (row widgets are centred, y up). */
  private attach(child: GUIControl, left: number, width: number){
    this.children.push(child);
    const w = child.createControl();
    w.position.x = left + truncDiv(width, 2) - truncDiv(asExtentInt(this.extent.width), 2);
    w.position.y = 0;
    w.position.z = this.zIndex + 1;
    commitGuiTransform(w);
    this.widget.add(w);
  }

  private addArrow(proto: GFFStruct, left: number, by: number): GUIButton {
    const struct = cloneGuiControl(proto);
    // The advanced options' left arrow carries a 32px border that would inset its art to nothing.
    for(const label of ['BORDER', 'HILIGHT']){
      struct.getFieldByLabel(label)?.getChildStructs()[0]?.getFieldByLabel('DIMENSION')?.setValue(0);
    }
    const arrow = new GUIButton(this.menu, struct, this, this.scale);
    const { width, height } = getGuiControlExtent(proto);
    arrow.setExtentLeft(left);
    arrow.setExtentTop(truncDiv(asExtentInt(this.extent.height) - height, 2));
    arrow.setExtentWidth(width);
    arrow.setExtentHeight(height);
    arrow.autoCalculatePosition = false;
    arrow.addEventListener('hover', () => this.node.onHover?.());
    arrow.addEventListener('click', (e: any) => {
      e?.stopPropagation?.();
      this.step(by);
    });
    this.attach(arrow, left, width);
    return arrow;
  }

  /** Width of the row's longest value name in its font, so the arrows hug the values and leave the label room. */
  private widestValue(): number {
    let widest = 0;
    for(const value of this.node.values){
      this.setText(value);
      const geometry = this.text?.geometry;
      geometry?.computeBoundingBox?.();
      const box = geometry?.boundingBox;
      if(box) widest = Math.max(widest, Math.ceil(box.max.x - box.min.x));
    }
    this.setText(this.node.label);
    return widest;
  }

  private addValueLabel(left: number, width: number): GUILabel {
    const label = new RowValueLabel(this.menu, cloneGuiControl(this.control), this, this.scale);
    label.setExtentWidth(width);
    label.setExtentHeight(asExtentInt(this.extent.height));
    label.setExtentLeft(left);
    label.setExtentTop(0);
    label.autoCalculatePosition = false;
    label.setTextAlignment(GUIControlAlignment.HorizontalCenter | GUIControlAlignment.VerticalCenter);
    this.attach(label, left, width);
    return label;
  }

  private addCheckbox(left: number): GUICheckBox | null {
    const proto = GUIEnhancedGraphicsRow.checkboxProto;
    if(!proto) return null;
    const struct = cloneGuiControl(proto);
    setGuiControlText(struct, '');
    const box = new RowCheckBox(this.menu, struct, this, this.scale);
    box.setExtentLeft(left);
    box.setExtentTop(0);
    box.setExtentWidth(CHECKBOX_WIDTH);
    box.setExtentHeight(asExtentInt(this.extent.height));
    box.autoCalculatePosition = false;
    this.attach(box, left, CHECKBOX_WIDTH);
    return box;
  }

  private addSlider(left: number, width: number): GUIListSlider | null {
    const proto = GUIEnhancedGraphicsRow.sliderProto;
    if(!proto) return null;
    const { height } = getGuiControlExtent(proto);
    const slider = new GUIListSlider(this.menu, cloneGuiControl(proto), this, this.scale);
    slider.setExtentLeft(left);
    slider.setExtentTop(truncDiv(asExtentInt(this.extent.height) - height, 2));
    slider.setExtentWidth(width);
    slider.setExtentHeight(height);
    slider.autoCalculatePosition = false;
    slider.maxValue = Math.max(1, this.node.values.length - 1);
    slider.addEventListener('hover', () => this.node.onHover?.());
    slider.onValueChanged = (value: number) => this.slide(value);
    this.attach(slider, left, width);
    return slider;
  }

  private sliding = false;

  /** The thumb was moved: take the stop nearest to it, and rest on that stop. */
  private slide(position: number){
    if(this.sliding) return;
    const last = this.node.values.length - 1;
    const next = Math.max(0, Math.min(last, Math.round(position * last)));
    if(!this.node.disabled && next !== this.node.value) this.node.onSet(next);
    this.placeThumb();
  }

  private placeThumb(){
    if(!this.slider) return;
    this.sliding = true;
    this.slider.setValue(this.node.value / Math.max(1, this.node.values.length - 1));
    this.sliding = false;
    this.slider.invalidateListRtt();
  }

  /** Step a selector or slider row by -1 or +1, stopping at the ends. */
  step(by: number){
    if(this.node.disabled || !(this.node.selector || this.node.slider)) return;
    const next = Math.max(0, Math.min(this.node.values.length - 1, this.node.value + by));
    if(next !== this.node.value) this.node.onSet(next);
  }

  /** Flip a checkbox row. */
  toggle(){
    if(this.node.disabled || this.node.selector || this.node.slider) return;
    this.node.onSet(this.node.value ? 0 : 1);
  }

  /** Label, value, colours and controls for the node's current state. */
  refresh(){
    const node = this.node;
    this.setText(node.label);
    if(node.color){
      this.defaultColor.setRGB(node.color.r, node.color.g, node.color.b);
      if(!this.selected) this.setTextColor(node.color.r, node.color.g, node.color.b);
    }
    if(this.valueLabel) this.valueLabel.setText(node.values[node.value] ?? '');
    this.applyValueColor();
    const alpha = node.disabled ? DISABLED_ALPHA : 1;
    if(this.checkbox){
      if(!!this.checkbox.value !== !!node.value) this.checkbox.setValue(node.value);
      this.checkbox.setChromeOpacity(alpha);
    }
    if(this.slider){
      this.placeThumb();
      this.slider.disableSelection = !!node.disabled;
      this.slider.borderAlpha = alpha;
      this.slider.thumb.sprite.sprite.opacity = alpha;
    }
    const last = node.values.length - 1;
    const arrows: [GUIButton | null, boolean][] = [
      [this.leftArrow, node.value > 0],
      [this.rightArrow, node.value < last],
    ];
    for(const [arrow, usable] of arrows){
      if(!arrow) continue;
      const shown = usable && !node.disabled;
      arrow.disableSelection = !shown;
      if(shown) arrow.show();
      else arrow.hide();
    }
  }

  /** The value name takes the row's text colour. */
  private applyValueColor(){
    const label = this.valueLabel;
    if(!label?.text?.material) return;
    const c = this.selected ? this.defaultHighlightColor : this.defaultColor;
    label.defaultColor.copy(c);
    label.setTextColor(c.r, c.g, c.b);
  }

  onSelectStateChanged(){
    super.onSelectStateChanged();
    this.applyValueColor();
  }

}
