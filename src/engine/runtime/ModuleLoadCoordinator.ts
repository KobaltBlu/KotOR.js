import { tellAreaLeft } from "@engine/multiplayer/multiplayerRole";
import { clearAllConfusion } from "@engine/menu/confusionPowers";
import { GameState } from "@engine/runtime/GameState";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { AudioEngine, AudioEmitter } from "@engine/audio";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { EngineMode, EngineState } from "@engine/enums/engine";
import { EventManager } from "@engine/managers";
import { TargetFlash } from "@engine/managers/TargetFlash";
import { ResourceLoader, TextureLoader } from "@engine/loaders";
import { CurrentGame } from "@engine/save/CurrentGame";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { isCreature } from "@engine/module/guards/isCreature";
import { SaveGame } from "@engine/save/SaveGame";
import { consumeAreaTransitionLoadBackground } from "@engine/movement/areaTransitionBmp";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { SaveSpace } from "@engine/save/SaveSpace";
import { whenSaved } from "@engine/save/saveInProgress";
import { planPostLoadRevealFade } from "@engine/runtime/postLoadRevealFade";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { ModulePlayEntrySequence } from "@engine/runtime/ModulePlayEntrySequence";
import { MotionBlurController } from "@engine/render/MotionBlurController";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { flushWorldMatrices } from "@engine/render/worldMatrix";
import { GameLoop } from '@engine/runtime/GameLoop';
import { unlockPlanetSongs } from "@engine/games/tsl/planetSongs";
import { startLoadMusic } from "@engine/audio/coverMusic";

/**
 * Module load/unload, area-transition fades, and post-load GPU warm-up.
 * GameState keeps thin static wrappers for the public API.
 */
export class ModuleLoadCoordinator {
  /**
   * When set, nothing autosaves: not entering a module, not a script's
   * DoSinglePlayerAutoSave. Tools that move the party (machinima) set it, and
   * it stays set until a save is loaded, since a cutscene or door taken from
   * there is not the player's progress either.
   */
  static skipAutoSave = false;

  /** The next module load is an autosave entered like a transition. */
  static enteringAutoSave = false;

  static ResetModuleAudio(){
    const engine = AudioEngine.GetAudioEngine();
    const dialogEmitter = GameState.CutsceneManager.audioEmitter = new AudioEmitter(engine, AudioEngineChannel.VO);
    dialogEmitter.type = AudioEmitterType.GLOBAL;
    dialogEmitter.setPriorityGroupId(AudioPriorityGroup.NON_PLAYER_CHAT);
    dialogEmitter.load();
    GameState.audioEmitter = new AudioEmitter(engine);
    GameState.audioEmitter.type = AudioEmitterType.GLOBAL;
    GameState.audioEmitter.setPriorityGroupId(AudioPriorityGroup.SCRIPTED_PLAYSOUND);
    GameState.audioEmitter.load();
    AudioEngine.ensureGameBusesAudible();
  }

  /**
   * door/trigger area transition: StartGlobalFade(0, wait=0, length=0.5)
   * then load after the fade. Skips the pre-fade if a load is already in progress.
   * @param entering whoever is leaving; if they go down during the fade, nobody leaves
   */
  static LoadModuleWithAreaTransitionFade(name = '', waypoint: string = null, entering?: GameObject){
    // A guest follows when the host's game moves on.
    if(isMultiplayerGuest()) return;
    if(GameState.loadingModule || GameState.areaTransitionPending){
      return;
    }
    if(!name){
      return;
    }
    // door/trigger EventHandler → SetTransitionPending(1, nextId) before fade/load
    if(GameState.module?.area){
      GameState.module.area.setTransitionPending(true);
    }
    GameState.areaTransitionPending = true;
    const length = GameState.FadeOverlayManager.AREA_TRANSITION_FADE_LENGTH;
    GameState.FadeOverlayManager.FadeOut(length, 0, 0, 0, 0);
    const delayMs = Math.max(0, length) * 1000;
    setTimeout(() => {
      GameState.areaTransitionPending = false;
      // The delayed transition event sets MoveToModulePending and clears
      // TransPending before the module changes, so the stall save stores 0 and
      // the transition panel is removed rather than kept behind the load screen.
      if(GameState.module?.area){
        GameState.module.area.setTransitionPending(false);
      }
      if(isCreature(entering) && (entering.isDead() || entering.getDeadTemp())){
        GameState.FadeOverlayManager.FadeIn(0);
        return;
      }
      void ModuleLoadCoordinator.LoadModule(name, waypoint);
    }, delayMs);
  }

  /**
   * Pass AI — fade then LoadModule, spawning at absolute XYZ (JumpToLocation cross-module).
   */
  static LoadModuleWithJumpSpawn(
    name: string,
    spawn: { x: number; y: number; z: number; ox: number; oy: number }
  ){
    if(GameState.loadingModule || GameState.areaTransitionPending){
      return;
    }
    if(!name){
      return;
    }
    GameState.pendingJumpSpawn = { ...spawn };
    ModuleLoadCoordinator.LoadModuleWithAreaTransitionFade(name, null);
  }

  /** Clears every party member's action queue (module change). */
  static clearPartyActions(){
    const party = GameState.PartyManager?.party || [];
    for(const member of party){
      try{ member?.clearAllActions?.(member.getCommadable?.() !== false); }catch(e){ console.error(e); }
    }
  }

  static async LoadModule(name = '', waypoint: string = null, sMovie1 = '', sMovie2 = '', sMovie3 = '', sMovie4 = '', sMovie5 = '', sMovie6 = ''){
    try{
      if(GameState.loadingModule){
        return;
      }
      EventManager.FireEvent('module.load', {
        name: name,
        waypoint: waypoint?.toString(),
        sMovie1: sMovie1,
        sMovie2: sMovie2,
        sMovie3: sMovie3,
        sMovie4: sMovie4,
        sMovie5: sMovie5,
        sMovie6: sMovie6
      });
      GameState.loadingModule = true;
      await whenSaved();
      // While the party and everything in the area is still there to act on.
      if(!GameState.isLoadingSave){
        try{ GameState.module?.area?.runOnExitScript?.(); }catch(e){ console.error(e); }
      }
      // Destination ARE not loaded yet — fall back to load_<module> / loadscreens row / custom
      const loadBg = consumeAreaTransitionLoadBackground(name, 0);
      await GameState.MenuManager.LoadScreen.setLoadBackground(loadBg);
      if(GameState.isLoadingSave) GameState.VideoManager.dropHeld();
      // A script's movies play out before the module change that follows them.
      await GameState.VideoManager.whenIdle();
      // Clear any leftover K2 hold so the load cover FadeOut is not blocked.
      GameState.FadeOverlayManager.holdForScript = false;
      GameState.FadeOverlayManager.FadeOut(0, 0, 0, 0);
      EngineModeController.SetEngineMode(EngineMode.LOADING);
      GameState.MenuManager.ClearMenus();

      if(GameState.module && !GameState.isLoadingSave) tellAreaLeft();
      ModuleLoadCoordinator.UnloadModule();
      // Re-assert black cover after unload (UnloadModule clears fade state).
      GameState.FadeOverlayManager.FadeOut(0, 0, 0, 0);

      GameState.MenuManager.LoadScreen.setProgress(0);
      const loadingSave = GameState.isLoadingSave || ModuleLoadCoordinator.enteringAutoSave;
      ModuleLoadCoordinator.enteringAutoSave = false;
      await GameState.MenuManager.LoadScreen.showLoadingMessage(name, loadingSave);
      unlockPlanetSongs(name);
      GameState.MenuManager.LoadScreen.open();
      // Movies on the way to the module keep the load quiet.
      if(![sMovie1, sMovie2, sMovie3, sMovie4, sMovie5, sMovie6].some(Boolean)){
        AudioEngine.Unmute(AudioEngineChannel.MUSIC);
        startLoadMusic(ModuleSaveTable.getLoadMusicForModule(name));
      }

      // Those movies start now, over the load screen; the module loads behind
      // them and waits for the last one to end.
      for(const movie of [sMovie1, sMovie2, sMovie3, sMovie4, sMovie5, sMovie6]){
        if(movie) GameState.VideoManager.queueMovie(movie, true);
      }
      if(GameState.VideoManager.movieQueue?.length){
        AudioEngine.Unmute(AudioEngineChannel.MOVIE);
        void GameState.VideoManager.playMovieQueue(undefined, false);
      }

      await GameState.MenuManager.LoadInGameMenus();
      
      GameState.VideoEffectManager.SetVideoEffect(-1);
      GameState.GameObjectManager.playerSelectableObjects = [];
      EngineModeController.SetEngineMode(EngineMode.LOADING);
      
      if(GameState.module){
        // StallEventSaveGame → SaveModuleStart sets is_save_game = 1
        // Skip stall-save when restoring a save (isLoadingSave) — GAMEINPROGRESS already extracted
        if(!GameState.isLoadingSave){
          // Starting a new module drops every party member's queued actions
          // before they are stored, so a walk or door use started in the old
          // module does not carry into the new one (or into its saves).
          ModuleLoadCoordinator.clearPartyActions();
          clearAllConfusion();
          try{ await CurrentGame.alone(() => GameState.module.save(true)); }catch(e){
            console.error(e);
          }
          // StartNewModule: DoModuleEnterSaveCleanup then AutoSaveOnEnteringModule → DoPCAutosave
          try{
            await ModuleSaveTable.doModuleEnterSaveCleanup(name);
            if(!ModuleLoadCoordinator.skipAutoSave && ModuleSaveTable.shouldAutoSaveOnEnteringModule(name)){
              await SaveGame.AutoSaveOnModuleEnter(name, {
                waypoint,
                movies: [sMovie1, sMovie2, sMovie3, sMovie4, sMovie5, sMovie6],
              });
            }
          }catch(e){
            console.error(e);
          }
        }
        if(GameState.module.area){
          GameState.module.area.setTransitionPending(false);
        }
        try{ GameState.module.dispose(); }catch(e){
          console.error(e);
        }
      }

      //Remove all cached scripts and kill all running instances
      GameState.NWScript.Reload();

      //Resets all keys to their default state
      GameState.controls.initKeys();
      await GameState.FactionManager.Load();

      await SaveSpace.updateEstimate(name);

      const module = await GameState.Module.Load(name, waypoint);
      if(!module?.ifo){
        await GameState.VideoManager.whenIdle();
        ModuleLoadCoordinator.leaveForMainMenu(name);
        return;
      }
      GameState.module = module;
      GameState.scene.visible = false;

      console.log('Module.loadScene');
      await module.loadScene();

      await TextureLoader.LoadQueue();

      module.initEventQueue();

      console.log('Module.initScripts');
      await module.initScripts();

      GameState.scene.visible = true;
      
      AudioEngine.Unmute();
      ModulePlayEntrySequence.run({
        movies: true,
        gpuWarm: true,
        // Fade after BusyWait mute clear — host finalize owns applyPostLoadRevealFade.
        fade: false,
        prepare: async () => {
          ModuleLoadCoordinator.ResetModuleAudio();


          console.log('Area.initAreaObjects');
          // minigame areas: no party InGame HUD (swoop/turret).
          if(GameState.module.area.miniGame){
            EngineModeController.SetEngineMode(EngineMode.MINIGAME);
          }else{
            GameState.MenuManager.InGameOverlay.recalculatePosition();
            GameState.MenuManager.InGameOverlay.open();
            EngineModeController.SetEngineMode(EngineMode.INGAME);
          }
        },
        finalize: async () => {
          console.log('Area: ready to play');
          if(GameState.Mode == EngineMode.INGAME){
            const anyCanLevel = GameState.PartyManager.party.some((p) => p.canLevelUp());
            if(anyCanLevel){
              GameState.audioEmitter.playSound('gui_level');
            }
          }

          //Reveal the area — MainLoop StartGlobalFade(1, wait=0.5, length=1.0)
          // FadeIn before LoadScreen.close so the fade plane is already opaque FADING_IN.
          AudioEngine.clearSoundModeStack();
          ModuleLoadCoordinator.applyPostLoadRevealFade();
          // MainLoop after StartSounds: SetSoundMode(0) again (clears BusyWait mute under load).
          GameState.MenuManager.LoadScreen.close();
          GameState.module.area.updateDayNightCycle();
          GameState.module.area.startSounds();
          GameState.loadingModule = false;
        },
      });
    }catch(e){
      GameState.loadingModule = false;
      console.error(e);
      throw e;
    }
  }

  /** A module that is missing or can't be read ends the load at the main menu. */
  private static leaveForMainMenu(name: string){
    console.error(`Module ${name} could not be loaded.`);
    // The module left behind is disposed already.
    GameState.module = undefined;
    GameState.isLoadingSave = false;
    GameState.loadingModule = false;
    GameState.MenuManager.LoadScreen.close();
    GameState.GameOverManager.QuitToMainMenu();
    AudioEngine.Unmute();
  }

  static UnloadModule(){
    GameState.module?.noteIdCounters?.();
    if(GameState.module){
      EventManager.FireEvent('module.unload', {
        name: GameState.module.name
      });
    }
    GameState.GameOverManager?.Reset?.();
    GameState.AutoPauseManager?.ClearPendingPause?.();
    TargetFlash.clear();
    // A pause ends with its module: the next one always starts running.
    if(GameState.State == EngineState.PAUSED){
      GameState.AutoPauseManager?.Unpause?.();
      GameState.State = EngineState.RUNNING;
    }
    GameState.MenuManager.ClearMenus();
    GameState.deltaTime = 0;
    ResourceLoader.clearCache();

    GameState.scene.visible = false;
    EngineModeController.SetEngineMode(EngineMode.LOADING);
    GameState.GameObjectManager.Reset();
    GameState.AlphaTest = 0;
    GameState.holdWorldFadeInForDialog = false;
    GameState.areaTransitionPending = false;
    GameState.FadeOverlayManager.Reset();
    // SWMG_SetSpeedBlurEffect / Force Speed leave AurEnableSpeedBlur set; clear so
    // AccumulationBlurPass does not smear the next module (AurDisableSpeedBlur).
    MotionBlurController.resetForUnload();
    GameState.FollowerCamera?.resetForUnload?.();
    const audioEngine = AudioEngine.GetAudioEngine();
    audioEngine.fadeOutArea();
    audioEngine.reset();

    GameState.windManager.clear();
    GameState.grassManager?.clear();

    GameState.CursorManager.selected = undefined;
    GameState.CursorManager.selectedObject = undefined;
    GameState.CursorManager.hovered = undefined;
    GameState.CursorManager.hoveredObject = undefined;

    GameState.staticCameras = [];
    GameState.CutsceneManager.clearOnModuleUnload();

    AudioEngine.Mute();
  }

  /**
   * After primePostLoadReveal: world FadeIn unless hold or dialog already active.
   * Forces hold when dialog is active so the deferred first entry releases with
   * HOLD_WORLD_FADE_IN_*. A second later dialog send opens and any queued entry goes out.
   */
  static applyPostLoadRevealFade(): void {
    const plan = planPostLoadRevealFade({
      holdWorldFadeInForDialog: GameState.holdWorldFadeInForDialog,
      cutsceneActive: !!GameState.CutsceneManager?.active,
      mode: GameState.Mode,
    });
    if(plan.forceHold){
      GameState.holdWorldFadeInForDialog = true;
    }
    if(plan.assertDialogMode){
      EngineModeController.SetEngineMode(EngineMode.DIALOG);
    }
    if(plan.startWorldFadeIn){
      GameState.FadeOverlayManager.FadeIn(
        GameState.FadeOverlayManager.WORLD_FADE_IN_LENGTH,
        0, 0, 0,
        GameState.FadeOverlayManager.WORLD_FADE_IN_WAIT
      );
    }
    // After hold/fade decision: the queued first entry goes out once the module has been up a second.
    GameState.CutsceneManager?.allowDialogSendSoon?.();
  }

  static ReloadTextureCache(){
    if(GameState.module && GameState.module.area){
      GameState.module.area.reloadTextures();
    }
  }

  private static reloadingTextures = false;
  /** Shortest time the load screen stays up for a texture reload. */
  static MIN_TEXTURE_RELOAD_MS = 600;

  /** Resolve after `count` animation frames (or soon after, in a hidden tab where frames stop). */
  private static nextFrames(count: number): Promise<void> {
    return new Promise((resolve) => {
      const timeout = setTimeout(resolve, 100 * count);
      const step = (left: number) => {
        if(left <= 0){
          clearTimeout(timeout);
          resolve();
          return;
        }
        requestAnimationFrame(() => step(left - 1));
      };
      step(count);
    });
  }

  /**
   * Load every texture again behind the load screen, for a setting that
   * changes how they load (Texture Quality, AI Texture Upscaling): the GPU view is built anew
   * on a fresh texture cache with every model rebuilt on it, and the load
   * screen stays up, its bar following the texture loads, until the area
   * draws whole. The menus underneath come back as they were.
   */
  static async ReloadTextures(): Promise<void> {
    if(ModuleLoadCoordinator.reloadingTextures || GameState.loadingModule){
      return;
    }
    ModuleLoadCoordinator.reloadingTextures = true;
    const loadScreen = GameState.MenuManager.LoadScreen;
    let progress: ReturnType<typeof setInterval> | undefined;
    try{
      await loadScreen.setLoadBackground('');
      loadScreen.open();
      await loadScreen.showLoadingMessage();
      // Let the load screen draw on the current view before it is torn down.
      await ModuleLoadCoordinator.nextFrames(2);
      const shown = performance.now();
      const view = await GpuAreaView.rebuild();
      // The new view loads the load screen's own textures first, so it shows whole.
      await loadScreen.preloadTextures();
      progress = setInterval(() => loadScreen.setProgress(view.textures.loadProgress * 100), 100);
      await ModuleLoadCoordinator.warmModuleGpuForArea();
      // A reload from memory can take a moment: keep the screen up long enough to read as one.
      const rest = ModuleLoadCoordinator.MIN_TEXTURE_RELOAD_MS - (performance.now() - shown);
      if(rest > 0) await new Promise((resolve) => setTimeout(resolve, rest));
    }catch(e){
      console.error('ModuleLoadCoordinator: texture reload failed', e);
    }finally{
      if(progress !== undefined) clearInterval(progress);
      loadScreen.close();
      ModuleLoadCoordinator.reloadingTextures = false;
    }
  }

  /**
   * Build the area's rooms and objects on the GPU and compile their pipelines
   * while the load screen is up (after camera / VIS are primed), so the first
   * revealed frames don't stall.
   */
  static async warmModuleGpuForArea(): Promise<void> {
    const view = GpuAreaView.instance;
    if(!view || !GameState.module?.area){
      return;
    }
    GameLoop.updateViewportFrustum();
    flushWorldMatrices();
    GpuAreaView.present();
    await view.whenReady();
  }

}
