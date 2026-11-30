import { GameMenu, GUIButton, GUIControl, GUIProtoItem } from "@engine/gui";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import type { GFFStruct } from "@core/resource/GFFStruct";
import type { EnhancedGraphicsOption } from "@engine/render/gpu/enhancedGraphicsOptions";

/** colorStandardBlue (an option at its saved value). */
const COLOR_BLUE = { r: 0, g: 0.658824, b: 0.980392 };
/** colorPurple (changed, not yet accepted), as the key mapper marks a remap. */
const COLOR_PURPLE = { r: 0.95, g: 0, b: 0.85 };

/** One option row's state while the menu is open. */
export interface EnhancedGraphicsRow {
  option: EnhancedGraphicsOption;
  /** The value shown, applied on Accept. */
  value: number;
  /** The value saved in the INI when the menu opened. */
  saved: number;
}

/** Height of a row: one line of text inside a button border. */
const ROW_HEIGHT = 46;

/**
 * A row of the Enhanced Graphics menu: the option's name and its value,
 * laid out like the key mapper's action and key. Clicking either steps the
 * value; the option's description is the tooltip.
 */
export class GUIEnhancedGraphicsItem extends GUIProtoItem {

  declare node: EnhancedGraphicsRow;
  buttonLabel: GUIButton;
  buttonValue: GUIButton;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
  }

  buildChrome(){}
  buildText(){}

  getProtoBaseExtent(_list: GUIListBox): ProtoRowExtent {
    return { left: 0, top: 0, width: 0, height: ROW_HEIGHT };
  }

  createControl(){
    try{
      super.createControl();

      const spacing = 2;
      const protoWidth = asExtentInt(this.extent.width);
      const protoHeight = asExtentInt(this.extent.height) - spacing;
      const valueWidth = asExtentInt(protoWidth * 0.30) - spacing;
      const labelWidth = asExtentInt(protoWidth - valueWidth - asExtentInt(this.parent.border.inneroffset));
      const description = this.node.option.description;

      this.buttonLabel = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonLabel.setExtentLeft(0);
      this.buttonLabel.setExtentWidth(labelWidth);
      this.buttonLabel.setExtentHeight(protoHeight);
      this.buttonLabel.setText(this.node.option.label);
      this.buttonLabel.autoCalculatePosition = false;
      this.buttonLabel.setTooltipText(description);
      this.children.push(this.buttonLabel);

      const labelWidget = this.buttonLabel.createControl();
      labelWidget.position.x = -truncDiv(protoWidth - asExtentInt(this.buttonLabel.extent.width), 2);
      labelWidget.position.y = 0;
      labelWidget.position.z = this.zIndex + 1;
      commitGuiTransform(labelWidget);
      this.widget.add(labelWidget);

      this.buttonValue = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonValue.setExtentLeft(0);
      this.buttonValue.setExtentWidth(valueWidth);
      this.buttonValue.setExtentHeight(protoHeight);
      this.buttonValue.setText(this.valueText());
      this.buttonValue.autoCalculatePosition = false;
      this.buttonValue.setTooltipText(description);
      this.children.push(this.buttonValue);

      const valueWidget = this.buttonValue.createControl();
      valueWidget.position.x = truncDiv(protoWidth - valueWidth, 2);
      valueWidget.position.y = 0;
      valueWidget.position.z = this.zIndex + 1;
      commitGuiTransform(valueWidget);
      this.widget.add(valueWidget);

      const onClick = (e: any) => {
        e?.stopPropagation?.();
        this.step(1);
      };
      this.buttonLabel.addEventListener('click', onClick);
      this.buttonValue.addEventListener('click', onClick);
      const onHover = () => (this.menu as { onOptionHover?: (row: EnhancedGraphicsRow) => void }).onOptionHover?.(this.node);
      this.buttonLabel.addEventListener('hover', onHover);
      this.buttonValue.addEventListener('hover', onHover);

      this.applyColors();
      return this.widget;
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

  /** Move to the next (or previous) value, wrapping. */
  step(direction: 1 | -1){
    const count = this.node.option.values.length;
    this.node.value = (this.node.value + direction + count) % count;
    this.refresh();
  }

  refresh(){
    this.buttonValue?.setText(this.valueText());
    this.applyColors();
  }

  valueText(): string {
    return this.node.option.values[this.node.value] ?? '';
  }

  applyColors(){
    if(!this.buttonLabel || !this.buttonValue) return;
    const c = this.node.value !== this.node.saved ? COLOR_PURPLE : COLOR_BLUE;
    this.buttonLabel.setBorderColor(c.r, c.g, c.b);
    this.buttonValue.setBorderColor(c.r, c.g, c.b);
  }

  onSelectStateChanged(){
    super.onSelectStateChanged();
    if(this.buttonLabel) this.buttonLabel.selected = this.selected;
    if(this.buttonValue) this.buttonValue.selected = this.selected;
  }

}
