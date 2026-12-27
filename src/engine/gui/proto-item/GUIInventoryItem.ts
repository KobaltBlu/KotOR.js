import { GameMenu, GUIButton, GUIControl, GUILabel, GUIProtoItem } from "@engine/gui";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import { GameState } from "@engine/runtime/GameState";
import { TSL_TEXT_PALETTE, rgbArgs } from "@engine/gui/guiTextPalette";
import { GameEngineType } from "@core/enums/engine";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { createGuiExtentStruct, createGuiTextStruct } from "@engine/gui/guiControlSchema";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import {
  applyProtoItemHexMap,
  applyProtoSelectVisuals,
  enqueueProtoIconLoad,
  getStackCountLayout,
  getStackCountStyle,
  getStackCountText,
} from "@engine/gui/proto-item/protoItemVisuals";
import { createGuiSpriteNode, type GUISpriteNode } from "@engine/gui/guiSpriteNode";
import { GUIGroup } from "@engine/gui/GUINode";
import { getItemRowChrome, getItemRowList, type ItemRowChrome } from "@engine/gui/proto-item/itemRowChrome";

/**
 * GUIInventoryItem — shared K1/TSL inventory / equip / container list row.
 *
 * @file GUIInventoryItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIInventoryItem extends GUIProtoItem {

  buttonLabel: GUIButton;
  buttonIcon: GUIButton;
  /** The stack count, a text box of its own over the icon's corner. */
  stackLabel: GUILabel;

  spriteGroup: GUIGroup;
  hexSprite: GUISpriteNode;
  iconSprite: GUISpriteNode;

  private _iconLoadStarted = false;
  /** Red (can't equip) / purple (new item) row colours; null keeps the defaults. */
  rowChrome: ItemRowChrome | null = null;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.listRowAlignExtentToWrappedText = false;
  }

  /**
   * base row extent — CreateItemEntry passes
   * width = viewport_width - 2*padding into Initialize, which calls
   * SetExtent with a fixed height:
   * K1: height 0x38 (56).
   * TSL: ftol(GetResolutionTextScalar * 36.0) = 36 at base resolution.
   * The PROTOITEM GFF height is never used for the row.
   */
  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    const vw = typeof list.getViewportWidth === 'function'
      ? list.getViewportWidth()
      : list.extent.width - (list.scrollbar ? list.scrollbar.extent.width : 0);
    const width = Math.max(1, asExtentInt(vw - list.padding * 2));
    const height = GameState.GameKey == GameEngineType.TSL ? 36 : 56;
    return { left: 0, top: 0, width, height };
  }

  protected getRowText(): string {
    return this.node.getName();
  }

  buildChrome(){}
  buildText(){}

  createControl(){
    try{
      // Row height from getProtoBaseExtent (K1 56 / TSL 36); no resref hardcodes.
      super.createControl();

      const isContainer = this.menu.gui_resref == 'container' || this.menu.gui_resref == 'container_p';
      const protoWidth = asExtentInt(this.extent.width);
      // Icon must fit the row height (56/36); hardcoded 60 spilled into the next pitch.
      const iconWidth = Math.max(1, asExtentInt(this.extent.height));
      const iconHeight = iconWidth;
      const labelWidth = asExtentInt((protoWidth - iconWidth));

      this.buttonLabel = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonLabel.setExtentLeft(5);
      this.buttonLabel.setExtentWidth(labelWidth);
      // The layout's sample row is taller or shorter, and the first row would take its height.
      this.buttonLabel.setExtentHeight(iconHeight);
      if(!isContainer){
        this.buttonLabel.setTextAlignment(GUIControlAlignment.HorizontalCenter | GUIControlAlignment.VerticalCenter);
      }else{
        this.buttonLabel.setTextAlignment(GUIControlAlignment.HorizontalLeft | GUIControlAlignment.VerticalCenter);
      }
      this.buttonLabel.setText(this.getRowText());
      this.buttonLabel.autoCalculatePosition = false;
      this.buttonLabel.disableHover = true;
      this.children.push(this.buttonLabel);

      const _buttonWidget = this.buttonLabel.createControl();
      // Entries that can't be used yet (workbench components, lab recipes) are listed greyed.
      const list = getItemRowList(this.menu.gui_resref);
      this.rowChrome = getItemRowChrome(this.node, list);
      if((list === 'upgrade' && this.node?.__upgradeLocked) || this.node?.__unusable){
        // Hover and deselect put the row's default colour back, so grey that
        // too; the selected colour stays the highlight.
        const olive = this.node.__unusable || GameState.GameKey == GameEngineType.TSL;
        const grey: [number, number, number] = olive ? rgbArgs(TSL_TEXT_PALETTE.disabled) : [0.5, 0.5, 0.5];
        this.defaultColor?.setRGB?.(...grey);
        this.buttonLabel.defaultColor?.setRGB?.(...grey);
        this.buttonLabel.setBorderColor?.(...grey);
        this.buttonLabel.setTextColor(...grey);
      }else if(this.rowChrome?.text){
        const { r, g, b } = this.rowChrome.text;
        this.defaultColor?.setRGB?.(r, g, b);
        this.buttonLabel.defaultColor?.setRGB?.(r, g, b);
        this.buttonLabel.setTextColor(r, g, b);
      }
      _buttonWidget.position.x = truncDiv(protoWidth - asExtentInt(this.buttonLabel.extent.width), 2);
      _buttonWidget.position.y = 0;
      _buttonWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonWidget);
      this.widget.add(_buttonWidget);

      this.buttonIcon = new GUIButton(this.menu, this.control, this, this.scale);
      this.buttonIcon.setExtentWidth(iconWidth);
      this.buttonIcon.setExtentHeight(iconHeight);
      this.buttonIcon.setExtentTop(0);
      this.buttonIcon.setExtentLeft(0);
      this.buttonIcon.setText('');
      this.buttonIcon.disableBorder();
      this.buttonIcon.disableHighlight();
      this.buttonIcon.hasText = true;
      this.buttonIcon.autoCalculatePosition = false;
      this.buttonIcon.resizeControl();
      this.buttonIcon.disableHover = true;
      this.children.push(this.buttonIcon);

      const _buttonIconWidget = this.buttonIcon.createControl();
      _buttonIconWidget.position.x = -truncDiv(protoWidth - asExtentInt(this.buttonIcon.extent.width), 2);
      _buttonIconWidget.position.y = 0;
      _buttonIconWidget.position.z = this.zIndex + 1;
      commitGuiTransform(_buttonIconWidget);
      this.widget.add(_buttonIconWidget);

      this.iconSprite = createGuiSpriteNode();
      this.spriteGroup = new GUIGroup();
      // TSL's store draws the picture as large as its frame.
      const fillsFrame = GameState.GameKey == GameEngineType.TSL && list === 'store';
      const iconScale = fillsFrame ? 1 : 0.9;
      this.iconSprite.node.scale.x = asExtentInt(iconWidth * iconScale);
      this.iconSprite.node.scale.y = asExtentInt(iconHeight * iconScale);
      this.iconSprite.node.position.z = 2;
      commitGuiTransform(this.iconSprite.node);

      this.hexSprite = createGuiSpriteNode();
      this.hexSprite.node.scale.x = iconWidth;
      this.hexSprite.node.scale.y = iconWidth;
      this.hexSprite.node.position.z = 1;
      commitGuiTransform(this.hexSprite.node);

      this.spriteGroup.add(this.hexSprite.node);
      this.spriteGroup.add(this.iconSprite.node);

      applyProtoItemHexMap(this.hexSprite, this.node?.getStackSize?.() ?? 1);

      this.onSelect = () => {
        applyProtoSelectVisuals(this, !!this.selected, {
          buttonLabel: this.buttonLabel,
          buttonIcon: this.buttonIcon,
          hexSprite: this.hexSprite.sprite,
          chrome: this.rowChrome,
        });
        // A new item's border is half alpha; its highlight is not.
        if(this.buttonLabel){
          this.buttonLabel.borderAlpha = !this.selected && this.rowChrome ? this.rowChrome.borderAlpha : 1;
        }
      };
      this.onSelect.call(this);

      _buttonIconWidget.add(this.spriteGroup);
      this._loadIcon();

      this.buildStackCountLabel();

      return this.widget;
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

  /** The item is no longer new: the row takes its usual colours. */
  refreshRowChrome(): void {
    this.rowChrome = getItemRowChrome(this.node, getItemRowList(this.menu.gui_resref));
    this.onSelect?.call(this);
  }

  /** An item row is a button even where the layout's sample row is not (K1's container). */
  pulsesSelectedText(): boolean {
    return true;
  }

  update(delta: number){
    const isDirty = this.needsUpdate;
    super.update(delta);
    if(!this.hexSprite){
      this.needsUpdate = false;
      return;
    }
    const edgeAlpha = !this.selected && this.rowChrome ? this.rowChrome.borderAlpha : 1;
    const opacity = (this.disableSelection ? 0.5 : 1) * edgeAlpha;
    this.hexSprite.sprite.opacity = this.pulsing
      ? GameState.MenuManager.pulseOpacity * opacity
      : opacity;

    if(isDirty){
      const stackSize = this.node?.getStackSize?.() ?? 1;
      this.layoutStackCount(getStackCountText(stackSize));
      applyProtoItemHexMap(this.hexSprite, stackSize);
    }
    this.needsUpdate = false;
  }

  /**
   * The count is a plain text box (no border) over the bottom-right of the
   * icon, in its own font and colour rather than the row's.
   */
  private buildStackCountLabel(): void {
    const text = getStackCountText(this.node?.getStackSize?.() ?? 1);
    const isTsl = GameState.GameKey == GameEngineType.TSL;
    const layout = getStackCountLayout(text, isTsl);
    const style = getStackCountStyle(isTsl);
    const control = new GFFStruct();
    const extentField = new GFFField(GFFDataType.STRUCT, 'EXTENT');
    extentField.addChildStruct(createGuiExtentStruct(layout));
    control.addField(extentField);
    const textField = new GFFField(GFFDataType.STRUCT, 'TEXT');
    textField.addChildStruct(createGuiTextStruct({
      font: style.font,
      text,
      alignment: layout.alignment,
      color: style.color,
    }));
    control.addField(textField);
    control.addField(new GFFField(GFFDataType.INT, 'CONTROLTYPE', GUIControlType.Label));

    this.stackLabel = new GUILabel(this.menu, control, this, this.scale);
    this.stackLabel.autoCalculatePosition = false;
    this.stackLabel.disableHover = true;
    this.children.push(this.stackLabel);
    this.widget.add(this.stackLabel.createControl());
    this.layoutStackCount(text);
  }

  /** Size and place the count box for this text (TSL widens it from three digits). */
  layoutStackCount(text: string): void {
    const label = this.stackLabel;
    if(!label?.widget){
      return;
    }
    const layout = getStackCountLayout(text, GameState.GameKey == GameEngineType.TSL);
    const rowWidth = asExtentInt(this.extent.width);
    const rowHeight = asExtentInt(this.extent.height);
    label.setExtentLeft(layout.left);
    label.setExtentTop(layout.top);
    label.setExtentWidth(layout.width);
    label.setExtentHeight(layout.height);
    label.setTextAlignment(layout.alignment);
    label.resizeControl();
    // Row widgets are placed from the row's centre, y up.
    label.widget.position.x = layout.left + truncDiv(layout.width, 2) - truncDiv(rowWidth, 2);
    label.widget.position.y = truncDiv(rowHeight, 2) - layout.top - truncDiv(layout.height, 2);
    label.widget.position.z = this.zIndex + 4;
    commitGuiTransform(label.widget);
    if(label.text.text !== text){
      label.setText(text);
    }else{
      label.alignText();
    }
  }

  protected onTexturesReady(): void {
    this._loadIcon();
  }

  private _loadIcon(): void {
    if(!this.node || !this.iconSprite){
      return;
    }
    const flag = { value: this._iconLoadStarted };
    enqueueProtoIconLoad(
      this as any,
      this.node.getIcon?.(),
      this.iconSprite,
      flag,
    );
    this._iconLoadStarted = flag.value;
  }

}
