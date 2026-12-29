import { GameMenu, GUIButton, GUIControl, GUIProtoItem } from "@engine/gui";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { GameState } from "@engine/runtime/GameState";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import type { GFFStruct } from "@core/resource/GFFStruct";
import type { Keymap } from "@engine/controls";
import { DISABLED_BORDER, guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";

/** colorPurple (dirty / pending remap border). */
const COLOR_PURPLE = { r: 0.95, g: 0, b: 0.85 };

/** Width of the key's box, and the space between it and the action's name. */
const KEY_WIDTH = 195;
const KEY_GAP = 2;

/**
 * GUIKeyMapItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * : action label + mapped key, capture/dirty colors.
 *
 * @file GUIKeyMapItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIKeyMapItem extends GUIProtoItem {

  declare node: Keymap;
  buttonLabel: GUIButton;
  buttonKey: GUIButton;
  capturing = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
  }

  buildChrome(){}
  buildText(){}

  /** A row is twice as tall as one line of text with its frame. */
  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    const { border, highlight } = list.protoItem;
    const frame = Math.max(border.dimension, highlight.dimension);
    return { left: 0, top: 0, width: 0, height: (list.getFontHeight() + frame) * 2 };
  }

  createControl(){
    try{
      super.createControl();

      const protoWidth = asExtentInt(this.extent.width);
      const protoHeight = asExtentInt(this.extent.height);
      const iconWidth = KEY_WIDTH;
      const labelWidth = protoWidth - KEY_WIDTH - KEY_GAP;

      this.buttonLabel = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonLabel.setExtentLeft(0);
      this.buttonLabel.setExtentTop(0);
      this.buttonLabel.setExtentWidth(labelWidth);
      this.buttonLabel.setExtentHeight(protoHeight);
      this.buttonLabel.setText(GameState.TLKManager.GetStringById(this.node.actionstrref)?.Value || '');
      this.buttonLabel.autoCalculatePosition = false;
      if(this.node.descstrref >= 0){
        this.buttonLabel.setTooltipText(GameState.TLKManager.GetStringById(this.node.descstrref)?.Value || '');
      }
      this.children.push(this.buttonLabel);

      const _buttonWidget = this.buttonLabel.createControl();
      _buttonWidget.position.x = -truncDiv(protoWidth - asExtentInt(this.buttonLabel.extent.width), 2);
      _buttonWidget.position.y = 0;
      _buttonWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonWidget);
      this.widget.add(_buttonWidget);

      this.buttonKey = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonKey.setExtentLeft(protoWidth - iconWidth);
      this.buttonKey.setExtentTop(0);
      this.buttonKey.setExtentWidth(iconWidth);
      this.buttonKey.setExtentHeight(protoHeight);
      this.buttonKey.setText(this.node.editCharacter);
      this.buttonKey.autoCalculatePosition = false;
      if(this.node.descstrref >= 0){
        this.buttonKey.setTooltipText(GameState.TLKManager.GetStringById(this.node.descstrref)?.Value || '');
      }
      this.children.push(this.buttonKey);

      const _buttonKeyWidget = this.buttonKey.createControl();
      _buttonKeyWidget.position.x = truncDiv(protoWidth - iconWidth, 2);
      _buttonKeyWidget.position.y = 0;
      _buttonKeyWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonKeyWidget);
      this.widget.add(_buttonKeyWidget);

      const onClick = (e: any) => {
        e?.stopPropagation?.();
        (this.menu as any).pressRow?.(this);
      };
      this.buttonLabel.addEventListener('click', onClick);
      this.buttonKey.addEventListener('click', onClick);

      this.applyBindingColors();
      return this.widget;
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

  refreshKeyDisplay(){
    this.buttonKey?.setText(this.node.editCharacter);
    this.applyBindingColors();
  }

  setCapturing(capturing: boolean){
    this.capturing = capturing;
    if(!this.buttonKey) return;
    if(capturing){
      this.buttonKey.setBorderColor(...rgbArgs(guiTextPalette().highlight));
      // SetCaptureEvent — SetPulsingAlpha(1, 1, 1) edges + fill
      this.buttonKey.setPulsingAlpha(true, true, true);
    }else{
      this.buttonKey.setPulsingAlpha(false);
      this.applyBindingColors();
    }
  }

  applyBindingColors(){
    if(!this.buttonLabel || !this.buttonKey) return;
    this.applyChangedColors();
    if(!this.node.remappable){
      this.buttonLabel.setBorderColor(...rgbArgs(DISABLED_BORDER));
      this.buttonLabel.setHighlightColor(...rgbArgs(DISABLED_BORDER));
      this.buttonLabel.setTextColor(...rgbArgs(guiTextPalette().disabled));
    }
  }

  /** Mark a row whose key was changed and not saved yet. */
  protected applyChangedColors(){
    const c = this.node.editDirty ? COLOR_PURPLE : guiTextPalette().standard;
    this.buttonLabel.setBorderColor(...rgbArgs(c));
    this.buttonKey.setBorderColor(...rgbArgs(c));
  }

  onSelectStateChanged(){
    super.onSelectStateChanged();
    if(this.selected){
      this.buttonLabel.selected = true;
      this.buttonKey.selected = true;
    }else{
      this.buttonLabel.selected = false;
      this.buttonKey.selected = false;
    }
  }

}
