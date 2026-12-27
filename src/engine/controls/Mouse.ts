import { Vector2, Vector3 } from "@math";
import type { GUIControl } from "@engine/gui";
import { ResolutionManager } from "@engine/managers/ResolutionManager";
import { MouseState } from "@core/enums/controls/MouseState";
import { MouseAxis } from "@core/enums/controls/MouseAxis";
import { GameState } from "@engine/runtime/GameState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { INI_POINTER_LOCK, isPointerLockEnabled } from "@engine/controls/gameplayOptions";

/** default mouse sensitivity (0x2C). */
const DEFAULT_MOUSE_SENSITIVITY = 0x2c;
/** Windows' default double-click time (ms) and reach (px either way). */
const DOUBLE_CLICK_MS = 500;
const DOUBLE_CLICK_SLOP = 4;
/** Reach of a double tap (px either way); a finger lands less exactly. */
export const DOUBLE_TAP_SLOP = 24;
const INI_MOUSE_SENSITIVITY = 'Game Options.Mouse Sensitivity';
const INI_REVERSE_BUTTONS = 'Game Options.Reverse Mouse Buttons';
const INI_MOUSE_LOOK = 'Game Options.Mouse Look';

/**
 * Mouse class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file Mouse.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class Mouse {
  static editor: any;
  static camera: any;
  static MouseX: number = 0;
  static MouseY: number = 0;
  static OldMouseX: number = 0;
  static OldMouseY: number = 0;
  static OffsetX: number = 0;
  static OffsetY: number = 0;
  static MouseDownX: number = 0;
  static MouseDownY: number = 0;
  static MouseDown: boolean = false;
  static ButtonState: MouseState;
  static MiddleMouseDown: boolean = false;
  static Dragging: boolean = false;
  static target: any;
  static CollisionPosition: Vector3 = new Vector3();
  static Vector: Vector2 = new Vector2();
  static Client: Vector2 = new Vector2();
  /** True while document.pointerLockElement is our game canvas. */
  static pointerLock: boolean = false;
  /** We want lock for the current camera-hold; false after release. */
  static pointerLockWanted: boolean = false;
  /** Browser rejected lock for this hold attempt — use absolute mouse until hold ends. */
  static pointerLockDenied: boolean = false;
  /** requestPointerLock is missing / unusable in this environment. */
  static pointerLockUnsupported: boolean = false;
  /**
   * What the lock is for: 'game' keeps the mouse for the whole game (the
   * software cursor moves by relative motion); 'look' only for one camera
   * drag, released when the drag ends.
   */
  static pointerLockMode: 'game' | 'look' | null = null;
  /** Tools that need the browser's cursor (e.g. the machinima studio); game-wide lock waits until none remain. */
  static readonly pointerLockHolds = new Set<string>();

  // Logical button states (after Reverse Mouse Buttons mapping)
  static leftDown: boolean = false;
  static leftClick: boolean = false;
  static rightDown: boolean = false;
  static rightClick: boolean = false;
  static middleDown: boolean = false;
  /** True from the second press of a double click until its release has been handled. */
  static doubleClick: boolean = false;
  private static lastPressTime: number = -Infinity;
  private static lastPressX: number = 0;
  private static lastPressY: number = 0;

  /**
   * Note a primary press and work out whether it completes a double click: a
   * second press soon after the first and within `slop` pixels of it. A third
   * quick press starts over.
   */
  static registerPress(clientX: number, clientY: number, slop: number = DOUBLE_CLICK_SLOP, now: number = performance.now()){
    Mouse.doubleClick = now - Mouse.lastPressTime <= DOUBLE_CLICK_MS
      && Math.abs(clientX - Mouse.lastPressX) <= slop
      && Math.abs(clientY - Mouse.lastPressY) <= slop;
    Mouse.lastPressTime = Mouse.doubleClick ? -Infinity : now;
    Mouse.lastPressX = clientX;
    Mouse.lastPressY = clientY;
  }

  /** Is the pointer more than `slop` pixels from the last primary press, on either axis? */
  static movedSincePress(clientX: number, clientY: number, slop: number = 0): boolean {
    return Math.abs(clientX - Mouse.lastPressX) > slop || Math.abs(clientY - Mouse.lastPressY) > slop;
  }

  /** g_bShiftActionState — full-stack give/transfer when true. */
  static shiftKey: boolean = false;

  /**
   * rightClickHeld / mouseCameraRotateToggle — chase-cam look is active.
   * Enter stores software cursor; exit restores it (Store/RestoreOldMousePosition).
   */
  static cameraHoldActive: boolean = false;
  /** True while the press that started camera-hold is still down (skip world click). */
  static cameraHoldConsumedPress: boolean = false;
  static storedCursorX: number = 0;
  static storedCursorY: number = 0;

  //positions
  static position: Vector2 = new Vector2();

  //MouseEvent client x/y
  static positionWindow: Vector2 = new Vector2();

  //MouseEvent client x/y
  static positionViewport: Vector2 = new Vector2();

  //Game UI mouse position (centered Y-up; legacy float path for sliders/map)
  static positionUI: Vector2 = new Vector2();

  /**
   * GUIManager mouse_x / mouse_y — top-left viewport pixel ints.
   * Drive GUI HitCheckMouse / GetLocalMouseCoords from these.
   */
  static positionViewportInt: { x: number; y: number } = { x: 0, y: 0 };

  //UI Control State
  static downItem: GUIControl;
  static clickItem: GUIControl;

  constructor(){

  }

  /**
   * A real pointer position has arrived (or one was restored). Until then the
   * game's cursor waits in the middle of the view: left at 0,0 it would sit
   * on the screen's left edge and turn the camera on its own.
   */
  static placed = false;

  /** Put the game's cursor in the middle of the game view, without counting it as placed. */
  static centre(){
    const box = (ResolutionManager.viewportHost ?? GameState.canvas) as HTMLElement | undefined;
    const rect = box?.getBoundingClientRect?.();
    const x = rect && rect.width > 0 ? rect.left + rect.width / 2 : (typeof window !== 'undefined' ? window.innerWidth / 2 : 0);
    const y = rect && rect.height > 0 ? rect.top + rect.height / 2 : (typeof window !== 'undefined' ? window.innerHeight / 2 : 0);
    Mouse.Update(x, y);
    Mouse.placed = false;
  }

  static Update(x: number, y: number){
    Mouse.placed = true;
    Mouse.positionWindow.x = x;
    Mouse.positionWindow.y = y;

    const res = ResolutionManager.screenResolution;
    const host = ResolutionManager.viewportHost;

    // Embedded hosts (Forge preview): map client coords into the host box.
    if(host){
      const rect = host.getBoundingClientRect();
      const localX = x - rect.left;
      const localY = y - rect.top;
      const vpW = Math.max(1, rect.width);
      const vpH = Math.max(1, rect.height);

      Mouse.positionViewport.x = localX;
      Mouse.positionViewport.y = localY;

      Mouse.position.x = Mouse.Vector.x = ( localX / vpW ) * 2 - 1;
      Mouse.position.y = Mouse.Vector.y = - ( localY / vpH ) * 2 + 1;
      Mouse.positionUI.x = Mouse.Vector.x = ( localX - (vpW / 2) );
      Mouse.positionUI.y = Mouse.Vector.y = - ( localY - (vpH / 2) );
      Mouse.positionViewportInt.x = Math.trunc(Mouse.positionViewport.x) | 0;
      Mouse.positionViewportInt.y = Math.trunc(Mouse.positionViewport.y) | 0;
      return;
    }

    if(res.isDynamicRes){
      Mouse.positionViewport.x = x;
      Mouse.positionViewport.y = y;

      Mouse.position.x = Mouse.Vector.x = ( x / window.innerWidth ) * 2 - 1;
      Mouse.position.y = Mouse.Vector.y = - ( y / window.innerHeight ) * 2 + 1;
      Mouse.positionUI.x = Mouse.Vector.x = ( x - (window.innerWidth/2) );
      Mouse.positionUI.y = Mouse.Vector.y = - ( y -(window.innerHeight/2) );
    }else{
      // Fixed resolutions render at res WxH then CSS-scale (vpScaleFactor) inside the
      // flex-centered viewport-wrapper. Map client coords through the scaled canvas
      // bounds so the software cursor stays locked to the hardware pointer.
      const canvas = GameState.canvas as HTMLCanvasElement | undefined;
      const rect = canvas?.getBoundingClientRect?.();
      if(rect && rect.width > 0 && rect.height > 0){
        Mouse.positionViewport.x = ((x - rect.left) / rect.width) * res.width;
        Mouse.positionViewport.y = ((y - rect.top) / rect.height) * res.height;
      }else{
        const scale = ResolutionManager.vpScaleFactor || 1;
        const winW = ResolutionManager.windowResolution.width;
        const winH = ResolutionManager.windowResolution.height;
        const displayedW = res.width * scale;
        const displayedH = res.height * scale;
        const offsetX = (winW - displayedW) / 2;
        const offsetY = (winH - displayedH) / 2;
        Mouse.positionViewport.x = (x - offsetX) / scale;
        Mouse.positionViewport.y = (y - offsetY) / scale;
      }

      Mouse.position.x = Mouse.Vector.x = ( Mouse.positionViewport.x / res.width ) * 2 - 1;
      Mouse.position.y = Mouse.Vector.y = - ( Mouse.positionViewport.y / res.height ) * 2 + 1;
      Mouse.positionUI.x = Mouse.Vector.x = ( Mouse.positionViewport.x - (res.width/2) );
      Mouse.positionUI.y = Mouse.Vector.y = - ( Mouse.positionViewport.y -(res.height/2) );
    }

    Mouse.positionViewportInt.x = Math.trunc(Mouse.positionViewport.x) | 0;
    Mouse.positionViewportInt.y = Math.trunc(Mouse.positionViewport.y) | 0;
  }

  /**
   * GetMouseSenSetting —
   * sensitivity * 0.01 * 45.0 + 10.0 (degrees scale for mouse deltas).
   */
  static getSensitivityDegrees(): number {
    const raw = Number(GameState.iniConfig?.getProperty?.(INI_MOUSE_SENSITIVITY));
    const sensitivity = Number.isFinite(raw) ? raw : DEFAULT_MOUSE_SENSITIVITY;
    return sensitivity * 0.01 * 45.0 + 10.0;
  }

  /** client_options->mouse_look (Game Options.Mouse Look). */
  static isMouseLookEnabled(): boolean {
    return Number(GameState.iniConfig?.getProperty?.(INI_MOUSE_LOOK)) === 1;
  }

  /** reverse_mouse_buttons (Game Options.Reverse Mouse Buttons). */
  static isReverseButtonsEnabled(): boolean {
    return !!Number(GameState.iniConfig?.getProperty?.(INI_REVERSE_BUTTONS));
  }

  /**
   * Map browser button (0/1/2) to logical left/right/middle after Reverse Mouse Buttons.
   */
  static mapBrowserButton(button: number): 'left' | 'right' | 'middle' | 'other' {
    if(button === 1) return 'middle';
    const reverse = Mouse.isReverseButtonsEnabled();
    if(button === 0) return reverse ? 'right' : 'left';
    if(button === 2) return reverse ? 'left' : 'right';
    return 'other';
  }

  /**
   * Reconcile logical button flags from a mouse event.
   * `event.buttons` alone is unreliable on down/up (the transitioning button may
   * be excluded or not yet included), so merge `event.button` for those types.
   */
  static updateButtonStateFromEvent(event: MouseEvent){
    const reverse = Mouse.isReverseButtonsEnabled();
    let physLeft = !!(event.buttons & 1);
    let physRight = !!(event.buttons & 2);
    let physMiddle = !!(event.buttons & 4);

    if(event.type === 'mousedown' || event.type === 'mouseup'){
      const logical = Mouse.mapBrowserButton(event.button);
      if(logical === 'left'){
        physLeft = event.type === 'mousedown';
      }else if(logical === 'right'){
        physRight = event.type === 'mousedown';
      }else if(logical === 'middle'){
        physMiddle = event.type === 'mousedown';
      }
    }

    Mouse.leftDown = reverse ? physRight : physLeft;
    Mouse.rightDown = reverse ? physLeft : physRight;
    Mouse.middleDown = physMiddle;
    Mouse.MiddleMouseDown = physMiddle;
  }

  /** Clear all button flags (window blur / missed mouseup recovery). */
  static clearButtonState(){
    Mouse.leftDown = false;
    Mouse.rightDown = false;
    Mouse.middleDown = false;
    Mouse.MiddleMouseDown = false;
  }

  /**
   * Whether chase-camera mouse look should consume deltas this frame.
   * UpdateCamera / ProcessInput: look state is `rightClickHeld`, inverted
   * when `mouse_look` is set — never left-button hold.
   */
  static isCameraHoldDesired(): boolean {
    if(GameState.Mode == EngineMode.GUI || GameState.Mode == EngineMode.DIALOG){
      return false;
    }
    if(GameState.Mode == EngineMode.FREELOOK){
      return false;
    }
    if(GameState.Mode != EngineMode.INGAME){
      return false;
    }
    // Logical right after Reverse Mouse Buttons
    const rightHeld = Mouse.rightDown;
    return Mouse.isMouseLookEnabled() ? !rightHeld : rightHeld;
  }

  /** Sync cameraHoldActive to isCameraHoldDesired (call once per frame). */
  static syncCameraHold(){
    const want = Mouse.isCameraHoldDesired();
    if(want && !Mouse.cameraHoldActive){
      Mouse.beginCameraHold();
    }else if(!want && Mouse.cameraHoldActive){
      Mouse.endCameraHold();
    }
  }

  static beginCameraHold(){
    if(Mouse.cameraHoldActive) return;
    Mouse.cameraHoldActive = true;
    Mouse.cameraHoldConsumedPress = true;
    Mouse.storedCursorX = Mouse.positionWindow.x;
    Mouse.storedCursorY = Mouse.positionWindow.y;
    // Avoid a one-frame look spike from absolute→relative transition
    Mouse.OldMouseX = Mouse.MouseX;
    Mouse.OldMouseY = Mouse.MouseY;
    // Classic RMB-hold hides the cursor; Mouse Look keeps it for clicking
    if(!Mouse.isMouseLookEnabled() && GameState.scene_cursor_holder){
      GameState.scene_cursor_holder.visible = false;
    }
  }

  static endCameraHold(){
    if(!Mouse.cameraHoldActive) return;
    Mouse.cameraHoldActive = false;
    Mouse.cameraHoldConsumedPress = false;
    // Restore frozen cursor only for classic RMB-hold look (keep pointer lock
    // if the player clicked the canvas to enable it).
    if(!Mouse.isMouseLookEnabled()){
      Mouse.Update(Mouse.storedCursorX, Mouse.storedCursorY);
    }
    if(GameState.scene_cursor_holder && !Mouse.lockedForLook()){
      // Don't revive the cursor while gamepad input mode is active.
      if(!GameState.controls?.controllerHidesCursor){
        GameState.scene_cursor_holder.visible = true;
      }
    }
  }

  /**
   * Request pointer lock on `element` (must be called from a user gesture).
   * On failure / unsupported, look continues with absolute mouse movement.
   */
  static tryRequestPointerLock(element: HTMLElement | null | undefined, mode: 'game' | 'look' = 'game'){
    if(!element || Mouse.pointerLockUnsupported){
      return;
    }
    if(Mouse.pointerLock){
      // Already locked for a drag: keep it for the game from now on.
      if(mode === 'game') Mouse.pointerLockMode = 'game';
      return;
    }
    Mouse.pointerLockMode = mode;
    if(typeof element.requestPointerLock !== 'function'){
      Mouse.pointerLockUnsupported = true;
      return;
    }
    // Fresh click may retry after a prior denial (Esc, focus loss, etc.).
    Mouse.pointerLockDenied = false;
    Mouse.pointerLockWanted = true;
    try{
      const result: any = element.requestPointerLock();
      if(result && typeof result.catch === 'function'){
        result.catch(() => {
          // Promise rejection — keep looking via absolute mouse
          Mouse.pointerLockDenied = true;
        });
      }
    }catch(_e){
      Mouse.pointerLockDenied = true;
    }
  }

  /** Release pointer lock if we hold it (safe no-op when unlocked). */
  static exitPointerLock(){
    Mouse.pointerLockWanted = false;
    Mouse.pointerLockMode = null;
    Mouse.pointerLockDenied = false;
    if(typeof document === 'undefined') return;
    if(document.pointerLockElement && typeof document.exitPointerLock === 'function'){
      try{
        document.exitPointerLock();
      }catch(_e){
        // ignore
      }
    }
    Mouse.pointerLock = false;
  }

  /** Whether the game keeps the mouse: the Pointer Lock option is on and no tool needs the browser's cursor. */
  static wantsGamePointerLock(): boolean {
    return isPointerLockEnabled(GameState.iniConfig) && Mouse.pointerLockHolds.size === 0;
  }

  /** The Pointer Lock option (on by default). */
  static isPointerLockEnabled(): boolean {
    return isPointerLockEnabled(GameState.iniConfig);
  }

  /** Turn the Pointer Lock option on or off and save it; off gives the mouse back now. */
  static setPointerLockEnabled(on: boolean){
    const ini = GameState.iniConfig;
    if(!ini) return;
    ini.setProperty(INI_POINTER_LOCK, on ? 1 : 0);
    void ini.save();
    if(!on && Mouse.pointerLock && Mouse.pointerLockMode === 'game' && !Mouse.cameraHoldActive){
      Mouse.exitPointerLock();
    }
  }

  /**
   * A tool that needs the browser's cursor while it is open (`hold` true)
   * suspends game-wide lock; camera drags still lock for their duration.
   */
  static holdPointerLock(owner: string, hold: boolean){
    if(hold) Mouse.pointerLockHolds.add(owner);
    else Mouse.pointerLockHolds.delete(owner);
    if(hold && Mouse.pointerLock && Mouse.pointerLockMode === 'game' && !Mouse.cameraHoldActive){
      Mouse.exitPointerLock();
    }
  }

  /** The game holds pointer lock for play (not only for a camera drag): the cursor is the game's own. */
  static lockedForGame(): boolean {
    return Mouse.pointerLock && Mouse.pointerLockMode === 'game';
  }

  /** The software cursor hides while the mouse is locked for a camera drag only. */
  static lockedForLook(): boolean {
    return Mouse.pointerLock && Mouse.pointerLockMode === 'look';
  }

  static getMouseAxis(axis: MouseAxis){
    if (axis == MouseAxis.X){
      if (Mouse.MouseX == Mouse.OldMouseX)
        return 0;
      else if (Mouse.MouseX > Mouse.OldMouseX)
        return 1;

      return -1;
    }else{
      if (Mouse.MouseY == Mouse.OldMouseY)
        return 0;
      else if (Mouse.MouseY < Mouse.OldMouseY)
        return 1;

      return -1;
    }
  }

}
