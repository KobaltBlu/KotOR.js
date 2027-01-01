import { storyParty } from "@engine/multiplayer/hero/storyParty";
import { orderSwitchWeapons } from "@engine/actions/orderSwitchWeapons";
import { Camera } from "@gpu/scene/Camera";
import { Scene } from "@gpu/scene/Node";
import { MathUtils } from "@math";
import { GameState } from "@engine/runtime/GameState";
import type { GUIControl, GUIListBox, GUIScrollBar, GameMenu } from "@engine/gui";
import { Utility } from "@core/utility/Utility";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { EngineState } from "@engine/enums/engine/EngineState";
import { AutoPauseState } from "@engine/enums/engine/AutoPauseState";
import { KeyMapAction } from "@core/enums/controls/KeyMapAction";
import { MiniGameType } from "@engine/enums/engine/MiniGameType";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { ViewportController } from "@engine/runtime/ViewportController";
import { BitWise } from "@core/utility/BitWise";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { ClientCameraMode } from "@engine/enums/engine/ClientCameraMode";
import { GUIControlTypeMask } from "@core/enums/gui/GUIControlTypeMask";
import { GUIDrag } from "@engine/gui/GUIDrag";
import { TooltipGate } from "@engine/gui/tooltipGate";
import { isScriptInputHeld, tickScriptInputHold } from "@engine/controls/scriptInputHold";
import { GUIControlEventFactory } from "@engine/gui/GUIControlEventFactory";
import { Keyboard } from "@engine/controls/Keyboard";
import { GamePad } from "@engine/controls/GamePad";
import { actionPanelButtonName, shouldRestorePadActionHighlight } from "@engine/controls/padActionHighlight";
import { resolvePadFamily } from "@engine/controls/gamepadGlyphs";
import { setPadInputActive, setTouchInputActive } from "@engine/controls/padActiveInput";
import { setPadTextFamily } from "@engine/controls/padKeyName";
import { computePrompts, GamepadPromptBar, type GamepadPromptContext } from "@engine/controls/GamepadPrompts";
import { GamepadButtonGlyphs, placeButtonGlyphs, type GlyphPlacement } from "@engine/controls/GamepadButtonGlyphs";
import { GamepadQuickMenu, type QuickMenuAvailability, type QuickMenuEntry } from "@engine/controls/GamepadQuickMenu";
import { Mouse } from "@engine/controls/Mouse";
import { minigamePrimaryPress } from "@engine/controls/minigamePrimaryPress";
import { padCameraLookAllowed } from "@engine/controls/padCameraLook";
import { KeyMapper, type Keymap } from "@engine/controls/KeyMapper";
import type { KeyInput } from "@engine/controls/KeyInput";
import { AnalogInput } from "@engine/controls/AnalogInput";
import { TGAObject } from "@core/resource/TGAObject";
import { GameFileSystem } from "@core/filesystem/GameFileSystem";
import { SaveGame } from "@engine/save/SaveGame";
import {
  createPlayerCamRelativeState,
  setPlayerAxes,
  applyStickAxes,
} from "@engine/controls/playerCamRelativeControl";
import { hasCancellableOrders } from "@engine/controls/heldMovement";
import { EventManager } from "@engine/managers/EventManager";
import type { Creature } from "@engine/module/creature/Creature";
import { ActionType } from "@core/enums/actions/ActionType";
import { ActionParameterType } from "@core/enums/actions/ActionParameterType";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { GameplayCapture } from '@engine/render/GameplayCapture';
import { ingameMouseLookY, isCombatMovementBlocked } from "@engine/controls/gameplayOptions";
import { gameInput, isGameKeyTarget } from "@engine/controls/gameKeyTarget";
import { clearOrdersForClick, isWalkingToTalk } from "@engine/controls/clickOrders";
import { nextScreenshotName } from "@engine/controls/screenshotName";
import { getClientCombatMode } from "@engine/combat/combatEngagement";
import { isSaving } from "@engine/save/saveInProgress";
import { askSoloMode } from "@engine/menu/soloModeQuery";
import { gameConsole, isConsoleToggleKey, isDebugMenuKey } from "@engine/console/GameConsole";

/** Quick load is held back this long after a quick save. */
const QUICKLOAD_HOLD_MS = 1000;
/** TSL with a pad plugged in: how long a still mouse keeps its cursor. */
const PAD_CURSOR_IDLE_SECONDS = 0.4;

/** "You can't access the Start Menu while controlling an unconscious character." */
const TLK_NO_MENU_WHILE_DOWN = 42628;

const TUTORIAL_PAUSE = 6;
const TUTORIAL_OPTIONS = 7;

const MENU_ARROW_KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

function ensurePlayerControl(creature: { playerControl?: ReturnType<typeof createPlayerCamRelativeState> }){
  if(!creature.playerControl){
    creature.playerControl = createPlayerCamRelativeState();
  }
  return creature.playerControl;
}

/**
 * Build forward axis from W+S together.
 * ProcessMappings runs every action every frame — per-key !down handlers that
 * zero axisForward race and wipe the other key (W lost to S's idle clear).
 */
function resolveKeyboardForwardAxis(): number {
  const up = !!KeyMapper.Actions[KeyMapAction.ActionUp]?.keyboardInput?.down;
  const down = !!KeyMapper.Actions[KeyMapAction.ActionDown]?.keyboardInput?.down;
  let forward = 0;
  if(up) forward += 1;
  if(down) forward -= 1;
  return forward;
}

/**
 * LMB-forward inject while chase-cam look is held:
 * When look is active and LMB is down, inject forward if the keyboard/stick
 * forward axis is 0. Mouse Look on: look is active while RMB is up → LMB alone
 * walks/runs forward. Classic: RMB look + LMB → forward while turning the camera.
 */
function resolvePlayerForwardAxis(): number {
  let forward = resolveKeyboardForwardAxis();
  if(Math.abs(forward) < 1e-4 && Mouse.leftDown && Mouse.isCameraHoldDesired()){
    forward = 1;
  }
  return forward;
}

/** The arrow keys steer minigames alongside the player's own keys: the two add up, to at most 1. */
function addMinigameArrows(axis: number, positive: KeyMapAction, negative: KeyMapAction): number {
  if(KeyMapper.Actions[positive]?.keyboardInput?.down) axis += 1;
  if(KeyMapper.Actions[negative]?.keyboardInput?.down) axis -= 1;
  return Math.max(-1, Math.min(1, axis));
}

/**
 * Build swoop/turret lateral axis from A+D together (same race-avoidance as resolveKeyboardForwardAxis).
 * Keys contribute ±1 to the minigame lateral axis.
 */
export function resolveMinigameKeyAxisX(): number {
  const left = !!KeyMapper.Actions[KeyMapAction.MGActionLeft]?.keyboardInput?.down
    || !!KeyMapper.Actions[KeyMapAction.MGActionLeft]?.gamepadInput?.pressed;
  const right = !!KeyMapper.Actions[KeyMapAction.MGActionRight]?.keyboardInput?.down
    || !!KeyMapper.Actions[KeyMapAction.MGActionRight]?.gamepadInput?.pressed;
  let x = 0;
  if(left) x -= 1;
  if(right) x += 1;
  return addMinigameArrows(x, KeyMapAction.ArrowRight, KeyMapAction.ArrowLeft);
}

/**
 * Turret pitch axis from W+S / d-pad up+down.
 */
export function resolveMinigameKeyAxisZ(): number {
  const up = !!KeyMapper.Actions[KeyMapAction.MGActionUp]?.keyboardInput?.down
    || !!KeyMapper.Actions[KeyMapAction.MGActionUp]?.gamepadInput?.pressed;
  const down = !!KeyMapper.Actions[KeyMapAction.MGActionDown]?.keyboardInput?.down
    || !!KeyMapper.Actions[KeyMapAction.MGActionDown]?.gamepadInput?.pressed;
  let z = 0;
  if(up) z += 1;
  if(down) z -= 1;
  return addMinigameArrows(z, KeyMapAction.ArrowUp, KeyMapAction.ArrowDown);
}

/**
 * ClientOptions minigame_yaxis — INI
 * "Game Options"."Reverse Minigame YAxis" (turret Z / mouse Y invert).
 */
function isMinigameYAxisReversed(): boolean {
  if(!GameState.iniConfig) return false;
  const raw = GameState.iniConfig.getProperty('Game Options.Reverse Minigame YAxis');
  if(raw === undefined || raw === null || raw === '') return false;
  return String(raw) !== '0';
}

/** Mouse delta scale applied before minigame mouse update. */
const MG_MOUSE_POLL_SCALE = 20;

/**
 * Swoop steering, -1 to 1. K1 adds the stick and the keys. TSL steers with the
 * mouse and the stick, and reads the keys only when neither moves.
 */
export function resolveSwoopSteering(isTSL: boolean, mouseX: number, stickX: number, keyX: number): number {
  const clamp = (value: number) => Math.max(-1, Math.min(1, value));
  if(!isTSL) return clamp(stickX + keyX);
  return clamp(mouseX / MG_MOUSE_POLL_SCALE + stickX) || clamp(keyX);
}

/**
 * IngameControls class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file IngameControls.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class IngameControls {
  /** Control flag bits — match ActionDrive / AddDriveAction. */
  static readonly DRIVE_FORWARD = 0x01;
  static readonly DRIVE_BACKWARD = 0x02;
  static readonly DRIVE_RUN = 0x03;
  static readonly DRIVE_STRAFE_LEFT = 0x04;
  static readonly DRIVE_STRAFE_RIGHT = 0x08;
  static readonly DRIVE_YAW_LEFT = 0x10;
  static readonly DRIVE_YAW_RIGHT = 0x20;

  /**
   * Drive-control gate: camera mode DRIVE or creature.driveControlActive.
   * DRIVE is shared with FreeLook. Not swoop minigame.
   */
  static isDriveControlActive(creature: Creature | undefined): boolean {
    if(!creature) return false;
    if(!creature.isCommandable) return false;
    if(creature.driveControlActive) return true;
    return GameState.clientCameraMode === ClientCameraMode.DRIVE;
  }

  /**
   * Apply stick/keyboard drive bits via AddDriveAction.
   */
  static applyDriveInput(creature: Creature, flags: number): void {
    if(!creature || !flags) return;
    if(!creature.canMove?.()) return;
    if(!creature.isCommandable) return;

    const facingRad = Utility.NormalizeRadian(FollowerCamera.facing + Math.PI / 2);
    let facingDeg = (facingRad * 180) / Math.PI;
    while(facingDeg < 0) facingDeg += 360;
    while(facingDeg >= 360) facingDeg -= 360;

    GameState.ActionFactory.AddDriveAction(creature, flags, facingDeg, {
      x: creature.position.x,
      y: creature.position.y,
      clear: true,
      retry: 2,
    });
    creature.controlled = true;
  }

  /**
   * Abort the front Drive action retry.
   */
  static abortDriveControl(creature: Creature | undefined): void {
    if(!creature?.actionQueue) return;
    const front = creature.actionQueue[0] as any;
    if(front?.type === ActionType.ActionDrive){
      front.setParameter?.(5, ActionParameterType.INT, 0);
    }
  }

  Mouse: Mouse = Mouse;
  KeyMapper: KeyMapper = KeyMapper;

  camera: Camera;
  element: HTMLElement;

  //controllers
  keyboard: Keyboard = new Keyboard();
  gamePad: GamePad;

  gamePadMovement: boolean = false;
  /**
   * The left stick has set the player's movement axes and they have not been
   * cleared yet. Kept across frames, so a release while the stick isn't read
   * (a menu up) still clears them once it is.
   */
  padHoldsAxes: boolean = false;

  /** Touch stick is driving the party leader this frame (keyboard idle must not zero it). */
  touchMovement: boolean = false;

  /** Last pointer input came from a touch screen; cleared by real mouse / keyboard input. */
  touchInputActive: boolean = false;

  /** Corner overlay showing pad button symbols for the current screen. */
  padPrompts: GamepadPromptBar = new GamepadPromptBar();
  padButtonGlyphs: GamepadButtonGlyphs = new GamepadButtonGlyphs();
  /** Y quick menu while playing with a pad. */
  quickMenu: GamepadQuickMenu = new GamepadQuickMenu();

  /** Touch input handler, ticked from Update (attached by the runtime bootstrap). */
  touch?: { update(delta: number): void };

  /**
   * When true, hide the software cursor until a keyboard or mouse event arrives.
   * Set by gamepad activity; cleared by key/mouse handlers.
   */
  controllerHidesCursor: boolean = false;

  /**
   * Gamepad HUD action-panel selection — selected panel for d-pad / A.
   * -1 = none (A → default action on selected object).
   */
  selectedActionPanelIndex: number = -1;

  plMoveEvent: (e: any) => void;

  constructor(camera: Camera, element: HTMLElement){

    this.camera = camera;
    this.element = element;

    this.gamePad = new GamePad();

    // The game's cursor starts in the middle of the view until the mouse moves.
    if(!Mouse.placed) Mouse.centre();

    this.initKeys();

    // Ask the browser to release the pointer
    document.addEventListener('pointerlockchange', this.plChangeCallback.bind(this), true);
    document.addEventListener('pointerlockerror', this.plErrorCallback.bind(this), true);

    // Browser context menu breaks RMB hold tracking; captures RMB for look.
    this.element.addEventListener('contextmenu', (event: Event) => {
      event.preventDefault();
    });

    window.addEventListener('blur', () => {
      FollowerCamera.navigateKeys.clear();
      this.keyboard.releaseAll();
      Mouse.clearButtonState();
      Mouse.syncCameraHold();
    });

    // Focus moving to the debug menu (or any other page element) takes the
    // keyboard from the game: keys held now would never see their key-up.
    window.addEventListener('focusin', (e: FocusEvent) => {
      if(isGameKeyTarget(e.target, this.element)) return;
      FollowerCamera.navigateKeys.clear();
      this.keyboard.releaseAll();
    });

    window.addEventListener('keydown', (e: KeyboardEvent) => {
      if(gameInput.off) return;
      // The console and debug menu keys work from anywhere, the debug menu's own fields included.
      const languageId = GameState.TLKManager?.TLKObject?.LanguageID ?? 0;
      if(!isGameKeyTarget(e.target, this.element) && !isConsoleToggleKey(e, languageId) && !isDebugMenuKey(e)) return;
      // The console takes its own keys (all of them while its command line is open).
      if(gameConsole().handleKeyDown(e)){
        e.preventDefault();
        FollowerCamera.navigateKeys.clear();
        this.keyboard.releaseAll();
        return;
      }
      if(GameState.areaTransitionPending || isSaving()) return;
      this.notifyKeyboardOrMouseInput();
      FollowerCamera.setNavigateKey(e.code, true);
      // Alt is the fly camera's slow key: keep the browser from taking focus to its menu.
      if(e.key === 'Alt' && (GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE) e.preventDefault();
      this.keyboard.onKeyDown(e);

      // While game-over, hurry the death fade on any key
      if(GameState.GameOverManager?.GetGameOver?.()){
        GameState.GameOverManager.OnDeathSequenceInput();
      }

      // F8 — toggle Navigate free-fly (debug); original cheat path remains CapsLock
      if(e.code === 'F8' && !e.repeat
        && (GameState.Mode == EngineMode.INGAME || GameState.Mode == EngineMode.FREELOOK)
        && GameState.State != EngineState.PAUSED){
        if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
          FollowerCamera.endNavigate();
          if(GameState.Mode == EngineMode.FREELOOK){
            EngineModeController.SetEngineMode(EngineMode.INGAME);
          }
        }else if((GameState.clientCameraMode | 0) !== ClientCameraMode.FREELOOK){
          if(GameState.Mode == EngineMode.FREELOOK){
            EngineModeController.SetEngineMode(EngineMode.INGAME);
          }
          FollowerCamera.beginNavigate(false);
        }
        e.preventDefault();
      }

      // An open drop-down's list takes the keys, whatever the mouse last pressed.
      const overlayOwner = GameState.MenuManager.GetForegroundMenu()?.overlay?.owner;
      if(overlayOwner){
        overlayOwner.onKeyDown?.(e);
      }else if(GameState.MenuManager.activeGUIElement){
        if(typeof GameState.MenuManager.activeGUIElement.onKeyDown === 'function'){
          GameState.MenuManager.activeGUIElement.onKeyDown(e);
        }
      }

      const ae = GameState.MenuManager.activeGUIElement as { editable?: boolean } | undefined;
      const editingTextField = !!(ae && ae.editable === true);

      // Overlay modals (save name, confirm) must receive keys — not the menu underneath.
      // Looked up first: a menu opened by this key must not get the key as well.
      const foreground = GameState.MenuManager.GetForegroundMenu();
      if(!editingTextField && this.pressMenuKey(e, !!overlayOwner)) e.preventDefault();

      if(foreground){
        foreground.triggerEventListener('keydown', e);
      }
    });

    window.addEventListener('keyup', (e: KeyboardEvent) => {
      FollowerCamera.setNavigateKey(e.code, false);
      if(!isGameKeyTarget(e.target, this.element)){
        // Still let go of it, so a key pressed in the game and released in a
        // page element doesn't stay held.
        this.keyboard.onKeyUp(e);
        return;
      }
      this.notifyKeyboardOrMouseInput();
      /**
       * Debugger Hotkey
       */
      if(e.key == 'D' && e.ctrlKey && e.shiftKey){
        GameState.Debugger.toggle();
      }

      /**
       * Generate a TGA Screenshot of the Game canvas and export it to the game directory
       */
      if(e.key == 'PrintScreen'){
        // TSL takes them whatever the option says.
        const isK1 = GameState.GameKey == GameEngineType.KOTOR;
        if(isK1 && GameState.iniConfig.getProperty('Game Options.EnableScreenShot') != 1){
          return;
        }
        const width = GameState.ResolutionManager.getViewportWidth();
        const height = GameState.ResolutionManager.getViewportHeight();
        // Drawn now (without the cursor); read back asynchronously.
        const ssCanvas = GameplayCapture.captureScreen(width, height, !isK1 || GameplayCapture.screenshotShowsGUI());

        void (async () => {
          const tga = TGAObject.FromCanvas(await ssCanvas);
          const ssFilename = nextScreenshotName(await GameFileSystem.readdir(''), isK1);

          /**
           * Export the generated TGAObject as a TGA Image
           */
          await GameFileSystem.writeFile(ssFilename, await tga.toExportBuffer());
        })();
      }

      this.keyboard.onKeyUp(e);

      if(GameState.MenuManager.activeGUIElement){
        if(typeof GameState.MenuManager.activeGUIElement.onKeyUp === 'function'){
          GameState.MenuManager.activeGUIElement.onKeyUp(e);
        }
      }

      // Letting go of the Enter that worked a menu is not a key for the next one.
      if((e.code === 'Enter' || e.code === 'NumpadEnter') && this.menuEnterHeld){
        this.menuEnterHeld = false;
        return;
      }

      const foreground = GameState.MenuManager.GetForegroundMenu();
      if(foreground){
        foreground.triggerEventListener('keyup', e);
      }
    });

    window.addEventListener('mousedown', (event: MouseEvent) => {
      this.notifyKeyboardOrMouseInput();
      // Ignore clicks on React/chrome overlays that sit above the game canvas.
      if(!this.isGameCanvasMouseTarget(event)){
        return;
      }

      // Block GUI selection while a movie is playing
      if(GameState.VideoManager.isMoviePlaying()){
        return;
      }

      const logical = Mouse.mapBrowserButton(event.button);
      Mouse.updateButtonStateFromEvent(event);
      if(logical === 'left') this.pressTurnsCamera = Mouse.isCameraHoldDesired();
      this.primaryDownAt(event.clientX, event.clientY, !!event.shiftKey, logical === 'left', event.target == this.element);
      if(logical === 'right') this.rightDownOnGui();
      if(
        logical === 'left' && event.target == this.element &&
        GameState.Mode == EngineMode.MINIGAME &&
        !Mouse.downItem && !Mouse.clickItem &&
        !GameState.MenuManager.activeModals.length
      ){
        minigamePrimaryPress(
          GameState.module?.area?.miniGame as any,
          GameState.GameKey,
          GameState.State != EngineState.RUNNING,
        );
      }

      // Clicking the game canvas locks the mouse (a user gesture): for the
      // whole game by default, or just for a camera drag while game-wide lock
      // is off or a tool needs the cursor. If the browser denies it, the
      // cursor and look carry on with absolute mouse movement.
      Mouse.syncCameraHold();
      if(event.target === this.element && !this.touchInputActive && GameState.Mode != EngineMode.LOADING){
        if(Mouse.wantsGamePointerLock()){
          Mouse.tryRequestPointerLock(this.element, 'game');
        }else if(
          Mouse.cameraHoldActive && !Mouse.isMouseLookEnabled() &&
          (GameState.Mode == EngineMode.INGAME || GameState.Mode == EngineMode.FREELOOK)
        ){
          Mouse.tryRequestPointerLock(this.element, 'look');
        }
      }
    });

    window.addEventListener('wheel', (e: WheelEvent) => {
      this.notifyKeyboardOrMouseInput();
      // Fly camera: the wheel over the game sets the flying speed.
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE
        && e.target instanceof HTMLCanvasElement && e.deltaY){
        FollowerCamera.adjustNavigateSpeed(e.deltaY < 0 ? 1 : -1);
      }
    }, { passive: true });

    window.addEventListener('mousemove', (event: MouseEvent) => {
      // Real mouse motion restores the cursor after gamepad use (any target).
      if(event.movementX || event.movementY){
        this.notifyKeyboardOrMouseInput();
        this.pointerIdle = 0;
      }

      // Allow look while pointer-locked; otherwise only track when over the canvas
      // (or while a canvas-started drag is held).
      if(!this.isGameCanvasMouseTarget(event) && !Mouse.leftDown && !Mouse.rightDown){
        return;
      }

      // Block GUI selection while a movie is playing
      if(GameState.VideoManager.isMoviePlaying()){
        return;
      }

      // Recover from missed mouseup (context menu, focus loss, etc.).
      Mouse.updateButtonStateFromEvent(event);
      Mouse.syncCameraHold();

      const trackLookDeltas =
        Mouse.pointerLock ||
        Mouse.isCameraHoldDesired() ||
        GameState.Mode == EngineMode.FREELOOK ||
        (
          GameState.Mode == EngineMode.MINIGAME &&
          this.minigameUsesMouse()
        );

      if(trackLookDeltas && (event.movementX || event.movementY)){
        Mouse.MouseX += event.movementX;
        Mouse.MouseY += event.movementY;
      }

      if(Mouse.pointerLock){
        // Relative motion moves the game's cursor, which stops at the canvas edges.
        const rect = this.element?.getBoundingClientRect();
        let x = Mouse.positionWindow.x + event.movementX;
        let y = Mouse.positionWindow.y + event.movementY;
        if(rect && rect.width > 0 && rect.height > 0){
          x = Math.min(rect.right - 1, Math.max(rect.left, x));
          y = Math.min(rect.bottom - 1, Math.max(rect.top, y));
        }
        Mouse.Update(x, y);
      }else{
        // Always track absolute position for GUI / world clicks.
        Mouse.Update( event.clientX, event.clientY );
        const offsetLeft = this.element?.offsetLeft ?? 0;
        const offsetTop = this.element?.offsetTop ?? 0;
        if(trackLookDeltas){
          if(!event.movementX && !event.movementY){
            Mouse.MouseX = event.pageX - offsetLeft;
            Mouse.MouseY = event.pageY - offsetTop;
          }
        }else{
          // Not looking — keep delta buffers aligned so stray movement never rotates.
          Mouse.MouseX = event.pageX - offsetLeft;
          Mouse.MouseY = event.pageY - offsetTop;
          Mouse.OldMouseX = Mouse.MouseX;
          Mouse.OldMouseY = Mouse.MouseY;
        }
      }

      const showCursor =
        !this.controllerHidesCursor &&
        !Mouse.lockedForLook() &&
        GameState.Mode != EngineMode.FREELOOK &&
        !(Mouse.cameraHoldActive && !Mouse.isMouseLookEnabled());
      if(showCursor && GameState.scene_cursor_holder){
        GameState.scene_cursor_holder.visible = true;
      }

      if(Mouse.leftDown && Mouse.clickItem?.drag){
        GUIDrag.track(Mouse.clickItem, event.clientX, event.clientY);
      }
      this.forwardDragToDownItem();
    });

    window.addEventListener('mouseup', (event: MouseEvent) => {
      // Finish a canvas-started press even if release lands on overlay chrome;
      // otherwise ignore presses that never hit the canvas.
      if(!this.isGameCanvasMouseTarget(event) && !Mouse.leftDown && !Mouse.rightDown){
        return;
      }

      // Block GUI and in-game selection while a movie is playing
      if(GameState.VideoManager.isMoviePlaying() && Mouse.mapBrowserButton(event.button) === 'left'){
        if(this.isGameCanvasMouseTarget(event)){
          GameState.VideoManager.skipMovie();
        }
        return;
      }

      const logical = Mouse.mapBrowserButton(event.button);
      Mouse.shiftKey = !!event.shiftKey;

      Mouse.updateButtonStateFromEvent(event);

      // End/start look immediately on button release (releases pointer lock).
      Mouse.syncCameraHold();

      // Only logical left release drives GUI / world click / dialog skip
      if(logical !== 'left'){
        if(logical === 'right'){
          GameState.MenuManager.GetForegroundMenu()?.onRightClick();
        }
        return;
      }

      if(Mouse.isCameraHoldDesired()) this.pressTurnsCamera = true;
      this.primaryUpAt(event.clientX, event.clientY);
    });

    // Wheel → one-index (or oversized page-step) scroll via GUIListBox.scrollUp/Down
    document.body.addEventListener('wheel', (e: WheelEvent) => {
      if(!this.isGameCanvasMouseTarget(e)){
        return;
      }
      // Sideways scrolling is not a wheel step.
      if(!e.deltaY) return;
      TooltipGate.onWheel();
      if(e.deltaY < 0){
        if(BitWise.InstanceOf(GameState.MenuManager.hoveredGUIElement?.objectType, GUIControlTypeMask.GUIListBox)){
          (GameState.MenuManager.hoveredGUIElement as GUIListBox).scrollUp();
        }else if(BitWise.InstanceOf(GameState.MenuManager.hoveredGUIElement?.objectType, GUIControlTypeMask.GUIScrollBar)){
          (GameState.MenuManager.hoveredGUIElement as GUIScrollBar).list.scrollUp();
        }else{
          this.cycleHoveredActionMenu(-1);
        }
      }else{
        if(BitWise.InstanceOf(GameState.MenuManager.hoveredGUIElement?.objectType, GUIControlTypeMask.GUIListBox)){
          (GameState.MenuManager.hoveredGUIElement as GUIListBox).scrollDown();
        }else if(BitWise.InstanceOf(GameState.MenuManager.hoveredGUIElement?.objectType, GUIControlTypeMask.GUIScrollBar)){
          (GameState.MenuManager.hoveredGUIElement as GUIScrollBar).list.scrollDown();
        }else{
          this.cycleHoveredActionMenu(1);
        }
      }
    });

    GameState.canvas.addEventListener('contextmenu', (e: MouseEvent) => {
      e.preventDefault();
    });

  }

  /**
   * Primary (logical left) press at a client position. Shared by the mouse
   * listener and touch input; button state must already be set by the caller.
   * Non-primary presses only refresh the cursor position and clear GUI state.
   */
  primaryDownAt(clientX: number, clientY: number, shift: boolean, isPrimary: boolean = true, onCanvas: boolean = true, doubleClickSlop?: number){
    if(!Mouse.pointerLock){
      Mouse.Update(clientX, clientY);
    }
    if(onCanvas){
      GameState.MenuManager.activeGUIElement = undefined;
    }

    const customEvent = GUIControlEventFactory.generateEventObject();

    TooltipGate.onPress();
    GUIDrag.cancel();
    Mouse.downItem = null;
    Mouse.clickItem = null;
    Mouse.shiftKey = !!shift;

    // On the way out of the area, or while a save is written, the player's controls are off.
    if(GameState.areaTransitionPending || isSaving()) return;

    // GUI / world action clicks (logical left). Camera hold is RMB-only
    // (Mouse Look inverts RMB sense per-frame — never steals LMB).
    if(!isPrimary){
      return;
    }
    this.skipLineOnPress();
    Mouse.registerPress(clientX, clientY, doubleClickSlop);
    const uiControls = this.MenuGetActiveUIElements();
    for(let i = 0; i < uiControls.length; i++){
      if(!customEvent.propagate)
        break;

      const control = uiControls[i];
      if(!(control.widget.parent instanceof Scene) && control.widget.visible){
        if(GameState.debug.CONTROLS)
          console.log('uiControls', control)
        try{
          if(control.processEventListener('mouseDown', [customEvent])){
            Mouse.downItem = control;
            customEvent.propagate = false;
          }

          if(control.eventListeners['click'].length){
            Mouse.clickItem = control;
            customEvent.propagate = false;
          }
        }catch(e){

        }
      }
    }
  }

  /** Turrets aim with the mouse in both games; only TSL steers a swoop with it. */
  private minigameUsesMouse(): boolean {
    const type = GameState.module?.area?.miniGame?.type;
    return type === MiniGameType.TURRET || (type === MiniGameType.SWOOPRACE && GameState.GameKey == GameEngineType.TSL);
  }

  /** Put the cursor back in the middle each frame, unless the game is paused. */
  private recentreMinigameMouse(){
    if(GameState.State != EngineState.RUNNING){
      Mouse.OldMouseX = Mouse.MouseX;
      Mouse.OldMouseY = Mouse.MouseY;
      return;
    }
    const cx = (this.element?.clientWidth || window.innerWidth) * 0.5;
    const cy = (this.element?.clientHeight || window.innerHeight) * 0.5;
    const ox = this.element?.offsetLeft || 0;
    const oy = this.element?.offsetTop || 0;
    Mouse.Update(ox + cx, oy + cy);
    Mouse.MouseX = cx;
    Mouse.MouseY = cy;
    Mouse.OldMouseX = cx;
    Mouse.OldMouseY = cy;
  }

  /** Send a held primary-button drag to the GUI control that took the press (sliders, scrollbars). */
  forwardDragToDownItem(){
    if(Mouse.downItem && Mouse.leftDown && !(Mouse.cameraHoldActive && !Mouse.isMouseLookEnabled())){
      if(BitWise.InstanceOf(Mouse.downItem?.objectType, GUIControlTypeMask.GUIControl)){
        if(!(Mouse.downItem.widget.parent instanceof Scene)){
          Mouse.downItem.processEventListener('mouseMove', [])
        }
      }
    }
  }

  /** A click anywhere skips the line being spoken, as soon as the button goes down. */
  private skipLineOnPress(){
    if(GameState.Mode != EngineMode.DIALOG || isScriptInputHeld() || this.getTopInputModal()) return;
    GameState.CutsceneManager.playerSkip();
  }

  /**
   * Primary (logical left) release at a client position: GUI mouseUp/click,
   * then world selection / use on the in-game overlay.
   */
  /** Tell the topmost control under the pointer that takes it about a right press. */
  rightDownOnGui(){
    for(const control of this.MenuGetActiveUIElements()){
      if(!control.isVisible()) continue;
      if(control.processEventListener('rightMouseDown')) return;
    }
  }

  /** The mouse is turning the camera, so a click means nothing to the world. */
  private pressTurnsCamera = false;

  primaryUpAt(clientX: number, clientY: number){
    if(GameState.areaTransitionPending || isSaving()){
      GUIDrag.cancel();
      Mouse.downItem = null;
      Mouse.clickItem = null;
      return;
    }

    const turnsCamera = this.pressTurnsCamera;
    this.pressTurnsCamera = false;

    if(!Mouse.pointerLock){
      Mouse.Update( clientX, clientY );
    }

    // Letting go of a dragged picture drops it instead of clicking.
    if(GUIDrag.active){
      Mouse.downItem = undefined;
      Mouse.clickItem = undefined;
      Mouse.doubleClick = false;
      GUIDrag.drop();
      return;
    }

    // : click during death sequence hurries the fade (before UI click handling)
    if(GameState.GameOverManager?.GetGameOver?.()){
      GameState.GameOverManager.OnDeathSequenceInput();
    }

    let clickCaptured = false;

    const customEvent = GUIControlEventFactory.generateEventObject();

    //Try to fire mouse up regardless if mouse is still inside object
    if(BitWise.InstanceOf(Mouse.downItem?.objectType, GUIControlTypeMask.GUIControl)){
      if(!(Mouse.downItem.widget.parent instanceof Scene)){
        try{
          Mouse.downItem.processEventListener('mouseUp', [customEvent]);
        }catch(e){
          console.error(e);
        }
      }
    }

    // Letting go anywhere but on the pressed control takes the press back.
    if(
      BitWise.InstanceOf(Mouse.clickItem?.objectType, GUIControlTypeMask.GUIControl) &&
      Mouse.clickItem.widget?.visible &&
      !(Mouse.clickItem.widget.parent instanceof Scene)
    ){
      clickCaptured = true;
      const control = Mouse.clickItem;
      if(this.isReleaseOver(control, clientX, clientY)){
        try{
          Mouse.clickItem = null;
          GameState.MenuManager.activeGUIElement = control;
          control.processEventListener('click', [customEvent]);
          if(control.clickSound) GameState.guiAudioEmitter.playSoundFireAndForget(control.clickSound);
          EventManager.FireEvent('menu.click', {
            name: control.name,
            menu: control.menu.constructor.name
          });
        }catch(e){
          console.error(e);
        }
      }
    }
    Mouse.doubleClick = false;

    let selectedObject = clickCaptured;

    if(!clickCaptured && (GameState.Mode != EngineMode.DIALOG)){
      if(GameState.Mode == EngineMode.INGAME && !turnsCamera && GameState.MenuManager.GetCurrentMenu() == GameState.MenuManager.InGameOverlay){
        const gameObject = isWalkingToTalk(GameState.PartyManager.getCurrentPlayer())
          ? undefined : GameState.CursorManager.getObjectUnderMouse(this.MenuGetActiveUIElements());
        if(BitWise.InstanceOf(gameObject?.objectType, GameObjectType.GameObject)){
          if(gameObject.isUseable() && gameObject != GameState.PartyManager.getCurrentPlayer()){

            selectedObject = true;

            // A second click carries out the default action, however far off the target is.
            if(GameState.CursorManager.selectedObject == gameObject){
              GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_actuse');
              if(typeof gameObject.onClick === 'function'){
                const pc = GameState.PartyManager.getCurrentPlayer();
                clearOrdersForClick(pc, gameObject);
                gameObject.onClick(pc);
              }else{
                let distance = GameState.PartyManager.getCurrentPlayer().position.distanceTo(gameObject.position);
                if(distance > 1.5 && !(GameState.noClickTimer > 0)){
                  GameState.PartyManager.getCurrentPlayer().clearAllActions();
                  gameObject.clearAllActions();
                  GameState.PartyManager.getCurrentPlayer().actionDialogObject(gameObject);
                }
              }
            }
            GameState.CursorManager.setReticleSelectedObject(gameObject);
            FollowerCamera.clearFocusObject();
          }
          if(GameState.debug.SELECTED_OBJECT)
            console.log('Ingame Object', gameObject);
        }else{
          if(GameState.debug.SELECTED_OBJECT)
            console.log('Object', gameObject);
        }

        if(!selectedObject){
          // GameState.CursorManager.hovered = GameState.CursorManager.hoveredObject = GameState.CursorManager.selected = GameState.CursorManager.selectedObject = undefined;
        }
      }
    }

    Mouse.downItem = undefined;
    Mouse.clickItem = undefined;
    // The press that brought up the replies is over: the next one may pick, even within the same frame.
    if(GameState.Mode == EngineMode.DIALOG) GameState.CutsceneManager.replySelectLocked = false;
  }

  /**
   * Is the pointer still on the control it pressed, or on something inside it?
   * A pointer that has not moved counts as on it: the floating target menu
   * slides with the camera under a still mouse.
   */
  private isReleaseOver(control: GUIControl, clientX: number, clientY: number): boolean {
    if(!Mouse.movedSincePress(clientX, clientY)) return true;
    return this.MenuGetActiveUIElements().some((over) => {
      for(let at: GUIControl | undefined = over; at; at = at.parent){
        if(at === control) return true;
      }
      return false;
    });
  }

  /**
   * Which screen the pad is driving, for the button prompt bar.
   */
  getGamepadPromptContext(): GamepadPromptContext {
    if(GameState.VideoManager?.isMoviePlaying?.() || GameState.Mode == EngineMode.MOVIE){
      return { screen: 'movie' };
    }
    const menu = this.getPadMenu();
    switch(GameState.Mode){
      case EngineMode.MINIGAME:
        return { screen: 'minigame' };
      case EngineMode.DIALOG: {
        const replies = (menu as any)?.LB_REPLIES;
        const cutscene = GameState.CutsceneManager;
        return {
          screen: 'dialog',
          dialogHasReplies: !!replies?.isVisible?.(),
          dialogUnskippable: !!cutscene?.isListening && !cutscene.isLineSkippable(),
        };
      }
      case EngineMode.INGAME:
        if(!menu || menu === GameState.MenuManager.InGameOverlay){
          return { screen: this.selectedActionPanelIndex >= 0 ? 'actionPanel' : 'ingame' };
        }
        break;
      case EngineMode.GUI:
        break;
      default:
        return { screen: 'none' };
    }
    if(!menu) return { screen: 'none' };
    // The in-game overlay keeps the base (no-op) bumper handlers, so a menu
    // with its own handler supports LB / RB tab switching.
    const baseBumper = GameState.MenuManager.InGameOverlay?.triggerControllerBumperLPress;
    return {
      screen: 'menu',
      menuHasBack: !!menu.padTarget().findPadBackButton(),
      menuHasTabs: !!baseBumper && menu.triggerControllerBumperLPress !== baseBumper,
    };
  }

  /** Show pad button prompts while the pad is the active input (TSL's on-button symbols: while one is plugged in). */
  updateGamepadPrompts(){
    const promptSetting = GameState.iniConfig?.getProperty?.('Game Options.Controller Prompts');
    const enabled = promptSetting === undefined || promptSetting === null || promptSetting === '' || Number(promptSetting) !== 0;
    const override = Number(GameState.iniConfig?.getProperty?.('Game Options.Controller Glyphs')) || 0;
    const family = resolvePadFamily(this.gamePad.gamePad?.id, override);
    if(this.quickMenu.isOpen) this.quickMenu.render(this.quickMenuAvailability(), family);
    else this.quickMenu.hide();
    // A simulated pad keeps its prompts up while the mouse is in use.
    const padInputActive = this.controllerHidesCursor || !!GamePad.simulatedFamily;
    setPadInputActive(!!this.gamePad.gamePad && padInputActive && !this.touchInputActive);
    setTouchInputActive(this.touchInputActive);
    // Key tokens in game text (PRESS <Pause> TO CONTINUE) name the pad button while it is in use.
    setPadTextFamily(this.gamePad.gamePad && padInputActive && !this.touchInputActive ? family : undefined, this.gamePad.gamePad?.id);
    // TSL keeps the symbols on a screen's buttons while a pad is plugged in, whatever is in use.
    const showOnControls = padInputActive || GameState.GameKey == GameEngineType.TSL;
    if(!enabled || !this.gamePad.gamePad || !showOnControls || this.touchInputActive || this.quickMenu.isOpen){
      this.padPrompts.hide();
      this.padButtonGlyphs.hide();
      return;
    }
    const placements = this.placeMenuButtonGlyphs();
    this.padButtonGlyphs.update(placements, family);
    if(!padInputActive){
      this.padPrompts.hide();
      return;
    }
    // Buttons already drawn on a control are left out of the corner bar.
    const onControls = new Set<string>();
    for(const p of placements) for(const b of p.buttons) onControls.add(b);
    const prompts = computePrompts(this.getGamepadPromptContext()).filter((p) => !onControls.has(p.button));
    this.padPrompts.update(prompts, family);
  }

  /** Where the open menu's pad button symbols go, in GUI pixels from the view's top-left. */
  placeMenuButtonGlyphs(): GlyphPlacement[] {
    if(GameState.VideoManager?.isMoviePlaying?.()) return [];
    const menu = this.getPadMenu();
    if(!menu || menu === GameState.MenuManager.InGameOverlay) return [];
    const width = GameState.ResolutionManager.getViewportWidth();
    const height = GameState.ResolutionManager.getViewportHeight();
    if(!width || !height) return [];
    const targets = menu.getPadButtonGlyphs();
    return placeButtonGlyphs(targets, { width, height, scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0 }, menu.getPadTextObstacles());
  }

  /**
   * True when the event landed on the game canvas (or pointer lock owns look input).
   * React chrome overlaying the canvas uses other targets and must not drive game input.
   */
  isGameCanvasMouseTarget(event: Event): boolean {
    if(Mouse.pointerLock){
      return true;
    }
    return event.target === this.element;
  }

  /** Keyboard / mouse activity — show software cursor again. */
  notifyKeyboardOrMouseInput(){
    this.controllerHidesCursor = false;
    this.touchInputActive = false;
  }

  /** Seconds since the mouse last moved. */
  private pointerIdle = 0;

  /** The pad is in use, or (TSL) one is plugged in and the mouse has been still for a moment. */
  isCursorHidden(): boolean {
    if(this.controllerHidesCursor) return true;
    return GameState.GameKey == GameEngineType.TSL && !!this.gamePad.gamePad && this.pointerIdle >= PAD_CURSOR_IDLE_SECONDS;
  }

  /** Unlight what the mouse pointer lit, so only the pad's focus shows. */
  clearMouseHover(){
    const mm = GameState.MenuManager;
    if(!mm) return;
    for(const menu of [...(mm.activeMenus || []), ...(mm.activeModals || [])]){
      menu?.clearMouseHover?.();
    }
  }

  /** Any meaningful pad activity — hide software cursor until KBM returns. */
  pollGamepadHidesCursor(){
    if(!(this.gamePad.gamePad instanceof Gamepad)) return;
    const gp = this.gamePad;
    const stick =
      Math.abs(gp.stick_l_x.value) > 0.2 || Math.abs(gp.stick_l_y.value) > 0.2 ||
      Math.abs(gp.stick_r_x.value) > 0.2 || Math.abs(gp.stick_r_y.value) > 0.2 ||
      Math.abs(gp.trigger_l.value) > 0.25 || Math.abs(gp.trigger_r.value) > 0.25;
    const btn =
      gp.button_a.down || gp.button_b.down || gp.button_x.down || gp.button_y.down ||
      gp.button_bumper_l.down || gp.button_bumper_r.down ||
      gp.button_d_up.down || gp.button_d_down.down || gp.button_d_left.down || gp.button_d_right.down ||
      gp.button_start.down || gp.button_back.down ||
      gp.stick_l.down || gp.stick_r.down ||
      gp.button_a.pressed || gp.button_b.pressed || gp.button_x.pressed || gp.button_y.pressed ||
      gp.button_bumper_l.pressed || gp.button_bumper_r.pressed ||
      gp.button_d_up.pressed || gp.button_d_down.pressed || gp.button_d_left.pressed || gp.button_d_right.pressed ||
      gp.button_start.pressed || gp.button_back.pressed ||
      gp.stick_l.pressed || gp.stick_r.pressed ||
      gp.trigger_l.pressed || gp.trigger_r.pressed;
    if(stick || btn){
      if(!this.controllerHidesCursor) this.clearMouseHover();
      this.controllerHidesCursor = true;
    }
  }

  initKeys(){
    KeyMapper.BindKeyboard(this.keyboard, GameState.iniConfig);
    KeyMapper.BindGamepad(this.gamePad);

    //W / S / dual-mouse — resolve forward together (see resolvePlayerForwardAxis)
    const applyWasdMove = () => {
      if(this.gamePadMovement || this.touchMovement) return;
      const followee = GameState.PartyManager.party[0] as Creature | undefined;
      const forward = resolvePlayerForwardAxis();
      if(!followee?.canMove?.()){
        // A key let go while the character can't move must not walk them off afterwards.
        if(!forward && followee?.playerControl?.active){
          setPlayerAxes(followee.playerControl, 0, followee.playerControl.axisRight || 0, !!followee.walk);
        }
        return;
      }

      const walking = !!followee.walk;

      if(IngameControls.isDriveControlActive(followee)){
        if(!forward){
          IngameControls.abortDriveControl(followee);
          return;
        }
        if(forward > 0){
          IngameControls.applyDriveInput(followee, walking ? IngameControls.DRIVE_FORWARD : IngameControls.DRIVE_RUN);
        }else{
          IngameControls.applyDriveInput(followee, IngameControls.DRIVE_BACKWARD);
        }
        GameState.scene_cursor_holder.visible = true;
        FollowerCamera.clearFocusObject();
        return;
      }

      const ctrl = ensurePlayerControl(followee);
      if(!forward){
        setPlayerAxes(ctrl, 0, ctrl.axisRight || 0, walking);
        return;
      }
      // Combat Movement off: the key is held but does nothing while in combat mode.
      setPlayerAxes(ctrl, forward, ctrl.axisRight || 0, walking);
      if(isCombatMovementBlocked(followee, GameState.iniConfig)) return;

      if(!hasCancellableOrders(followee)) followee.cancelLocomotionActions();
      setPlayerAxes(ctrl, forward, ctrl.axisRight || 0, walking);
      followee.controlled = true;
      GameState.scene_cursor_holder.visible = true;
      FollowerCamera.clearFocusObject();
    };

    //W
    KeyMapper.Actions[KeyMapAction.ActionUp].setProcessor( (keymap) => {
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        if(keymap.keyboardInput?.down) FollowerCamera.setNavigateAxes(undefined, undefined, 1);
        return;
      }
      if(GameState.Mode == EngineMode.FREELOOK){
        if(keymap.keyboardInput?.down){
          FollowerCamera.setFreeLookAxes(0, 1);
        }
        return;
      }
      if(GameState.State == EngineState.PAUSED) return;
      applyWasdMove();
    });

    //S
    KeyMapper.Actions[KeyMapAction.ActionDown].setProcessor( (keymap) => {
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        if(keymap.keyboardInput?.down) FollowerCamera.setNavigateAxes(undefined, undefined, -1);
        return;
      }
      if(GameState.Mode == EngineMode.FREELOOK){
        if(keymap.keyboardInput?.down){
          FollowerCamera.setFreeLookAxes(0, -1);
        }
        return;
      }
      if(GameState.State == EngineState.PAUSED) return;
      applyWasdMove();
    });

    //Z
    KeyMapper.Actions[KeyMapAction.ActionLeft].setProcessor( (keymap) => {
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        if(keymap.keyboardInput?.down) FollowerCamera.setNavigateAxes(undefined, undefined, undefined, -1);
        return;
      }
      if(GameState.State == EngineState.PAUSED) return;
      if(!keymap.keyboardInput?.down) return;
      const followee = GameState.PartyManager.party[0];
      if(!followee) return;
      if(!followee.canMove()) return;
      if(IngameControls.isDriveControlActive(followee)){
        IngameControls.applyDriveInput(followee, IngameControls.DRIVE_YAW_LEFT);
      }
    });

    //C
    KeyMapper.Actions[KeyMapAction.ActionRight].setProcessor( (keymap) => {
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        if(keymap.keyboardInput?.down) FollowerCamera.setNavigateAxes(undefined, undefined, undefined, 1);
        return;
      }
      if(GameState.State == EngineState.PAUSED) return;
      if(!keymap.keyboardInput?.down) return;
      const followee = GameState.PartyManager.party[0];
      if(!followee) return;
      if(!followee.canMove()) return;
      if(IngameControls.isDriveControlActive(followee)){
        IngameControls.applyDriveInput(followee, IngameControls.DRIVE_YAW_RIGHT);
      }
    });

    //A
    KeyMapper.Actions[KeyMapAction.CameraRotateLeft].setProcessor( (keymap) => {
      const padAxis = (keymap.gamepadInput as AnalogInput | undefined)?.value;
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        // The fly camera strafes on A/D and turns on the arrow keys; only ship flight turns on the key.
        if((keymap.keyboardInput?.down && FollowerCamera.navigateHoverMode) || (padAxis != null && padAxis < 0)){
          FollowerCamera.setNavigateAxes(1);
        }
        return;
      }
      // if(GameState.State == EngineState.PAUSED) return;
      if(GameState.Mode == EngineMode.FREELOOK){
        if(keymap.keyboardInput?.down || (padAxis != null && padAxis < 0)){
          const stick = this.gamePad.stick_r_x.value;
          FollowerCamera.setFreeLookAxes(stick ? -stick : 1, 0);
        }
        return;
      }
      if(GameState.Mode != EngineMode.INGAME) return;
      const followee = GameState.PartyManager.party[0];
      if(IngameControls.isDriveControlActive(followee) && keymap.keyboardInput?.down){
        IngameControls.applyDriveInput(followee, IngameControls.DRIVE_YAW_LEFT);
        return;
      }
      if(keymap.keyboardInput?.down || (padAxis != null && padAxis < 0)){
        FollowerCamera.clearFocusObject();
        FollowerCamera.turning = true;
        if(this.gamePad.stick_r_x.value){
          GameState.scene_cursor_holder.visible = false;
          FollowerCamera.dir = -this.gamePad.stick_r_x.value;
        }else{
          FollowerCamera.dir = 1;
          GameState.scene_cursor_holder.visible = true;
        }
      }
    });

    //D
    KeyMapper.Actions[KeyMapAction.CameraRotateRight].setProcessor( (keymap) => {
      const padAxis = (keymap.gamepadInput as AnalogInput | undefined)?.value;
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        if((keymap.keyboardInput?.down && FollowerCamera.navigateHoverMode) || (padAxis != null && padAxis > 0)){
          FollowerCamera.setNavigateAxes(-1);
        }
        return;
      }
      // if(GameState.State == EngineState.PAUSED) return;
      if(GameState.Mode == EngineMode.FREELOOK){
        if(keymap.keyboardInput?.down || (padAxis != null && padAxis > 0)){
          const stick = this.gamePad.stick_r_x.value;
          FollowerCamera.setFreeLookAxes(stick ? -stick : -1, 0);
        }
        return;
      }
      if(GameState.Mode != EngineMode.INGAME) return;
      const followee = GameState.PartyManager.party[0];
      if(IngameControls.isDriveControlActive(followee) && keymap.keyboardInput?.down){
        IngameControls.applyDriveInput(followee, IngameControls.DRIVE_YAW_RIGHT);
        return;
      }
      if(keymap.keyboardInput?.down || (padAxis != null && padAxis > 0)){
        FollowerCamera.clearFocusObject();
        FollowerCamera.turning = true;
        if(this.gamePad.stick_r_x.value){
          GameState.scene_cursor_holder.visible = false;
          FollowerCamera.dir = -this.gamePad.stick_r_x.value;
        }else{
          FollowerCamera.dir = -1;
          GameState.scene_cursor_holder.visible = true;
        }
      }
    });

    //ChangeLeader
    KeyMapper.Actions[KeyMapAction.ChangeChar].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(this.leaveFreeLook()) return;
      // Aboard the Ebon Hawk the character screens go through the crew instead.
      const menu = GameState.MenuManager?.GetCurrentMenu?.() as { nextCrewMember?(): boolean } | undefined;
      if(GameState.Mode === EngineMode.GUI && menu?.nextCrewMember?.()) return;
      GameState.PartyManager.SwitchToNextLivingMember();
      GameState.guiAudioEmitter?.playSoundFireAndForget?.(GameState.Mode === EngineMode.GUI ? 'gui_scroll' : 'gui_actuse');
    });

    KeyMapper.Actions[KeyMapAction.Freelook].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      this.toggleFreelook();
    });

    KeyMapper.Actions[KeyMapAction.ToolTips]?.setProcessor( (keymap) => {
      if(keymap.keyboardInput?.down) TooltipGate.instant = true;
    });

    KeyMapper.Actions[KeyMapAction.WALKMODIFY].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      const pc = GameState.PartyManager.getCurrentPlayer() as Creature | undefined;
      if(pc){
        pc.walk = !pc.walk;
        if(pc.playerControl){
          pc.playerControl.walking = !!pc.walk;
        }
      }
    });

    //Dialog1
    KeyMapper.Actions[KeyMapAction.Dialog1].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(0);
    });

    //Dialog2
    KeyMapper.Actions[KeyMapAction.Dialog2].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(1);
    });

    //Dialog3
    KeyMapper.Actions[KeyMapAction.Dialog3].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(2);
    });

    //Dialog4
    KeyMapper.Actions[KeyMapAction.Dialog4].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(3);
    });

    //Dialog5
    KeyMapper.Actions[KeyMapAction.Dialog5].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(4);
    });

    //Dialog6
    KeyMapper.Actions[KeyMapAction.Dialog6].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(5);
    });

    //Dialog7
    KeyMapper.Actions[KeyMapAction.Dialog7].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(6);
    });

    //Dialog8
    KeyMapper.Actions[KeyMapAction.Dialog8].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(7);
    });

    //Dialog9
    KeyMapper.Actions[KeyMapAction.Dialog9].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.CutsceneManager.selectReplyAtIndex(8);
    });

    //DialogSkip
    KeyMapper.Actions[KeyMapAction.DialogSkip].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      // Enter skips the line, or picks the highlighted reply. The mouse skips in primaryDownAt.
      GameState.CutsceneManager.playerAccept();
    });

    //DialogAbort
    KeyMapper.Actions[KeyMapAction.DialogAbort].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;

      if(GameState.CutsceneManager.active){
        GameState.CutsceneManager.endConversation(true);
      }
    })

    KeyMapper.Actions[KeyMapAction.SelectNext].setProcessor( (keymap, delta = 0) => {
      if(!keymap.fires(delta) && !this.gamePad.trigger_r.pressed) return;
      if(this.getTopInputModal()) return;
      if(this.leaveFreeLook()) return;
      // E rises while flying; do not cycle targets underneath.
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE) return;
      GameState.ActionMenuManager.cancelPartyItem();
      GameState.GameObjectManager.selectNearestObject(false);
    });

    KeyMapper.Actions[KeyMapAction.SelectPrev].setProcessor( (keymap, delta = 0) => {
      if(!keymap.fires(delta) && !this.gamePad.trigger_l.pressed) return;
      if(this.getTopInputModal()) return;
      if(this.leaveFreeLook()) return;
      // Q sinks while flying; do not cycle targets underneath.
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE) return;
      GameState.ActionMenuManager.cancelPartyItem();
      GameState.GameObjectManager.selectNearestObject(true);
    });

    // Keys feed the minigame axis via resolveMinigameKeyAxis* — do not rotate here.
    // Swoop accelerate (MGActionUp) is polled in the minigame update → onAccelerate.
    KeyMapper.Actions[KeyMapAction.MGActionUp].setProcessor( (_keymap, _delta = 0) => {});

    KeyMapper.Actions[KeyMapAction.MGActionDown].setProcessor( (_keymap, _delta = 0) => {});

    KeyMapper.Actions[KeyMapAction.MGActionLeft].setProcessor( (_keymap, _delta = 0) => {});

    KeyMapper.Actions[KeyMapAction.MGActionRight].setProcessor( (_keymap, _delta = 0) => {});

    KeyMapper.Actions[KeyMapAction.PauseMinigame].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      // Same manual combat-pause as the pause overlay button
      GameState.AutoPauseManager.ToggleManualPause();
    });

    KeyMapper.Actions[KeyMapAction.MGshoot].setProcessor( (keymap) => {
      // Held fire — GunBank RoF timer gates spawn (BehaviorFire).
      const pad = keymap.gamepadInput as KeyInput | AnalogInput | undefined;
      // B fires a turret as A does; on a swoop bike it accelerates instead.
      const isTurret = GameState.module?.area?.miniGame?.type === MiniGameType.TURRET;
      const padDown = !!(pad && ('down' in pad ? pad.down : false) || pad?.pressed) || (isTurret && this.gamePad.button_b.down);
      const keyOrPad = !!(keymap.keyboardInput?.down || padDown);
      const mouseFire =
        GameState.Mode === EngineMode.MINIGAME &&
        GameState.module?.area?.miniGame?.type === MiniGameType.TURRET &&
        Mouse.leftDown;
      if(!keyOrPad && !mouseFire) return;
      if(GameState.State != EngineState.RUNNING) return;
      // A TSL swoop race jumps once per press, not every frame the key is held.
      const tslSwoop = GameState.GameKey == GameEngineType.TSL &&
        GameState.module?.area?.miniGame?.type === MiniGameType.SWOOPRACE;
      if(tslSwoop && !keymap.keyboardInput?.pressed && !pad?.pressed) return;
      // player may be cleared after death (SetPlayer null) — no-op until restart.
      GameState.module?.area?.miniGame?.player?.shoot();
    });

    KeyMapper.Actions[KeyMapAction.GUI].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      // A message box or other popup on top answers first.
      const popup = this.getTopInputModal();
      if(popup){
        popup.triggerEscapePress();
        return;
      }
      this.leaveFreeLook();
      if(this.isLeaderDown()){
        if(!GameState.GameOverManager?.GetGameOver?.()){
          GameState.MenuManager.InGameConfirm.fromStringRef(TLK_NO_MENU_WHILE_DOWN);
        }
        return;
      }
      switch(GameState.Mode){
        case EngineMode.GUI:
          GameState.MenuManager.GetCurrentMenu()?.triggerEscapePress();
        break;
        default:
          GameState.MenuManager.MenuOptions.open();
          GameState.TutorialManager?.showWindow?.(TUTORIAL_OPTIONS);
        break;
      }
    });

    const onPauseKey = (keymap: Keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;

      this.leaveFreeLook();
      if(GameState.MenuManager.MenuContainer?.isVisible?.()) return;
      const currentMenu = GameState.MenuManager.GetCurrentMenu();
      if(currentMenu == GameState.MenuManager.InGameOverlay){
        // Pause key — same as the pause overlay button
        GameState.AutoPauseManager.ToggleManualPause();
        const paused = GameState.State == EngineState.PAUSED;
        if(!paused || !GameState.TutorialManager?.showWindow?.(TUTORIAL_PAUSE)){
          GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_actuse');
        }
      }else if( currentMenu == GameState.MenuManager.InGameConfirm){
        GameState.MenuManager.InGameConfirm.close();
      }
    };
    KeyMapper.Actions[KeyMapAction.Pause1].setProcessor(onPauseKey);
    KeyMapper.Actions[KeyMapAction.Pause]?.setProcessor(onPauseKey);

    KeyMapper.Actions[KeyMapAction.Flourish].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      GameState.PartyManager.getCurrentPlayer().flourishForPlayer();
    });

    // Clear-all (BTN_CLEARALL): keyboard clears all; gamepad B deselects the
    // action panel when one is selected, otherwise ClearOne.
    KeyMapper.Actions[KeyMapAction.CancleCombat]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      // B backs out of free look.
      if(GameState.Mode == EngineMode.FREELOOK){
        if(keymap.gamepadInput?.pressed) this.toggleFreelook();
        return;
      }
      if(keymap.keyboardInput?.pressed && this.quitPausedSwoopRace()) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      if(GameState.MenuManager.GetCurrentMenu() != GameState.MenuManager.InGameOverlay) return;
      if(keymap.gamepadInput?.pressed){
        if(this.selectedActionPanelIndex >= 0){
          this.clearSelectedActionPanel();
          return;
        }
        GameState.MenuManager.InGameOverlay.onClearOneButtonPressed();
        return;
      }
      if(!getClientCombatMode()) return;
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
      GameState.MenuManager.InGameOverlay.onClearAllButtonPressed();
    });

    // ClearOneAction (BTN_CLEARONE) — keyboard ClearOne
    KeyMapper.Actions[KeyMapAction.ClearOneAction]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      if(GameState.MenuManager.GetCurrentMenu() != GameState.MenuManager.InGameOverlay) return;
      GameState.MenuManager.InGameOverlay.onClearOneButtonPressed();
    });

    // Gamepad A — default action / activate selected HUD action panel
    KeyMapper.Actions[KeyMapAction.DefaultAction]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      if(GameState.MenuManager.GetCurrentMenu() != GameState.MenuManager.InGameOverlay) return;
      // The Xbox bar always shows a chosen action; A uses it.
      const xbox = this.activeXboxHud();
      if(xbox && xbox.chosenSlot() >= 0){
        xbox.activateSlot(xbox.chosenSlot());
        return;
      }
      if(this.selectedActionPanelIndex >= 0){
        this.activateSelectedActionPanel();
        return;
      }
      GameState.MenuManager.InGameOverlay.triggerControllerAPress();
    });

    // Gamepad Y — quick menu (free look, solo, stealth, quick save, menu, switch weapons)
    KeyMapper.Actions[KeyMapAction.GamepadQuickMenu]?.setProcessor( (keymap: { keyboardInput?: { pressed?: boolean }; gamepadInput?: { pressed?: boolean } }) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      // Free look is entered from the quick menu, so Y leaves it too.
      if(GameState.Mode == EngineMode.FREELOOK){
        this.toggleFreelook();
        return;
      }
      if(GameState.Mode != EngineMode.INGAME) return;
      if(this.getPadMenu() != GameState.MenuManager.InGameOverlay) return;
      this.openQuickMenu();
    });

    // D-pad L/R — cycle HUD action-panel slot
    KeyMapper.Actions[KeyMapAction.ActionMenuLeft]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      this.cycleActionPanelSlot(-1);
    });
    KeyMapper.Actions[KeyMapAction.ActionMenuRight]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      this.cycleActionPanelSlot(1);
    });
    // D-pad U/D — cycle action within selected panel
    KeyMapper.Actions[KeyMapAction.ActionMenuUp]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      this.cycleActionWithinSelectedPanel(-1);
    });
    KeyMapper.Actions[KeyMapAction.ActionMenuDown]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      this.cycleActionWithinSelectedPanel(1);
    });

    // LB/RB — PrevSWInGameGui / NextSWInGameGui (menu tab cycle)
    KeyMapper.Actions[KeyMapAction.PrevMenu]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      const menu = this.getPadMenu();
      if(menu && menu !== GameState.MenuManager.InGameOverlay){
        menu.triggerControllerBumperLPress();
      }
    });
    KeyMapper.Actions[KeyMapAction.NextMenu]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      const menu = this.getPadMenu();
      if(menu && menu !== GameState.MenuManager.InGameOverlay){
        menu.triggerControllerBumperRPress();
      }
    });

    // Quick-menu helpers (unbound on face buttons; keyboard / later pad menu)
    KeyMapper.Actions[KeyMapAction.STEALTH]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      GameState.MenuManager.InGameOverlay?.onStealthToggle?.();
    });
    KeyMapper.Actions[KeyMapAction.PartyActive]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(this.leaveFreeLook()) return;
      if(GameState.Mode != EngineMode.INGAME || this.getTopInputModal()) return;
      askSoloMode();
    });
    KeyMapper.Actions[KeyMapAction.SwitchWeaps]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      const pc = GameState.PartyManager.getCurrentPlayer() as Creature | undefined;
      if(!pc || GameState.GameKey !== GameEngineType.TSL) return;
      orderSwitchWeapons(pc);
    });

    // HUD action-menu activate (Personal*/Target*Act digit binds)
    const actionMenuPressed = (keymap: { keyboardInput?: { pressed?: boolean }; gamepadInput?: { pressed?: boolean } }) =>
      !!(keymap.keyboardInput?.pressed || keymap.gamepadInput?.pressed);
    // With Shift held a slot key picks the slot's next action instead of using it.
    const useSlot = (isTarget: boolean, index: number) => {
      const actions = GameState.ActionMenuManager;
      if(this.keyboard.isShiftHeld()) actions.stepSlot(isTarget, index, 1);
      else if(isTarget) actions.onTargetMenuAction(index);
      else actions.onSelfMenuAction(index);
    };
    const actionMenuInGame = () =>
      GameState.Mode == EngineMode.INGAME &&
      GameState.MenuManager.GetCurrentMenu() == GameState.MenuManager.InGameOverlay;

    KeyMapper.Actions[KeyMapAction.PersonalPowerAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(false, 0);
    });
    KeyMapper.Actions[KeyMapAction.PersonalMedicalAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(false, 1);
    });
    KeyMapper.Actions[KeyMapAction.PersonalOtherAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(false, 2);
    });
    KeyMapper.Actions[KeyMapAction.PersonalMinesAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(false, 3);
    });
    KeyMapper.Actions[KeyMapAction.TargetLeftAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(true, 0);
    });
    KeyMapper.Actions[KeyMapAction.TargetMiddleAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(true, 1);
    });
    KeyMapper.Actions[KeyMapAction.TargetRightAct].setProcessor( (keymap) => {
      if(!actionMenuPressed(keymap) || !actionMenuInGame()) return;
      useSlot(true, 2);
    });

    KeyMapper.Actions[KeyMapAction.FlyUp].setProcessor( (keymap, delta = 0) => {
      if(!keymap.keyboardInput?.down && !keymap.gamepadInput?.pressed) return;
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        FollowerCamera.setNavigateAxes(undefined, undefined, undefined, undefined, 1);
        return;
      }
      const followee = GameState.PartyManager.party[0];
      if(!followee) return;
      followee.position.z += 5 * delta;
    });

    KeyMapper.Actions[KeyMapAction.FlyDown].setProcessor( (keymap, delta = 0) => {
      if(!keymap.keyboardInput?.down && !keymap.gamepadInput?.pressed) return;
      if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
        FollowerCamera.setNavigateAxes(undefined, undefined, undefined, undefined, -1);
        return;
      }
      const followee = GameState.PartyManager.party[0];
      if(!followee) return;
      followee.position.z -= 5 * delta;
    });

    KeyMapper.Actions[KeyMapAction.ResolutionScaleUp].setProcessor( (keymap, delta = 0) => {
      if(!keymap.keyboardInput?.down && !keymap.gamepadInput?.pressed) return;
       GameState.rendererUpscaleFactor += 0.25;
      if(GameState.rendererUpscaleFactor >= 4) GameState.rendererUpscaleFactor = 4;
      ViewportController.EventOnResize();
    });

    KeyMapper.Actions[KeyMapAction.ResolutionScaleDown].setProcessor( (keymap, delta = 0) => {
      if(!keymap.keyboardInput?.down && !keymap.gamepadInput?.pressed) return;
      GameState.rendererUpscaleFactor -= 0.25;
      if(GameState.rendererUpscaleFactor <= 0.25) GameState.rendererUpscaleFactor = 0.25;
      ViewportController.EventOnResize();
    });

    KeyMapper.Actions[KeyMapAction.ResolutionScaleReset].setProcessor( (keymap, delta = 0) => {
      if(!keymap.keyboardInput?.down && !keymap.gamepadInput?.pressed) return;
      GameState.rendererUpscaleFactor = 1.0;
      ViewportController.EventOnResize();
    });

    KeyMapper.Actions[KeyMapAction.Equip].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuEquipment) );

    KeyMapper.Actions[KeyMapAction.Inventory].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuInventory) );

    KeyMapper.Actions[KeyMapAction.Character].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuCharacter) );

    KeyMapper.Actions[KeyMapAction.SkillsAndFeats].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuAbilities) );


    KeyMapper.Actions[KeyMapAction.Messages].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuMessages) );


    KeyMapper.Actions[KeyMapAction.Quests].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuJournal) );


    KeyMapper.Actions[KeyMapAction.Map].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuMap) );

    KeyMapper.Actions[KeyMapAction.Options].setProcessor( (keymap) => this.pressScreenKey(keymap, GameState.MenuManager.MenuOptions) );

    // DoQuickSave / DoQuickLoad
    KeyMapper.Actions[KeyMapAction.Quicksave]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      this.quickLoadHeldUntil = Date.now() + QUICKLOAD_HOLD_MS;
      void SaveGame.QuickSave();
    });

    KeyMapper.Actions[KeyMapAction.QUICKLOAD]?.setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
      if(GameState.Mode != EngineMode.INGAME) return;
      if(Date.now() < this.quickLoadHeldUntil) return;
      void SaveGame.QuickLoad();
    });

      // Handle movie skipping
    KeyMapper.Actions[KeyMapAction.MovieSkip].setProcessor( (keymap) => {
      if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;

      if(GameState.VideoManager.isMoviePlaying()){
        GameState.VideoManager.skipMovie();
      }
    });
  }

  /** Quick load waits this long after a quick save. */
  private quickLoadHeldUntil = 0;

  /** Go back to the normal camera. True when free look was on. */
  leaveFreeLook(): boolean {
    if(GameState.Mode != EngineMode.FREELOOK) return false;
    this.toggleFreelook();
    return true;
  }

  isLeaderDown(): boolean {
    return !!GameState.PartyManager?.getCurrentPlayer?.()?.isDead?.();
  }

  /** The key of one of the in-game screens: opens it, goes over to it from another one, or closes it. */
  pressScreenKey(keymap: Keymap, menu: GameMenu){
    if(!keymap.keyboardInput?.pressed && !keymap.gamepadInput?.pressed) return;
    this.leaveFreeLook();
    if(this.isLeaderDown() || this.getTopInputModal()) return;
    const manager = GameState.MenuManager;
    if(GameState.Mode == EngineMode.INGAME){
      menu.open();
      return;
    }
    if(GameState.Mode != EngineMode.GUI) return;
    const current = manager.GetCurrentMenu();
    if(!current?.isTabScreen()) return;
    if(current === menu) menu.close();
    else manager.MenuTop.changeTab(menu);
  }

  /** TSL: the cancel combat key, or Y on a pad, gives up a swoop race that is paused. */
  quitPausedSwoopRace(): boolean {
    if(GameState.GameKey != GameEngineType.TSL || GameState.Mode != EngineMode.MINIGAME) return false;
    if(GameState.State != EngineState.PAUSED) return false;
    if(GameState.module?.area?.miniGame?.type !== MiniGameType.SWOOPRACE) return false;
    GameState.GlobalVariableManager.SetGlobalBoolean('GBL_QUIT_SWOOP', true);
    GameState.AutoPauseManager.Unpause();
    return true;
  }

  /** Enter or leave free look (freelook key, pad quick menu). */
  toggleFreelook(){
    // It only starts for a leader standing idle in a running game.
    if(GameState.Mode != EngineMode.FREELOOK && (GameState.clientCameraMode | 0) !== ClientCameraMode.NAVIGATE){
      const pc = GameState.PartyManager.getCurrentPlayer();
      if(!pc || pc.actionQueue.length || GameState.State == EngineState.PAUSED) return;
      if(GameState.GameOverManager?.GetGameOver?.()) return;
    }
    // freelook key: hsMode==1 → SetNavigateCamera + hsMode++
    if(GameState.cameraHsMode === 1
      && (GameState.clientCameraMode | 0) !== ClientCameraMode.FREELOOK
      && (GameState.clientCameraMode | 0) !== ClientCameraMode.NAVIGATE){
      FollowerCamera.beginNavigateHover();
      GameState.cameraHsMode = 2;
      return;
    }
    // Exiting navigate restores chase (RestoreCamera when leaving mode 5/7)
    if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
      FollowerCamera.endNavigate();
      if(GameState.Mode == EngineMode.FREELOOK){
        EngineModeController.SetEngineMode(EngineMode.INGAME);
      }
      return;
    }
    EngineModeController.SetEngineMode(GameState.Mode == EngineMode.FREELOOK ? EngineMode.INGAME : EngineMode.FREELOOK);
  }

  /** What the quick menu can offer right now. */
  quickMenuAvailability(): QuickMenuAvailability {
    const pc = GameState.PartyManager?.getCurrentPlayer?.() as Creature | undefined;
    return {
      stealth: !!pc?.isStealthCapable?.(),
      switchWeapons: !!pc && GameState.GameKey === GameEngineType.TSL,
      soloMode: !!GameState.SOLOMODE,
    };
  }

  /** Open the quick menu; it pauses play until it closes. */
  openQuickMenu(){
    if(this.quickMenu.isOpen) return;
    this.quickMenu.pausedOnOpen = GameState.State != EngineState.PAUSED;
    if(this.quickMenu.pausedOnOpen){
      GameState.AutoPauseManager?.SetPausedByCombat?.(true, AutoPauseState.Manual);
    }
    this.quickMenu.open(this.quickMenuAvailability());
    GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
  }

  /** Close the quick menu and resume play if opening it paused the game. */
  closeQuickMenu(){
    if(!this.quickMenu.isOpen) return;
    const resume = this.quickMenu.pausedOnOpen;
    this.quickMenu.pausedOnOpen = false;
    this.quickMenu.close();
    if(resume && GameState.State == EngineState.PAUSED){
      GameState.AutoPauseManager?.Unpause?.();
    }
  }

  runQuickMenuEntry(entry: QuickMenuEntry){
    const pc = GameState.PartyManager?.getCurrentPlayer?.() as Creature | undefined;
    // Close first so the game is running again for what follows.
    this.closeQuickMenu();
    switch(entry){
      case 'freelook':
        this.toggleFreelook();
        break;
      case 'solo':
        askSoloMode();
        break;
      case 'stealth':
        GameState.MenuManager.InGameOverlay?.onStealthToggle?.();
        break;
      case 'quicksave':
        this.quickLoadHeldUntil = Date.now() + QUICKLOAD_HOLD_MS;
        void SaveGame.QuickSave();
        break;
      case 'menu':
        GameState.MenuManager.MenuOptions.open();
        break;
      case 'switchweapons':
        if(pc) orderSwitchWeapons(pc);
        break;
    }
  }

  /** Pad input while the quick menu is open. Every press is used up here. */
  handleQuickMenuInput(){
    const pad = this.gamePad;
    const availability = this.quickMenuAvailability();
    // The stick points at a slot; the d-pad steps around the ring and changes the leader.
    const left = pad.button_d_left.pressed;
    const right = pad.button_d_right.pressed;
    const up = pad.button_d_up.pressed;
    const down = pad.button_d_down.pressed;
    if(this.quickMenu.pointAt(pad.stick_l_x.value, pad.stick_l_y.value, availability)){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    }

    if(pad.button_a.pressed){
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_click');
      this.runQuickMenuEntry(this.quickMenu.entry);
    }else if(pad.button_b.pressed || pad.button_y.pressed || pad.button_back.pressed || pad.button_start.pressed){
      this.closeQuickMenu();
    }else if(left || right){
      this.quickMenu.step(left ? -1 : 1, availability);
      GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
    }else if(up || down){
      const party = GameState.PartyManager?.party || [];
      if(party.length > 1){
        if(down) GameState.PartyManager.ShiftLeader();
        else GameState.PartyManager.SwitchLeaderAtIndex(storyParty().length - 1);
        GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_scroll');
      }
    }

    for(const input of pad.allInputs()){
      input.pressed = false;
    }
  }

  /**
   * Menu the pad talks to: the top modal that takes input (confirm boxes,
   * containers, save name, ...), otherwise the top menu.
   */
  getPadMenu(): GameMenu | undefined {
    return this.getTopInputModal() ?? GameState.MenuManager?.GetCurrentMenu();
  }

  /** Enter pressed something in a menu and has not been let go since. */
  private menuEnterHeld = false;
  /** A held arrow key went round the end of a list, which ends its repeat. */
  private menuRepeatStopped = false;

  /**
   * Enter and the arrow keys work menus the way the pad's A button and d-pad
   * do. `listOpen`: an open drop-down already took the key. True when a menu
   * got it.
   */
  pressMenuKey(e: KeyboardEvent, listOpen: boolean = false): boolean {
    const isEnter = e.code === 'Enter' || e.code === 'NumpadEnter';
    if(!isEnter && !MENU_ARROW_KEYS.includes(e.code)) return false;
    if(e.altKey || e.ctrlKey || e.metaKey) return false;
    if(!e.repeat) this.menuRepeatStopped = false;
    if(GameState.VideoManager?.isMoviePlaying?.()) return false;
    if(!isEnter && e.repeat && this.menuRepeatStopped) return true;
    if(isEnter && e.repeat && this.menuEnterHeld){
      // Still the press that worked the last menu: it must not work the next one.
      this.useUpKey(e.code);
      return true;
    }

    const modal = this.getTopInputModal();
    const mode = GameState.Mode;
    if(!modal && mode != EngineMode.GUI && mode != EngineMode.DIALOG) return false;
    // In a conversation Enter skips the line or takes the reply (DialogSkip).
    if(isEnter && !modal && mode == EngineMode.DIALOG) return false;
    // Left and right have nothing to do in a conversation.
    if(!modal && mode == EngineMode.DIALOG && (e.code === 'ArrowLeft' || e.code === 'ArrowRight')) return false;

    const menu = modal ?? GameState.MenuManager.GetCurrentMenu();
    if(!menu || menu.padTarget().ownsMenuKey(e)) return false;

    if(isEnter){
      // A closed drop-down opens on Enter and an open one closes, both on their own.
      if(e.repeat || listOpen || menu.overlay) return false;
      this.menuEnterHeld = true;
      menu.triggerControllerAPress();
      this.useUpKey(e.code);
      return true;
    }
    switch(e.code){
      case 'ArrowUp': menu.triggerControllerDUpPress(); break;
      case 'ArrowDown': menu.triggerControllerDDownPress(); break;
      case 'ArrowLeft': menu.triggerControllerDLeftPress(); break;
      case 'ArrowRight': menu.triggerControllerDRightPress(); break;
    }
    return true;
  }

  /** The held arrow key or stick does nothing more until it is pressed again. */
  stopMenuRepeat(){
    this.menuRepeatStopped = true;
    const pad = this.gamePad;
    for(const input of [pad?.stick_l_y, pad?.stick_r_y, pad?.button_d_up, pad?.button_d_down]) input?.stopRepeat?.();
  }

  /** A key a menu took must not also fire what it is bound to in play. */
  private useUpKey(code: string){
    const input = (this.keyboard?.action as any)?.[code];
    if(input) input.pressed = false;
  }

  /** The top popup that takes input; barks and the pause overlay do not. */
  getTopInputModal(): GameMenu | undefined {
    const modals = GameState.MenuManager?.activeModals ?? [];
    for(let i = modals.length - 1; i >= 0; i--){
      const modal = modals[i];
      if(modal && modal.acceptsPadInput !== false && modal.isVisible()) return modal;
    }
    return undefined;
  }

  /**
   * Send this frame's pad press to `menu`. A press the menu handles is used
   * up, so closing a menu with B or A does not also fire the in-game action
   * bound to the same button once the game is back in play.
   */
  routePadToMenu(menu: GameMenu){
    const pad = this.gamePad;
    const consume = (input: { pressed: boolean }) => { input.pressed = false; };
    if(pad.button_a.pressed){
      menu.triggerControllerAPress(); consume(pad.button_a);
    }else if(pad.button_b.pressed){
      menu.triggerControllerBPress(); consume(pad.button_b);
    }else if(pad.button_x.pressed){
      menu.triggerControllerXPress(); consume(pad.button_x);
    }else if(pad.button_y.pressed){
      menu.triggerControllerYPress(); consume(pad.button_y);
    }else if(pad.button_start.pressed){
      menu.triggerControllerStartPress(); consume(pad.button_start);
    }else if(pad.button_back.pressed){
      menu.triggerControllerBackPress(); consume(pad.button_back);
    }else if(pad.button_d_up.pressed){
      menu.triggerControllerDUpPress(); consume(pad.button_d_up);
    }else if(pad.button_d_down.pressed){
      menu.triggerControllerDDownPress(); consume(pad.button_d_down);
    }else if(pad.button_d_left.pressed){
      menu.triggerControllerDLeftPress(); consume(pad.button_d_left);
    }else if(pad.button_d_right.pressed){
      menu.triggerControllerDRightPress(); consume(pad.button_d_right);
    }else if(pad.stick_l_x.pressed){
      menu.triggerControllerLStickXPress( pad.stick_l_x.value > 0 );
    }else if(pad.stick_l_y.pressed){
      menu.triggerControllerLStickYPress( pad.stick_l_y.value > 0 );
    }else if(pad.stick_r_x.pressed){
      menu.triggerControllerRStickXPress( pad.stick_r_x.value > 0 );
    }else if(pad.stick_r_y.pressed){
      menu.triggerControllerRStickYPress( pad.stick_r_y.value > 0 );
    }
  }

  MenuGetActiveUIElements(): GUIControl[] {
    // Only the top popup takes the mouse, not what it covers.
    const popup = this.getTopInputModal();
    if(popup) return popup.getActiveControls();

    let elements: GUIControl[] = [];

    for(let i = 0, len = GameState.MenuManager.activeModals.length; i < len; i++){
      const activeMenu = GameState.MenuManager.activeModals[i];
      if(!activeMenu.isVisible()) continue;

      elements = elements.concat(activeMenu.getActiveControls());
    }

    if(GameState.MenuManager.activeModals.length) return elements;

    for(let i = 0, len = GameState.MenuManager.activeMenus.length; i < len; i++){
      const activeMenu = GameState.MenuManager.activeMenus[i];
      if(!activeMenu.isVisible()) continue;

      elements = elements.concat(activeMenu.getActiveControls());
    }

    if(GameState.State == EngineState.PAUSED){
      elements = elements.concat(GameState.MenuManager.InGamePause.getActiveControls());
    }

    return elements.reverse();
  }

  /** One frame with the controls off: nothing pressed counts, and a character under direct control stops. */
  holdInput(delta: number = 0){
    this.keyboard.releaseAll();
    const control = GameState.PartyManager.party[0]?.playerControl;
    if(control) setPlayerAxes(control, 0, 0, control.walking);
    this.keyboard.onFrameEnd(delta);
    Mouse.rightClick = false;
    Mouse.OldMouseX = Mouse.MouseX;
    Mouse.OldMouseY = Mouse.MouseY;
  }

  Update(delta: number = 0){

    let xoffset = 0;
    let yoffset = 0;
    let currentMenu = GameState.MenuManager.GetCurrentMenu();

    this.gamePadMovement = false;

    // Take a fresh pad snapshot each frame. When the pad is gone, release every
    // input so a held stick or button cannot stay stuck on the last reading.
    const gp = GamePad.pollActive();
    if(gp){
      this.gamePad.setGamePad(gp);
      KeyMapper.BindGamepad(this.gamePad);
    }else if(this.gamePad.gamePad){
      this.gamePad.setGamePad(undefined);
      this.gamePad.reset();
      this.controllerHidesCursor = false;
    }
    this.gamePad.updateState(delta);
    this.pollGamepadHidesCursor();
    this.pointerIdle += delta;
    this.syncSelectedActionPanelHighlight();

    if(tickScriptInputHold(delta) || gameInput.off || GameState.areaTransitionPending || isSaving()){
      this.holdInput(delta);
      return;
    }

    // GUI menus only — INGAME overlay pad actions go through KeyMapper (pad HUD layout).
    // Bumpers use PrevMenu/NextMenu processors (avoid double-fire).
    const padMenu = this.getPadMenu();
    const moviePlaying = !!GameState.VideoManager?.isMoviePlaying?.();
    if(this.quickMenu.isOpen){
      // Leave the quick menu when play moves on without it (dialog, menu, movie, pad gone).
      if(GameState.Mode != EngineMode.INGAME || padMenu != GameState.MenuManager.InGameOverlay || moviePlaying || !this.gamePad.gamePad){
        this.closeQuickMenu();
      }else{
        this.handleQuickMenuInput();
      }
    }else if(padMenu && padMenu !== GameState.MenuManager.InGameOverlay && !moviePlaying){
      this.routePadToMenu(padMenu);
    }

    if(GameState.State == EngineState.RUNNING){

      if(
        (GameState.Mode == EngineMode.INGAME) &&
        currentMenu != GameState.MenuManager.InGameConfirm &&
        currentMenu != GameState.MenuManager.MenuContainer &&
        // A modal that takes pad input (container, confirm box) owns the stick.
        (!padMenu || padMenu === currentMenu)
      ){
        const followee = GameState.PartyManager.party[0];
        if(followee){
          if(followee.canMove()){
            if( this.gamePad.stick_l_x.value || this.gamePad.stick_l_y.value ){
              if(IngameControls.isDriveControlActive(followee)){
                let flags = 0;
                const lx = this.gamePad.stick_l_x.value;
                const ly = this.gamePad.stick_l_y.value;
                if(ly < -0.2) flags |= IngameControls.DRIVE_FORWARD;
                if(ly > 0.2) flags |= IngameControls.DRIVE_BACKWARD;
                if((flags & IngameControls.DRIVE_FORWARD) && Math.abs(ly) > 0.7) flags = IngameControls.DRIVE_RUN;
                if(lx < -0.2) flags |= IngameControls.DRIVE_YAW_LEFT;
                if(lx > 0.2) flags |= IngameControls.DRIVE_YAW_RIGHT;
                if(flags) IngameControls.applyDriveInput(followee, flags);
                GameState.scene_cursor_holder.visible = false;
                this.gamePadMovement = true;
                FollowerCamera.clearFocusObject();
              }else{
                // Preserve float stick magnitude for cam-relative RK4
                const lx = this.gamePad.stick_l_x.value;
                const ly = this.gamePad.stick_l_y.value;
                const ctrl = ensurePlayerControl(followee);
                // Combat Movement off: the stick does nothing while in combat mode.
                if(!isCombatMovementBlocked(followee, GameState.iniConfig) && !hasCancellableOrders(followee)){
                  followee.cancelLocomotionActions();
                }
                // stick: -y forward, x right (left_right / up_down)
                this.padHoldsAxes = applyStickAxes(ctrl, lx, ly, !!followee.walk, this.padHoldsAxes);
                followee.controlled = true;
                GameState.scene_cursor_holder.visible = false;
                this.gamePadMovement = true;
                // Moving lets go of the target the camera was turned toward, as the keyboard does.
                FollowerCamera.clearFocusObject();
              }
            }else if(this.padHoldsAxes && followee.playerControl){
              this.padHoldsAxes = applyStickAxes(followee.playerControl, 0, 0, !!followee.playerControl.walking, true);
            }
          }else if(this.padHoldsAxes && followee.playerControl && !this.gamePad.stick_l_x.value && !this.gamePad.stick_l_y.value){
            this.padHoldsAxes = applyStickAxes(followee.playerControl, 0, 0, !!followee.playerControl.walking, true);
          }
        }
      }
    }

    this.touch?.update(delta);

    TooltipGate.instant = false;
    KeyMapper.ProcessMappings(GameState.Mode, delta);

    // look state: RMB hold, or always-on when Mouse Look (inverted RMB)
    Mouse.syncCameraHold();

    // A drag's lock ends with the drag; game-wide lock ends when the option
    // is turned off or a tool needs the browser's cursor.
    if(Mouse.pointerLock && (
      Mouse.pointerLockMode === 'look'
        ? !Mouse.cameraHoldActive
        : !Mouse.wantsGamePointerLock() && !Mouse.cameraHoldActive
    )){
      Mouse.exitPointerLock();
    }

    // Mouse look while camera hold is desired (RMB or Mouse Look)
    if(Mouse.isCameraHoldDesired() && GameState.Mode == EngineMode.INGAME){
      const dx = Mouse.MouseX - Mouse.OldMouseX;
      const dy = ingameMouseLookY(Mouse.MouseY - Mouse.OldMouseY, GameState.iniConfig);
      if(dx || dy){
        if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE && !FollowerCamera.navigateHoverMode){
          // Fly-cam look: every pixel turns the view, however fast the mouse moves.
          FollowerCamera.addNavigateLook(dx, dy);
        }else if((GameState.clientCameraMode | 0) === ClientCameraMode.NAVIGATE){
          // Ship flight (freelook cheat) — feed Message turn/tilt from mouse
          const sens = Mouse.getSensitivityDegrees();
          const norm = FollowerCamera.MOUSE_DELTA_NORMALIZE_PX;
          let nx = dx / norm;
          let ny = dy / norm;
          if(nx > 1) nx = 1;
          else if(nx < -1) nx = -1;
          if(ny > 1) ny = 1;
          else if(ny < -1) ny = -1;
          FollowerCamera.setNavigateAxes(-nx * (sens / 30), -ny * (sens / 30));
        }else{
          FollowerCamera.applyMouseLookDelta(dx, dy);
        }
      }
      // Hide software cursor only for classic RMB-hold look (Mouse Look keeps
      // cursor for LMB picking while camera tracks movement).
      if(!Mouse.isMouseLookEnabled() && GameState.scene_cursor_holder){
        GameState.scene_cursor_holder.visible = false;
      }
    }else if(
      GameState.Mode == EngineMode.INGAME &&
      !Mouse.cameraHoldActive &&
      !this.touchInputActive &&
      !this.controllerHidesCursor &&
      currentMenu == GameState.MenuManager.InGameOverlay
    ){
      // Screen-edge turn — cursor near left/right screen frame
      this.updateScreenEdgeCameraTurn();
    }

    // Minigame: update axis every frame, then mouse for turret;
    // combat/Engine pause blocks Fire only, not axis damping.
    if(GameState.Mode == EngineMode.MINIGAME){
      const mg = GameState.module?.area?.miniGame;
      if(mg){
        const stickX = this.gamePad.stick_l_x.value;
        const stickY = this.gamePad.stick_l_y.value;
        const keyX = resolveMinigameKeyAxisX();
        const reverseY = isMinigameYAxisReversed();
        if(this.gamePad.button_y.pressed) this.quitPausedSwoopRace();

        if(mg.type === MiniGameType.SWOOPRACE){
          const mouseX = this.minigameUsesMouse() ? Mouse.MouseX - Mouse.OldMouseX : 0;
          mg.updateAxis(resolveSwoopSteering(GameState.GameKey == GameEngineType.TSL, mouseX, stickX, keyX), 0, 0, delta);
          if(this.minigameUsesMouse()) this.recentreMinigameMouse();
          // Swoop accelerate (W / MGActionUp / pad up) → OnAccelerate every frame while held.
          // onaccelerate.ncs gates on MIN_RACE_GEAR / speed thresholds (gear 0 → 1+).
          // TSL only: K1 never runs OnAccelerate from held input —
          // K1 speed comes from the player's per-frame auto-acceleration.
          const mgUpPad = KeyMapper.Actions[KeyMapAction.MGActionUp]?.gamepadInput;
          const accelHeld =
            !!KeyMapper.Actions[KeyMapAction.MGActionUp]?.keyboardInput?.down
            || !!mgUpPad?.pressed
            || !!(mgUpPad && 'down' in mgUpPad && mgUpPad.down)
            || !!KeyMapper.Actions[KeyMapAction.ActionUp]?.keyboardInput?.down
            || this.gamePad.button_b.pressed;
          if(
            GameState.GameKey == GameEngineType.TSL &&
            accelHeld && GameState.State == EngineState.RUNNING && mg.player?.running
          ){
            mg.player.onAccelerate();
          }
        }else if(mg.type === MiniGameType.TURRET){
          // Axis X/Z; optional negate Z when minigame Y-axis is reversed.
          const x = Math.max(-1, Math.min(1, stickX + keyX));
          let z = Math.max(-1, Math.min(1, stickY + resolveMinigameKeyAxisZ()));
          if(reverseY){ z = -z; }
          mg.updateAxis(x, 0, z, delta);

          const dx = Mouse.MouseX - Mouse.OldMouseX;
          const dy = Mouse.MouseY - Mouse.OldMouseY;
          if(dx || dy){
            let mx = Math.max(-1, Math.min(1, dx / MG_MOUSE_POLL_SCALE));
            let my = Math.max(-1, Math.min(1, dy / MG_MOUSE_POLL_SCALE));
            if(reverseY){ my = -my; }
            mg.updateMouse(mx, my, delta);
          }
          this.recentreMinigameMouse();
        }
      }
    }

    // Chase / combat camera: right stick yaw+pitch (pad look; not FreeLook-only).
    // Yaw runs through the keyboard turn ramp (Keyboard Camera DPS, ~200°/s);
    // tilt uses camerastyle FL_TiltSpeed (~60°/s). Works while paused too.
    if(padCameraLookAllowed(GameState.State, GameState.Mode, currentMenu == GameState.MenuManager.InGameOverlay)){
      const rx = this.gamePad.stick_r_x.value;
      const ry = this.gamePad.stick_r_y.value;
      if(rx){
        FollowerCamera.turnWithStick(rx);
        FollowerCamera.clearFocusObject();
        GameState.scene_cursor_holder.visible = false;
      }
      if(ry){
        const tiltSpeed = FollowerCamera.flTiltSpeed || 60;
        const pitchMin = FollowerCamera.stylePitch
          - MathUtils.degToRad(Math.max(0, FollowerCamera.tiltDown));
        const pitchMax = FollowerCamera.stylePitch
          + MathUtils.degToRad(Math.max(0, FollowerCamera.tiltUp));
        let nextPitch = FollowerCamera.pitch + MathUtils.degToRad(-ry * tiltSpeed * delta);
        if(nextPitch < pitchMin) nextPitch = pitchMin;
        if(nextPitch > pitchMax) nextPitch = pitchMax;
        if(nextPitch < 0) nextPitch = 0;
        if(nextPitch > Math.PI * 0.5) nextPitch = Math.PI * 0.5;
        FollowerCamera.pitch = nextPitch;
        FollowerCamera.clearFocusObject();
      }
    }

    // FreeLook: right-stick look (tilt/rotate axes)
    if(GameState.Mode == EngineMode.FREELOOK){
      const rx = this.gamePad.stick_r_x.value;
      const ry = this.gamePad.stick_r_y.value;
      if(rx || ry){
        FollowerCamera.setFreeLookAxes(rx ? -rx : 0, ry ? -ry : 0);
      }
      GameState.scene_cursor_holder.visible = false;
    }

    this.updateGamepadPrompts();
    gameConsole().update(delta);

    //Keyboard: onFrameEnd
    this.keyboard.onFrameEnd(delta);

    //Mouse: onFrameEnd
    Mouse.rightClick = false;

    Mouse.OldMouseX = Mouse.MouseX;
    Mouse.OldMouseY = Mouse.MouseY;
  }

  /**
   * Turn when the cursor is within screenFramePercentage of the left/right
   * viewport edge (min 2px). Skip while over GUI so floating target-menu
   * clicks are not invalidated by camera motion.
   *
   * Only while the game holds pointer lock: the cursor is then the game's and
   * stops at the frame. Without it the browser's cursor reaches the edge on
   * its way out of the window or onto a page panel, and should not turn the
   * camera.
   */
  updateScreenEdgeCameraTurn(){
    if(!Mouse.lockedForGame()){
      return;
    }
    // No pointer seen yet: the cursor waits in the middle, not at 0,0 on the left edge.
    if(!Mouse.placed){
      Mouse.centre();
      return;
    }
    if(this.MenuGetActiveUIElements().length > 0){
      return;
    }
    const vpW = GameState.ResolutionManager.getViewportWidth();
    const edge = Math.max(2, Math.floor(vpW * 0.02));
    const x = Mouse.positionViewport.x;
    // TSL also looks up and down, unless a controller is plugged in.
    if(GameState.GameKey == GameEngineType.TSL && !GamePad.CurrentGamePad){
      const vpH = GameState.ResolutionManager.getViewportHeight();
      const edgeV = Math.max(2, Math.floor(vpH * 0.02));
      const y = Mouse.positionViewport.y;
      if(y <= edgeV) FollowerCamera.tiltDir = 1;
      else if(y >= vpH - edgeV) FollowerCamera.tiltDir = -1;
    }
    if(x <= edge){
      FollowerCamera.clearFocusObject();
      FollowerCamera.turning = true;
      FollowerCamera.dir = 1;
    }else if(x >= vpW - edge){
      FollowerCamera.clearFocusObject();
      FollowerCamera.turning = true;
      FollowerCamera.dir = -1;
    }
  }

  /**
   * HandleZMouse — wheel over action buttons
   * cycles the matching ActionMenuPanel, as its arrows do.
   */
  cycleHoveredActionMenu(direction: number){
    const controls = this.MenuGetActiveUIElements();
    for(let i = 0; i < controls.length; i++){
      const control = controls[i];
      if(!control?.isVisible?.() || !control.name) continue;
      const name = control.name.toUpperCase();

      let panelIndex = -1;
      let isTarget = false;
      let match = name.match(/^(?:BTN|LBL)_TARGET(?:UP|DOWN)?(\d+)$/);
      if(match){
        isTarget = true;
        panelIndex = parseInt(match[1], 10);
      }else{
        match = name.match(/^(?:BTN|LBL)_ACTION(?:UP|DOWN)?(\d+)$/);
        if(match){
          panelIndex = parseInt(match[1], 10);
        }
      }
      if(panelIndex < 0) continue;

      GameState.ActionMenuManager.stepSlot(isTarget, panelIndex, direction);
      return;
    }
  }

  /** Self panels then target panels — pad action-slot order for d-pad L/R. */
  getActionPanelSlots(): { isTarget: boolean; index: number }[] {
    const slots: { isTarget: boolean; index: number }[] = [];
    const selfCount = GameState.ActionMenuManager.SELF_MENU_COUNT;
    const targetCount = GameState.ActionMenuManager.TARGET_MENU_COUNT;
    for(let i = 0; i < selfCount; i++){
      slots.push({ isTarget: false, index: i });
    }
    for(let i = 0; i < targetCount; i++){
      slots.push({ isTarget: true, index: i });
    }
    return slots;
  }

  getActionPanelAtSlot(slotIndex: number){
    const slots = this.getActionPanelSlots();
    const slot = slots[slotIndex];
    if(!slot) return undefined;
    const panels = slot.isTarget
      ? GameState.ActionMenuManager.ActionPanels.targetPanels
      : GameState.ActionMenuManager.ActionPanels.selfPanels;
    return { slot, panel: panels?.[slot.index] };
  }

  /** The Xbox HUD while it stands in for the PC one. */
  activeXboxHud(){
    const hud = GameState.MenuManager?.InGameOverlay?.xboxHud;
    // The press that wakes the pad also swaps the HUD, so it lands on the Xbox bar.
    return hud?.sync() ? hud : undefined;
  }

  /** Cycle which HUD action panel is selected (gamepad HUD panel cycle). */
  cycleActionPanelSlot(direction: number){
    if(GameState.Mode != EngineMode.INGAME) return;
    if(GameState.MenuManager.GetCurrentMenu() != GameState.MenuManager.InGameOverlay) return;

    const xbox = this.activeXboxHud();
    if(xbox){
      const next = xbox.cycleSlot(xbox.chosenSlot(), direction);
      if(next >= 0){
        this.selectedActionPanelIndex = next;
        GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.ActionMenuUsed);
      }
      return;
    }

    const slots = this.getActionPanelSlots();
    if(!slots.length) return;

    let idx = this.selectedActionPanelIndex;
    for(let n = 0; n < slots.length; n++){
      if(idx < 0){
        idx = direction > 0 ? 0 : slots.length - 1;
      }else{
        idx = (idx + direction + slots.length) % slots.length;
      }
      const entry = this.getActionPanelAtSlot(idx);
      if(entry?.panel && entry.panel.actions.length > 0){
        this.selectedActionPanelIndex = idx;
        this.refreshSelectedActionPanelUI(entry.slot.isTarget, entry.slot.index);
        GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.ActionMenuUsed);
        return;
      }
    }
  }

  /** Cycle actions within the selected HUD panel. */
  cycleActionWithinSelectedPanel(direction: number){
    if(GameState.Mode != EngineMode.INGAME) return;
    if(GameState.MenuManager.GetCurrentMenu() != GameState.MenuManager.InGameOverlay) return;

    const xbox = this.activeXboxHud();
    if(xbox){
      // The bar always shows a chosen slot; step that one.
      const chosen = xbox.chosenSlot();
      if(chosen < 0) return;
      this.selectedActionPanelIndex = chosen;
      if(xbox.cycleWithinSlot(chosen, direction)) GameState.guiAudioEmitter?.playSoundFireAndForget?.('gui_actscroll');
      GameState.AutoPauseManager.SignalAutoPauseEvent(AutoPauseState.ActionMenuUsed);
      return;
    }

    if(this.selectedActionPanelIndex < 0){
      this.cycleActionPanelSlot(1);
      return;
    }

    const entry = this.getActionPanelAtSlot(this.selectedActionPanelIndex);
    if(!entry?.panel || entry.panel.actions.length <= 1) return;

    GameState.ActionMenuManager.stepSlot(entry.slot.isTarget, entry.slot.index, direction);
    this.refreshSelectedActionPanelUI(entry.slot.isTarget, entry.slot.index);
  }

  activateSelectedActionPanel(){
    const xbox = this.activeXboxHud();
    if(xbox){
      xbox.activateSlot(this.selectedActionPanelIndex);
      return;
    }
    const entry = this.getActionPanelAtSlot(this.selectedActionPanelIndex);
    if(!entry) return;
    if(entry.slot.isTarget){
      GameState.ActionMenuManager.onTargetMenuAction(entry.slot.index);
    }else{
      GameState.ActionMenuManager.onSelfMenuAction(entry.slot.index);
    }
  }

  /** Clear HUD panel highlight / hover when B is pressed with a panel selected. */
  clearSelectedActionPanel(){
    this.selectedActionPanelIndex = -1;
    const overlay = GameState.MenuManager.InGameOverlay;
    overlay?.setActiveControl?.(undefined);
  }

  refreshSelectedActionPanelUI(isTarget: boolean, index: number){
    const overlay = GameState.MenuManager.InGameOverlay;
    if(!overlay) return;
    if(isTarget){
      overlay.UpdateTargetUIIcon?.(index);
    }else{
      overlay.UpdateSelfUIIcon?.(index);
      overlay.UpdateActionDescription?.();
    }
    // D-pad selection drives button hover / active control.
    const btnName = actionPanelButtonName({ isTarget, index });
    const btn = overlay.getControlByName?.(btnName);
    if(btn){
      overlay.setActiveControl(btn);
    }
  }

  /**
   * Keep the pad's chosen HUD action lit. Mouse or keyboard input clears the
   * highlight but A still uses the chosen action, so light it again once the
   * pad is back in use.
   */
  syncSelectedActionPanelHighlight(){
    if(this.selectedActionPanelIndex < 0) return;
    // The Xbox HUD draws its chosen slot itself.
    if(this.activeXboxHud()) return;
    const overlay = GameState.MenuManager.InGameOverlay;
    const entry = this.getActionPanelAtSlot(this.selectedActionPanelIndex);
    const btn = entry ? overlay?.getControlByName?.(actionPanelButtonName(entry.slot)) : undefined;
    const restore = shouldRestorePadActionHighlight({
      selectedIndex: this.selectedActionPanelIndex,
      padActive: !!this.controllerHidesCursor && !this.touchInputActive,
      hudCurrent: GameState.Mode == EngineMode.INGAME && !!overlay && GameState.MenuManager.GetCurrentMenu() == overlay,
      buttonShown: !!btn?.widget?.visible,
      buttonLit: !!btn && overlay.selectedControl === btn && !!btn.hover && overlay.activeControls.includes(btn),
    });
    if(!restore || !btn) return;
    overlay.selectedControl = btn;
    overlay.setWidgetHoverActive(btn, true, true);
    if(!btn.hover) btn.onHoverIn(true);
  }

  plChangeCallback(_e: Event){
    if(document.pointerLockElement === this.element){
      Mouse.pointerLock = true;
      Mouse.pointerLockDenied = false;
      Mouse.pointerLockWanted = true;
      // Avoid a look spike when entering relative mode
      Mouse.OldMouseX = Mouse.MouseX;
      Mouse.OldMouseY = Mouse.MouseY;
      // A drag's lock hides the cursor; game-wide lock keeps it to point with.
      if(GameState.scene_cursor_holder && Mouse.lockedForLook()){
        GameState.scene_cursor_holder.visible = false;
      }
    }else{
      Mouse.pointerLock = false;
      Mouse.pointerLockMode = null;
      // Esc / focus loss: keep looking via absolute mouse if hold still desired.
      if(!Mouse.cameraHoldActive){
        Mouse.pointerLockWanted = false;
        if(
          GameState.scene_cursor_holder &&
          GameState.Mode != EngineMode.FREELOOK &&
          !this.controllerHidesCursor
        ){
          GameState.scene_cursor_holder.visible = true;
        }
      }
    }
  }

  plErrorCallback(_e: Event){
    // Lock unavailable this attempt — continue with existing absolute-mouse look.
    Mouse.pointerLock = false;
    Mouse.pointerLockDenied = true;
  }

}
