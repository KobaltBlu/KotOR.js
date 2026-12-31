import { GUI_RENDER_TARGETS, GUI_RENDER_TARGET_PREFIX, type GUISprite, type GUIVoidSource } from "@engine/gui/GUIDrawState";
import { GFFObject } from "@core/resource/GFFObject";
import type { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import type { MenuManager } from "@engine/managers/MenuManager";
import type { GUIEditBox } from "@engine/gui/GUIEditBox";
import type { VirtualKeyboardRequest } from "@engine/gui/keyboard/MenuVirtualKeyboard";
import { isOnScreenKeyboardWanted } from "@engine/controls/padActiveInput";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { ResourceLoader, TextureLoader } from "@engine/loaders";
import { GUIControl } from "@engine/gui/GUIControl";
import { getMenuEdgeFade } from "@engine/gui/menuEdgeFadeOption";
import { GUIControlFactory } from "@engine/gui/GUIControlFactory";
import { commitGuiTransform, freezeGuiTree } from "@engine/gui/guiMatrix";
import { BitWise } from "@core/utility/BitWise";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { KeyMapper } from "@engine/controls";
import { shouldSuppressGameMenuHoverForListRow } from "@engine/gui/list-row/listRowHover";
import { GUIPanelCoordFlags } from "@engine/gui/GUICoord";
import type { GUIListBox } from "@engine/gui/GUIListBox";
import type { GUISlider } from "@engine/gui/GUISlider";
import { GUISliderDirection } from "@core/enums/gui/GUISliderDirection";
import { Mouse } from "@engine/controls/Mouse";
import type { PadButton } from "@engine/controls/gamepadGlyphs";
import {
  pickBackButtonName,
  pickFirstInReadingOrder,
  pickSpatialNeighbor,
  stepChart,
  type ChartPlace,
  type PadDirection,
  type PadRect,
} from "@engine/gui/padNavigation";
import {
  GUI_FOG_VOLUME, GUI_VOID_PALETTE, fogScrollOffsets, moteOffsets, starOffsets,
} from "@engine/gui/guiVoid";
import { getSpaceMenus } from "@engine/gui/spaceMenuOption";
import { keyTokenText } from "@engine/controls/padKeyName";
import { expandGameTokens, stripTextNotes } from "@engine/dialog/gameTextTokens";
import { Color, Vector2 } from "@math";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GUIGroup, GUINode } from "@engine/gui/GUINode";
import { GameEngineType } from "@core/enums/engine";
import { getMenuViewportScale } from "@engine/gui/menuViewportScale";
import { getMenuScaling } from "@engine/gui/menuScalingOption";
import { screenTextScale } from "@engine/gui/screenTextScale";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";

/** Names each menu's void target uniquely. */
let voidTargetCount = 0;

/**
 * GameMenu class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file GameMenu.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
/** A pad button and the on-screen control it presses. */
export interface PadControlGlyph {
  button: PadButton;
  control: GUIControl;
  /** Draw the symbol as a badge on the control's corner instead of above it. */
  inside?: boolean;
}

/**
 * A control that opens something over its menu (a drop-down's list) and
 * takes the menu's input while it is open.
 */
export interface MenuOverlayOwner extends GUIControl {
  /** Close without choosing: a click outside, B, Escape, or the menu hiding. */
  cancelOverlay(): void;
  /** A pad or arrow direction while open. */
  overlayNavigate(dir: PadDirection): void;
  /** A (or Enter) while open. */
  overlayAccept(): void;
  /** The bumpers while open: a page up (-1) or down (1). */
  overlayPage(by: number): void;
}

/** What a menu shows over itself while a control's overlay is open. */
export interface GameMenuOverlay {
  owner: MenuOverlayOwner;
  /** Drawn over the menu and hit-tested before it. */
  controls: GUIControl[];
  /** Covers the screen under `controls`: a click on it cancels. */
  scrim: GUIControl;
}

export class GameMenu {
  /**
   * Draw layer an open overlay adds over its menu: above every control in
   * it, below the next menu's layer (MenuManager.GUI_LAYER_STRIDE).
   */
  static readonly GUI_OVERLAY_RENDER_ORDER = 5000;

  gui_resref: string;
  menuGFF: GFFObject;
  manager: typeof MenuManager;
  factory: typeof GUIControlFactory = GUIControlFactory;

  //This is for MenuTop
  childMenu: GameMenu = undefined;

  tGuiPanel: GUIControl;
  _button_a: GUIControl = undefined;
  _button_b: GUIControl = undefined;
  _button_x: GUIControl = undefined;
  _button_y: GUIControl = undefined;
  selectedControl: GUIControl;

  //Used for hoverstate tracking
  activeControls: GUIControl[] = [];

  /** The open overlay (a drop-down's list), if any. */
  overlay: GameMenuOverlay | undefined = undefined;
  private overlayScrim: GUIControl | undefined;

  bVisible: boolean = false;
  scale: number = 1;
  /**
   * Grow the panel to the viewport height. Null follows the Scale Menus
   * option, on for TSL and off for K1 unless the player changed it.
   * Screen-anchored overlays (HUD, dialog bars, barks, tooltips) set false.
   */
  scaleToViewport: boolean | null = null;
  /** Grow with the size TSL draws its text at (screen-anchored panels). */
  scaleWithText: boolean = false;
  enablePositionScaling: boolean = false;
  isOverlayGUI: boolean = false;
  /**
   * Added to every mesh renderOrder in this menu so overlays sit above parents
   * (shared scene_gui + depthTest off — draw order is renderOrder only).
   */
  renderOrderBias: number = 0;
  textNeedsUpdate: boolean = false;

  width: number = 640;
  height: number = 480;
  /**
   * GUI panel bit_flags for GetLocalMouseCoords.
   * UseExtentOffset|CenterInViewport matches our centered panel projection
   * (clear UseExtentOffset for 640×480 mouse letterbox).
   */
  panelCoordFlags: number = GUIPanelCoordFlags.UseExtentOffset | GUIPanelCoordFlags.CenterInViewport;

  /** Background art (a texture name), shown edge-faded over the void when there is one. */
  background: string;
  backgroundSprite: GUINode;

  voidFill: boolean = false;
  /**
   * The root panel's own art covers the screen (TSL's load screen): fade its
   * edges over the void across this band, a fraction of the panel. 0 leaves
   * the art's edges hard.
   */
  panelEdgeFade: number = 0;
  /** Full-screen quad showing the menu void's render target. */
  backgroundVoidSprite: GUINode;
  /** The void's look: fog loop position, tint, strengths and god ray turn. */
  readonly voidState = {
    fogTime: 0,
    heightOverWidth: 0.75,
    // Cool steel grey with a blue-metal hint (matches KotOR GUI panel metal).
    color: new Color(0.42, 0.50, 0.60),
    colorIntensity: 0.42,
    intensity: 0.38,
    godRayRotation: new Vector2(1, 0),
    /** Each fog layer's drift in tiles: far xy, mid xy, near xy. */
    fogScroll: [0, 0, 0, 0, 0, 0],
    /** Space menus (GUI Options): stars over the fog. */
    space: false,
    seconds: 0,
    pixelScale: 1,
    /** Each star layer's drift in cells: far xy, mid xy, near xy. */
    starOffset: [0, 0, 0, 0, 0, 0],
    /** Each mote layer's drift in cells: far xy, mid xy, near xy. */
    moteOffset: [0, 0, 0, 0, 0, 0],
    /** How far the wash is graded toward `color` (TSL's warmer void). */
    grade: 0,
  };

  engineMode: EngineMode = EngineMode.GUI;
  /** The area's music plays on while this menu is over the game. */
  keepsGameSound: boolean = false;

  eventListenters: Map<String, Function[]> = new Map<String, Function[]>();
  context: any = GameState;

  menuGroup: GUIGroup = new GUIGroup();

  constructor(){
    this._button_a = undefined;
    this._button_b = undefined;
    this._button_x = undefined;
    this._button_y = undefined;
    freezeGuiTree(this.menuGroup);
  }

  async load(): Promise<GameMenu> {
    GameState.PerformanceMonitor.start(this.constructor.name+'.load');
    await this.loadMenu();
    GameState.PerformanceMonitor.stop(this.constructor.name+'.load');
    return this;
  }

  async loadMenu(): Promise<GameMenu> {
    this.tGuiPanel = null;

    //mainmenu16x12
    await this.loadBackground();
    try{
      const buffer = await ResourceLoader.loadResource(ResourceTypes.gui, this.gui_resref);
      this.menuGFF = new GFFObject(buffer);
      this.onMenuGFFLoaded(this.menuGFF);
      await this.buildMenu(this.menuGFF);
    }catch(e){
      console.error(e);
    };
    return this;
  }

  /**
   * Called after the menu's .gui is parsed and before any control is built.
   * Override to add, remove or edit control structs for layouts that only
   * exist in code.
   */
  protected onMenuGFFLoaded(gff: GFFObject): void {
    return;
  }


  /**
   * Fade a control's fill out at its edges into the menu void, across `band`
   * (a fraction of the fill), so 4:3 art doesn't end in a hard line on a
   * wide screen. Only over the void: without it there's nothing to fade to.
   * Follows the Fade Menu Edges option (TSL's GUI Options) live.
   */
  protected fadeEdgesOverVoid(control: GUIControl, band: number): void {
    const chrome = control?.chrome;
    if(!chrome || !this.voidFill || !(band > 0)) return;
    const menu = this;
    Object.defineProperty(chrome, 'edgeFade', { get: () => getMenuEdgeFade() ? band : 0, configurable: true });
    Object.defineProperty(chrome, 'time', { get: () => menu.context.deltaTimeFixed, configurable: true });
  }

  async buildMenu(gff: GFFObject){
    GameState.PerformanceMonitor.start(this.constructor.name+'.buildMenu');
    this.tGuiPanel = new GUIControl(this, gff.RootNode, undefined, this.enablePositionScaling);
    this.tGuiPanel.allowClick = false;

    const extent = this.tGuiPanel.extent;
    this.width = Math.trunc(extent.width) | 0;
    this.height = Math.trunc(extent.height) | 0;

    const panelControl = this.tGuiPanel.createControl();

    if(this.panelEdgeFade > 0) this.fadeEdgesOverVoid(this.tGuiPanel, this.panelEdgeFade);

    if(this.voidFill && this.backgroundVoidSprite){
      this.menuGroup.add(this.backgroundVoidSprite);
    }

    if(this.backgroundSprite){
      this.menuGroup.add(this.backgroundSprite);
    }

    this.menuGroup.add(panelControl);

    panelControl.position.x = 0;
    panelControl.position.y = 0;
    commitGuiTransform(panelControl);

    //This auto assigns references for the controls to the menu object.
    //It is no longer required to use this.getControlByName('CONTROL_NAME') when initializing a menu
    //You can just use this.CONTROL_NAME
    this.assignChildControlsToMenu(this.tGuiPanel);

    // StopLoadFromLayout — MOVETO IDs → control pointers
    this.resolveMoveToControls();

    await this.menuControlInitializer();

    // await TextureLoader.LoadQueue;
    GameState.PerformanceMonitor.stop(this.constructor.name+'.buildMenu');
    return this;
  }

  async menuControlInitializer(skipInit: boolean = false): Promise<any> {
    return;
  };

  assignChildControlsToMenu(object: GUIControl){
    if(!object){ return; }

    for(let i = 0, len = object.children.length; i < len; i++){
      const ctrl = object.children[i];
      if(!!ctrl && !isNaN(parseInt(ctrl.name[0]))) ctrl.name = '_'+ctrl.name;
      (this as any)[ctrl.name] = ctrl;
      this.assignChildControlsToMenu(ctrl);
    }
  }

  /**
   * StopLoadFromLayout — replace MOVETO control IDs with pointers.
   * IDs index the panel control list the same way InitControl places controls by GFF ID.
   */
  resolveMoveToControls(){
    if(!this.tGuiPanel){ return; }

    const byId = new Map<number, GUIControl>();
    const collect = (control: GUIControl) => {
      if(!control){ return; }
      if(typeof control.id === 'number' && control.id >= 0){
        byId.set(control.id, control);
      }
      for(let i = 0; i < control.children.length; i++){
        collect(control.children[i]);
      }
    };
    collect(this.tGuiPanel);

    const resolveControl = (control: GUIControl) => {
      if(!control){ return; }
      if(control.hasMoveTo){
        const dirs: Array<'up' | 'down' | 'left' | 'right'> = ['up', 'down', 'left', 'right'];
        for(let i = 0; i < dirs.length; i++){
          const dir = dirs[i];
          const id = control.moveTo[dir];
          if(typeof id === 'number' && id >= 0 && byId.has(id)){
            control.setMoveToControl(dir, byId.get(id));
          }else{
            control.setMoveToControl(dir, undefined);
          }
        }
      }
      for(let i = 0; i < control.children.length; i++){
        resolveControl(control.children[i]);
      }
    };
    resolveControl(this.tGuiPanel);
  }

  /** Where the mouse was when the focus last moved. */
  private focusMouseX: number = NaN;
  private focusMouseY: number = NaN;

  /** Whether the focused control stays lit though the pointer isn't on it. */
  isFocusHeld(): boolean {
    return !!GameState.controls?.controllerHidesCursor || this.isMouseAtRest();
  }

  /** The focus moved by key and the mouse hasn't since: it doesn't take the highlight back until it does. */
  isMouseAtRest(): boolean {
    return !!this.selectedControl &&
      Mouse.positionWindow.x === this.focusMouseX && Mouse.positionWindow.y === this.focusMouseY;
  }

  /**
   * SetActiveControl — deactivate previous, activate next (hover visual).
   */
  setActiveControl(control?: GUIControl, playSound: boolean = true){
    if(this.selectedControl === control){
      return;
    }

    if(this.selectedControl){
      this.setWidgetHoverActive(this.selectedControl, false);
      if(this.selectedControl.hover || this.selectedControl.mouseOver){
        this.selectedControl.onHoverOut();
      }
    }

    this.selectedControl = control;
    this.manager.activeGUIElement = control;
    this.focusMouseX = Mouse.positionWindow.x;
    this.focusMouseY = Mouse.positionWindow.y;

    if(control){
      this.setWidgetHoverActive(control, true, !playSound);
      if(!control.hover){
        control.onHoverIn(!playSound);
      }
    }
  }

  /**
   * Build the void and background quads. The WebGPU GUI draws both: the void
   * from {@link voidState} into its own target, the background art by name.
   */
  async loadBackground(){
    const menu = this;
    if(this.voidFill){
      this.backgroundVoidSprite = new GUINode();
      this.backgroundVoidSprite.position.z = -6;
      this.backgroundVoidSprite.renderOrder = this.renderOrderBias - 6;
      commitGuiTransform(this.backgroundVoidSprite);

      const voidName = `${GUI_RENDER_TARGET_PREFIX}void_${voidTargetCount++}`;
      const state = this.voidState;
      const voidSource: GUIVoidSource = {
        guiTargetKind: 'void',
        get visible() { return menu.bVisible; },
        get width() { return Math.ceil(ResolutionManager.getViewportWidth()); },
        get height() { return Math.ceil(ResolutionManager.getViewportHeight()); },
        get fogTime() { return state.fogTime; },
        get heightOverWidth() { return state.heightOverWidth; },
        get color() { return state.color; },
        get colorIntensity() { return state.colorIntensity; },
        get intensity() { return state.intensity; },
        get godRayRotation() { return state.godRayRotation; },
        get fogScroll() { return state.fogScroll; },
        get space() { return state.space ? 1 : 0; },
        get seconds() { return state.seconds; },
        get pixelScale() { return state.pixelScale; },
        get starOffset() { return state.starOffset; },
        get moteOffset() { return state.moteOffset; },
        get grade() { return state.grade; },
      };
      GUI_RENDER_TARGETS.set(voidName, voidSource);
      this.backgroundVoidSprite.userData.guiSprite = {
        texture: voidName, color: { r: 1, g: 1, b: 1 }, opacity: 1,
        minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5,
      } satisfies GUISprite;
    }

    if(this.background){
      this.backgroundSprite = new GUINode();
      // The background art, faded at the edges over the void; follows `background` when it changes.
      this.backgroundSprite.userData.guiSprite = {
        get texture() { return menu.background; },
        color: { r: 1, g: 1, b: 1 }, opacity: 1,
        minX: -800, maxX: 800, minY: -600, maxY: 600,
        get edgeFade() { return menu.voidFill; },
        get time() { return menu.context.deltaTimeFixed; },
      } satisfies GUISprite;
      this.backgroundSprite.position.z = -5;
      this.backgroundSprite.renderOrder = this.renderOrderBias - 5;
      commitGuiTransform(this.backgroundSprite);
    }
  }

  async loadTexture( resRef: string ): Promise<OdysseyTexture> {
    return await TextureLoader.Load(resRef);
  }

  getControlByName(name: string): GUIControl {
    try{
      return (this as any)[name];//this.tGuiPanel.getControl.getObjectByName(name).userData.control;
    }catch(e){
      console.error('getControlByName', 'Control not found', name);
    }
    return;
  }

  hide(){
    this.overlay?.owner.cancelOverlay();
    this.bVisible = false;
    GameState.scene_gui.remove(this.menuGroup);

    //Handle the child menu if it is set
    if(this.childMenu instanceof GameMenu)
      this.childMenu.hide();
  }

  /**
   * Assign a menu-wide renderOrder layer and refresh all GUI meshes.
   * Propagates to childMenu (e.g. MenuTop under Character) so they stay in the same band.
   */
  setRenderOrderBias(bias: number){
    if(this.renderOrderBias === bias){
      if(this.childMenu instanceof GameMenu)
        this.childMenu.setRenderOrderBias(bias);
      return;
    }
    this.renderOrderBias = bias;
    this.refreshBackgroundRenderOrders();
    this.tGuiPanel?.refreshRenderOrder();
    for(const control of this.overlay?.controls ?? []) control.refreshRenderOrder();
    if(this.childMenu instanceof GameMenu)
      this.childMenu.setRenderOrderBias(bias);
  }

  refreshBackgroundRenderOrders(){
    if(this.backgroundVoidSprite)
      this.backgroundVoidSprite.renderOrder = this.renderOrderBias - 6;
    if(this.backgroundSprite)
      this.backgroundSprite.renderOrder = this.renderOrderBias - 5;
  }

  show(){
    if(this.applyViewportScale()) this.recalculatePosition();
    // this.Hide;
    if(!this.isOverlayGUI && GameState.Mode !== EngineMode.MOVIE)
      EngineModeController.SetEngineMode(this.engineMode);

    this.bVisible = true;
    GameState.scene_gui.add(this.menuGroup);

    //Handle the child menu if it is set
    if(this.childMenu instanceof GameMenu)
      this.childMenu.show();

    // Modal + parent share scene_gui; re-layer so overlay mesh orders sit above the parent.
    this.manager.syncGuiRenderOrderLayers();
  }

  /** One of the in-game menu's screens, with the shared tab bar. */
  isTabScreen(): boolean {
    return !!this.childMenu && this.childMenu === this.manager?.MenuTop;
  }

  /** Whether the menu sounds play when this screen comes up over the game and leaves it. */
  protected hasMenuSounds(): boolean {
    return this.isTabScreen() && !this.manager.MenuTop.changingTab;
  }

  protected playGuiSound(name: string){
    GameState.guiAudioEmitter?.playSoundFireAndForget?.(name);
  }

  close(){
    const sounds = this.manager?.activeMenus?.includes(this) && this.hasMenuSounds();
    this.hide();
    this.manager.Remove(this);
    if(sounds) this.playGuiSound('gui_close');
    // if(!this.isOverlayGUI){
    // EngineModeController.RestoreEnginePlayMode;
    // }
  }

  open(){
    const sounds = !this.manager.activeMenus?.includes(this) && this.hasMenuSounds();
    if(this.isTabScreen() && !this.manager.MenuTop.changingTab && !this.manager.activeMenus?.some((menu) => menu.isTabScreen())){
      this.manager.MenuTop.onMenuOpening?.();
    }
    this.manager.Add(this);
    this.show();
    if(this.isTabScreen()) this.manager.MenuTop.onTabOpened();
    if(sounds) this.playGuiSound('gui_open');
  }

  remove(){
    //TODO
  }

  isVisible(){
    return this.bVisible;
  }

  update(delta: number = 0){
    //Only update if the Menu is visible
    if(!this.bVisible)
      return;

    if(this.isTabScreen()) this.manager.MenuTop.onTabUpdate?.(delta);

    if(this.voidFill && this.backgroundVoidSprite){
      const viewportWidth = ResolutionManager.getViewportWidth();
      const viewportHeight = ResolutionManager.getViewportHeight();
      const t = this.context.deltaTimeFixed;
      const period = GUI_FOG_VOLUME.periodSeconds;
      const state = this.voidState;
      // Position in the fog volume's loop, once per frame.
      state.fogTime = (((t % period) + period) % period) / period;
      state.heightOverWidth = viewportHeight / Math.max(viewportWidth, 1);
      const rayAngle = t * 0.025;
      state.godRayRotation.set(Math.cos(rayAngle), Math.sin(rayAngle));
      fogScrollOffsets(t, state.fogScroll);
      state.space = getSpaceMenus();
      state.seconds = ((t % 3600) + 3600) % 3600;
      state.pixelScale = viewportHeight / 1080;
      starOffsets(t, state.starOffset);
      moteOffsets(t, state.moteOffset);
      const palette = GameState.GameKey == GameEngineType.TSL ? GUI_VOID_PALETTE.tsl : GUI_VOID_PALETTE.kotor;
      state.color.setRGB(palette.color[0], palette.color[1], palette.color[2]);
      state.grade = palette.grade;

      const sprite = this.backgroundVoidSprite;
      if(sprite.scale.x !== viewportWidth || sprite.scale.y !== viewportHeight){
        sprite.scale.set(viewportWidth, viewportHeight, 1);
        commitGuiTransform(sprite);
      }
    }

    if(this.activeControls.length){
      const local = this.tGuiPanel?.getPanelLocalMouse?.();
      const padFocusHeld = this.isFocusHeld();
      for(var i = this.activeControls.length; i--;){
        const control = this.activeControls[i];
        if(padFocusHeld && control === this.selectedControl) continue;
        if(!local || !control.hitCheckMouse(local.x, local.y)){
          control.onHoverOut();
          this.activeControls.splice(i, 1);
        }
      }
    }

    if(this.tGuiPanel){
      // Update panel chrome (background fill/border) and recurse into children.
      this.tGuiPanel.update(delta);
    }
    // The overlay sits on the panel but outside its children.
    for(const control of this.overlay?.controls ?? []) control.update(delta);
  }

  recalculatePosition(){
    try{
      this.tGuiPanel.recalculate();
    }catch(e){ console.error(e); }
  }

  /**
   * mouse-over is a single control (GUI manager hover slot /
   * SetActiveControl). Activating one clears any other hover.
   */
  setWidgetHoverActive(control: GUIControl, bActive: boolean = false, silent: boolean = false){

    if(!BitWise.InstanceOfObject(control, GUIControlTypeMask.GUIControl))
      return false;

    if(shouldSuppressGameMenuHoverForListRow(control)){
      return false;
    }

    let idx = this.activeControls.indexOf(control);

    if(bActive){
      // Deactivate every other hovered control first (one-at-a-time). A
      // list's selected row stays lit: its selection, not hover, owns that.
      for(let i = this.activeControls.length - 1; i >= 0; i--){
        const other = this.activeControls[i];
        if(other === control || (other.selected && other.list)){
          continue;
        }
        other.onHoverOut();
        this.activeControls.splice(i, 1);
      }
      idx = this.activeControls.indexOf(control);
      if(idx == -1){
        this.activeControls.push(control);
        if(control){
          control.onHoverIn(silent);
        }
      }
    }else{
      if(idx > -1){
        if(control){
          control.onHoverOut();
        }
        this.activeControls.splice(idx, 1);
      }
    }

  }

  /**
   * Unlight every control the mouse hovers, keeping the pad's focus and each
   * list's selected row lit.
   */
  clearMouseHover(){
    for(let i = this.activeControls.length - 1; i >= 0; i--){
      const control = this.activeControls[i];
      if(control === this.selectedControl || (control.selected && control.list)) continue;
      control.onHoverOut();
      this.activeControls.splice(i, 1);
    }
  }

  getActiveControls(){
    if(this.overlay) return this.getOverlayActiveControls(this.overlay);
    let controls: GUIControl[] = [];
    if(this.tGuiPanel){
      controls = this.tGuiPanel.getActiveControls();
    }
    if(this.childMenu){
      controls = controls.concat(controls, this.childMenu.getActiveControls());
    }
    return controls;
  }

  /**
   * Show `controls` over this menu for `owner` (a drop-down's list): drawn
   * above the menu's controls, hit-tested before them, and closed by a click
   * anywhere else. Opening another closes the first.
   */
  openOverlay(owner: MenuOverlayOwner, controls: GUIControl[]){
    if(this.overlay && this.overlay.owner !== owner) this.overlay.owner.cancelOverlay();
    if(this.overlay) this.closeOverlay();
    const scrim = this.overlayScrim ??= this.createOverlayScrim();
    for(const control of controls){
      control.renderLayer = GameMenu.GUI_OVERLAY_RENDER_ORDER;
      control.refreshRenderOrder();
      // On the panel, but not among its children: layout and pad walks never see it.
      if(control.widget.parent !== this.tGuiPanel?.widget) this.tGuiPanel?.widget.add(control.widget);
    }
    // An empty widget, on the panel like every control the cursor walks.
    if(scrim.widget && scrim.widget.parent !== this.tGuiPanel?.widget) this.tGuiPanel?.widget.add(scrim.widget);
    this.overlay = { owner, controls, scrim };
    this.clearMouseHover();
    if(this.manager) this.manager.activeGUIElement = owner;
  }

  /** Take the overlay down (the owner has already handled what it means). */
  closeOverlay(){
    const overlay = this.overlay;
    if(!overlay) return;
    this.overlay = undefined;
    for(const control of overlay.controls){
      control.clearHoverTree?.();
      const idx = this.activeControls.indexOf(control);
      if(idx >= 0) this.activeControls.splice(idx, 1);
      control.widget.parent?.remove(control.widget);
    }
    overlay.scrim.widget?.parent?.remove(overlay.scrim.widget);
    // Rows the overlay lit go with it.
    for(let i = this.activeControls.length - 1; i >= 0; i--){
      if(overlay.controls.some((c) => this.isWithin(this.activeControls[i], c))) this.activeControls.splice(i, 1);
    }
  }

  private isWithin(control: GUIControl, root: GUIControl): boolean {
    for(let c: GUIControl | undefined = control; c; c = c.parent){
      if(c === root) return true;
    }
    return control.list === root;
  }

  /** The click-anywhere-else catcher: hit everywhere, never lit, cancels on click. */
  protected createOverlayScrim(): GUIControl {
    const scrim = new GUIControl(this, undefined as any, this.tGuiPanel, false);
    scrim.name = 'OVERLAY_SCRIM';
    scrim.hitCheckMouse = () => true;
    scrim.receivesGuiMouseHover = () => false;
    // No pointer hand outside the list; the click still lands here.
    scrim.isClickable = () => false;
    scrim.getActiveControls = () => [];
    scrim.addEventListener('click', (e) => {
      e?.stopPropagation?.();
      this.overlay?.owner.cancelOverlay();
    });
    return scrim;
  }

  /** While an overlay is open the mouse reaches only it, or the scrim around it. */
  protected getOverlayActiveControls(overlay: GameMenuOverlay): GUIControl[] {
    const local = this.tGuiPanel?.getPanelLocalMouse?.() ?? { x: 0, y: 0 };
    for(const control of overlay.controls){
      if(!control.widget?.visible || !control.hitCheckMouse(local.x, local.y)) continue;
      const hits: GUIControl[] = [];
      if(control.receivesGuiMouseHover()) hits.push(control);
      return hits.concat(control.getActiveControls(local.x, local.y));
    }
    for(const control of overlay.controls) control.clearHoverTree?.();
    return [overlay.scrim];
  }

  /** The right mouse button was released over the menu. */
  onRightClick(): void {}

  /** Is the cursor over `control`, whether or not it can be clicked or is showing? */
  isCursorOver(control: GUIControl | undefined): boolean {
    if(!control) return false;
    const local = control.getPanelLocalMouse();
    return control.hitCheckMouse(local.x, local.y);
  }

  setScale(scale = 1.0){

    this.scale = scale;
    this.tGuiPanel.widget.scale.set(this.scale, this.scale, 1.0);
    commitGuiTransform(this.tGuiPanel.widget);

    // Anchored positions depend on scale, so re-run layout (also refreshes bounds).
    this.recalculatePosition();

  }

  resize(){
    // The list was placed for the old size.
    this.overlay?.owner.cancelOverlay();
    this.applyViewportScale();
    this.recalculatePosition();
    const child = this.childMenu;
    if(child instanceof GameMenu && child !== this) child.resize();
  }

  /**
   * Load the textures this menu draws with, so opening it shows everything on
   * the same frame rather than each piece popping in as it uploads.
   */
  async preloadTextures(): Promise<void> {
    const view = GpuAreaView.instance;
    if(!view) return;
    // The cursor shows with the menu, so its looks load alongside.
    const cursorTextures: Iterable<string> = GameState.CursorManager?.cursorTextures?.values?.() ?? [];
    await Promise.all([
      view.preloadGui(this.menuGroup as any),
      view.preloadScreenTextures(cursorTextures),
    ]);
  }

  /** Viewport width in the panel's own units. */
  protected get viewWidth(): number {
    return ResolutionManager.getViewportWidth() / (this.scale || 1);
  }

  /** Viewport height in the panel's own units. */
  protected get viewHeight(): number {
    return ResolutionManager.getViewportHeight() / (this.scale || 1);
  }

  shouldScaleToViewport(): boolean {
    return this.scaleToViewport ?? getMenuScaling();
  }

  /** Whether the background art grows with the panel. K1's is a frame round the menu; TSL's is plain. */
  protected scalesBackground(): boolean {
    return GameState.GameKey !== GameEngineType.TSL;
  }

  /** Set the panel's viewport scale; true when it changed. */
  applyViewportScale(): boolean {
    // Panels that set false are sized by whoever owns them (the HUD by Interface Scale).
    if(!this.tGuiPanel?.widget || (!this.scaleWithText && this.scaleToViewport === false)) return false;
    const scale = this.scaleWithText ? screenTextScale()
      : !this.shouldScaleToViewport() ? 1
      : getMenuViewportScale(ResolutionManager.getViewportWidth(), ResolutionManager.getViewportHeight());
    if(this.backgroundSprite && this.scalesBackground() && this.backgroundSprite.scale.x !== scale){
      this.backgroundSprite.scale.set(scale, scale, 1);
      commitGuiTransform(this.backgroundSprite);
    }
    if(scale === this.scale) return false;
    this.scale = scale;
    this.tGuiPanel.widget.scale.set(scale, scale, 1.0);
    commitGuiTransform(this.tGuiPanel.widget);
    return true;
  }

  /**
   * Whether the pad should drive this menu when it is the top modal. Purely
   * visual overlays (barks, tooltips, transition prompts) turn this off so
   * input passes through to the menu underneath.
   */
  acceptsPadInput: boolean = true;

  /**
   * Sub-panel hosted inside this menu (character generation swaps its
   * content panel in as `childMenu`). The shared in-game tab bar is not a
   * pad target; LB / RB already drive it.
   */
  padTarget(): GameMenu {
    const child = this.childMenu;
    if(child instanceof GameMenu && child !== this && child !== this.manager?.MenuTop && child.isVisible()){
      return child.padTarget();
    }
    return this;
  }

  /** Control is shown, including every parent up to the panel. */
  protected isControlShown(control: GUIControl): boolean {
    let c: GUIControl | undefined = control;
    while(c){
      if(!c.widget || !c.widget.visible) return false;
      c = c.parent;
    }
    return true;
  }

  protected isPadListBox(control: GUIControl): control is GUIListBox {
    return !!control && BitWise.InstanceOfObject(control, GUIControlTypeMask.GUIListBox);
  }

  protected isPadSlider(control: GUIControl): control is GUISlider {
    return !!control && BitWise.InstanceOfObject(control, GUIControlTypeMask.GUISlider);
  }

  /** Description / read-only list boxes scroll with the right stick but never take focus. */
  protected isPadDescriptionList(control: GUIControl): boolean {
    if(!this.isPadListBox(control)) return false;
    return control.bitFlags.noSelectMode || /DESC/i.test(control.name || '');
  }

  /** Control can hold pad focus. */
  isPadFocusable(control: GUIControl | undefined): boolean {
    if(!control || control.disableSelection || !this.isControlShown(control)) return false;
    if(this.isPadListBox(control)){
      return !this.isPadDescriptionList(control) && control.children.length > 0;
    }
    if(this.isPadSlider(control)){
      return !!control.iniProperty || typeof control.onValueChanged === 'function';
    }
    if(BitWise.InstanceOfObject(control, GUIControlTypeMask.GUIScrollBar)) return false;
    return !!control.isClickable();
  }

  /** Every control on this menu that can hold pad focus. */
  getPadFocusables(): GUIControl[] {
    const out: GUIControl[] = [];
    const walk = (control: GUIControl) => {
      if(!control || !control.widget?.visible) return;
      if(control !== this.tGuiPanel && this.isPadFocusable(control)){
        out.push(control);
      }
      // List rows are reached through the list box, not on their own.
      if(this.isPadListBox(control)) return;
      for(let i = 0; i < control.children.length; i++){
        walk(control.children[i]);
      }
    };
    if(this.tGuiPanel) walk(this.tGuiPanel);
    return out;
  }

  protected padRect(control: GUIControl): PadRect {
    const pos = control.updateWorldPosition();
    return {
      x: pos.x,
      y: pos.y,
      w: Number(control.extent?.width) || 0,
      h: Number(control.extent?.height) || 0,
    };
  }

  /** Current focus when it can still be used, else undefined. */
  getPadFocus(): GUIControl | undefined {
    const focus = this.selectedControl;
    return focus && focus.menu === this && this.isPadFocusable(focus) ? focus : undefined;
  }

  /** Control the pad lands on first: the main list, then the A button, then reading order. */
  pickInitialPadFocus(): GUIControl | undefined {
    const focusables = this.getPadFocusables();
    if(!focusables.length) return undefined;
    const list = focusables.find((c) => this.isPadListBox(c));
    if(list) return list;
    if(this._button_a && focusables.includes(this._button_a)) return this._button_a;
    const idx = pickFirstInReadingOrder(focusables.map((c) => this.padRect(c)));
    return idx >= 0 ? focusables[idx] : undefined;
  }

  /** The menu answers this key itself, so Enter and the arrows must not act as pad buttons on it. */
  ownsMenuKey(_e: KeyboardEvent): boolean {
    return false;
  }

  /** Press a control as a click would, with the sound of a pressed button. */
  protected pressControl(control: GUIControl | undefined, sound: string = 'gui_click'){
    if(!control || control.disableSelection) return;
    GameState.guiAudioEmitter?.playSoundFireAndForget?.(sound);
    control.click();
  }

  /**
   * Move through a feat or power chart shown in `list` and hand the entry
   * reached to `select`. True when the highlight moved.
   */
  protected padNavigateChart(list: GUIListBox | undefined, current: unknown, dir: PadDirection, select: (entry: any) => void): boolean {
    const rows = (list?.children ?? []).map((row) => (Array.isArray(row.node) ? row.node : []) as unknown[]);
    if(!list || !rows.length) return false;
    let at: ChartPlace = { row: rows.findIndex((row) => row.includes(current)), tier: 0 };
    if(at.row < 0) at = { row: 0, tier: 0 };
    else at.tier = rows[at.row].indexOf(current);
    const next = stepChart(rows, at, dir);
    if(next === at) return false;
    if(dir === 'left' || dir === 'right') GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    // Brings the row into view.
    list.setSelectedControl(next.row, false);
    select(rows[next.row][next.tier]);
    return true;
  }

  /** Light the control a screen opens on, without a sound. */
  protected openOnControl(control: GUIControl | undefined){
    this.setActiveControl(undefined, false);
    this.setActiveControl(control, false);
  }

  setPadFocus(control: GUIControl | undefined){
    if(!control) return;
    this.setActiveControl(control);
    if(this.isPadListBox(control) && control.selectionIndex < 0 && control.children.length){
      control.setSelectedControl(0, false);
    }
  }

  /**
   * Move focus one step: list rows first, then slider values, then the
   * control's own neighbour links, then the nearest control that way.
   */
  padNavigate(dir: PadDirection){
    if(this.overlay){
      this.overlay.owner.overlayNavigate(dir);
      return;
    }
    const current = this.getPadFocus();
    if(!current){
      this.setPadFocus(this.pickInitialPadFocus());
      return;
    }

    if(this.isPadListBox(current) && (dir === 'up' || dir === 'down')){
      const index = current.selectionIndex;
      const top = current.topVisibleIndex;
      current.directionalNavigate(dir);
      if(current.selectionIndex !== index || current.topVisibleIndex !== top) return;
    }

    if(this.isPadSlider(current)){
      const horizontal = current.direction !== GUISliderDirection.Vertical;
      const step = (horizontal ? (dir === 'right' ? 1 : dir === 'left' ? -1 : 0) : (dir === 'up' ? 1 : dir === 'down' ? -1 : 0));
      if(step){
        current.stepValue(step);
        return;
      }
    }

    let next = current.getMoveToControl(dir);
    for(let guard = 0; next && !this.isPadFocusable(next) && guard < 64; guard++){
      next = next.getMoveToControl(dir);
    }
    if(!next || !this.isPadFocusable(next) || next === current){
      const focusables = this.getPadFocusables().filter((c) => c !== current);
      const idx = pickSpatialNeighbor(this.padRect(current), focusables.map((c) => this.padRect(c)), dir);
      next = idx >= 0 ? focusables[idx] : undefined;
    }
    if(next) this.setPadFocus(next);
  }

  /**
   * Press the button `step` places on from index `current` in `buttons`
   * (filter and sort rows), skipping hidden or disabled ones. Pass -1 when
   * none is active yet.
   */
  padStepButtons(buttons: readonly (GUIControl | undefined)[], current: number, step: number, wrap: boolean = true): boolean {
    const n = buttons.length;
    if(!n || !step) return false;
    let i = current;
    for(let tries = 0; tries < n; tries++){
      i += step;
      if(wrap){
        i = ((i % n) + n) % n;
      }else if(i < 0 || i >= n){
        return false;
      }
      const button = buttons[i];
      if(button && this.isControlShown(button) && !button.disableSelection){
        button.click();
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
        return true;
      }
    }
    return false;
  }

  /** Press the focused control: a list box presses its selected row. */
  activatePadControl(control: GUIControl){
    if(this.isPadListBox(control)){
      const row = control.selectedItem ?? control.children[Math.max(0, control.selectionIndex)];
      const list = control as GUIListBox;
      if(row && list.onActivated){
        if(row.disableSelection) return;
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
        list.activateSelected();
      }else{
        this.pressControl(row);
      }
      return;
    }
    if(this.isPadSlider(control)) return;
    const isCheckBox = BitWise.InstanceOfObject(control, GUIControlTypeMask.GUICheckBox);
    this.pressControl(control, isCheckBox ? control.clickSound : undefined);
  }

  /** Back / close button for B when the menu does not name one. */
  findPadBackButton(): GUIControl | undefined {
    if(this._button_b) return this._button_b;
    const candidates: GUIControl[] = [];
    const walk = (control: GUIControl) => {
      if(!control || !control.widget?.visible) return;
      if(control.name && control.isClickable()) candidates.push(control);
      if(this.isPadListBox(control)) return;
      for(let i = 0; i < control.children.length; i++) walk(control.children[i]);
    };
    if(this.tGuiPanel) walk(this.tGuiPanel);
    const idx = pickBackButtonName(candidates.map((c) => c.name));
    return idx >= 0 ? candidates[idx] : undefined;
  }

  /** List box the right stick scrolls: a description list first, then the focused list. */
  findPadScrollList(): GUIListBox | undefined {
    let found: GUIListBox | undefined;
    const walk = (control: GUIControl) => {
      if(found || !control || !control.widget?.visible) return;
      if(this.isPadListBox(control)){
        if(this.isPadDescriptionList(control) && control.children.length) found = control;
        return;
      }
      for(let i = 0; i < control.children.length; i++) walk(control.children[i]);
    };
    if(this.tGuiPanel) walk(this.tGuiPanel);
    if(found) return found;
    const focus = this.getPadFocus();
    return focus && this.isPadListBox(focus) ? focus : undefined;
  }

  triggerControllerAPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerAPress(); return; }
    if(this.overlay){ this.overlay.owner.overlayAccept(); return; }
    const focus = this.getPadFocus();
    if(focus && this.isPadListBox(focus) && this._button_a && this.isPadFocusable(this._button_a)){
      // On a list, A runs the menu's main action on the highlighted row
      // (buy / sell, save / load, take).
      this.pressControl(this._button_a);
    }else if(focus){
      this.activatePadControl(focus);
    }else if(this._button_a){
      this.pressControl(this._button_a);
    }else if(this.manager.activeGUIElement?.menu === this){
      // Only this menu's own control: a hovered button on a menu underneath
      // (New Game behind the options pages) must not be pressed.
      this.pressControl(this.manager.activeGUIElement as GUIControl);
    }
  }

  triggerControllerBPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBPress(); return; }
    if(this.overlay){ this.overlay.owner.cancelOverlay(); return; }
    const back = this.getBackControl();
    if(back){
      this.playBackSound();
      back.click();
    }
  }

  /** The control B and Escape press. */
  protected getBackControl(): GUIControl | undefined {
    return this.findPadBackButton();
  }

  /** Sound of backing out with B or Escape; nothing plays for an empty name. */
  protected getBackSound(): string {
    // The in-game tab screens (map, journal, inventory, ...) play their own sound as they close.
    return this.isTabScreen() ? '' : 'gui_click';
  }

  protected playBackSound(){
    const sound = this.getBackSound();
    if(sound) this.playGuiSound(sound);
  }

  triggerControllerXPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerXPress(); return; }
    if(this.overlay) return;
    if(this._button_x){
      this._button_x.click();
    }
  }

  triggerControllerYPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerYPress(); return; }
    if(this.overlay) return;
    this.findPadYButton()?.click();
  }

  /**
   * Control Y clicks when the menu does not name one. In-game tab menus: the
   * first party swap portrait (on the shared tab bar in TSL). Options pages:
   * the defaults button.
   */
  findPadYButton(): GUIControl | undefined {
    if(this._button_y) return this._button_y;
    const usable = (button: GUIControl | undefined) => !!button && this.isControlShown(button) && button.isClickable();
    for(const name of ['BTN_CHANGE1', 'BTN_DEFAULT', 'BTN_DEFAULTS']){
      const button = (this as any)[name] as GUIControl | undefined;
      if(usable(button)) return button;
    }
    const top = this.manager?.MenuTop;
    if(top && this.childMenu === top && top.isVisible?.()){
      const swap = (top as any).BTN_CHANGE2 as GUIControl | undefined;
      if(usable(swap)) return swap;
    }
    return undefined;
  }

  /**
   * Pad buttons and the on-screen controls they press, so each control can
   * carry the matching button symbol. Menus that remap buttons extend this.
   */
  getPadButtonGlyphs(): PadControlGlyph[] {
    const target = this.padTarget();
    if(target !== this) return target.getPadButtonGlyphs();
    const glyphs: PadControlGlyph[] = [];
    if(this.overlay){
      // A picks the lit row, B closes the list.
      this.addPadGlyph(glyphs, 'a', this.overlay.controls[0]);
      this.addPadGlyph(glyphs, 'b', this.overlay.owner);
      return glyphs;
    }
    const focus = this.getPadFocus();
    if(focus && this.isPadListBox(focus) && this._button_a){
      this.addPadGlyph(glyphs, 'a', this._button_a);
    }
    this.addPadGlyph(glyphs, 'b', this.findPadBackButton());
    this.addPadGlyph(glyphs, 'x', this._button_x);
    const yButton = this.findPadYButton();
    this.addPadGlyph(glyphs, 'y', yButton);
    // The party swap portraits are small and sit under the lists: badge their corner.
    if(yButton && /^BTN_CHANGE\d$/.test(yButton.name || '')){
      const glyph = glyphs.find((g) => g.button === 'y');
      if(glyph) glyph.inside = true;
    }
    // Tab menus: the bumpers sit on the two ends of the tab bar.
    const top = this.manager?.MenuTop;
    if(top && this.childMenu === top && this.triggerControllerBumperLPress !== GameMenu.prototype.triggerControllerBumperLPress){
      const tabs = ['BTN_EQU', 'BTN_INV', 'BTN_CHAR', 'BTN_ABI', 'BTN_MSG', 'BTN_JOU', 'BTN_MAP', 'BTN_OPT']
        .map((name) => (top as any)[name] as GUIControl | undefined)
        .filter((tab): tab is GUIControl => !!tab && this.isControlShown(tab));
      if(tabs.length > 1){
        glyphs.push({ button: 'lb', control: tabs[0] }, { button: 'rb', control: tabs[tabs.length - 1] });
      }
    }
    return glyphs;
  }

  /**
   * Where text shows on this menu (and the tab bar above it), in `box` space,
   * so pad symbols placed outside a control can keep clear of it.
   */
  getPadTextObstacles(): { min: { x: number; y: number }; max: { x: number; y: number } }[] {
    const target = this.padTarget();
    const out: { min: { x: number; y: number }; max: { x: number; y: number } }[] = [];
    const walk = (control: GUIControl | undefined) => {
      if(!control?.widget?.visible) return;
      const span = control.getTextSpanX?.();
      if(span && control.box){
        out.push({ min: { x: span.min, y: control.box.min.y }, max: { x: span.max, y: control.box.max.y } });
      }
      for(const child of control.children ?? []) walk(child);
    };
    walk(target.tGuiPanel);
    const top = this.manager?.MenuTop;
    if(top && top !== (target as GameMenu) && top.isVisible?.()) walk(top.tGuiPanel);
    return out;
  }

  /** Add a glyph for `control` when it is on screen; replaces an earlier glyph for the same button. */
  protected addPadGlyph(glyphs: PadControlGlyph[], button: PadButton, control: GUIControl | undefined){
    const existing = glyphs.findIndex((g) => g.button === button);
    if(existing >= 0) glyphs.splice(existing, 1);
    if(!control || !this.isControlShown(control)) return;
    glyphs.push({ button, control });
  }

  /**
   * What the on-screen keyboard does for `box` on this screen: Done and the
   * Y button. Screens with an edit box extend this.
   */
  virtualKeyboardRequest(box: GUIEditBox): VirtualKeyboardRequest {
    return { target: box };
  }

  /**
   * Open the on-screen keyboard for `box` when the pad or touch is in use
   * (or always, with `force`). True when the keyboard is open for it.
   */
  openVirtualKeyboard(box: GUIEditBox, force: boolean = false): boolean {
    const keyboard = this.manager?.MenuVirtualKeyboard;
    if(!keyboard || keyboard === (this as unknown) || !box) return false;
    if(keyboard.isOpenFor(box)) return true;
    // Only for a box on screen: a stale focus on a closed menu's box stays shut.
    if(!this.isVisible() || !this.isControlShown(box)) return false;
    if(!force && !isOnScreenKeyboardWanted()) return false;
    keyboard.openFor(this.virtualKeyboardRequest(box));
    return true;
  }

  /** Escape does what the menu's own Back or Cancel button does, like B. */
  triggerEscapePress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerEscapePress(); return; }
    this.triggerControllerBPress();
  }

  /** Back / View / Create: cancels like B on nearly every screen. */
  triggerControllerBackPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBackPress(); return; }
    this.triggerControllerBPress();
  }

  /**
   * Start / Menu / Options: flips a focused check box; on the in-game tab
   * menus it closes the menu like B.
   */
  triggerControllerStartPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerStartPress(); return; }
    if(this.overlay) return;
    const focus = this.getPadFocus();
    if(focus && BitWise.InstanceOfObject(focus, GUIControlTypeMask.GUICheckBox)){
      focus.click();
      return;
    }
    if(this.childMenu && this.childMenu === this.manager?.MenuTop){
      this.triggerControllerBPress();
      return;
    }
    // Info boxes with only an OK close on Start too.
    const back = this.findPadBackButton();
    if(back && String(back.name).toUpperCase() === 'BTN_OK'){
      back.click();
    }
  }

  triggerControllerDUpPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerDUpPress(); return; }
    this.padNavigate('up');
  }

  triggerControllerDDownPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerDDownPress(); return; }
    this.padNavigate('down');
  }

  triggerControllerDLeftPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerDLeftPress(); return; }
    this.padNavigate('left');
  }

  triggerControllerDRightPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerDRightPress(); return; }
    this.padNavigate('right');
  }

  triggerControllerBumperLPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperLPress(); return; }
    this.pageOverlay(-1);
  }

  triggerControllerBumperRPress(){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerBumperRPress(); return; }
    this.pageOverlay(1);
  }

  /** The bumpers page an open overlay; true when one took them. */
  pageOverlay(by: number): boolean {
    if(!this.overlay) return false;
    this.overlay.owner.overlayPage(by);
    return true;
  }

  /** Left stick moves focus like the d-pad. */
  triggerControllerLStickXPress( positive = false ){
    if(positive) this.triggerControllerDRightPress();
    else this.triggerControllerDLeftPress();
  }

  triggerControllerLStickYPress( positive = false ){
    if(positive) this.triggerControllerDDownPress();
    else this.triggerControllerDUpPress();
  }

  triggerControllerRStickXPress( positive = false ){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerRStickXPress(positive); return; }
  }

  /** Right stick scrolls the description (or focused) list. */
  triggerControllerRStickYPress( positive = false ){
    const target = this.padTarget();
    if(target !== this){ target.triggerControllerRStickYPress(positive); return; }
    const list = this.findPadScrollList();
    if(!list) return;
    if(positive) list.scrollDown();
    else list.scrollUp();
  }

  addEventListener(name: string, callback: Function){
    if(typeof callback !== 'function'){ return; }

    name = name.toUpperCase().trim();
    let listeners = this.eventListenters.get(name);
    if(!Array.isArray(listeners)){
      listeners = [callback];
      this.eventListenters.set(name, listeners);
    }else if(listeners.indexOf(callback) == -1){
      listeners.push(callback);
    }
  }

  removeEventListener(name: string, callback: Function){
    if(typeof callback !== 'function'){ return; }

    name = name.toUpperCase().trim();
    let listeners = this.eventListenters.get(name);
    if(Array.isArray(listeners)){
      let idx = listeners.indexOf(callback);
      if(idx >= 0){ listeners.splice(idx, 1); }
    }
  }

  triggerEventListener(name: string, ...args: any){
    name = name.toUpperCase().trim();
    let listeners = this.eventListenters.get(name);
    if(Array.isArray(listeners)){
      for(let i = 0; i < listeners.length; i++){
        listeners[i](...args);
      }
    }
  }

  gameStringParse(text: string){
    text = stripTextNotes(text.split('##')[0]).trim();
    if(!text.includes('<')) return text;

    // Token substitution has one token per name. keymap.2da can share names
    // (Pause = PauseKey non-remappable + Space remappable); remappable wins.
    const tokenByName = new Map<string, (typeof KeyMapper.ACTIONS_ALL)[number]>();
    for(let i = 0; i < KeyMapper.ACTIONS_ALL.length; i++){
      const keymap = KeyMapper.ACTIONS_ALL[i];
      if(!keymap?.name) continue;
      const existing = tokenByName.get(keymap.name);
      if(!existing || (!existing.remappable && keymap.remappable)){
        tokenByName.set(keymap.name, keymap);
      }
    }
    tokenByName.forEach((keymap) => {
      text = text.replace(keymap.tokenRegEx, keyTokenText(keymap));
    });

    return expandGameTokens(text);
  }

}
