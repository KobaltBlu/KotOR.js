import { conversationLook, isMultiplayerGuest, isMultiplayerHost, sharedMovies, startNotice } from "@engine/multiplayer/multiplayerRole";
import { Vector3 } from "@math";
import { isHeldForFocus } from "@engine/runtime/focusPause";
import { ViewWidening } from "@engine/render/ViewWidening";
import { shouldSkipIntro } from "@engine/runtime/skipIntroOption";

import { GameState } from "@engine/runtime/GameState";
import { AudioEngine } from "@engine/audio";
import { TextureLoader } from "@engine/loaders";
import { GameEngineType } from "@core/enums/engine";
import { EngineState, EngineMode } from "@engine/enums/engine";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { isSaving } from "@engine/save/saveInProgress";
import { GpuFrameFence, isVSyncEnabledRaw, paceToDisplay, runUpdateTick } from "@engine/runtime/UpdateLoopSchedule";
import { GameDebuggerBridge } from "@engine/debug/GameDebuggerBridge";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { flushWorldMatrices, flushWorldRoots } from "@engine/render/worldMatrix";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { soundListener } from "@engine/runtime/soundListener";
import { PointerHold } from "@engine/runtime/pointerHold";
import { findAreaExitAhead } from "@engine/module/occupancy/areaExitPrompt";
import { AutoPauseManager } from "@engine/managers";
import { flushGuiMatrices } from "@engine/gui/guiMatrix";
import { EngineModeController } from '@engine/runtime/EngineModeController';
import { BootTimeline } from "@core/utility/BootTimeline";
import { PresentTimings } from "@engine/debug/PresentTimings";

/** How far ahead of the camera conversations gather their lights (metres). */
const DIALOG_LIGHT_FOCUS_DISTANCE = 5;

const exitLookDirection = new Vector3();

/**
 * Main update loop, mode ticks, and viewport/shadow prep before render.
 */
export class GameLoop {

  /** Sim time since the last world draw (uncapped ticks may skip drawing). */
  static pendingRenderDelta = 0;
  private static readonly pointerHold = new PointerHold();

  /** This tick submitted a frame to the GPU. */
  private static drewThisTick = false;

  /** Frames drawn since load (the debug menu's frame pacing rates read it). */
  static framesDrawn = 0;
  private static lastPresentAt = 0;

  /**
   * When set, every tick advances the game by exactly this many seconds and
   * draws, whatever the wall clock did (frame-by-frame recording).
   */
  static fixedDelta: number | null = null;

  /** When set and it returns true, the tick is skipped: the game waits (a frame encoder catching up). */
  static holdTick: (() => boolean) | null = null;

  /** Never draw faster than the screen shows, whatever the V-Sync option says. Tools that show the game in a page set this. */
  static followDisplay = false;

  static updateTime(delta: number = 0){
    GameState.time += delta;

    if(GameState.deltaTime > 1000)
      GameState.deltaTime = GameState.deltaTime % 1;
  }

  static Start(): void {
    // Ticks outpace presented frames: models pose once per frame drawn.
    GpuOdysseyModel.deferPoses = true;
    if(GameState.Ready && !GameState.OnReadyCalled){
      GameState.OnReadyCalled = true;
      GameStateEvents.processEventListener('ready');
      window.dispatchEvent(new Event('resize'));

      if(GameState.forgePreviewHost){
        EngineModeController.SetEngineMode(EngineMode.LOADING);
        GameState.State = EngineState.RUNNING;
        AudioEngine.Unmute(AudioEngineChannel.ALL);
        AudioEngine.Mute(AudioEngineChannel.MOVIE);
        GameLoop.Update();
        return;
      }

      const onIntroComplete = async () => {
        // The data and menus may still be loading behind the movies.
        await GameState.bootReady;
        window.dispatchEvent(new Event('resize'));
        if(GameState.GameKey == GameEngineType.TSL && !shouldSkipIntro()){
          GameState.LegalScreenManager.Start();
          return;
        }
        GameState.MenuManager.MainMenu.Start();
        BootTimeline.finish('main menu');
        EngineModeController.SetEngineMode(EngineMode.GUI);
        GameState.State = EngineState.RUNNING;
        AudioEngine.Unmute(AudioEngineChannel.ALL);
        AudioEngine.Mute(AudioEngineChannel.MOVIE);
      };

      GameState.VideoManager.playMovieQueue(onIntroComplete).catch((e) => {
        console.error(e);
        onIntroComplete();
      });
      GameLoop.Update();
    }
  }

  static isVSyncEnabled(): boolean {
    if(!GameState.iniConfig) return isVSyncEnabledRaw(undefined, false);
    const raw = GameState.iniConfig.getProperty('Graphics Options.V-Sync');
    return isVSyncEnabledRaw(raw, true);
  }

  /** Ticks follow the display: V-Sync on, menus with no module loaded, or a tool that asks for it. */
  static isDisplayPaced(): boolean {
    return GameLoop.followDisplay || paceToDisplay(GameLoop.isVSyncEnabled(), !!GameState.module);
  }

  static scheduleNextUpdate(workMs = 0): void {
    const vsync = GameLoop.isDisplayPaced();
    if(!vsync) GameLoop.fenceGpuFrame(GameLoop.drewThisTick);
    GameLoop.drewThisTick = false;
    GameState.updateLoop.schedule(
      vsync,
      workMs,
      () => GameLoop.Update(),
    );
  }

  /**
   * Uncapped only: mark the end of a drawn frame's GPU work so later ticks skip
   * drawing while the GPU is more than a frame behind (RAF already provides this).
   * Ticks that only simulate add nothing for the GPU to finish, so they are not fenced.
   */
  private static fenceGpuFrame(drew: boolean): void {
    const queue = GpuAreaView.instance?.gpu.device.queue;
    if(!queue) return;
    const loop = GameState.updateLoop;
    if(!loop.gpuFence) loop.gpuFence = new GpuFrameFence();
    loop.gpuFence.attach(queue);
    if(drew) loop.gpuFence.insert();
  }

  static applyVSyncOption(): void {
    GameState.updateLoop.applyOption(
      GameLoop.isDisplayPaced(),
      () => GameLoop.Update(),
    );
  }

  static Update(): void {
    runUpdateTick(() => {
    if(GameLoop.holdTick?.()){
      // The time held is not the game's: the next tick starts from here.
      GameState.clock?.reset();
      return;
    }
    GameState.stats.begin();

    GameState.clock.update();
    const wallDelta = GameState.clock.getDelta();
    const delta = GameLoop.fixedDelta ?? wallDelta;
    GameStateEvents.processEventListener('beforeRender', [delta]);
    GameState.delta = delta;
    GameState.deltaTime += delta;
    GameState.deltaTimeFixed += delta;

    if(GameDebuggerBridge.tryUpdateWhileHalted(delta)){
      return;
    }

    GameLoop.updateRealTime(delta);

    GameState.controls.Update(delta);
    // No cursor over load screens and movies nor just after them, over the credits, the legal
    // screen, or a GUI frame with no menu up yet (the main menu opening after the intro).
    const pointerHeld = GameLoop.pointerHold.update(delta, GameState.Mode, GameState.VideoManager.isMoviePlaying());
    GameState.scene_cursor_holder.visible =
      !pointerHeld &&
      GameState.Mode != EngineMode.LEGAL &&
      !(GameState.Mode == EngineMode.GUI && !GameState.MenuManager.hasOpenMenu()) &&
      !GameState.MenuManager.MenuCredits?.isVisible() &&
      !GameState.controls?.isCursorHidden();

    // Keep loading queued textures under movies and the legal screen too, so
    // menus built at boot are ready when they first show.
    if(!GameState.loadingTextures && TextureLoader.queue.length){
      GameState.loadingTextures = true;
      TextureLoader.LoadQueue().then( () => {
        GameState.loadingTextures = false;
      });
    }
    if(GameState.Mode == EngineMode.MOVIE || GameState.VideoManager.isMoviePlaying()){
      GameState.Mode = EngineMode.MOVIE;
      GameLoop.UpdateMovie(delta);
      return;
    }

    if(GameState.Mode == EngineMode.LEGAL){
      GameLoop.UpdateLegal(delta);
      return;
    }

    // Decide up front whether this tick draws (every tick, unless V-Sync is
    // off and the GPU is still two frames behind). Menus, the HUD and cursor
    // hover only feed the drawn frame, so they run on drawn ticks with the
    // time that passed since they last ran.
    GameLoop.pendingRenderDelta += delta;
    const draw = GameLoop.fixedDelta !== null
      || GameState.updateLoop.shouldPresentFrame(GameLoop.isDisplayPaced(), performance.now());
    if(draw){
      GameState.MenuManager.Update(GameLoop.pendingRenderDelta);
    }

    if(GameState.MenuManager.InGamePause)
      GameState.MenuManager.InGamePause.hide();

    // Nothing moves while a save is written, so all its files tell of the same moment.
    switch(isSaving() ? EngineMode.LOADING : GameState.Mode){
      case EngineMode.LOADING:
        break;
      case EngineMode.GUI:
        GameLoop.UpdateGUI(delta);
        break;
      case EngineMode.INGAME:
        GameLoop.UpdateIngame(delta);
        break;
      case EngineMode.DIALOG:
        GameLoop.UpdateDialog(delta);
        break;
      case EngineMode.MINIGAME:
        GameLoop.UpdateMinigame(delta);
        break;
      case EngineMode.FREELOOK:
        GameLoop.UpdateFreeLook(delta);
        break;
    }

    // The mode has placed its camera; a listener (machinima) may take it before audio and the draw.
    GameStateEvents.processEventListener('afterUpdate', [delta]);

    if(
      GameState.FadeOverlayManager.isFading() ||
      GameState.FadeOverlayManager.isObscuring()
    ){
      GameState.FadeOverlayManager.Update(delta);
    }

    if(GameState.MenuManager.InGameAreaTransition){
      GameLoop.updateAreaExitPrompt();
      GameState.MenuManager.InGameAreaTransition.updateAreaTransitionGUI();
    }

    const { position, forward, up } = soundListener();
    AudioEngine.GetAudioEngine().update(delta, position, forward, up);

    if(draw){
      GameLoop.present();
      GameLoop.pendingRenderDelta = 0;
    }

    if( ((GameState.Mode == EngineMode.MINIGAME || GameState.Mode == EngineMode.DIALOG) || (GameState.Mode == EngineMode.INGAME)) && GameState.State != EngineState.PAUSED){
      if(GameState.noClickTimer){
        GameState.noClickTimer -= (1 * delta);
        if(GameState.noClickTimer < 0){
          GameState.noClickTimer = 0;
        }
      }
    }

    // The stats panel counts drawn frames; ticks that skip the draw are not frames.
    if(draw) GameState.stats.end();
    GameStateEvents.processEventListener('afterRender', [delta]);
    }, (workMs) => GameLoop.scheduleNextUpdate(workMs));
  }

  /**
   * What runs on real time whatever the game is doing (paused, in a menu, in
   * a conversation, loading or playing a movie): the wait before a module's
   * first conversation, the autosave timer and the check on fallen party
   * members.
   */
  static updateRealTime(delta: number): void {
    if(isSaving() || (!GameState.module && !GameState.loadingModule)) return;
    GameState.CutsceneManager?.updateDialogSendHold(delta);
    if(!isMultiplayerGuest()) ModuleSaveTable.updateAutoSaveTimer(delta);
    GameState.GameOverManager?.TempDeathUpdate(delta);
  }

  static UpdateMovie(delta: number = 0): void {
    GameState.VideoManager.update(delta);
    GameState.MenuManager.InGameTalkNotice?.tell(sharedMovies()?.notice() ?? '');
    flushGuiMatrices();
    GameLoop.present();
    GameState.stats.end();
    GameStateEvents.processEventListener('afterRender', [delta]);
  }

  /** Draw the frame: settle the scene's world matrices, then the WebGPU view. */
  static present(): void {
    GameLoop.drewThisTick = true;
    GameLoop.framesDrawn++;
    const start = performance.now();
    // The frame's time, for models posing at a lower rate: the fixed step
    // while recording frame by frame, else the wall clock (capped, so a long
    // stall does not count as many frames).
    const elapsed = GameLoop.fixedDelta ?? Math.min(0.1, GameLoop.lastPresentAt ? (start - GameLoop.lastPresentAt) / 1000 : 0);
    GameLoop.lastPresentAt = start;
    GpuOdysseyModel.flushPoses(elapsed);
    const posed = performance.now();
    let settled = posed;
    // Models the view advances while drawing pose at once.
    GpuOdysseyModel.deferPoses = false;
    try{
      // The scene's matrixWorldAutoUpdate is off: flush the dirty roots only.
      // The view brings what hangs from them current as it prepares and draws it.
      if(GameState.module?.area?.miniGame) flushWorldMatrices();
      else flushWorldRoots();
      // Menus moved after the GUI update (a bark started by a script, say)
      // draw where they now are, not where they were last frame.
      flushGuiMatrices();
      settled = performance.now();
      GpuAreaView.fixedFrameDelta = GameLoop.fixedDelta;
      GpuAreaView.present();
    }finally{
      GpuOdysseyModel.deferPoses = true;
      const view = GpuAreaView.instance;
      PresentTimings.record(performance.now() - start, posed - start, settled - posed, view?.cpuTimes ?? null, view?.stats.cpuTimes ?? null);
    }
  }

  static UpdateGUI(_delta: number = 0): void {
    //NOP
  }

  /** The prompt names whichever way out the player is looking at. */
  private static updateAreaExitPrompt(): void {
    const area = GameState.module?.area;
    if(!area || !GameState.currentCamera || GameState.Mode !== EngineMode.INGAME) return;
    const player = GameState.PartyManager.getCurrentPlayer();
    exitLookDirection.set(0, 0, -1).applyQuaternion(GameState.currentCamera.quaternion);
    GameState.MenuManager.InGameAreaTransition.setTransitionObject(
      player ? findAreaExitAhead(area, player, exitLookDirection, GameState.GameKey === GameEngineType.TSL) : undefined
    );
  }

  static updateViewportFrustum(): void {
    if(!GameState.currentCamera) return;
    GameState.currentCamera.updateMatrixWorld();
    GameState.frustumMat4.multiplyMatrices(
      GameState.currentCamera.projectionMatrix,
      GameState.currentCamera.matrixWorldInverse
    );
    GameState.viewportFrustum.setFromProjectionMatrix(GameState.frustumMat4);
    GameState.currentCameraPosition.set(0, 0, 0);
    GameState.currentCameraPosition.applyMatrix4(GameState.currentCamera.matrixWorld);
  }

  /** In multiplayer one player's message box doesn't hold up the others. */
  static #messageBoxPauses(): boolean {
    return GameState.MenuManager.activeModals.length > 0 && !isMultiplayerHost() && !isMultiplayerGuest();
  }

  /** TSL: the leader's Force Sight and Fury decide the screen effect each frame. */
  private static updateLeaderVideoEffect(inConversation: boolean): void {
    if(GameState.GameKey != GameEngineType.TSL) return;
    GameState.VideoEffectManager.UpdateForLeader(GameState.PartyManager.getCurrentPlayer(), inConversation);
  }

  static UpdateIngame(delta: number = 0): void {
    if(GameState.module?.readyToProcessEvents && GameState.module.area){
      GameState.module.area.updateRoomVisibility(0);
    }

    AutoPauseManager.UpdatePendingPause(delta);
    GameState.GameObjectManager.TickSelectableObjects(delta);

    GameState.CutsceneManager.tickPendingPartyDialogSwitch();

    GameState.currentCamera = GameState.camera;
    GameLoop.updateLeaderVideoEffect(false);

    GameState.GameOverManager.UpdateDeathSequence(delta);
    // The K1 death sequence returns to the main menu when its fade ends, which
    // unloads the module mid-frame.
    if(!GameState.module?.area){ return; }
    const MAX_SIM_DELTA = 0.1;
    const simDelta = Math.min(
      delta * (GameState.timeScale > 0 ? GameState.timeScale : 1),
      MAX_SIM_DELTA
    );

    if(GameState.State != EngineState.PAUSED){
      GameLoop.updateTime(simDelta);
    }

    // The death message box is a modal, but the death sequence keeps the world
    // running (in slow motion) behind it so the fallen party finishes dying.
    const modalPauses = GameLoop.#messageBoxPauses() && !GameState.GameOverManager.GetGameOver();
    const waitsFor = startNotice();
    if(isMultiplayerHost()) GameState.MenuManager.InGameTalkNotice?.tell(waitsFor);
    if(GameState.State == EngineState.PAUSED || modalPauses || waitsFor){
      if(GameState.State == EngineState.PAUSED && !isHeldForFocus()) ViewWidening.stop();
      GameState.module.tickPaused(simDelta);
    }else{
      GameState.module.tick(simDelta);

      if(GameState.MenuManager.InGameBark?.bVisible){
        GameState.MenuManager.InGameBark.update(delta);
      }
    }

    ModuleSaveTable.processAutoSaveRequest();

    GameLoop.updateViewportFrustum();
    GameLoop.updateLightFocus(GameState.PartyManager.getCurrentPlayer());
    GameLoop.updateEnvironmentSim(delta, GameState.State == EngineState.PAUSED || modalPauses);
    GameState.CameraShakeManager.update(delta, GameState.currentCamera);

    AutoPauseManager.syncPauseOverlay({ requireInGameOverlay: true });
    GameState.StatusSummaryManager?.Update(delta);
  }

  static UpdateDialog(delta: number = 0): void {
    if(GameState.State != EngineState.PAUSED){
      GameLoop.updateTime(delta);
    }
    const isEntryMode = GameState.MenuManager.InGameDialog.isVisible() && !GameState.MenuManager.InGameDialog.LB_REPLIES.isVisible() && GameState.scene_cursor_holder.visible;
    if(isEntryMode){
      GameState.scene_cursor_holder.visible = false;
    }
    GameLoop.updateLeaderVideoEffect(true);
    const waitsFor = startNotice();
    GameState.MenuManager.InGameTalkNotice?.tell(waitsFor || (conversationLook()?.notice ?? ''));
    if(!waitsFor && !isHeldForFocus()) GameState.CutsceneManager.update(delta);
    if(GameState.State == EngineState.PAUSED || waitsFor || GameLoop.#messageBoxPauses()){
      GameState.module.tickPaused(delta);
    }else{
      GameState.module.tick(delta);
    }
    if(GameState.MenuManager.InGameBark?.bVisible && !isHeldForFocus()){
      GameState.MenuManager.InGameBark.update(delta);
    }
    GameLoop.updateViewportFrustum();
    GameLoop.updateDialogLightFocus(GameState.currentCamera);
    GameLoop.updateEnvironmentSim(delta, GameLoop.isWorldPaused());
    GameState.CameraShakeManager.update(delta, GameState.currentCamera);

    AutoPauseManager.syncPauseOverlay({ requireInGameOverlay: true });
  }

  static UpdateMinigame(delta: number = 0): void {
    if(GameState.State != EngineState.PAUSED){
      GameLoop.updateTime(delta);
    }

    if(GameState.module){
      if(GameState.State == EngineState.PAUSED || GameState.MenuManager.activeModals.length){
        GameState.module.tickPaused(delta);
      }else{
        GameState.module.tick(delta);
      }
    }

    GameLoop.updateViewportFrustum();
    GameLoop.updateLightFocus(GameState.PartyManager.getCurrentPlayer());
    GameLoop.updateEnvironmentSim(delta, GameLoop.isWorldPaused());
    GameState.CameraShakeManager.update(delta, GameState.currentCamera);

    AutoPauseManager.syncPauseOverlay({ requireInGameOverlay: false });
  }

  static UpdateFreeLook(delta: number = 0): void {
    // Enemies and mines are still spotted, and stop the game, while looking around.
    AutoPauseManager.UpdatePendingPause(delta);
    GameState.GameObjectManager.TickSelectableObjects(delta);

    GameLoop.updateLeaderVideoEffect(false);

    GameState.currentCamera = GameState.camera;
    GameState.scene_cursor_holder.visible = false;

    if(GameState.State != EngineState.PAUSED){
      GameLoop.updateTime(delta);
    }

    if(GameState.module){
      if(GameState.State == EngineState.PAUSED || GameState.MenuManager.activeModals.length){
        GameState.module.tickPaused(delta);
      }else{
        GameState.module.tick(delta);
      }
    }

    GameLoop.updateViewportFrustum();
    GameLoop.updateLightFocus(GameState.PartyManager.getCurrentPlayer());
    GameLoop.updateEnvironmentSim(delta, GameLoop.isWorldPaused());
    GameState.CameraShakeManager.update(delta, GameState.currentCamera);

    AutoPauseManager.syncPauseOverlay({ requireInGameOverlay: true });
  }

  /** Prioritize scene lights around `target` (kept where it was when there is none). */
  static updateLightFocus(target: { position?: { x: number; y: number; z: number } } | null | undefined): void {
    const p = target?.position;
    if (p) GameState.lightFocus.set(p.x, p.y, p.z);
  }

  /** Conversations prioritize lights around the point the camera looks at, five metres ahead of it. */
  static updateDialogLightFocus(camera: { position: Vector3; getWorldDirection(out: Vector3): Vector3 } | null | undefined): void {
    if (!camera) return;
    camera.getWorldDirection(GameState.lightFocus).multiplyScalar(DIALOG_LIGHT_FOCUS_DISTANCE).add(camera.position);
  }

  /** Paused state used by the non-ingame loops (matches their module tickPaused gate). */
  private static isWorldPaused(): boolean {
    return GameState.State == EngineState.PAUSED || GameState.MenuManager.activeModals.length > 0;
  }

  /**
   * Wind and grass freeze with the world while paused; grass LOD still
   * follows the camera, which can move during pause.
   */
  private static updateEnvironmentSim(delta: number, paused: boolean): void {
    const simDelta = paused ? 0 : delta;
    GameState.windManager.update(simDelta);
    const walker = paused ? undefined : GameState.PartyManager?.getCurrentPlayer?.();
    if (walker?.position) GameState.windManager.stirAt?.(walker.position);
    GameState.grassManager?.update(simDelta);
  }

  static UpdateLegal(delta: number = 0): void {
    GameState.LegalScreenManager.Update(delta);
    GameLoop.present();
    GameState.stats.end();
    GameStateEvents.processEventListener('afterRender', [delta]);
  }
}
