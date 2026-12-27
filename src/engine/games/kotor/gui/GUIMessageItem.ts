import type { DialogMessageEntry } from "@engine/world/DialogMessageEntry";
import type { FeedbackMessageEntry } from "@engine/world/FeedbackMessageEntry";
import { FeebackMessageColor } from "@engine/enums/engine/FeedbackMessageColor";
import { GUIProtoItem } from "@engine/gui";
import type { GameMenu, GUIControl } from "@engine/gui";
import { asExtentInt } from "@engine/gui/GUICoord";
import { chromeFrameDimension } from "@engine/gui/guiChrome";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { ProtoRowExtent } from "@engine/gui/GUIProtoItem";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { guiTextPalette, rgbArgs } from "@engine/gui/guiTextPalette";

/** Lines that stand out, such as the outcome of an attack. */
const COLOR_RED = { r: 1, g: 0, b: 0 };
const COLOR_RED_TSL = { r: 0.74, g: 0.11, b: 0 };

/**
 * GUIMessageItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * label highlight rows for Messages LB_DIALOG / LB_MESSAGES:
 * base extent height 10, then height = GetIdealHeight + GetBorderDim*2.
 *
 * @file GUIMessageItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIMessageItem extends GUIProtoItem {

  declare node: DialogMessageEntry | FeedbackMessageEntry | string;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    // Height is set explicitly after wrap measure (ideal + 2*borderDim).
    this.listRowAlignExtentToWrappedText = false;
    this.defaultHighlightColor.setRGB(...rgbArgs(guiTextPalette().highlight));
  }

  /**
   * AddMessages / AddDialogMessages stack extent before SetText:
   * {left 0, top 0, width 0 → viewport-2*padding, height 10}.
   */
  getProtoBaseExtent(_list: GUIListBox): ProtoRowExtent {
    return { left: 0, top: 0, width: 0, height: 10 };
  }

  createControl(){
    try{
      super.createControl();
      this.applyNodeContent();
      this.syncProtoRowHeight();
    }catch(e){
      console.error(e);
    }
    return this.widget;
  }

  /** Dialog: "speaker: message" when speaker non-empty; feedback: message + color. */
  private applyNodeContent(){
    const node = this.node;
    if(node && typeof node === 'object' && 'speaker' in node){
      const entry = node as DialogMessageEntry;
      const speaker = (entry.speaker || '').trim();
      const message = entry.message || '';
      this.setText(speaker.length > 0 ? `${speaker}: ${message}` : message);
      return;
    }
    if(node && typeof node === 'object' && 'message' in node){
      const entry = node as FeedbackMessageEntry;
      this.setText(entry.message || '');
      if(entry.color === FeebackMessageColor.ATTACK){
        this.defaultColor.setRGB(...rgbArgs(GameState.GameKey === GameEngineType.TSL ? COLOR_RED_TSL : COLOR_RED));
      }else{
        this.defaultColor.setRGB(...rgbArgs(guiTextPalette().standard));
      }
      this.setTextColor(this.defaultColor.r, this.defaultColor.g, this.defaultColor.b);
      this.text.color.copy(this.defaultColor);
      if(this.text.material?.uniforms?.diffuse){
        this.text.material.uniforms.diffuse.value = this.text.color;
        this.text.material.needsUpdate = true;
      }
      return;
    }
    if(typeof node === 'string'){
      this.setText(node);
    }
  }

  /**
   * : height = GetIdealHeight + GetBorderDim*2 after SetText.
   * Use hilight-aware chrome frame dim (not idle BORDER only) so the hover
   * selection frame pads around the text. Unclamped — GetBorderDim is
   * not limited by the provisional height-10 extent before SetExtent.
   */
  private syncProtoRowHeight(){
    const borderDim = asExtentInt(chromeFrameDimension(
      this.getBorderSize(),
      this.getHighlightSize(),
      !!(this.border.edge || this.border.corner),
      !!(this.highlight.edge || this.highlight.corner),
    ));
    // The frame is thinner on a very short row, so growing the row can narrow
    // its text and wrap another line. Measure again until the height holds.
    for(let pass = 0; pass < 3; pass++){
      const height = Math.max(10, this.wrappedTextHeight() + borderDim * 2);
      if(pass > 0 && height <= asExtentInt(this.extent.height)) break;
      this.setExtentHeight(height);
      this.resizeControl();
      this.updateTextGeometry(this.text.text);
    }
    this.alignText();
  }

  private wrappedTextHeight(): number {
    if(this.text?.geometry?.boundingBox){
      this.text.geometry.computeBoundingBox();
      this.text.geometry.boundingBox.getSize(this.textSize);
    }
    return asExtentInt(this.textSize?.y || 0);
  }

  /**
   * Hilight edge/corner may resolve GetBorderDim via texture size after async
   * load — re-measure row height so the list layout picks up the padded extent.
   */
  protected onChromeTextureLoaded(): void {
    const prevH = asExtentInt(this.extent.height);
    this.syncProtoRowHeight();
    if(asExtentInt(this.extent.height) !== prevH && this.list){
      this.list.relayoutAfterRowHeightChange();
    }
  }

}
