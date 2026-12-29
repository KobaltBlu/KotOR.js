import { Box2, Box3, Color, Sphere, Vector2, Vector3 } from "@math";
import { Anchor } from "@core/enums/gui/Anchor";
import { GUIControlAlignment } from "@core/enums/gui/GUIControlAlignment";
import { IDPadTarget } from "@engine/interface/gui/IDPadTarget";
import { IGUIControlBorder } from "@engine/interface/gui/IGUIControlBorder";
import type { GUIChromeMapSlot, IGUIControlChrome } from "@engine/interface/gui/IGUIControlChrome";
import { IGUIControlEventListeners } from "@engine/interface/gui/IGUIControlEventListeners";
import { IGUIControlExtent } from "@engine/interface/gui/IGUIControlExtent";
import { IGUIControlMoveTo } from "@engine/interface/gui/IGUIControlMoveTo";
import { IGUIControlText } from "@engine/interface/gui/IGUIControlText";
import { GFFStruct } from "@core/resource/GFFStruct";
import { GameState } from "@engine/runtime/GameState";
import { TextureLoader } from "@engine/loaders";
import { TextureType } from "@core/enums/loaders/TextureType";
import { GameEngineType } from "@core/enums/engine";
import { KeyMapper, Mouse } from "@engine/controls";
import { hasKeyName, keyDisplayName } from "@engine/controls/keyNames";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { TooltipGate } from "@engine/gui/tooltipGate";
import { visibleTextLines } from "@engine/gui/textOverflow";
import { FILL_TILED, tileFillQuads } from "@engine/gui/chromeGeometry";
import { guiTextPalette } from "@engine/gui/guiTextPalette";
import { IGUIControlColors } from "@engine/interface/gui/IGUIControlColors";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { GUIControlEventFactory } from "@engine/gui/GUIControlEventFactory";
import type { GameMenu } from "@engine/gui/GameMenu";
import { BitWise } from "@core/utility/BitWise";
import { GUIListBox } from "@engine/gui/GUIListBox";
import { commitGuiTransform, freezeGuiObject } from "@engine/gui/guiMatrix";
import { GUIFont } from "@engine/gui/GUIFont";
import { GUIControlEvent } from "@engine/gui/GUIControlEvent";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { GFFField } from "@core/resource/GFFField";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { RenderPerfStats } from "@engine/render/RenderPerfStats";
import {
  asExtentInt,
  asGuiSize,
  centeredExtentMax,
  clampFrameDim,
  extentToCenteredPosition,
  getLocalMouseCoords,
  GUI_DESIGN_HEIGHT,
  GUI_DESIGN_WIDTH,
  GUIPanelCoordFlags,
  hitCheckMouseLocal,
  hitCheckMouseWorldBox,
  listLocalFromWorldBox,
  unscaleCenteredUI,
  panelLocalFromCenteredUI,
  applyPanelOffsetToLetterboxLocal,
  selectTopmostHitChildIndex,
  truncDiv,
} from "@engine/gui/GUICoord";
import type { IGUIDragSource } from "@engine/gui/GUIDrag";
import { borderInnerExtent } from "@engine/gui/borderInnerExtent";
import { borderSideExtent } from "@engine/gui/borderSideExtent";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { createGuiControlStruct, isTslGuiGame } from "@engine/gui/guiControlSchema";
import {
  bindChromeTexture,
  chromeWorldQuadsFromRings,
  chromeFrameDimension,
  fillTileSize,
  chromeTextureGuiSize,
  createGuiChrome,
  GUI_HOVER_MODE_OVERLAY,
  GUI_HOVER_MODE_SWAP,
  odysseyBorderDim,
  createGuiMesh,
} from "@engine/gui/guiChrome";
import { GUIMaterial, isUniformMaterial, type IUniformMaterial } from "@engine/gui/GUIMaterial";
import { OdysseyTexture, isOdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { GUIGroup, GUIMesh, GUINode, GUITextGeometry } from "@engine/gui/GUINode";
import { fontForSize, tooltipsEnabled } from "@engine/gui/interfaceOptions";

const itemSize = 2
const box = { min: [0, 0], max: [0, 0] }

/**
 * GUIControl class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GUIControl.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/**
 * The draw layer every control's fill, border and text share within its menu.
 * Panels draw their controls in layout order, each control its fill and border
 * and then its text, so controls stay on one layer and the GUI's sort falls
 * back to depth and then tree order.
 */
export const GUI_CONTROL_RENDER_ORDER = 5;

/** The mouse (getCenteredUIMouseInt) while one menu's controls are tested against it. */
let _pickMouse: { x: number; y: number } | null = null;
const _boundsWorld = new Vector3();
const _panelBoxWorld = new Vector3();

/** How long the pointer rests on a control before its tooltip shows. */
const TOOLTIP_DELAY_MS = 1000;

export class GUIControl {
  objectType: number = GUIControlTypeMask.GUIControl;
  position: Vector3 = new Vector3();
  list: GUIListBox;
  isProtoItem: boolean;
  node: any;
  visible: boolean = true;
  keymapAction: KeyMapAction;

  calculateBox() {
    return;
  }

  static COLORS: IGUIControlColors = {
    BORDER: new Color(1, 1, 1),
    BORDER_HOVER: new Color(1, 1, 1),
    BORDER_HIGHLIGHT: new Color(1, 1, 1),
    BORDER_HIGHLIGHT_HOVER: new Color(1, 1, 1),
    TEXT: new Color(1, 1, 1),
    TEXT_HIGHLIGHT: new Color(1, 1, 1),
    LOCKED: new Color(1, 0, 0),
  };

  id: number = 0;
  name: string;
  menu: GameMenu;
  control: GFFStruct;
  parent: GUIControl;
  scale: boolean;
  iniProperty: string = "";
  autoCalculatePosition: boolean = true;
  guiFont: GUIFont;

  dPadTarget: IDPadTarget = {
    up: undefined,
    down: undefined,
    left: undefined,
    right: undefined
  };

  anchor: Anchor = Anchor.None;

  offset: Vector2;
  worldPosition: Vector3;
  widget: GUIGroup;
  box: Box2;
  children: GUIControl[] = [];
  zOffset: number = 1;
  zIndex: number = 0;

  eventListeners: IGUIControlEventListeners = {
    click:      [],
    mouseIn:    [],
    mouseOut:   [],
    mouseDown:  [],
    rightMouseDown: [],
    mouseMove:  [],
    mouseUp:    [],
    hover:      []
  };

  defaultColor: Color;
  defaultHighlightColor: Color;
  defaultLockedColor: Color;

  /** Set when the mouse can pick this control's picture up. */
  drag?: IGUIDragSource;

  allowClick: boolean = true;
  private _disableSelection: boolean = false;
  /** Switched off: it can't be pointed at or pressed. Buttons and labels also change their text colour. */
  get disableSelection(): boolean {
    return this._disableSelection;
  }
  set disableSelection(value: boolean) {
    const changed = !!this._disableSelection !== !!value;
    this._disableSelection = !!value;
    if(changed) this.onEnabledChanged(!value);
  }

  /** The control was switched on or off. */
  onEnabledChanged(_enabled: boolean): void {}

  /** The text colour of a control that was just switched on or off. */
  protected applyEnabledTextColor(enabled: boolean): void {
    if(!this.text?.material || !this.defaultColor) return;
    const c = enabled ? this.defaultColor : guiTextPalette().switchedOff;
    this.setTextColor(c.r, c.g, c.b);
  }

  /** Overlay hover (swapBorderAndHighlightOnHover off): pulse the highlight's fill alone. */
  pulseHighlightFill: boolean = false;
  disableHover: boolean = false;
  /** When set on a list row, overrides GameMenu hover suppression for custom PROTOITEM presenters. */
  listRowSuppressGameMenuHover?: boolean;
  /**
   * List rows: when false, wrapped text does not mutate extent / trigger list relayout from {@link alignText}
   * (composite rows like inventory set this on the row root).
   */
  listRowAlignExtentToWrappedText = true;

  onClick?: Function;
  onMouseMove?: Function;
  onMouseDown?: Function;
  onMouseUp?: Function;
  onMouseIn?: Function;
  onMouseOut?: Function;
  onDrag?: Function;
  onDragEnd?: Function;
  onHover?: Function;

  onKeyUp?: (e: KeyboardEvent) => void;
  onKeyDown?: (e: KeyboardEvent) => void;

  /** Backing field for `pulsing` (enable / text pulse). */
  private _pulsing: boolean = false;
  /** SetPulsingAlpha edge flag (Draw bit for corners/edges). */
  runtimePulseEdge: boolean = false;
  /** SetPulsingAlpha fill flag (Draw bit for fill). */
  runtimePulseFill: boolean = false;
  pulse: number = 1;
  opacity: number = 1;
  /** Border alpha (edges and fill), e.g. 0.25 for an upgrade slot with nothing to install. */
  borderAlpha: number = 1;
  hover: boolean;
  swapBorderAndHighlightOnHover = true;

  /** Text pulse asked for by the menu or by a selected list row. */
  protected runtimePulseText = false;
  /** Text pulse while a button is pointed at or focused. */
  protected activePulseText = false;

  /**
   * Runtime pulse enable. Assigning true pulses edge + fill + text together;
   * use setPulsingAlpha for the border alone and setTextPulsing for the text.
   */
  get pulsing(): boolean {
    return this._pulsing;
  }
  set pulsing(value: boolean) {
    this._pulsing = !!value;
    this.runtimePulseEdge = this._pulsing;
    this.runtimePulseFill = this._pulsing;
    this.runtimePulseText = this._pulsing;
  }

  extent: IGUIControlExtent = {
    top: 0,
    left: 0,
    width: 0,
    height: 0
  };

  moveTo: IGUIControlMoveTo = {
    up: 0,
    down: 0,
    left: 0,
    right: 0
  }

  border: IGUIControlBorder;
  highlight: IGUIControlBorder;
  /** Single chrome drawable (frame + fill). Border/highlight are data only. */
  chrome: IGUIControlChrome;
  text: IGUIControlText;
  hasText: boolean;
  hasBorder: boolean;
  hasExtent: boolean;
  padding: number;
  objectParentId: number;
  objectParent: number;
  objectLocked: number;
  type: number;
  hasHighlight: boolean;
  hasMoveTo: any;
  borderEnabled: boolean;
  borderFillEnabled: boolean;
  highlightEnabled: boolean;
  highlightFillEnabled: boolean;
  hovering: boolean;
  anchorOffset: Vector2 = new Vector2(0, 0);
  editable: boolean;
  selected: boolean;
  onSelect: Function;

  userData: any = {};

  /** When true, the control will be rebuilt on the next update. */
  needsUpdate: boolean = false;

  /** Counts outstanding texture loads started by initTextures and subclass overrides. */
  private _pendingTextureCount: number = 0;

  /** True when all texture slots queued by this control have finished loading. */
  get isTextureReady(): boolean {
    return this._pendingTextureCount === 0;
  }

  /** Called when _pendingTextureCount reaches zero. Override in subclasses for sequenced secondary loads. */
  protected onTexturesReady(): void {
    this.invalidateListRtt();
  }

  /** Increment pending texture count before an enQueue; call this helper to decrement and fire onTexturesReady when done. */
  protected _beginTextureLoad(): void {
    this._pendingTextureCount++;
  }

  protected _endTextureLoad(): void {
    if (this._pendingTextureCount > 0) {
      this._pendingTextureCount--;
    }
    if (this._pendingTextureCount === 0) {
      this.onTexturesReady();
    }
  }

  constructor(menu: GameMenu, control: GFFStruct, parent: GUIControl|undefined, scale: boolean = false){

    this.menu = menu;
    this.control = control;
    this.parent = parent;
    this.scale = scale;

    this.offset = new Vector2();

    this.widget = new GUIGroup();
    this.widget.userData.control = this;
    freezeGuiObject(this.widget);

    this.worldPosition = new Vector3();
    this.box = new Box2(
      new Vector2(
        0,
        0
      ),
      new Vector2(
        0,
        0
      )
    );

    this.defaultColor = new Color(0.0, 0.658824, 0.980392);
    this.defaultHighlightColor = new Color(1, 1, 0);
    this.defaultLockedColor = new Color(1, 0, 0);

    if(GameState.GameKey == GameEngineType.TSL){
      this.defaultColor = new Color(0.10196078568697, 0.69803923368454, 0.549019634723663);
      this.defaultHighlightColor = new Color(0.7, 0.7, 0.6);
      this.defaultLockedColor = new Color(1, 0, 0);
    }

    this.allowClick = true;

    this.pulsing = false;
    this.pulse = 1;
    this.opacity = 1;
    this.hover = false;

    this.initObjects();
    this.initInputListeners();
    this.initProperties();
    this.initTextures();

  }

  initObjects(){
    //--------//
    // Extent
    //--------//

    this.extent = {
      top: 0,
      left: 0,
      width: 0,
      height: 0
    };

    //--------//
    // Border (data)
    //--------//

    this.border = {
      color: new Color(this.defaultColor),
      corner: '',
      edge: '',
      fill: {
        texture: '',
      },
      fillstyle: -1,
      dimension: 0,
      inneroffset: 0,
      inneroffsety: 0,
      pulsing: 0
    };

    //-----------//
    // Highlight (data)
    //-----------//

    this.highlight = {
      color: new Color(this.defaultHighlightColor),
      corner: '',
      edge: '',
      fill: {
        texture: '',
      },
      fillstyle: -1,
      dimension: 0,
      inneroffset: 0,
      inneroffsety: 0,
      pulsing: 0
    };

    //--------//
    // Chrome
    //--------//

    this.chrome = createGuiChrome();
    this.chrome.material.uniforms.diffuse.value = this.border.color;
    this.chrome.material.uniforms.highlightDiffuse.value = this.highlight.color;
    this.widget.add(this.chrome.mesh);

    //------//
    // Text
    //------//

    this.text = {
      color: new Color(this.defaultColor),
      font: '', //fnt_d16x16b
      strref: -1,
      text: '',
      alignment: 9, //9 //18 //17
      pulsing: 0,
      geometry: new GUITextGeometry(),
      mesh: undefined as unknown as GUIMesh<GUIMaterial>,
      material: undefined as unknown as GUIMaterial,
      texture: {} as OdysseyTexture,
    };

    this.text.material = new GUIMaterial();
    this.text.material.name = 'GUIText';
    this.text.material.uniforms.diffuse.value = this.text.color;
    this.text.mesh = createGuiMesh( this.text.material );
    this.text.mesh.frustumCulled = false;
    this.text.mesh.visible = false;
    this.text.mesh.userData.guiText = this.text;

    //--------//
    // MoveTo
    //--------//

    this.moveTo = {
      up: 0,
      down: 0,
      left: 0,
      right: 0
    };
  }

  setList(list: GUIListBox){
    this.list = list;
    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i];
      if (child && child !== list && child !== list.scrollbar) {
        child.setList(list);
      }
    }
  }

  /** Marks the owning {@link GUIListBox} RTT dirty after async border/highlight textures load. */
  invalidateListRtt(): void {
    let control: GUIControl | undefined = this;
    while (control) {
      if (control.list) {
        control.list.markListRttDirty();
        return;
      }
      control = control.parent as GUIControl | undefined;
    }
  }

  initInputListeners(){
    if(this.chrome?.mesh){
      this.chrome.mesh.name = 'GUIChrome';
      this.chrome.mesh.position.z = this.zOffset;
      this.chrome.mesh.renderOrder = this.getRenderOrder(GUI_CONTROL_RENDER_ORDER);
      commitGuiTransform(this.chrome.mesh);
      this.attachEventListenters( this.chrome.mesh );
    }

    if(this.text.mesh){
      this.text.mesh.name = 'GUIText';
      this.text.mesh.position.z = this.zOffset;
      this.text.mesh.renderOrder = this.getRenderOrder(GUI_CONTROL_RENDER_ORDER);
      commitGuiTransform(this.text.mesh);
      this.attachEventListenters( this.text.mesh );
    }

  }

  /**
   * Extra draw layer for this control and everything under it, added on top
   * of the menu's: an open drop-down list sits above the rest of its menu.
   */
  renderLayer: number = 0;

  /** Local GUI order + menu layer bias (overlays above parents) + any layer an ancestor sets. */
  getRenderOrder(local: number): number {
    let layer = 0;
    for(let control: GUIControl | undefined = this; control; control = control.parent){
      if(control.renderLayer){
        layer = control.renderLayer;
        break;
      }
    }
    return (this.menu?.renderOrderBias ?? 0) + layer + local;
  }

  /**
   * Re-apply chrome/text renderOrder after the menu bias changes.
   * Subclasses with extra meshes should override and call super.
   */
  refreshRenderOrder(){
    if(this.chrome?.mesh){
      this.chrome.mesh.renderOrder = this.getRenderOrder(GUI_CONTROL_RENDER_ORDER);
    }
    if(this.text?.mesh){
      this.text.mesh.renderOrder = this.getRenderOrder(GUI_CONTROL_RENDER_ORDER);
    }
    for(let i = 0, len = this.children.length; i < len; i++){
      this.children[i].refreshRenderOrder();
    }
  }

  attachEventListenters( object: GUINode ){
    if( object ){
      object.userData.isClickable = (e: any) => {
        return this.isClickable();
      };

      object.userData.onClick = (e: any) => {
        this.processEventListener('click', [e]);
      };

      object.userData.onMouseMove = (e: any) =>{
        this.processEventListener('mouseMove', [e]);
      }

      object.userData.onMouseDown = (e: any) => {
        this.processEventListener('mouseDown', [e]);
      };

      object.userData.onMouseUp = (e: any) => {
        this.processEventListener('mouseUp', [e]);
      };

      object.userData.onHover = (e: any) => {
        this.processEventListener('hover', [e]);
      };

      object.userData.getControl = () => {
        return this;
      }
    }
  }

  /** List-row extents must not mutate the shared PROTOITEM GFF template. */
  private shouldSkipExtentGffWriteback(): boolean {
    if (this.list || this.isProtoItem) {
      return true;
    }
    if (this.parent && BitWise.InstanceOfObject(this.parent, GUIControlTypeMask.GUIListBox)) {
      return true;
    }
    return false;
  }

  setExtentTop(top: number){
    this.extent.top = asExtentInt(top);
    if(!this.shouldSkipExtentGffWriteback() && this.control.hasField('EXTENT')){
      const extent = this.control.getFieldByLabel('EXTENT')?.getChildStructs()[0];
      if(extent){
        extent.getFieldByLabel('TOP')?.setValue(this.extent.top);
      }
    }
  }

  setExtentLeft(left: number){
    this.extent.left = asExtentInt(left);
    if(!this.shouldSkipExtentGffWriteback() && this.control.hasField('EXTENT')){
      const extent = this.control.getFieldByLabel('EXTENT')?.getChildStructs()[0];
      if(extent){
        extent.getFieldByLabel('LEFT')?.setValue(this.extent.left);
      }
    }
  }

  setExtentWidth(width: number){
    this.extent.width = asExtentInt(width);
    if(!this.shouldSkipExtentGffWriteback() && this.control.hasField('EXTENT')){
      const extent = this.control.getFieldByLabel('EXTENT')?.getChildStructs()[0];
      if(extent){
        extent.getFieldByLabel('WIDTH')?.setValue(this.extent.width);
      }
    }
  }

  setExtentHeight(height: number){
    this.extent.height = asExtentInt(height);
    if(!this.shouldSkipExtentGffWriteback() && this.control.hasField('EXTENT')){
      const extent = this.control.getFieldByLabel('EXTENT')?.getChildStructs()[0];
      if(extent){
        extent.getFieldByLabel('HEIGHT')?.setValue(this.extent.height);
      }
    }
  }

  setControlType(type: number){
    this.type = type;
    if(this.control.hasField('CONTROLTYPE')){
      this.control.getFieldByLabel('CONTROLTYPE')?.setValue(type);
    }else{
      this.control.addField(new GFFField(GFFDataType.INT, 'CONTROLTYPE', type));
    }
  }

  /**
   * Re-applies data from {@link control} after GFF edits in Forge (no full menu rebuild).
   * Safe to call after mutating fields on this control's `GFFStruct`.
   */
  syncFromGFFPartial(): void {
    this.initProperties();
    this.calculatePosition();
    this.resizeControl();
    if(this.hasText && this.text.texture){
      this.buildText();
    }
  }

  buildDefaultControl(){
    const borderColor = {
      x: this.defaultColor?.r ?? 1,
      y: this.defaultColor?.g ?? 1,
      z: this.defaultColor?.b ?? 1,
    };
    const highlightColor = {
      x: this.defaultHighlightColor?.r ?? 1,
      y: this.defaultHighlightColor?.g ?? 1,
      z: this.defaultHighlightColor?.b ?? 0,
    };
    return createGuiControlStruct({
      type: typeof this.type === "number" && this.type >= 0 ? this.type : GUIControlType.Panel,
      tag: "",
      parentTag: "",
      parentId: this.parent?.id ?? -1,
      id: 0,
      left: 0,
      top: 0,
      width: 0,
      height: 0,
      includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
      borderColor,
      highlightColor,
      textColor: borderColor,
      includeTypeNests: false,
    });
  }

  initProperties(){
    if(!(this.control instanceof GFFStruct)){
      this.control = this.buildDefaultControl();
    }

    const control = this.control;
    this.type = ( control.hasField('CONTROLTYPE') ? control.getFieldByLabel('CONTROLTYPE')?.getValue() : -1 );
    this.widget.name = this.name = ( control.hasField('TAG') ? control.getFieldByLabel('TAG')?.getValue() : -1 );
    this.id = ( control.hasField('ID') ? control.getFieldByLabel('ID')?.getValue() : -1 );
    this.objectLocked = ( control.hasField('Obj_Locked') ? control.getFieldByLabel('Obj_Locked')?.getValue() : -1 );
    this.objectParent = ( control.hasField('Obj_Parent') ? control.getFieldByLabel('Obj_Parent')?.getValue() : -1 );
    this.objectParentId = ( control.hasField('Obj_ParentID') ? control.getFieldByLabel('Obj_ParentID')?.getValue() : -1 );

    this.padding = ( control.hasField('PADDING') ? control.getFieldByLabel('PADDING')?.getValue() : 0 );

    //Extent — Load (ReadFieldINT)
    this.hasExtent = control.hasField('EXTENT');
    if(this.hasExtent){
      let extent = control.getFieldByLabel('EXTENT')?.getChildStructs()[0];
      if(extent){
        this.extent.top = asExtentInt(extent.getFieldByLabel('TOP')?.getValue());
        this.extent.left = asExtentInt(extent.getFieldByLabel('LEFT')?.getValue());
        this.extent.width = asExtentInt(extent.getFieldByLabel('WIDTH')?.getValue());
        this.extent.height = asExtentInt(extent.getFieldByLabel('HEIGHT')?.getValue());
      }
    }

    //Border
    this.hasBorder = control.hasField('BORDER');
    if(this.hasBorder){
      let border = control.getFieldByLabel('BORDER')?.getChildStructs()[0];
      if(border){
        // The layout's colour is used as it is; a border without one is white.
        const color = border.getFieldByLabel('COLOR')?.getVector();
        this.border.color.setRGB(color?.x ?? 1, color?.y ?? 1, color?.z ?? 1);
        this.chrome.material.uniforms.diffuse.value.set(this.border.color);
        this.chrome.material.uniforms.fillDiffuse.value.set(this.border.color);

        this.border.dimension = border.getFieldByLabel('DIMENSION')?.getValue() || 0;
        this.border.corner = border.getFieldByLabel('CORNER')?.getValue();
        this.border.edge = border.getFieldByLabel('EDGE')?.getValue();
        this.border.fill.texture = border.getFieldByLabel('FILL')?.getValue();
        this.border.fillstyle = border.getFieldByLabel('FILLSTYLE')?.getValue() || 0;
        this.border.inneroffset = this.border.inneroffsety = border.getFieldByLabel('INNEROFFSET')?.getValue() || 0;

        if(border.hasField('INNEROFFSETY'))
          this.border.inneroffsety = border.getFieldByLabel('INNEROFFSETY')?.getValue();

        this.border.pulsing = border.getFieldByLabel('PULSING')?.getValue() || 0;
      }

    }

    //Text
    this.hasText = control.hasField('TEXT');
    if(this.hasText){
      let text = control.getFieldByLabel('TEXT')?.getChildStructs()[0];
      if(text){
        this.text.font = text.getFieldByLabel('FONT')?.getValue();
        this.text.strref = text.getFieldByLabel('STRREF')?.getValue();
        this.text.text = ( text.hasField('TEXT') ? this.menu.gameStringParse(text.getFieldByLabel('TEXT')?.getValue()) : '' );
        if(this.text.text == ''){
          this.text.text = this.menu.gameStringParse(GameState.TLKManager.TLKStrings[this.text.strref]?.Value || '');
        }
        this.text.alignment = text.getFieldByLabel('ALIGNMENT')?.getValue();
          this.text.pulsing = text.getFieldByLabel('PULSING')?.getValue() || 0;

        this.text.font = fontForSize(this.text.font);

        if(text.hasField('COLOR')){
          let color = text.getFieldByLabel('COLOR')?.getVector();
          if(color) this.text.color.setRGB(color.x, color.y, color.z)
        }

        if(typeof this.text.color === 'undefined'){
          this.text.color = this.defaultColor.clone();
        }
      }
    }

    //Highlight
    this.hasHighlight = control.hasField('HILIGHT');
    if(this.hasHighlight){
      let highlight = control.getFieldByLabel('HILIGHT')?.getChildStructs()[0];
      if(highlight){
        const color = highlight.getFieldByLabel('COLOR')?.getVector();
        this.highlight.color.setRGB(color?.x ?? 1, color?.y ?? 1, color?.z ?? 1);

        this.highlight.dimension = highlight.getFieldByLabel('DIMENSION')?.getValue() || 0;
        this.highlight.corner = highlight.getFieldByLabel('CORNER')?.getValue() || '';
        this.highlight.edge = highlight.getFieldByLabel('EDGE')?.getValue() || '';
        this.highlight.fill.texture = highlight.getFieldByLabel('FILL')?.getValue() || '';
        this.highlight.fillstyle = highlight.getFieldByLabel('FILLSTYLE')?.getValue() || 0;
        this.highlight.inneroffset = this.highlight.inneroffsety = highlight.getFieldByLabel('INNEROFFSET')?.getValue() || 0;

        if(highlight.hasField('INNEROFFSETY'))
          this.highlight.inneroffsety = highlight.getFieldByLabel('INNEROFFSETY')?.getValue();

        this.highlight.pulsing = highlight.getFieldByLabel('PULSING')?.getValue() || 0;
        this.chrome.material.uniforms.highlightDiffuse.value.copy(this.highlight.color);
      }
    }

    //Moveto — Load (IDs into panel controls; resolved later)
    this.hasMoveTo = control.hasField('MOVETO');
    if(this.hasMoveTo){
      let moveTo = control.getFieldByLabel('MOVETO')?.getChildStructs()[0];
      if(moveTo){
        this.moveTo.down = moveTo.getFieldByLabel('DOWN')?.getValue() ?? 0;
        this.moveTo.left = moveTo.getFieldByLabel('LEFT')?.getValue() ?? 0;
        this.moveTo.right = moveTo.getFieldByLabel('RIGHT')?.getValue() ?? 0;
        this.moveTo.up = moveTo.getFieldByLabel('UP')?.getValue() ?? 0;
      }
    }
  }

  initTextures(){

    const enqueueChrome = (name: string, slot: GUIChromeMapSlot, onReady?: (texture: OdysseyTexture) => void) => {
      if(!name) return;
      this._beginTextureLoad();
      TextureLoader.enQueue(name, this.chrome.material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
        if(!texture){
          bindChromeTexture(this.chrome.material, slot, null);
          this.syncChromeEnableFlags();
          this._endTextureLoad();
          return;
        }
        texture.needsUpdate = true;
        bindChromeTexture(this.chrome.material, slot, texture);
        onReady?.(texture);
        this.syncChromeEnableFlags();
        // GetBorderDim falls back to edge/corner image size when DIMENSION is 0.
        // Rebuild chrome (and let subclasses remeasure) once that size is known.
        const isFrameSlot =
          slot === 'edgeMap' || slot === 'cornerMap' ||
          slot === 'highlightEdgeMap' || slot === 'highlightCornerMap';
        const dimField = slot.startsWith('highlight') ? this.highlight.dimension : this.border.dimension;
        if(isFrameSlot && !(dimField > 0)){
          this.resizeControl();
          this.onChromeTextureLoaded();
        }
        this._endTextureLoad();
      }, undefined, slot);
    };

    // Enable chrome layers from GFF texture names immediately (do not wait on async load,
    // and do not clear frame when only one of edge/corner is empty).
    this.borderEnabled = !!(this.border.edge || this.border.corner);
    this.borderFillEnabled = !!this.border.fill.texture;
    this.highlightEnabled = !!(this.highlight.edge || this.highlight.corner);
    this.highlightFillEnabled = !!this.highlight.fill.texture;

    //--------//
    // Border
    //--------//

    if(this.border.edge != ''){
      enqueueChrome(this.border.edge, 'edgeMap');
    }else{
      bindChromeTexture(this.chrome.material, 'edgeMap', null);
    }

    if(this.border.corner != ''){
      enqueueChrome(this.border.corner, 'cornerMap');
    }else{
      bindChromeTexture(this.chrome.material, 'cornerMap', null);
    }

    if(this.border.fill.texture != ''){
      enqueueChrome(this.border.fill.texture, 'fillMap', (texture) => {
        if(this.border.fillstyle !== FILL_TILED) return;
        this.fillTile = fillTileSize(texture);
        this.resizeControl();
      });
    }else{
      bindChromeTexture(this.chrome.material, 'fillMap', null);
    }

    //-----------//
    // Highlight
    //-----------//

    if(this.highlight.edge != ''){
      enqueueChrome(this.highlight.edge, 'highlightEdgeMap');
    }else{
      bindChromeTexture(this.chrome.material, 'highlightEdgeMap', null);
    }

    if(this.highlight.corner != ''){
      enqueueChrome(this.highlight.corner, 'highlightCornerMap');
    }else{
      bindChromeTexture(this.chrome.material, 'highlightCornerMap', null);
    }

    if(this.highlight.fill.texture != ''){
      enqueueChrome(this.highlight.fill.texture, 'highlightFillMap');
    }else{
      bindChromeTexture(this.chrome.material, 'highlightFillMap', null);
    }

    this.syncChromeEnableFlags();

    //------//
    // Text
    //------//

    this.loadFont();
  }

  /** K1's small fonts option: change to the other size of this control's font. */
  updateFontSize(){
    const font = fontForSize(this.text.font);
    if(font !== this.text.font){
      this.text.font = font;
      this.loadFont();
    }
    for(const child of this.children) child.updateFontSize();
  }

  /** Give the control another font than its layout's. Returns the font it had. */
  setFont(font: string): string {
    const field = this.control.getFieldByLabel('TEXT')?.getChildStructs()[0]?.getFieldByLabel('FONT');
    const former = field?.getValue() ?? this.text.font;
    field?.setValue(font);
    this.text.font = fontForSize(font);
    this.loadFont();
    return former;
  }

  protected loadFont(){
    if(this.text.font != ''){
      this.text.material.visible = false;
      this._beginTextureLoad();
      TextureLoader.enQueue(this.text.font, this.text.material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
        if(!texture){
          console.log('initTextures', this.text.font, texture);
          this._endTextureLoad();
          return;
        }

        texture.needsUpdate = true;
        this.text.texture = texture;
        this.text.material.uniforms.map.value = texture;
        this.text.material.uniforms.diffuse = { value: this.text.color };
        this.text.material.alphaTest = 0;
        this.text.material.depthTest = false;
        this.text.material.depthWrite = false;
        this.text.material.transparent = true;
        this.text.material.needsUpdate = true;
        this.guiFont = new GUIFont(texture);
        this.onFontTextureLoaded();
        this.text.material.visible = true;
        this._endTextureLoad();
      });
    }else{
      this.text.material.visible = false;
    }

  }

  isClickable(){
    return (this.eventListeners['click'].length || this.onClick) && this.isVisible() && !this.disableSelection;
  }

  /**
   * GetIsSelectable — mouse hover / click targets are
   * navigable controls (buttons, etc.), not decorative labels (LBLH_*, slot
   * icon LBL_INV_*). Labels only qualify when they actually have click handlers.
   */
  receivesGuiMouseHover(): boolean {
    if(!this.isVisible() || this.disableHover || this.disableSelection){
      return false;
    }
    if(BitWise.InstanceOfObject(this, GUIControlTypeMask.GUILabel)){
      return this.isClickable();
    }
    return this.allowClick || this.editable || this.isClickable();
  }

  isVisible(){
    return this.widget.visible;
  }

  mouseOver: boolean = false;
  /** A row of a list whose rows are picked by clicking them; pointing at one does nothing but show its tooltip. */
  private isClickPickedRow(): boolean {
    return !!this.list && this.parent === this.list && !this.list.shouldHoverSelect();
  }

  onHoverOut(){
    if(this.isClickPickedRow()){
      this.mouseOver = false;
      this.setTooltipVisible(false);
      return;
    }
    this.hover = false;
    this.mouseOver = false;
    if(this.disableSelection || this.disableHover){
      return;
    }

    if(typeof this.onMouseOut === 'function')
      this.onMouseOut();

    this.applyChromeHoverState(false);
    this.processEventListener('mouseOut');
    this.setTooltipVisible(false);
    this.list?.markListRttDirty?.();
  }

  /** `silent` restores a highlight without the hover sound. */
  onHoverIn(silent: boolean = false){
    this.mouseOver = true;
    if(this.isClickPickedRow()) return;
    if(this.disableSelection || this.disableHover){
      this.hover = false;
      return;
    }

    if(!this.hover && typeof this.onHover === 'function')
      this.onHover();

    this.hover = true;

    if(typeof this.onMouseIn === 'function')
      this.onMouseIn();

    this.applyChromeHoverState(true);

    if(this.isClickable() && !silent){
      GameState.guiAudioEmitter.playSoundFireAndForget('gui_scroll');
    }

    this.processEventListener('hover');
    this.processEventListener('mouseIn');
    this.list?.markListRttDirty?.();

    // this.setTooltipVisible(true);
  }

  /** Drive chrome hovered/hoverMode uniforms from control hover state. */
  protected applyChromeHoverState(hovered: boolean){
    if(!this.chrome?.material) return;
    const u = this.chrome.material.uniforms;
    u.hoverMode.value = this.swapBorderAndHighlightOnHover
      ? GUI_HOVER_MODE_SWAP
      : GUI_HOVER_MODE_OVERLAY;
    const hasHighlightAssets = this.highlight.edge != '' || this.highlight.fill.texture != '';
    if(hovered){
      if(this.swapBorderAndHighlightOnHover){
        u.hovered.value = hasHighlightAssets ? 1 : 0;
      }else{
        u.hovered.value = 1;
      }
      if(hasHighlightAssets){
        // Use GFF HILIGHT COLOR (e.g. K1 saveload ~off-white), not engine default yellow.
        u.highlightDiffuse.value.copy(this.highlight.color);
      }
    }else{
      u.hovered.value = 0;
    }
    this.syncChromeEnableFlags();
    this.chrome.material.uniformsNeedUpdate = true;
  }

  protected syncChromeEnableFlags(){
    if(!this.chrome?.material) return;
    const u = this.chrome.material.uniforms;
    const hovered = u.hovered.value > 0.5;
    const swap = this.swapBorderAndHighlightOnHover;
    let enableFrame: number;
    let enableFill: number;
    if(hovered && swap){
      enableFrame = this.highlightEnabled ? 1 : 0;
      enableFill = this.highlightFillEnabled ? 1 : 0;
    }else{
      enableFrame = this.borderEnabled ? 1 : 0;
      enableFill = this.borderFillEnabled ? 1 : 0;
    }
    const flagsChanged = u.enableFrame.value !== enableFrame || u.enableFill.value !== enableFill;
    if(flagsChanged){
      u.enableFrame.value = enableFrame;
      u.enableFill.value = enableFill;
    }
    if(this.chrome.mesh){
      const drawChrome = enableFrame !== 0 || enableFill !== 0;
      if(this.chrome.mesh.visible !== drawChrome){
        this.chrome.mesh.visible = drawChrome;
        if(!drawChrome){
          RenderPerfStats.noteGuiEmptyDrawSkipped();
        }
      }
    }
  }

  /** Hide text mesh when geometry has no indices (Spector empty draws). */
  protected syncTextMeshVisibility(){
    if(!this.text?.mesh) return;
    const count = this.text.geometry?.indexCount ?? 0;
    const show = count > 0;
    if(this.text.mesh.visible !== show){
      this.text.mesh.visible = show;
      if(!show){
        RenderPerfStats.noteGuiEmptyDrawSkipped();
      }
    }
  }

  onFontTextureLoaded(){
    this.buildText();
    if (this.list) {
      this.invalidateListRtt();
    }
  }

  /**
   * Called when a border/hilight edge or corner texture finishes loading and
   * DIMENSION was 0 (GetBorderDim texture-size fallback). Default
   * rebuilds chrome via the caller; subclasses may remeasure extents.
   */
  protected onChromeTextureLoaded(): void {
    // no-op — MessageItem re-syncs LabelHilight row height
  }

  resizeControl(){

    try{
      this.buildChrome();
    }catch(e: any){
      //Must not have a border
    }

  }

  createControl(){

    if(this.widget?.parent){
      this.widget.parent.remove(this.widget);
    }

    //if(this.parent === undefined){
    // this.widget.add(this.menu.backgroundSprite);
    //}

    this.buildChrome();
    this.applyChromeHoverState(false);

    this._onCreate();
    //Calculate the widget screen position
    this.calculatePosition();
    this.buildChildren();

    //Load any textures in the queue
    TextureLoader.LoadQueue();
    return this.widget;

  }

  buildChildren(){

    if(!(this.menu))
      return false;

    if(!(this.menu.tGuiPanel.control instanceof GFFStruct))
      return false;

    if(this.menu.tGuiPanel.control.hasField('CONTROLS')){
      let children = this.menu.tGuiPanel.control.getFieldByLabel('CONTROLS')?.getChildStructs() || [];

      for(let i = 0; i < children.length; i++){
        let childParent = ( children[i].hasField('Obj_Parent') ? children[i].getFieldByLabel('Obj_Parent')?.getValue() : '' );
        if(childParent == this.name){

          const control: GUIControl = this.menu.factory.FromStruct(children[i], this.menu, this, this.scale);

          control.zIndex = this.zIndex+1;

          this.children.push(control);

          let _cWidget = control.createControl();
          _cWidget.position.z = control.zIndex;
          commitGuiTransform(_cWidget);

          //this.widget.add(_cWidget);
          this.menu.tGuiPanel.widget.add(_cWidget);

        }
      }

    }
  }

  reattach(parent: GUIControl){
    if(typeof this.parent != 'undefined'){
      this.parent.widget.remove(this.widget);
    }

    this.parent = parent;
    this.parent.widget.add(this.widget);
  }

  getControl(){
    return this.widget;
  }

  hide(){
    this.widget.visible = false;
  }

  show(){
    this.updateWorldPosition();
    this.widget.visible = true;
  }

  /**
   * Whether this control needs continuous opacity animation.
   * pulses only via GFF PULSING / SetPulsingAlpha — not hover or selected alone.
   */
  wantsPulseAnimation(): boolean {
    return !!(
      this._pulsing ||
      this.runtimePulseEdge ||
      this.runtimePulseFill ||
      this.runtimePulseText ||
      this.activePulseText ||
      (this.border.pulsing | 0) ||
      (this.highlight.pulsing | 0) ||
      (this.text.pulsing | 0)
    );
  }

  /**
   * (enable, pulseEdge, pulseFill).
   * Edge/fill map to Draw bits (GFF PULSING bit0 / bit1). Prefer this when edge and
   * fill must differ (HUD icons are fill-only; key-capture is both). The text
   * stays steady: see setTextPulsing.
   */
  setPulsingAlpha(
    enable: boolean | number,
    pulseEdge: boolean | number = true,
    pulseFill: boolean | number = true,
  ){
    const on = !!enable;
    this._pulsing = on;
    this.runtimePulseEdge = on && !!pulseEdge;
    this.runtimePulseFill = on && !!pulseFill;
    this.runtimePulseText = false;
  }

  /** Pulse the text alone, leaving the border as it is. */
  setTextPulsing(enable: boolean){
    this.runtimePulseText = !!enable;
  }

  update(delta: number){
    if(this.pulseHighlightFill && this.chrome?.material){
      this.chrome.material.uniforms.highlightFillOpacity.value = GameState.MenuManager.pulseOpacity;
    }
    // : m_fPulsingAlpha when enable + edge/fill bits set.
    // GFF PULSING → SetPulsingAlpha(nonzero, bit0, bit1): bit0 = edges/corners, bit1 = fill.
    // Runtime flags from `pulsing = true` / setPulsingAlpha; GFF bits still apply.
    const borderFlags = this.border.pulsing | 0;
    const highlightFlags = this.highlight.pulsing | 0;
    const textFlags = this.text.pulsing | 0;
    // Next to no control pulses.
    const pulses = (borderFlags | highlightFlags | textFlags) !== 0 || this._pulsing || this.runtimePulseEdge || this.runtimePulseFill;
    const hovered = pulses && this.chrome?.material?.uniforms?.hovered?.value > 0.5;
    const swap = this.swapBorderAndHighlightOnHover;
    const useHighlightPulse = hovered && swap;
    const pulseEdge =
      this.runtimePulseEdge ||
      !!((useHighlightPulse ? highlightFlags : borderFlags) & 1);
    const pulseFill =
      this.runtimePulseFill ||
      !!((useHighlightPulse ? highlightFlags : borderFlags) & 2);
    const pulseText = this.runtimePulseText || (this.activePulseText && !this.disableSelection) || !!textFlags;

    if(pulseEdge || pulseFill || pulseText){
      const pulseAlpha = GameState.MenuManager.pulseOpacity;
      const solidAlpha = 1;

      if(this.chrome?.material){
        this.chrome.material.uniforms.edgeOpacity.value = (pulseEdge ? pulseAlpha : solidAlpha) * this.borderAlpha;
        this.chrome.material.uniforms.fillOpacity.value = (pulseFill ? pulseAlpha : solidAlpha) * this.borderAlpha;
        this.chrome.material.uniforms.opacity.value = 1;
        this.chrome.material.uniformsNeedUpdate = true;
      }

      if(this.text.material){
        this.text.material.uniforms.opacity.value = pulseText ? pulseAlpha : solidAlpha;
      }
    }else{
      this.resetPulse();
    }

    this.syncChromeEnableFlags();

    let len = this.children.length;
    for(let i = 0; i < len; i++){
      this.children[i].update(delta);
    }

    this.updateTooltip(delta);
    // The box changed size after its text was cut to fit.
    if(this.text.lines && this.placedHeight !== this.extent.height) this.placeText();
  }

  /** Show the tooltip once the pointer has rested here for a second, or at once with the tooltip key held. */
  private updateTooltip(delta: number){
    if(!this.mouseOver){
      this.tooltipWatching = false;
      this.tooltipTimer = 0;
      return;
    }
    if(!this.tooltipWatching){
      this.tooltipWatching = true;
      this.tooltipTimer = 0;
      this.tooltipPresses = TooltipGate.presses;
      this.tooltipWheelTurns = TooltipGate.wheelTurns;
    }
    if(this.tooltipWheelTurns !== TooltipGate.wheelTurns){
      this.tooltipWheelTurns = TooltipGate.wheelTurns;
      this.tooltipTimer = 0;
      this.setTooltipVisible(false);
      // Scrolling a list also lifts the hold a press put on its rows.
      if(this.list) this.tooltipPresses = TooltipGate.presses;
    }
    if(this.tooltipPresses !== TooltipGate.presses){
      this.tooltipTimer = 0;
      this.setTooltipVisible(false);
      return;
    }
    if(GameState.Mode === EngineMode.FREELOOK){
      this.setTooltipVisible(false);
      return;
    }
    this.tooltipTimer += 1000 * delta;
    if(this.tooltipTimer > (TooltipGate.instant ? 0 : TOOLTIP_DELAY_MS) && this.tooltipText != '' && tooltipsEnabled()){
      this.setTooltipVisible(true);
    }
  }

  resetPulse(){
    // Every idle control, every frame: write only what differs.
    const chrome = this.chrome?.material;
    if(chrome){
      const u = chrome.uniforms, alpha = this.borderAlpha;
      if(u.edgeOpacity.value !== alpha || u.fillOpacity.value !== alpha || u.opacity.value !== 1){
        u.edgeOpacity.value = alpha;
        u.fillOpacity.value = alpha;
        u.opacity.value = 1;
        chrome.uniformsNeedUpdate = true;
      }
    }

    const text = this.text.material;
    if(text){
      const u = text.uniforms;
      if(u.opacity.value !== 1) u.opacity.value = 1;
      if(u.diffuse.value !== this.text.color){
        u.diffuse.value = this.text.color;
        text.needsUpdate = true;
      }
    }

    if(this.disableSelection || this.disableHover){
      this.applyChromeHoverState(false);
    }
  }

  setHovering(bState: boolean = false){
    this.hovering = bState;
  }

  hideBorder(){
    this.borderEnabled = false;
    this.borderFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  showBorder(){
    this.borderEnabled = !!(this.border.edge || this.border.corner);
    this.borderFillEnabled = !!this.border.fill.texture;
    this.syncChromeEnableFlags();
  }

  hideHighlight(){
    if(this.chrome?.material){
      this.chrome.material.uniforms.hovered.value = 0;
      this.chrome.material.uniformsNeedUpdate = true;
    }
    this.syncChromeEnableFlags();
  }

  showHighlight(){
    if(this.chrome?.material){
      this.chrome.material.uniforms.hovered.value = 1;
      this.chrome.material.uniforms.highlightDiffuse.value.copy(this.highlight.color);
      this.chrome.material.uniformsNeedUpdate = true;
    }
    this.highlightEnabled = !!(this.highlight.edge || this.highlight.corner);
    this.highlightFillEnabled = !!this.highlight.fill.texture;
    this.syncChromeEnableFlags();
  }

  hideFill(){
    this.borderFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  showFill(){
    this.borderFillEnabled = !!this.border.fill.texture;
    this.syncChromeEnableFlags();
  }

  hideHighlightFill(){
    this.highlightFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  showHighlightFill(){
    this.highlightFillEnabled = !!this.highlight.fill.texture;
    this.syncChromeEnableFlags();
  }

  setBorderColor(r = 1, g = 1, b = 1){
    this.border.color.setRGB(r, g, b);
    this.chrome.material.uniforms.diffuse.value.setRGB(r, g, b);
    this.chrome.material.uniformsNeedUpdate = true;
  }

  setHighlightColor(r = 1, g = 1, b = 1){
    this.highlight.color.setRGB(r, g, b);
    this.chrome.material.uniforms.highlightDiffuse.value.setRGB(r, g, b);
    this.chrome.material.uniformsNeedUpdate = true;
  }

  setChromeOpacity(edgeAlpha: number, fillAlpha?: number){
    if(!this.chrome?.material) return;
    this.chrome.material.uniforms.edgeOpacity.value = edgeAlpha;
    this.chrome.material.uniforms.fillOpacity.value = fillAlpha ?? edgeAlpha;
    this.chrome.material.uniformsNeedUpdate = true;
  }

  setTextColor(r = 1, g = 1, b = 1){
    //0.0, 0.658824, 0.980392
    this.text.color.setRGB(r, g, b);
    this.text.material.uniforms.diffuse.value = this.text.color;
    this.text.material.needsUpdate = true;
  }

  /*setText(text = '', renderOrder){
    //0.0, 0.658824, 0.980392
    if(typeof this.text.geometry != 'undefined'){
      this.text.geometry.update(text);
    }
  }*/

  /**
   * @deprecated Fill is a chrome region, not a separate mesh. Prefer setFillTexture /
   * setFillOpaque / setChromeBlending / markChromeNeedsUpdate. Still returns chrome.mesh
   * for legacy mesh-transform callers (e.g. timing bar).
   */
  getFill(): GUIMesh<GUIMaterial> {
    return this.chrome.mesh;
  }

  /**
   * Solid vs alpha GUI fill. Chrome must stay on the transparent pass —
   * renderPassGUI composites with needsSwap:false over the prior color
   * buffer, and opaque/NoBlending meshes are dropped there (PORTCUST /
   * mainmenu LBL_3DView went black when transparent was forced false).
   */
  setFillOpaque(opaque: boolean){
    if(!this.chrome?.material) return;
    this.chrome.material.transparent = true;
    this.chrome.material.visible = true;
    if(this.chrome.material.uniforms?.fillOpacity){
      this.chrome.material.uniforms.fillOpacity.value = 1;
    }
    // opaque=true: NormalBlending solid RTT; false: keep default blending
    // for alpha PNGs. Both remain transparent=true for the GUI pass.
    if(opaque){
      this.chrome.material.blending = 1;
    }
    this.chrome.material.needsUpdate = true;
  }

  setChromeBlending(mode: number){
    if(!this.chrome?.material) return;
    this.chrome.material.blending = mode;
    this.chrome.material.needsUpdate = true;
  }

  markChromeNeedsUpdate(){
    if(!this.chrome?.material) return;
    this.chrome.material.needsUpdate = true;
    this.chrome.material.uniformsNeedUpdate = true;
  }

  setHighlightFillTexture(map: OdysseyTexture){
    if(!isOdysseyTexture(map)){
      map = TextureLoader.textures.get('fx_static');
    }

    bindChromeTexture(this.chrome.material, 'highlightFillMap', isOdysseyTexture(map) ? map : null);
    this.highlightFillEnabled = isOdysseyTexture(map);
    this.syncChromeEnableFlags();
  }

  setFillColor(r = 1, g = 1, b = 1){
    this.chrome.material.uniforms.fillDiffuse.value.setRGB(r, g, b);
    this.chrome.material.uniformsNeedUpdate = true;
  }

  getFillTexture(){
    return this.chrome.material.uniforms.fillMap.value;
  }

  setFillTexture(map: OdysseyTexture){

    if(!isOdysseyTexture(map)){
      map = TextureLoader.textures.get('fx_static');
    }

    bindChromeTexture(this.chrome.material, 'fillMap', isOdysseyTexture(map) ? map : null);
    if(this.fillTile){
      this.fillTile = undefined;
      this.resizeControl();
    }
    this.borderFillEnabled = isOdysseyTexture(map);
    this.syncChromeEnableFlags();
  }

  /**
   * Bind a GUI render target (a view the GUI renderer draws itself) as the
   * fill, by its texture name. No texture object is involved.
   */
  setFillTarget(name: string){
    const uniforms = this.chrome.material.uniforms;
    uniforms.fillMap.value = { name };
    uniforms.hasFillMap.value = 1;
    this.chrome.material.uniformsNeedUpdate = true;
    this.borderFillEnabled = true;
    this.syncChromeEnableFlags();
  }

  getFillTextureName(){
    return this.border.fill.texture;
  }

  clearFillTexture(){
    // An empty action slot is cleared every frame.
    const u = this.chrome?.material?.uniforms;
    if(this.border.fill.texture === '' && this.highlight.fill.texture === ''
      && this.borderFillEnabled === false && this.highlightFillEnabled === false
      && (!u || (u.fillMap?.value === null && u.highlightFillMap?.value === null && u.hasFillMap?.value === 0 && u.hasHighlightFillMap?.value === 0))){
      this.syncChromeEnableFlags();
      return;
    }
    this.border.fill.texture = '';
    this.highlight.fill.texture = '';
    if(this.chrome?.material){
      bindChromeTexture(this.chrome.material, 'fillMap', null);
      bindChromeTexture(this.chrome.material, 'highlightFillMap', null);
    }
    this.borderFillEnabled = false;
    this.highlightFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  /** Take the border's fill away, leaving the highlight's as it is. */
  clearBorderFill(){
    this.border.fill.texture = '';
    this.borderFillEnabled = false;
    if(this.chrome?.material){
      bindChromeTexture(this.chrome.material, 'fillMap', null);
    }
    this.syncChromeEnableFlags();
  }

  async setFillTextureName(
    name = '',
    bUpdateHighlight = true,
    opts?: { transparent?: boolean },
  ): Promise<OdysseyTexture | void> {
    this.border.fill.texture = name;
    this.borderFillEnabled = !!name.length;
    if(!name.length){
      this.clearFillTexture();
      return;
    }

    if(bUpdateHighlight) this.highlightFillEnabled = true;
    if(bUpdateHighlight) this.highlight.fill.texture = name;
    this._beginTextureLoad();
    return new Promise<OdysseyTexture | void>((resolve) => {
      TextureLoader.enQueue(name, this.chrome.material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
        if(this.border.fill.texture !== name){
          // Another one was asked for meanwhile and may have come first; show that one.
          this._endTextureLoad();
          resolve(texture);
          this.restoreFillTexture();
          return;
        }
        this.setFillTexture(texture);
        if(bUpdateHighlight) this.setHighlightFillTexture(texture);
        if(opts?.transparent !== undefined){
          this.setFillOpaque(!opts.transparent);
        }
        this._endTextureLoad();
        resolve(texture);
      }, undefined, 'fillMap');
    });
  }

  /** Puts the wanted texture back after a late one took its place. */
  private restoreFillTexture(): void {
    const name = this.border.fill.texture;
    if(!name){
      this.clearFillTexture();
      return;
    }
    TextureLoader.enQueue(name, this.chrome.material, TextureType.TEXTURE, (texture: OdysseyTexture) => {
      if(this.border.fill.texture === name) this.setFillTexture(texture);
      else this.restoreFillTexture();
    }, undefined, 'fillMap');
  }

  setMaterialTexture(material: IUniformMaterial, texture: OdysseyTexture|null){
    if(!isUniformMaterial(material))
      return false;

    if(texture == undefined)
      texture = null;

    // Chrome materials use named map slots; map material identity to the fill slot.
    if(material === this.chrome?.material){
      bindChromeTexture(material, 'fillMap', texture);
      this.borderFillEnabled = isOdysseyTexture(texture);
      this.syncChromeEnableFlags();
      return true;
    }

    TextureLoader.assignMaterialTexture(material, texture, 'map');

    if(isOdysseyTexture(texture)){
      material.visible = true;
      material.uniforms.opacity.value = 1;
      material.defines.USE_UV = '';
      material.defines.USE_MAP = '';
    }else{
      material.visible = false;
    }

    material.needsUpdate = true;
    material.uniformsNeedUpdate = true;
    material.visible = isOdysseyTexture(texture);
    return true;
  }

  /**
   * Vertically flip the chrome fill (action-panel down arrows, etc.).
   * Odyssey-gui chrome samples fill maps with raw vUv, so this sets the
   * fillFlipY uniform rather than texture.repeat (which the shader ignores).
   */
  flipY(flip = true){
    const u = this.chrome?.material?.uniforms;
    if(u?.fillFlipY){
      u.fillFlipY.value = flip ? 1 : 0;
      this.chrome.material.uniformsNeedUpdate = true;
    }
  }

  /**
   * Centered Y-up UI mouse as ints (same space as widget.position / box).
   */
  getCenteredUIMouseInt(): { x: number; y: number } {
    const vpW = asExtentInt(ResolutionManager.getViewportWidth());
    const vpH = asExtentInt(ResolutionManager.getViewportHeight());
    return {
      x: asExtentInt(Mouse.positionViewportInt.x) - truncDiv(vpW, 2),
      y: truncDiv(vpH, 2) - asExtentInt(Mouse.positionViewportInt.y),
    };
  }

  /**
   * Centered UI mouse in the menu panel's unscaled space, where `box` lives.
   * List boxes and rows are tested against this so a scaled menu (TSL menus
   * grow to fill the viewport) still picks the row under the cursor.
   */
  getPanelSpaceUIMouseInt(): { x: number; y: number } {
    const ui = this.getCenteredUIMouseInt();
    const root = this.menu?.tGuiPanel?.widget?.position;
    return unscaleCenteredUI(ui.x, ui.y, root?.x ?? 0, root?.y ?? 0, this.menu?.scale ?? 1);
  }

  private panelSpaceBox?: Box2;

  /**
   * This control's box in the menu panel's unscaled space, the space
   * {@link getPanelSpaceUIMouseInt} returns. Built from the widget's current
   * world position: `box` is in screen space once the menu has been scaled
   * (any updateBounds after the scale), but unscaled when it was last built
   * before it, so list picking cannot rely on it.
   */
  getPanelSpaceBox(): Box2 {
    const out = this.panelSpaceBox ??= new Box2(new Vector2(), new Vector2());
    const world = this.widget.getWorldPosition(_panelBoxWorld);
    const root = this.menu?.tGuiPanel?.widget?.position;
    const center = unscaleCenteredUI(world.x, world.y, root?.x ?? 0, root?.y ?? 0, this.menu?.scale ?? 1);
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    out.min.set(center.x - truncDiv(w, 2), center.y - truncDiv(h, 2));
    out.max.set(center.x + centeredExtentMax(w), center.y + centeredExtentMax(h));
    return out;
  }

  /**
   * Panel-local mouse (top-left Y-down ints) for this control's menu root panel.
   *
   * Matches our GUI projection: panel design rect is centered in the viewport
   * (and optionally scaled / offset on the root widget). This is GetLocalMouseCoords
   * with CenterInViewport when UseExtentOffset is set; letterbox path when cleared.
   *
   * `tGuiPanel.offset` (MenuTop offset.y=198, CharGen offset.x/y, …) moves the widget in
   * centered Y-up space; subtract it here so hitCheckMouseLocal extents track the translate.
   */
  getPanelLocalMouse(): { x: number; y: number } {
    const panel = this.menu?.tGuiPanel;
    const extent = panel?.extent ?? this.extent;
    const flags = this.menu?.panelCoordFlags ?? (
      GUIPanelCoordFlags.UseExtentOffset | GUIPanelCoordFlags.CenterInViewport
    );
    const vpW = asExtentInt(ResolutionManager.getViewportWidth());
    const vpH = asExtentInt(ResolutionManager.getViewportHeight());
    const offsetX = asExtentInt(panel?.offset?.x ?? 0);
    const offsetY = asExtentInt(panel?.offset?.y ?? 0);

    // 640×480 letterbox path (bit0 clear)
    if ((flags & GUIPanelCoordFlags.UseExtentOffset) === 0) {
      return applyPanelOffsetToLetterboxLocal(
        getLocalMouseCoords(
          extent,
          Mouse.positionViewportInt.x,
          Mouse.positionViewportInt.y,
          vpW,
          vpH,
          flags,
          GameState.GameKey,
        ),
        offsetX,
        offsetY,
      );
    }

    // Inverse of centered (and scaled) GUI projection → panel-local ints
    let { x: uiX, y: uiY } = this.getCenteredUIMouseInt();
    const scale = this.menu?.scale ?? 1;
    if (scale !== 0 && scale !== 1) {
      uiX = asExtentInt(uiX / scale);
      uiY = asExtentInt(uiY / scale);
    }

    return panelLocalFromCenteredUI(uiX, uiY, extent, offsetX, offsetY);
  }

  /**
   * HitCheckMouse — inclusive int AABB.
   * List rows store extents in list viewport-local space (HitCheckMouseLocal).
   * Row mouse is derived from the list world/UI box so viewport-docked lists
   * (dialog LB_REPLIES) still pick correctly when extent.left/top are not panel-local.
   * Nested children of a list row keep parent-local extents — compose with ancestor
   * row extents before HitCheckMouseLocal (feat/power skill-flow slots).
   * Anchored HUD controls are viewport-pinned; test their integer world box instead.
   *
   * Nested Obj_Parent children may extend outside this control's AABB (abchrgen /
   * skchrgen: STR_POINTS_BTN → STR_PLUS_BTN / STR_LBL). HitCheckMouse
   * walks a flat panel control list, so those children are tested directly.
   * With a nested children tree, treat descendant hits as a hit on this control so
   * {@link getActiveControls} can recurse into the branch and prefer the child.
   */
  hitCheckMouse(localX: number, localY: number): boolean {
    if (this.list) {
      const list = this.list;
      const ui = this.getPanelSpaceUIMouseInt();
      const listBox = list.getPanelSpaceBox();
      const listLocal = listLocalFromWorldBox(
        ui.x,
        ui.y,
        listBox.min.x,
        listBox.min.y,
        listBox.max.y,
      );
      const origin = list.getViewportOrigin();
      const vx = listLocal.x - origin.x;
      const vy = listLocal.y - origin.y;

      // Nested under a list row: extent is parent-local, not list-viewport-local.
      if (this.parent && this.parent !== list) {
        let left = asExtentInt(this.extent.left);
        let top = asExtentInt(this.extent.top);
        let ancestor: GUIControl | undefined = this.parent;
        while (ancestor && ancestor !== list) {
          left += asExtentInt(ancestor.extent.left);
          top += asExtentInt(ancestor.extent.top);
          ancestor = ancestor.parent;
        }
        return hitCheckMouseLocal(
          {
            left,
            top,
            width: asExtentInt(this.extent.width),
            height: asExtentInt(this.extent.height),
          },
          vx,
          vy,
        );
      }

      return hitCheckMouseLocal(this.extent, vx, vy);
    }
    if (this.anchor && this.anchor !== Anchor.None) {
      const ui = _pickMouse ?? this.getCenteredUIMouseInt();
      return hitCheckMouseWorldBox(
        ui.x,
        ui.y,
        this.box.min.x,
        this.box.min.y,
        this.box.max.x,
        this.box.max.y,
      );
    }
    if (hitCheckMouseLocal(this.extent, localX, localY)) {
      return true;
    }
    for (let i = 0, len = this.children.length; i < len; i++) {
      if (this.children[i].hitCheckMouse(localX, localY)) {
        return true;
      }
    }
    return false;
  }

  calculatePosition(){
    if(!this.autoCalculatePosition || this.list)
      return;

    let parentExtent = { width: this.menu.width, height: this.menu.height };

    if( this.parent && this.parent != this.menu.tGuiPanel && !this.scale){
      parentExtent = this.menu.tGuiPanel.extent;
      const parentW = asExtentInt(parentExtent.width);
      const parentH = asExtentInt(parentExtent.height);
      const posX = asExtentInt(this.extent.left) - truncDiv(parentW - asExtentInt(this.extent.width), 2);
      const posY = asExtentInt(this.extent.top) - truncDiv(parentH - asExtentInt(this.extent.height), 2);

      this.widget.position.x = asExtentInt(this.offset.x + posX);
      this.widget.position.y = asExtentInt(-posY + this.offset.y);
      commitGuiTransform(this.widget);

      this.updateBounds();
      return;
    }

    const parentW = asExtentInt(parentExtent.width);
    const parentH = asExtentInt(parentExtent.height);
    const centered = extentToCenteredPosition(this.extent, parentW, parentH);
    this.anchorOffset = new Vector2(centered.x, centered.y);

    // Anchored offsets are in panel-local space, which the panel widget scales by
    // menu.scale. Express the viewport in that space so each anchor corner stays
    // pinned to the screen edge and the control scales in place around it.
    const menuScale = this.menu?.scale || 1;
    const vpW = asExtentInt(ResolutionManager.getViewportWidth() / menuScale);
    const vpH = asExtentInt(ResolutionManager.getViewportHeight() / menuScale);
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    const left = asExtentInt(this.extent.left);
    const top = asExtentInt(this.extent.top);
    // HUD right/bottom dock previously hardcoded 800×600; use panel design size (often 800×600).
    const designW = parentW > 0 ? parentW : GUI_DESIGN_WIDTH;
    const designH = parentH > 0 ? parentH : GUI_DESIGN_HEIGHT;

    // Auto-dock HUD controls from design-canvas quadrants (no magic quatX=25).
    if(this.scale && this.anchor == Anchor.None){
      if(!(left == 0 && top == 0)){
        const cx = left + truncDiv(w, 2);
        const cy = top + truncDiv(h, 2);
        const midX = truncDiv(designW, 2);
        const midY = truncDiv(designH, 2);
        const bandLeft = truncDiv(designW, 3);
        const bandRight = designW - truncDiv(designW, 3);
        const isTop = cy < midY;
        let horiz: 'left' | 'center' | 'right';
        if(cx >= bandLeft && cx < bandRight){
          horiz = 'center';
        }else if(cx < midX){
          horiz = 'left';
        }else{
          horiz = 'right';
        }
        if(isTop){
          this.anchor = horiz === 'left' ? Anchor.TopLeft
            : horiz === 'center' ? Anchor.TopCenter
            : Anchor.TopRight;
        }else{
          this.anchor = horiz === 'left' ? Anchor.BottomLeft
            : horiz === 'center' ? Anchor.BottomCenter
            : Anchor.BottomRight;
        }
      }
    }

    switch(this.anchor){
      case Anchor.TopLeft:
        this.anchorOffset.x = -truncDiv(vpW, 2) + truncDiv(w, 2) + left;
        this.anchorOffset.y = truncDiv(vpH, 2) - (top + truncDiv(h, 2));
      break;
      case Anchor.TopCenter:
        this.anchorOffset.y = truncDiv(vpH, 2) - (top + truncDiv(h, 2));
      break;
      case Anchor.TopRight:
        this.anchorOffset.x = truncDiv(vpW, 2) + truncDiv(w, 2) + (left - designW);
        this.anchorOffset.y = truncDiv(vpH, 2) - (top + truncDiv(h, 2));
      break;
      case Anchor.BottomLeft:
        this.anchorOffset.x = -truncDiv(vpW, 2) + truncDiv(w, 2) + left;
        this.anchorOffset.y = -(truncDiv(vpH, 2) - (designH - top) + truncDiv(h, 2));
      break;
      case Anchor.BottomCenter:
        this.anchorOffset.y = -(truncDiv(vpH, 2) - (designH - top) + truncDiv(h, 2));
      break;
      case Anchor.BottomRight:
        this.anchorOffset.x = truncDiv(vpW, 2) + truncDiv(w, 2) + (left - designW);
        this.anchorOffset.y = -(truncDiv(vpH, 2) - (designH - top) + truncDiv(h, 2));
      break;
      case Anchor.User: {
        this.anchorOffset.x = -truncDiv(vpW, 2) + left + truncDiv(w, 2);
        this.anchorOffset.y = truncDiv(vpH, 2) - top - truncDiv(h, 2);
      } break;
      default:
      break;
    }

    // The menu panel's own position is in screen space, outside its scale, while
    // its offset and extent are design units (mouse picking divides them back out).
    const rootScale = this.menu?.tGuiPanel === this ? menuScale : 1;
    this.widget.position.x = asExtentInt((this.anchorOffset.x + this.offset.x) * rootScale);
    this.widget.position.y = asExtentInt((this.anchorOffset.y + this.offset.y) * rootScale);
    commitGuiTransform(this.widget);

    this.updateBounds();
    this.boundsUpdated = true;
  }

  /**
   * Clear hover on this control and descendants (occluded sibling subtrees).
   */
  clearHoverTree(){
    // With nothing lit in the menu there is nothing to unlight.
    if(this.menu?.activeControls?.length !== 0){
      // While the pad or the keys drive focus, the cursor position must not unlight it.
      const padFocusHeld = this.menu?.selectedControl === this && this.menu.isFocusHeld();
      if(!padFocusHeld){
        this.menu?.setWidgetHoverActive(this, false);
      }
    }
    for(let i = 0; i < this.children.length; i++){
      this.children[i].clearHoverTree();
    }
  }

  /**
   * HitCheckMouse — walk children reverse (topmost
   * first) and return only the first hit branch. Overlapping siblings do not both
   * receive hover/click.
   */
  getActiveControls(panelLocalX?: number, panelLocalY?: number){

    if(!this.widget.visible)
      return [];

    let localX = panelLocalX;
    let localY = panelLocalY;
    if (localX === undefined || localY === undefined) {
      const local = this.getPanelLocalMouse();
      localX = local.x;
      localY = local.y;
    }

    // One reading of the mouse for all of them: only this loop runs meanwhile.
    const topmost = this.findTopmostHitChild(localX, localY);

    let controls: GUIControl[] = [];
    for(let i = 0; i < this.children.length; i++){
      const control = this.children[i];
      if(i === topmost){
        if(control.receivesGuiMouseHover() || control.editable){
          controls.push(control);
        }
        controls = controls.concat( control.getActiveControls(localX, localY) );
      }else{
        // Miss or occluded — clear mouse hover. Sticky LBLH_* (direct onHoverIn,
        // not in activeControls) are left alone by setWidgetHoverActive(false).
        control.clearHoverTree();
      }
    }

    return controls;
  }

  /** The child under the mouse that hover goes to (see selectTopmostHitChildIndex), or -1. */
  private findTopmostHitChild(localX: number, localY: number): number {
    const children = this.children, count = children.length;
    if(!count) return -1;
    const childHit: boolean[] = new Array(count);
    const childSelectable: boolean[] = new Array(count);
    _pickMouse = this.getCenteredUIMouseInt();
    try{
      for(let i = 0; i < count; i++){
        const child = children[i];
        // Whether it can be hovered only matters where the mouse is on it.
        childSelectable[i] = (childHit[i] = child.hitCheckMouse(localX, localY)) && child.receivesGuiMouseHover();
      }
    }finally{
      _pickMouse = null;
    }
    return selectTopmostHitChildIndex(childHit, childSelectable);
  }

  updateBounds(){
    const worldPosition = _boundsWorld;
    const w = asExtentInt(this.extent.width);
    const h = asExtentInt(this.extent.height);
    if(this.list){
      worldPosition.copy(this.parent.widget.position);
      // RTT content is drawn on list.targetMesh, which may be shifted for the scrollbar
      const rtt = (this.list as any).targetMesh as GUINode | undefined;
      const ox = asExtentInt(rtt?.position?.x ?? 0);
      const oy = asExtentInt(rtt?.position?.y ?? 0);
      const wx = asExtentInt(this.widget.position.x);
      const wy = asExtentInt(this.widget.position.y);
      const px = asExtentInt(worldPosition.x);
      const py = asExtentInt(worldPosition.y);
      this.box.min.x = wx - truncDiv(w, 2) + px + ox;
      this.box.min.y = wy - truncDiv(h, 2) + py + oy;
      this.box.max.x = wx + centeredExtentMax(w) + px + ox;
      this.box.max.y = wy + centeredExtentMax(h) + py + oy;

      for(let i = 0; i < this.children.length; i++){
        this.children[i].updateBounds();
      }
    }else{
      this.widget.getWorldPosition(worldPosition);
      const scale = this.menu?.scale ?? 1;
      const bw = asExtentInt(w * scale);
      const bh = asExtentInt(h * scale);
      const cx = asExtentInt(worldPosition.x);
      const cy = asExtentInt(worldPosition.y);
      this.box.min.set(cx - truncDiv(bw, 2), cy - truncDiv(bh, 2));
      this.box.max.set(cx + centeredExtentMax(bw), cy + centeredExtentMax(bh));
    }
  }

  updateScale(){
    this.updateBounds();
    for(let i = 0; i < this.children.length; i++){
      if(this.children[i] instanceof GUIControl)
        this.children[i].updateScale();
    }
  }

  /** calculatePosition brought the bounds up to date itself. */
  private boundsUpdated = false;

  recalculate(){
    this.boundsUpdated = false;
    this.calculatePosition();
    if(!this.boundsUpdated) this.updateBounds();
    for(let i = 0; i < this.children.length; i++){
      this.children[i].recalculate();
    }
  }

  getControlExtent(){
    let parentExtent = { width: this.menu.width, height: this.menu.height };

    let left = asExtentInt(this.extent.left) - truncDiv(asExtentInt(parentExtent.width) - asExtentInt(this.extent.width), 2);
    let top = -asExtentInt(this.extent.top) + truncDiv(asExtentInt(parentExtent.height) - asExtentInt(this.extent.height), 2);

    // SetExtent: only shift content left when scrollbar is on the left
    const shrinkWidth = asExtentInt(this.getShrinkWidth());
    if (shrinkWidth && this.flipLeft()) {
      left += shrinkWidth;
    }

    return {
      top: top,
      left: left,
      width: asExtentInt(this.extent.width),
      height: asExtentInt(this.extent.height),
    };
  }

  /**
   * Text layout box — sets GUI text extent from border GetInnerExtent
   * (Label/EditBox). Buttons / hilight-labels use the
   * intersection of border + hilight GetInnerExtent (SetExtent).
   * Both rects are centered on the control, so intersecting sizes is enough.
   */
  getInnerSize(){
    const ew = asExtentInt(this.extent.width);
    const eh = asExtentInt(this.extent.height);

    const borderInner = borderInnerExtent({
      width: ew,
      height: eh,
      dimension: this.getBorderSize(),
      innerOffset: asExtentInt(this.border.inneroffset || 0),
      innerOffsetY: asExtentInt(this.border.inneroffsety ?? this.border.inneroffset ?? 0),
    });

    if(this.hasHighlight){
      const hilightInner = borderInnerExtent({
        width: ew,
        height: eh,
        dimension: this.getHighlightSize(),
        innerOffset: asExtentInt(this.highlight.inneroffset || 0),
        innerOffsetY: asExtentInt(this.highlight.inneroffsety ?? this.highlight.inneroffset ?? 0),
      });
      return {
        width: Math.min(borderInner.width, hilightInner.width),
        height: Math.min(borderInner.height, hilightInner.height),
      };
    }

    return borderInner;
  }

  getOuterSize(){
    let extent = this.getControlExtent();
    return {
      top: extent.top,
      left: extent.left,
      width: extent.width,
      height: extent.height
    };
  }

  flipLeft(): boolean {
    if(BitWise.InstanceOfObject(this, GUIControlTypeMask.GUIListBox) && (this as any).isScrollBarLeft()){
      return true;
    }
    return false;
  }

  /** A zero scale is not invertible; apply only after int layout math. */
  private static readonly MESH_EPS = 1e-5;

  private meshSize(n: number): number {
    return n > 0 ? n : GUIControl.MESH_EPS;
  }

  /**
   * Center-fill image size — Draw fill pass.
   *
   * Draw sizes the fill to the hole inside the corner/edge tiles (w−2·dim × h−2·dim),
   * not GetInnerExtent. INNEROFFSET expands text/viewport only ({@link getInnerSize});
   * applying it here made thick-border fills (e.g. character BTN_AUTO) cover the frame.
   * Uses the same clamped chrome frame dim as the border quads so fill shrinks when
   * the frame grows, and becomes 0 when the frame consumes the control.
   * Scrollbar shrink (listbox SetExtent) is subtracted after, separately.
   */
  getFillExtent(){
    const extent = this.getControlExtent();
    const shrinkWidth = asExtentInt(this.getShrinkWidth());
    const ew = asExtentInt(this.extent.width);
    const eh = asExtentInt(this.extent.height);
    const dim = clampFrameDim(this.getChromeFrameSize(), ew, eh);

    const hole = borderInnerExtent({
      width: ew,
      height: eh,
      dimension: dim,
      innerOffset: 0,
      applyInnerOffset: false,
    });

    // Scrollbar shrink (listbox SetExtent) is content-width only, applied after.
    const width = Math.max(0, hole.width - shrinkWidth);
    const height = Math.max(0, hole.height);

    return {
      top: extent.top,
      left: extent.left,
      // Logical 0 when frame consumes the hole (mesh eps applied only at geometry build).
      width,
      height,
    };
  }

  getBorderSize(){
    const u = this.chrome?.material?.uniforms;
    return odysseyBorderDim(
      this.border.dimension || 0,
      chromeTextureGuiSize(u?.edgeMap?.value),
      chromeTextureGuiSize(u?.cornerMap?.value),
    );
  }

  getHighlightSize(){
    const u = this.chrome?.material?.uniforms;
    return odysseyBorderDim(
      this.highlight.dimension || 0,
      chromeTextureGuiSize(u?.highlightEdgeMap?.value),
      chromeTextureGuiSize(u?.highlightCornerMap?.value),
    );
  }

  /**
   * Frame thickness for the single chrome mesh.
   * When idle border has no edge/corner (K1 saveload buttons) but highlight does,
   * use highlight DIMENSION so hover boxlines are sized correctly. Otherwise take
   * the max so both visual states fit the same geometry. Clamped to half the
   * control so oversized dims leave fill=0 and the frame takes remaining space.
   */
  getChromeFrameSize(){
    return clampFrameDim(
      chromeFrameDimension(
        this.getBorderSize(),
        this.getHighlightSize(),
        !!(this.border.edge || this.border.corner),
        !!(this.highlight.edge || this.highlight.corner),
      ),
      this.extent.width,
      this.extent.height,
    );
  }

  getShrinkWidth() {
    let shrinkWidth = 0;
    if(BitWise.InstanceOfObject(this, GUIControlTypeMask.GUIListBox)){
      const lb = this as any;
      // SetExtent: content width -= scrollbar.extent.width only
      if (lb.scrollbar?.extent?.width) {
        shrinkWidth = lb.scrollbar.extent.width;
      }
    }
    return shrinkWidth;
  }

  /**
   * Border edge/corner quads in widget-local space (ints).
   * Draw uses int left/top/width/height.
   */
  getBorderExtent(side: string){
    return this.getFrameExtent(side, this.getBorderSize());
  }

  getHighlightExtent(side: string){
    return this.getFrameExtent(side, this.getHighlightSize());
  }

  /** Frame quads for the shared chrome mesh (may use highlight dim — see {@link getChromeFrameSize}). */
  getChromeFrameExtent(side: string){
    return this.getFrameExtent(side, this.getChromeFrameSize());
  }

  private getFrameExtent(side: string, frameSize: number){
    const shrinkWidth = asExtentInt(this.getShrinkWidth());
    const ew = asExtentInt(this.extent.width);
    const eh = asExtentInt(this.extent.height);
    const dim = clampFrameDim(frameSize, ew, eh);

    let innerW = Math.max(0, ew - dim);
    if(BitWise.InstanceOfObject(this, GUIControlTypeMask.GUIProtoItem)){
      innerW = Math.min(ew, innerW);
    }

    const extent = borderSideExtent({
      width: ew,
      height: eh,
      dimension: dim,
      side,
      shrinkWidth,
      innerW,
    });

    return {
      top: extent.top,
      left: extent.left + (this.flipLeft() ? shrinkWidth : 0),
      width: this.meshSize(extent.width),
      height: this.meshSize(extent.height)
    };
  }

  /** Size of the picture a tiled fill repeats. */
  private fillTile?: { width: number; height: number };

  /** Build the single chrome mesh (8 frame quads + fill) with shared ring seams. */
  buildChrome(){
    const ew = asExtentInt(this.extent.width);
    const eh = asExtentInt(this.extent.height);
    const dim = this.getChromeFrameSize();
    const shrink = asExtentInt(this.getShrinkWidth());

    // Rings shrink from the right; fillOffset is baked into outerR (no extra X nudge).
    // flipLeft: translate the whole mesh so the missing strip sits on the left.
    this.chrome.quads = chromeWorldQuadsFromRings(ew, eh, dim, shrink, 0);
    if(this.fillTile) this.chrome.quads = tileFillQuads(this.chrome.quads, this.fillTile.width, this.fillTile.height);
    if(this.chrome.mesh){
      this.chrome.mesh.position.z = this.zOffset;
      this.chrome.mesh.position.x = this.flipLeft() ? shrink : 0;
      commitGuiTransform(this.chrome.mesh);
    }
  }

  /** Control heights kept free beside the text; 0 leaves the layout's width. */
  protected textRoom = 0;

  /** Make the control wide enough for its text and `heights` of its own height, growing to the right. */
  growToText(heights: number){
    this.textRoom = heights;
    if(this.text.texture) this.buildText();
  }

  private fitWidthToText(){
    if(!this.textRoom || !this.guiFont) return;
    const width = this.guiFont.getWordWidth(this.text.text) + this.textRoom * this.extent.height;
    if(width <= this.extent.width) return;
    this.setExtentWidth(width);
    this.resizeControl();
    this.calculatePosition();
  }

  buildText(){
    if(!this.text.texture)
      return;
    this.fitWidthToText();

    if(this.text.mesh.parent)
      this.text.mesh.parent.remove(this.text.mesh);

    this.widget.add(this.text.mesh);

    let texture = this.text.texture;
    texture.flipY = false;
    texture.needsUpdate = true;

    if(this.text.text != '' || (this.text.strref != 0 && typeof GameState.TLKManager.TLKStrings[this.text.strref] != 'undefined'))
      this.updateTextGeometry(this.text.text != '' ? this.menu.gameStringParse(this.text.text) : this.menu.gameStringParse(GameState.TLKManager.TLKStrings[this.text.strref].Value));
    else{
      // Nothing to draw: an empty layout hides the text mesh.
      this.text.layout = this.text.geometry.layout = { positions: new Float32Array(0), uvs: new Float32Array(0), indices: new Uint16Array(0) };
      this.text.geometry.computeBoundingBox();
    }
    this.syncTextMeshVisibility();

  }

  getCharPositions(char: number){
    return {
      ul: this.text.texture.txi.upperleftcoords[char],
      lr: this.text.texture.txi.lowerrightcoords[char]
    }
  }

  setTextAlignment(alignment: number){
    this.text.alignment = alignment;
    if(this.control.hasField('TEXT')){
      this.control.getFieldByLabel('TEXT')?.getFieldByLabel('ALIGNMENT')?.setValue(alignment);
    }else{
      this.control.addField(new GFFField(GFFDataType.INT, 'ALIGNMENT', alignment));
    }
  }

  updateTextGeometry(text: string){

    if(!isOdysseyTexture(this.text.texture))
      return;

    if(this.guiFont){
      this.text.layout = this.guiFont.buildGeometry(this.text.geometry, this.text.text, this.text.alignment, this.getInnerSize().width);
      this.alignText();
    }

    if(this.text.geometry && this.text.geometry.boundingBox){
      this.text.geometry.boundingBox.getSize(this.textSize);
    }
    this.syncTextMeshVisibility();

  }

  /** Draw the text with a black outline. */
  setTextOutline(outline: boolean){
    this.text.outline = outline;
  }

  textSize: Vector3 = new Vector3(0, 0, 0);

  alignText(){
    this.placeText();

    // ProtoItem rows (e.g. Messages dialog list) wrap text like Labels; without this, extent.height stays at
    // the single-line template height and list rows overlap after buildGeometry.
    if(
      this.listRowAlignExtentToWrappedText &&
      BitWise.InstanceOfObject(this.parent, GUIControlTypeMask.GUIListBox) &&
      this.list &&
      (this.type == GUIControlType.Label || this.type == GUIControlType.ProtoItem)
    ){
      this.extent.height = asExtentInt(this.textSize.y);
      this.resizeControl();
      this.list.relayoutAfterRowHeightChange();
    }

  }

  /** The control's height when its text was last placed. */
  private placedHeight: number = 0;

  /** Position the laid-out text in the control's inner box by its alignment (no re-measure). */
  placeText(){
    if(this.text.geometry && this.text.geometry.boundingBox){
      this.text.geometry.boundingBox.getSize(this.textSize);
    }
    this.text.mesh.position.z = this.zOffset;

    const innerSize = this.getInnerSize();
    const innerW = asExtentInt(innerSize.width);
    const innerH = asExtentInt(innerSize.height);
    const textH = asExtentInt(this.textSize.y);

    // Horizontal alignment is handled in GUIFont; origin sits at left edge of inner box.
    this.text.mesh.position.x = -truncDiv(innerW, 2);

    const vertical = this.text.alignment & GUIControlAlignment.VerticalMask;
    switch(vertical){
      case GUIControlAlignment.VerticalTop:
        this.text.mesh.position.y = truncDiv(innerH, 2);
      break;
      case GUIControlAlignment.VerticalCenter:
        this.text.mesh.position.y = truncDiv(textH, 2);
      break;
      case GUIControlAlignment.VerticalBottom:
        this.text.mesh.position.y = -truncDiv(innerH, 2) + textH;
      break;
    }

    // Lists cut their rows off themselves.
    this.placedHeight = this.extent.height;
    const lineStep = this.guiFont?.lineStep ?? 0;
    const lines = this.parent && BitWise.InstanceOfObject(this.parent, GUIControlTypeMask.GUIListBox) ? null
      : visibleTextLines(this.guiFont?.builtLines?.length ?? 0, lineStep, innerH, vertical);
    this.text.lines = lines ? this.guiFont.glyphRange(lines.first, lines.end) : undefined;
    if(lines) this.text.mesh.position.y = truncDiv(innerH, 2) - lines.top + lines.first * lineStep;
    commitGuiTransform(this.text.mesh);
  }

  disableBorder(){
    this.borderEnabled = false;
    this.syncChromeEnableFlags();
  }

  disableBorderFill(){
    this.borderFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  disableHighlight(){
    this.highlightEnabled = false;
    this.syncChromeEnableFlags();
  }

  disableHighlightFill(){
    this.highlightFillEnabled = false;
    this.syncChromeEnableFlags();
  }

  enableBorder(){
    this.borderEnabled = true;
    this.syncChromeEnableFlags();
  }

  enableBorderFill(){
    this.borderFillEnabled = true;
    this.syncChromeEnableFlags();
  }

  enableHighlight(){
    this.highlightEnabled = true;
    this.syncChromeEnableFlags();
  }

  enableHighlightFill(){
    this.highlightFillEnabled = true;
    this.syncChromeEnableFlags();
  }

  disableTextAlignment(){
    this.text.alignment = 0;
  }

  getRendererSize(){
    return {width: GameState.ResolutionManager.getViewportWidth(), height: GameState.ResolutionManager.getViewportHeight()};
  }

  setKeymapAction(action: KeyMapAction){
    this.keymapAction = action;
    return this;
  }

  /** Played when the mouse clicks this control; empty for controls that make their own sound. */
  clickSound: string = 'gui_click';

  tooltipText: string = '';
  tooltipTimer: number = 0;
  tooltipVisible: boolean = false;
  /** Pointed at since the last update, and the mouse presses and wheel turns there had been by then. */
  private tooltipWatching: boolean = false;
  private tooltipPresses: number = 0;
  private tooltipWheelTurns: number = 0;
  setTooltipText(text: string){
    const isChanged = text !== this.tooltipText;
    this.tooltipText = text;
    if(isChanged && this.tooltipVisible) GameState.MenuManager.MenuToolTip.changeText(this.getTooltip(), this);
    return this;
  }

  /** The tooltip with the key its action is on now, if it has one. */
  getTooltip(): string {
    const action = this.keymapAction ? KeyMapper.Actions[this.keymapAction] : undefined;
    if(!action || !hasKeyName(action.language0)) return this.tooltipText;
    return `${this.tooltipText} : ${keyDisplayName(action.language0)}`;
  }

  setTooltipVisible(visible: boolean){
    const isChanged = this.tooltipVisible != visible;
    this.tooltipVisible = visible;
    if(this.tooltipVisible && isChanged){
      GameState.MenuManager.MenuToolTip.showToolTip(this.getTooltip(), Mouse.positionViewport.x, Mouse.positionViewport.y, this);
    }else if(!this.tooltipVisible && isChanged){
      GameState.MenuManager.MenuToolTip.hide();
    }
    return this;
  }

  setText(str: any = '', renderOrder = GUI_CONTROL_RENDER_ORDER){
    if(typeof str != 'string')
      str = str.toString();

    str = str.trim();

    let oldText = this.text.text;
    this.text.text = this.menu.gameStringParse(str);

    if(typeof this.text.geometry !== 'object')
      this.buildText();

    if(this.text.mesh){
      this.text.mesh.renderOrder = this.getRenderOrder(renderOrder);
    }

    if(oldText != this.text.text && typeof this.text.geometry === 'object'){
      //console.log('updateText', this.text.text);
      this.updateTextGeometry(this.text.text);
    }

    if(this.text.geometry && this.text.geometry.boundingBox){
      this.text.geometry.boundingBox.getSize(this.textSize);
    }

  }

  getText(){
    return this.text.text;
  }

  /**
   * Left and right edges of the drawn text, in the same space as `box`, or
   * undefined when the control shows no text.
   */
  getTextSpanX(): { min: number; max: number } | undefined {
    const mesh = this.text?.mesh;
    const geometry = this.text?.geometry;
    if(!mesh?.visible || !geometry || !(geometry.indexCount > 0)) return undefined;
    geometry.computeBoundingBox?.();
    const bb = geometry.boundingBox;
    if(!bb || !(bb.max.x > bb.min.x)) return undefined;
    const width = asExtentInt(this.extent.width);
    if(!(width > 0)) return undefined;
    const scale = (this.box.max.x - this.box.min.x) / width;
    const center = (this.box.min.x + this.box.max.x) / 2;
    const sx = mesh.scale?.x ?? 1;
    return {
      min: center + (mesh.position.x + bb.min.x * sx) * scale,
      max: center + (mesh.position.x + bb.max.x * sx) * scale,
    };
  }

  getTextSize(){
    this.text.geometry.computeBoundingBox();
    this.text.geometry.boundingBox.getSize(this.textSize);
    return this.textSize;
  }

  /**
   * The height the text needs: its own, and one more pixel for a font under
   * 16 pixels tall.
   */
  getIdealHeight(): number {
    if(!this.text?.geometry || !this.guiFont){
      return 0;
    }
    this.getTextSize();
    const lineCount = this.guiFont.builtLines?.length ?? 0;
    if(lineCount < 1){
      return 0;
    }
    const h = asExtentInt(this.textSize.y);
    return this.guiFont.height < 16 ? h + 1 : h;
  }

  _onCreate(){
    //Dummy Method
  }

  getHintText(){
    if(this.text.strref != 0 && typeof GameState.TLKManager.TLKStrings[this.text.strref+1] != 'undefined'){
      return GameState.TLKManager.TLKStrings[this.text.strref].Value;
    }else{
      return '';
    }
  }

  //Add an event listener
  addEventListener(name: string = '', callback?: (event: GUIControlEvent, ...args: any) => void){
    if(typeof callback === 'function'){
      if(this.eventListeners.hasOwnProperty(name)){
        (this.eventListeners as any)[name].push(callback);
      }
    }
    return this;
  }

  //Remove an event listener
  removeEventListener(name: string = '', callback?: Function){

    if(this.eventListeners.hasOwnProperty(name)){
      if(typeof callback === 'function'){
        //Remove this specific callback from the event listener
        let cbIndex = (this.eventListeners as any)[name].indexOf(callback);
        if(cbIndex > -1){
          (this.eventListeners as any)[name].splice(cbIndex, 1);
        }
      }else{
        //Remove all callbacks for this listener
        (this.eventListeners as any)[name] = [];
      }
    }
    return this;

  }

  //Process an event listener
  processEventListener(name = '', args: any[] = []){
    let processed = false;

    const event = GUIControlEventFactory.generateEventObject();
    event.data = args;

    if(!args.length){
      args = [event];
    }else{
      args = [event, ...args];
    }

    if(this.eventListeners.hasOwnProperty(name)){
      let len = (this.eventListeners as any)[name].length;
      for(let i = 0; i < len; i++){
        if(typeof (this.eventListeners as any)[name][i] === 'function'){
          processed = true;
          (this.eventListeners as any)[name][i].apply(null, args);
        }
      }
    }
    return processed;
  }

  click(){
    if(this.disableSelection){
      return;
    }

    this.processEventListener('click');
  }

  /**
   * SetMoveToControl — stores a resolved neighbor pointer
   * (or clears the link). Before panel resolve, GFF MOVETO IDs live in {@link moveTo}.
   */
  setMoveToControl(direction: string, control?: GUIControl){
    if(typeof direction == 'string'){
      direction = direction.toLowerCase();
    }

    const target = (control instanceof GUIControl) ? control : undefined;
    switch(direction){
      case 'up':
        this.dPadTarget.up = target;
      break;
      case 'down':
        this.dPadTarget.down = target;
      break;
      case 'left':
        this.dPadTarget.left = target;
      break;
      case 'right':
        this.dPadTarget.right = target;
      break;
    }
  }

  /** GetMoveToControl — neighbor pointer after resolve. */
  getMoveToControl(direction: string): GUIControl | undefined {
    if(typeof direction == 'string'){
      direction = direction.toLowerCase();
    }
    switch(direction){
      case 'up': return this.dPadTarget.up;
      case 'down': return this.dPadTarget.down;
      case 'left': return this.dPadTarget.left;
      case 'right': return this.dPadTarget.right;
      default: return undefined;
    }
  }

  /** @deprecated Prefer {@link setMoveToControl}. */
  setDPadTarget(direction = '', control: GUIControl){
    this.setMoveToControl(direction, control);
  }

  /**
   * Input handling for D-pad / arrow keys.
   * Follows resolved MoveTo neighbors and activates via the parent menu.
   */
  directionalNavigate(direction = ''){
    if(typeof direction == 'string'){
      direction = direction.toLowerCase();
    }
    if(direction !== 'up' && direction !== 'down' && direction !== 'left' && direction !== 'right'){
      return;
    }

    let next = this.getMoveToControl(direction);

    // Skip non-focusable / hidden neighbors (clears bit 0x8 to keep walking).
    while(next && (!next.isVisible() || next.disableSelection)){
      next = next.getMoveToControl(direction);
    }

    if(!next || next === this){
      return;
    }

    this.menu?.setActiveControl(next);
  }

  onINIPropertyAttached(){
    //Stub
  }

  attachINIProperty(key = ''){
    let property = key;
    if(property){
      this.iniProperty = property;
      this.onINIPropertyAttached();
    }
  }

  updateWorldPosition(){

    let pos = this.widget.position.clone();
    let parent = this.parent;
    while(parent instanceof GUIControl){
      pos.add(parent.widget.position);
      parent = parent.parent;
    }
    this.worldPosition = pos;
    return pos;

  }

  bounds(positions: number[] = []) {
    let count = positions.length / itemSize
    box.min[0] = positions[0]
    box.min[1] = positions[1]
    box.max[0] = positions[0]
    box.max[1] = positions[1]

    for (let i = 0; i < count; i++) {
      let x = positions[i * itemSize + 0]
      let y = positions[i * itemSize + 1]
      box.min[0] = Math.min(x, box.min[0])
      box.min[1] = Math.min(y, box.min[1])
      box.max[0] = Math.max(x, box.max[0])
      box.max[1] = Math.max(y, box.max[1])
    }
  }

  computeBox(positions: number[] = [], output: Box3) {
    this.bounds(positions)
    output.min.set(box.min[0], box.min[1], 0)
    output.max.set(box.max[0], box.max[1], 0)
  }

  computeSphere (positions: number[] = [], output: Sphere) {
    this.bounds(positions)
    let minX = box.min[0]
    let minY = box.min[1]
    let maxX = box.max[0]
    let maxY = box.max[1]
    let width = maxX - minX
    let height = maxY - minY
    let length = Math.sqrt(width * width + height * height)
    output.center.set(minX + width / 2, minY + height / 2, 0)
    output.radius = length / 2
  }

}
