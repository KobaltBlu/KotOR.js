import { GFFStruct } from "@core/resource/GFFStruct";
import { Box2, Vector2, Vector3 } from "@math";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { GUISliderDirection } from "@core/enums/gui/GUISliderDirection";
import { GUIControl } from "@engine/gui/GUIControl";
import type { GameMenu } from "@engine/gui/GameMenu";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { asExtentInt, hitCheckMouseLocal, truncDiv } from "@engine/gui/GUICoord";
import { commitGuiTransform } from "@engine/gui/guiMatrix";
import { createGuiSpriteNode, setGuiSpriteTexture, type GUISpriteNode } from "@engine/gui/guiSpriteNode";
import { textureSize } from "@engine/loaders/textureSize";

/** HitCheckSlider result codes. */
export enum SliderHit {
  MISS = 0,
  THUMB = 1,
  BEFORE = 2,
  AFTER = 3,
}

/**
 * GUISlider class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUISlider.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GUISlider extends GUIControl{

  onValueChanged: Function;

  thumbStruct: GFFStruct;
  scrollPos: number;
  scrollMax: number;
  mouseOffset: { x: number; y: number; };
  value: number;
  thumb: { texture: string; sprite: GUISpriteNode; mesh: GUISpriteNode['node']; width: number; height: number; };
  direction: GUISliderDirection = GUISliderDirection.Horizontal;
  /** Steps from one end to the other (MAXVALUE). */
  maxValue: number = 100;
  /** The thumb picture's own size, once loaded. */
  private thumbImage = { width: 8, height: 32 };
  /** The thumb is held and follows the mouse. */
  dragging: boolean = false;

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl, scale: boolean = false){
    super(menu, control, parent, scale);
    this.objectType |= GUIControlTypeMask.GUISlider;
    this.setControlType(GUIControlType.Slider);

    this.scrollPos = 0.5;
    this.scrollMax = 1;
    this.mouseOffset = {x: 0, y: 0};
    this.value = 0.50;
    this.maxValue = Number(this.control.getFieldByLabel('MAXVALUE')?.getValue()) || 100;

    this.thumb = {
      texture: '',
      sprite: undefined,
      mesh: undefined,
      width: 8,
      height: 32,
    };

    this.thumb.sprite = createGuiSpriteNode();
    this.thumb.mesh = this.thumb.sprite.node;
    this.widget.add(this.thumb.mesh);

    if(this.control.hasField('THUMB')){
      this.thumbStruct = this.control.getFieldByLabel('THUMB').getChildStructs()[0];

      this.thumb.mesh.position.z = 2;
      this.thumb.mesh.name = 'SCROLLBAR thumb';
      this.thumb.mesh.scale.x = asExtentInt(this.thumb.width);
      this.thumb.mesh.scale.y = asExtentInt(this.thumb.height);
      this.thumb.mesh.renderOrder = this.getRenderOrder(5);
      commitGuiTransform(this.thumb.mesh);

      let parentPos = this.widget.getWorldPosition(new Vector3());
      const halfW = truncDiv(asExtentInt(this.extent.width), 2);
      const halfH = truncDiv(asExtentInt(this.extent.height), 2);

      this.thumb.mesh.userData.box = new Box2(
        new Vector2(
          asExtentInt(parentPos.x) - halfW,
          asExtentInt(parentPos.y) - halfH
        ),
        new Vector2(
          asExtentInt(parentPos.x) + halfW,
          asExtentInt(parentPos.y) + halfH
        )
      )

      if(this.thumbStruct.hasField('IMAGE')){
        const image: string = this.thumbStruct.getFieldByLabel('IMAGE').getValue() || '';
        setGuiSpriteTexture(this.thumb.sprite, image);
        if(this.thumb.sprite.sprite.texture){
          void textureSize(this.thumb.sprite.sprite.texture).then((size) => {
            if(!size) return;
            this.thumbImage = { width: asExtentInt(size.width), height: asExtentInt(size.height) };
            this.layoutThumb();
            this.setValue(this.value);
          });
        }
      }
    }

    this.addEventListener('mouseMove', () => {
      if(this.dragging) this.dragToMouse();
    })

    // A press beside the thumb moves it one step; only a press on the thumb drags it.
    this.addEventListener('mouseDown', (e) => {
      e.stopPropagation();
      this.dragging = false;
      if(this.disableSelection) return;
      const local = this.getPanelLocalMouse();
      const hit = this.hitCheckSlider(local.x, local.y);
      if(hit === SliderHit.MISS) return;
      if(hit === SliderHit.THUMB){
        this.dragging = true;
      }else if(GameState.controls?.touchInputActive){
        // A finger covers the thumb, so a touch anywhere on the bar takes hold of it.
        this.dragging = true;
        this.dragToMouse();
      }else{
        const towardsEnd = (hit === SliderHit.AFTER) === (this.direction == GUISliderDirection.Horizontal);
        this.stepValue(towardsEnd ? 1 : -1);
      }
    });

    this.addEventListener('mouseUp', () => {
      this.dragging = false;
    });

    this.layoutThumb();
    this.setValue(this.value);

  }

  /** The thumb keeps its picture's length along the bar and fills the bar across it. */
  private layoutThumb(){
    const width = asExtentInt(this.extent.width), height = asExtentInt(this.extent.height);
    const vertical = this.direction == GUISliderDirection.Vertical;
    this.thumb.width = vertical ? width : Math.min(width, this.thumbImage.width);
    this.thumb.height = vertical ? Math.min(height, this.thumbImage.height) : height;
    this.thumb.mesh.scale.set(this.thumb.width, this.thumb.height, 1);
    commitGuiTransform(this.thumb.mesh);
  }

  update(delta: number){
    super.update(delta);
    // TSL's handles glow in and out under the pointer.
    const pulses = GameState.GameKey === GameEngineType.TSL && this.hover && !this.disableSelection;
    this.thumb.sprite.sprite.opacity = pulses ? GameState.MenuManager.pulseOpacity : 1;
  }

  /** Pressing a slider acts at once, so it has no click event of its own. */
  isClickable(){
    return this.isVisible() && !this.disableSelection;
  }

  /** Move by whole steps, with a sound when the value changed. */
  stepValue(steps: number){
    const at = Math.round((Number(this.value) || 0) * this.maxValue);
    const next = Math.max(0, Math.min(this.maxValue, at + steps));
    if(next === at) return;
    this.setValue(next / this.maxValue);
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
  }

  /** Whole steps across the full length of the bar, cut off rather than rounded. */
  private dragToMouse(){
    if(this.disableSelection) return;
    const local = this.getPanelLocalMouse();
    const horizontal = this.direction == GUISliderDirection.Horizontal;
    const length = asExtentInt(horizontal ? this.extent.width : this.extent.height);
    if(length <= 0) return;
    const at = horizontal
      ? asExtentInt(local.x) - asExtentInt(this.extent.left)
      : asExtentInt(local.y) - asExtentInt(this.extent.top);
    const step = truncDiv(this.maxValue * Math.max(0, Math.min(length, at)), length);
    const value = (horizontal ? step : this.maxValue - step) / this.maxValue;
    if(value !== this.value) this.setValue(value);
  }

  refreshRenderOrder(){
    super.refreshRenderOrder();
    if(this.thumb?.mesh){
      this.thumb.mesh.renderOrder = this.getRenderOrder(5);
    }
  }

  onINIPropertyAttached(){
    if(this.iniProperty)
      this.setValue(GameState.iniConfig.getProperty(this.iniProperty) * .01);
  }

  /**
   * HitCheckSlider.
   * Thumb (1) / before (2) / after (3) / miss (0) in panel-local ints.
   * Axis: vertical when extent.width < extent.height.
   */
  hitCheckSlider(panelLocalX: number, panelLocalY: number): SliderHit {
    const x = asExtentInt(panelLocalX);
    const y = asExtentInt(panelLocalY);
    const left = asExtentInt(this.extent.left);
    const top = asExtentInt(this.extent.top);
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    if (!hitCheckMouseLocal(this.extent, x, y)) {
      return SliderHit.MISS;
    }

    const thumbW = asExtentInt(this.thumb.width);
    const thumbH = asExtentInt(this.thumb.height);
    const vertical = w < h;

    if (vertical) {
      const maxTravel = Math.max(0, h - thumbH);
      const thumbTop = top + asExtentInt(maxTravel * (1 - this.value));
      if (hitCheckMouseLocal({ left, top: thumbTop, width: w, height: thumbH }, x, y)) {
        return SliderHit.THUMB;
      }
      if (y < thumbTop) return SliderHit.BEFORE;
      if (y > thumbTop + thumbH) return SliderHit.AFTER;
      return SliderHit.MISS;
    }

    const maxTravel = Math.max(0, w - thumbW);
    const thumbLeft = left + asExtentInt(maxTravel * this.value);
    if (hitCheckMouseLocal({ left: thumbLeft, top, width: thumbW, height: h }, x, y)) {
      return SliderHit.THUMB;
    }
    if (x < thumbLeft) return SliderHit.BEFORE;
    if (x > thumbLeft + thumbW) return SliderHit.AFTER;
    return SliderHit.MISS;
  }

  setValue(value = 0){

    this.value = value;

    if(this.direction == GUISliderDirection.Horizontal){
      const maxWidth = Math.max(0, asExtentInt(this.extent.width) - asExtentInt(this.thumb.width));
      const threshold = truncDiv(maxWidth, 2);
      const thumbX = asExtentInt((maxWidth * value) - threshold);

      this.thumb.mesh.position.x = thumbX;
      this.thumb.mesh.position.y = 0;
    }else{
      const maxHeight = Math.max(0, asExtentInt(this.extent.height) - asExtentInt(this.thumb.height));
      const threshold = truncDiv(maxHeight, 2);
      const thumbY = asExtentInt((maxHeight * value) - threshold);

      this.thumb.mesh.position.y = thumbY;
      this.thumb.mesh.position.x = 0;
    }
    if(this.thumb?.mesh){
      commitGuiTransform(this.thumb.mesh);
    }

    if(this.iniProperty){
      GameState.iniConfig.setProperty(this.iniProperty, Math.round(this.value * 100));
    }
    
    if(typeof this.onValueChanged === 'function')
      this.onValueChanged(this.value);

  }

  setVertical(){
    this.direction = GUISliderDirection.Vertical;
    this.layoutThumb();
  }

  setHorizontal(){
    this.direction = GUISliderDirection.Horizontal;
    this.layoutThumb();
  }

}
