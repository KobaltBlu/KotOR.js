import type { GameMenu } from "@engine/gui/GameMenu";
import { GUIControl } from "@engine/gui/GUIControl";
import type { GFFStruct } from "@core/resource/GFFStruct";
import { Vector3 } from "@math";
import { Anchor } from "@core/enums/gui/Anchor";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GameState } from "@engine/runtime/GameState";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import { asExtentInt, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { resolveProtoItemHeight } from "@engine/gui/list-row/protoItemHeight";
import { applyProtoTemplateSkin } from "@engine/gui/list-row/applyProtoTemplateSkin";

/** GUI extent supplied to a row by menu/entry-class code (never the PROTOITEM GFF). */
export type ProtoRowExtent = {
  left: number;
  top: number;
  width: number;
  height: number;
};

/**
 * GUIProtoItem class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUIProtoItem.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUIProtoItem extends GUIControl{

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.objectType |= GUIControlTypeMask.GUIProtoItem;
    this.zOffset = 2;
    this.isProtoItem = false;

    if(this.parent && this.parent.objectType & GUIControlTypeMask.GUIListBox){
      const list = this.parent as GUIListBox;
      // Match organizeControls item width: viewport (fill) minus 2*padding
      const vw = typeof list.getViewportWidth === 'function'
        ? list.getViewportWidth()
        : list.extent.width - (list.scrollbar ? list.scrollbar.extent.width : 0);
      this.setExtentWidth(Math.max(1, asExtentInt(vw - list.padding * 2)));
    }

    // SetSelectedControl drives row chrome via
    // Input handling on selection change — not mouse hover. Hover-select lists
    // still pulse because hover calls SetSelectedControl first.
    this.onSelect = () => {
      this.onSelectStateChanged();
    };
  }

  /**
   * base row extent — supplied by the menu / entry class, NOT the PROTOITEM GFF.
   *
   * In, PopulateGameList (K1), GUI (TSL)
   * and Initialize (K1) each construct a stack extent
   * and pass it into Initialize, which copies the extent then
   * re-initializes border/text from the proto's PARAMS. The proto extent is never read
   * for height. Override per row class with the -sourced value.
   *
   * This base implementation is the UNVERIFIED fallback: it returns the PROTOITEM extent
   * (matching legacy KotOR.js behavior) so unmigrated rows keep working.
   */
  getProtoBaseExtent(list: GUIListBox): ProtoRowExtent {
    return {
      left: 0,
      top: 0,
      width: asExtentInt(this.extent.width),
      height: asExtentInt(this.extent.height),
    };
  }

  /**
   * Mirrors Initialize: assign the caller-supplied base extent,
   * then take font/texture (params analog) from the PROTOITEM template. Must NOT read
   * `template.extent` — derives row height only from the base extent above.
   */
  initializeRow(base: ProtoRowExtent, template: GUIControl): void {
    this.setExtentLeft(asExtentInt(base.left));
    this.setExtentTop(asExtentInt(base.top));
    if (asExtentInt(base.width) > 0) {
      this.setExtentWidth(asExtentInt(base.width));
    }
    this.setExtentHeight(asExtentInt(base.height));
    applyProtoTemplateSkin(this, template);
  }

  createControl(){
    const widget = super.createControl();
    return widget;
  }

  /**
   * Whether the text of the selected row pulses with its frame. Button rows do
   * in both games; plain text rows only in TSL.
   */
  pulsesSelectedText(): boolean {
    if(GameState.GameKey == GameEngineType.TSL) return true;
    return this.list?.getProtoItemType?.() === GUIControlType.Button;
  }

  /**
   * Selected-row chrome only. Do not key off hover — description panes
   * (LB_DESC / noSelectMode) are hoverable for scroll hit-tests but must not
   * pulse or take the highlight text color (OptionsMain sets field).
   */
  onSelectStateChanged(){
    if(this.selected){
      this.showHighlight();
      this.hideBorder();
      // list selection — SetPulsingAlpha(1, 1, 0): edges only
      this.setPulsingAlpha(true, true, false);
      this.setTextPulsing(this.pulsesSelectedText());
      this.text.color.copy(this.defaultHighlightColor);
      this.text.material.uniforms.diffuse.value = this.text.color;
      this.text.material.needsUpdate = true;
    }else{
      this.hideHighlight();
      this.showBorder();
      this.setPulsingAlpha(false);
      this.text.color.copy(this.defaultColor);
      this.text.material.uniforms.diffuse.value = this.text.color;
      this.text.material.needsUpdate = true;
    }
  }

  buildText(){
    super.buildText();
    this.text.color.copy( this.selected ? this.defaultHighlightColor : this.defaultColor );
    this.text.material.uniforms.diffuse.value = this.text.color;
    this.text.material.needsUpdate = true;
  }

  calculatePosition(){
    /*let posX = ((this.list.extent.width - this.extent.width)/2) - this.list.border.inneroffset;

    if(!this.list.isScrollBarLeft){
      posX -= this.parent.border.inneroffset/2;
      posX = posX * -1;
    }else{
      posX -= this.parent.border.inneroffset + this.list.border.inneroffset;
    }

    let height = this.getItemHeight;
    let posY = this.list.lastHeight + (this.list.extent.height/2) - height;
    posY += height/2;
    this.list.lastHeight += height + this.list.padding;
    this.startX = posX;
    this.startY = posY;

    this.anchor = Anchor.None;
    this.anchorOffset.set(0, 0);

    this.widget.position.x = this.anchorOffset.x + this.offset.x;
    this.widget.position.y = this.anchorOffset.y + this.offset.y;

    this.calculateBox;*/
  }

  getItemHeight(){
    const height = asExtentInt(this.extent.height);
    if((this.objectType & GUIControlTypeMask.GUIButton)){
      return height;
    }

    // Fixed-PROTOITEM rows (save/inventory): pitch from extent only.
    if(!this.listRowAlignExtentToWrappedText){
      return resolveProtoItemHeight(height, 0, false);
    }

    let textH = 0;
    if(this.text.geometry){
      this.text.geometry.computeBoundingBox();
      const tSize = new Vector3();
      this.text.geometry.boundingBox.getSize(tSize);
      textH = asExtentInt(tSize.y);
    }

    return resolveProtoItemHeight(height, textH, true);
  }

  calculateBox(){
    let worldPosition = this.parent.widget.position.clone();
    const rtt = (this.list as GUIListBox | undefined)?.targetMesh;
    const ox = asExtentInt(rtt?.position?.x ?? 0);
    const oy = asExtentInt(rtt?.position?.y ?? 0);
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    const wx = asExtentInt(this.widget.position.x);
    const wy = asExtentInt(this.widget.position.y);
    const px = asExtentInt(worldPosition.x);
    const py = asExtentInt(worldPosition.y);
    this.box.min.x = wx - truncDiv(w, 2) + px + ox;
    this.box.min.y = wy - truncDiv(h, 2) + py + oy;
    this.box.max.x = wx + truncDiv(w, 2) + px + ox;
    this.box.max.y = wy + truncDiv(h, 2) + py + oy;

    for(let i = 0; i < this.children.length; i++){
      this.children[i].updateBounds();
    }
  }

  directionalNavigate(direction = ''){
    if(this.list){
      this.list.directionalNavigate(direction);
    }
  }

}
