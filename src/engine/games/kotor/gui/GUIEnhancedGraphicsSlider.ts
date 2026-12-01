import { GameMenu, GUIControl, GUIProtoItem } from "@engine/gui";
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
}

/** Share of the row the slider takes, on its right. */
const SLIDER_SHARE = 0.32;
/** Gap from the slider to the row's right edge. */
const SLIDER_MARGIN = 12;
/** Label indent, matching the checkbox rows' text (which starts past the box). */
const LABEL_INDENT = 0x1e;

/**
 * GUIEnhancedGraphicsSlider class.
 *
 * A row of the Enhanced Graphics menu for an option with levels: its name
 * and current level on the left, and on the right the graphics options'
 * gamma slider, which stops at each level.
 *
 * @file GUIEnhancedGraphicsSlider.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIEnhancedGraphicsSlider extends GUIProtoItem {

  /** The slider control every row is made from (optgraphics' SLI_GAMMA), set by the menu. */
  static sliderProto: GFFStruct | null = null;

  declare node: EnhancedGraphicsSliderNode;
  slider: GUIListSlider | null = null;
  private syncing = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
  }

  /** No checkbox art: the slider is the control. */
  buildChrome(){}

  alignText(){
    super.alignText();
    this.text.mesh.position.x += LABEL_INDENT;
    commitGuiTransform(this.text.mesh);
  }

  createControl(){
    const widget = super.createControl();
    try{
      this.setTooltipText(this.node.description);
      this.updateLabel();
      const proto = GUIEnhancedGraphicsSlider.sliderProto;
      if(!proto) return widget;

      const rowWidth = asExtentInt(this.extent.width);
      const slider = this.slider = new GUIListSlider(this.menu, proto, this, this.scale);
      const width = asExtentInt(rowWidth * SLIDER_SHARE);
      const height = Math.min(asExtentInt(slider.extent.height), asExtentInt(this.extent.height));
      slider.setExtentWidth(width);
      slider.setExtentHeight(height);
      slider.setExtentLeft(rowWidth - width - SLIDER_MARGIN);
      slider.setExtentTop(truncDiv(asExtentInt(this.extent.height) - height, 2));
      slider.autoCalculatePosition = false;
      slider.setTooltipText(this.node.description);
      this.children.push(slider);

      const sliderWidget = slider.createControl();
      // Row widgets are centred on the row.
      sliderWidget.position.x = asExtentInt(slider.extent.left) + truncDiv(width, 2) - truncDiv(rowWidth, 2);
      sliderWidget.position.y = 0;
      sliderWidget.position.z = this.zIndex + 1;
      commitGuiTransform(sliderWidget);
      this.widget.add(sliderWidget);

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
    const name = this.node.values[this.node.value] ?? '';
    this.setText(`${this.node.label}: ${name}`);
  }

}
