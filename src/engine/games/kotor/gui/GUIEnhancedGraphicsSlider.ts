import { GameMenu, GUIControl, GUILabel, GUIProtoItem } from "@engine/gui";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { cloneGuiControl, getGuiControlExtent } from "@engine/gui/guiLayoutEdit";
import { GUIListSlider } from "@engine/gui/GUIListSlider";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { sliderLevel, sliderPosition } from "@engine/render/gpu/enhancedGraphicsOptions";

/** What a slider row shows and changes. */
export interface EnhancedGraphicsSliderNode {
  label: string;
  /** Value names, one slider stop each (Low, Medium, High). */
  values: readonly string[];
  description: string;
  /** The value shown. */
  value: number;
  onChange(value: number): void;
  /** Called when the row or its slider is pointed at. */
  onHover?(): void;
}

/** Height of the label line above the slider. */
const LABEL_LINE = 24;
/** Gap below the slider. */
const SLIDER_BOTTOM_GAP = 6;
/** Room for the level name (Low, Medium, Filmic) right of the slider, centred in it. */
const VALUE_WIDTH = 64;
/** Gap between the slider and the level name. */
const VALUE_GAP = 6;
/** Gap from the level name to the row's right edge. */
const ROW_MARGIN = 4;
/** Label and slider indent, in line with the checkbox rows' boxes (the label needs the room). */
const LABEL_INDENT = 4;

/** The level name beside the slider: text only, no chrome. */
class SliderValueLabel extends GUILabel {
  buildChrome(){}
}

/**
 * GUIEnhancedGraphicsSlider class.
 *
 * A two-line row of the Enhanced Graphics menu for an option with levels:
 * its name on top, and below it the graphics options' gamma slider, which
 * stops at each level, with the level's name to its right.
 *
 * @file GUIEnhancedGraphicsSlider.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIEnhancedGraphicsSlider extends GUIProtoItem {

  /** The slider control every row is made from (optgraphics' SLI_GAMMA), set by the menu. */
  static sliderProto: GFFStruct | null = null;

  declare node: EnhancedGraphicsSliderNode;
  slider: GUIListSlider | null = null;
  valueLabel: GUILabel | null = null;
  private syncing = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    // Its height is its own (label line plus slider), not the label's wrapped text.
    this.listRowAlignExtentToWrappedText = false;
  }

  /** No checkbox art: the slider is the control. */
  buildChrome(){}

  /** Taller than a checkbox row: a label line with the slider beneath it. */
  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    const base = super.getProtoBaseExtent(list);
    const proto = GUIEnhancedGraphicsSlider.sliderProto;
    const sliderHeight = proto ? getGuiControlExtent(proto).height : 0;
    return { ...base, height: Math.max(asExtentInt(base.height), LABEL_LINE + sliderHeight + SLIDER_BOTTOM_GAP) };
  }

  /** The label on the top line, indented like the checkbox rows' labels. */
  alignText(){
    super.alignText();
    this.text.mesh.position.x += LABEL_INDENT;
    this.text.mesh.position.y += truncDiv(asExtentInt(this.extent.height), 2) - truncDiv(LABEL_LINE, 2);
    commitGuiTransform(this.text.mesh);
  }

  createControl(){
    const widget = super.createControl();
    try{
      this.updateLabel();
      this.addEventListener('hover', () => this.node.onHover?.());
      const proto = GUIEnhancedGraphicsSlider.sliderProto;
      if(!proto) return widget;

      const rowWidth = asExtentInt(this.extent.width);
      const rowHeight = asExtentInt(this.extent.height);
      const slider = this.slider = new GUIListSlider(this.menu, proto, this, this.scale);
      const valueLeft = rowWidth - ROW_MARGIN - VALUE_WIDTH;
      const width = Math.max(0, valueLeft - VALUE_GAP - LABEL_INDENT);
      const height = Math.min(asExtentInt(slider.extent.height), Math.max(0, rowHeight - LABEL_LINE));
      slider.setExtentWidth(width);
      slider.setExtentHeight(height);
      slider.setExtentLeft(LABEL_INDENT);
      slider.setExtentTop(LABEL_LINE);
      slider.autoCalculatePosition = false;
      slider.addEventListener('hover', () => this.node.onHover?.());
      this.children.push(slider);

      const sliderWidget = slider.createControl();
      // Row widgets are centred on the row (y up).
      sliderWidget.position.x = LABEL_INDENT + truncDiv(width, 2) - truncDiv(rowWidth, 2);
      sliderWidget.position.y = truncDiv(rowHeight, 2) - LABEL_LINE - truncDiv(height, 2);
      sliderWidget.position.z = this.zIndex + 1;
      commitGuiTransform(sliderWidget);
      this.widget.add(sliderWidget);

      this.addValueLabel(valueLeft, height);

      slider.onValueChanged = (position: number) => {
        if(this.syncing) return;
        const level = sliderLevel(position, this.node.values.length);
        const changed = level !== this.node.value;
        // Snap the thumb to the level's stop.
        this.setLevel(level);
        if(changed) this.node.onChange(level);
      };
      this.setLevel(this.node.value);
    }catch(e){
      console.error(e);
    }
    return widget;
  }

  /** The level name, right of the slider and level with it. */
  private addValueLabel(left: number, height: number){
    const rowWidth = asExtentInt(this.extent.width);
    const rowHeight = asExtentInt(this.extent.height);
    const label = this.valueLabel = new SliderValueLabel(this.menu, cloneGuiControl(this.control), this, this.scale);
    label.setExtentWidth(VALUE_WIDTH);
    label.setExtentHeight(height);
    label.setExtentLeft(left);
    label.setExtentTop(LABEL_LINE);
    label.autoCalculatePosition = false;
    label.setTextAlignment(GUIControlAlignment.HorizontalCenter | GUIControlAlignment.VerticalCenter);
    this.children.push(label);
    const widget = label.createControl();
    widget.position.x = left + truncDiv(VALUE_WIDTH, 2) - truncDiv(rowWidth, 2);
    widget.position.y = truncDiv(rowHeight, 2) - LABEL_LINE - truncDiv(height, 2);
    widget.position.z = this.zIndex + 1;
    commitGuiTransform(widget);
    this.widget.add(widget);
    this.updateLabel();
  }

  /** Show a level without reporting it as a change. */
  setLevel(level: number){
    this.node.value = level;
    this.updateLabel();
    if(!this.slider) return;
    this.syncing = true;
    try{
      this.slider.setValue(sliderPosition(level, this.node.values.length));
    }finally{
      this.syncing = false;
    }
  }

  private updateLabel(){
    this.setText(this.node.label);
    this.valueLabel?.setText(this.node.values[this.node.value] ?? '');
  }

}
