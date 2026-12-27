import { Camera, OrthographicCamera, PerspectiveCamera } from "@gpu/scene/Camera";
import { BootTimeline } from "@core/utility/BootTimeline";
import { Group, Node, Scene } from "@gpu/scene/Node";
import { Color, ColorManagement, Frustum, Matrix4, Raycaster, Timer, Vector2, Vector3 } from "@math";
import {
  AppearanceManager, AutoPauseManager, TLKManager, CharGenManager, LevelUpManager, CheatConsoleManager, CameraShakeManager, CursorManager, DialogMessageManager,
  FadeOverlayManager, FeedbackMessageManager, GlobalVariableManager, InventoryManager, JournalManager, WindManager, GrassManager, MenuManager, GameObjectManager, PartyManager,
  ResolutionManager, TwoDAManager, FactionManager,
  VideoEffectManager, VideoManager, PazaakManager, UINotificationManager, GUITimingBarManager, GameOverManager, CutsceneManager, LegalScreenManager, TutorialManager, StatusSummaryManager
} from "@engine/managers";

import type { SWRuleSet } from "@engine/rules/SWRuleSet";
import type { TalentObject, TalentFeat, TalentSkill, TalentSpell } from "@engine/talents";
import type { Creature, Module } from "@engine/module";
import type { NWScript } from "@engine/nwscript/NWScript";
import type { SaveGame } from "@engine/save/SaveGame";
import type { GameEffectFactory } from "@engine/effects/GameEffectFactory";
import type { GameEventFactory } from "@engine/events/GameEventFactory";
import type { ActionMenuManager } from "@engine/menu/ActionMenuManager";
import type { ActionFactory } from "@engine/actions/ActionFactory";
import type { IngameControls } from "@engine/controls/IngameControls";
import type { AudioEmitter } from "@engine/audio";
import type { PerfStats } from "@engine/debug/PerfStats";

import { INIConfig } from "@engine/runtime/INIConfig";
import { UpdateLoopArm } from "@engine/runtime/UpdateLoopSchedule";
import { GameLoop } from "@engine/runtime/GameLoop";
import { GameRuntimeBootstrap } from "@engine/runtime/GameRuntimeBootstrap";
import { GameStateEvents } from "@engine/runtime/GameStateEvents";
import { GameDebuggerBridge } from "@engine/debug/GameDebuggerBridge";
import { EngineModeController } from "@engine/runtime/EngineModeController";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { Planetary } from "@engine/world/Planetary";
import { Debugger } from "@engine/debug/Debugger";
import { IGameStateGroups } from "@engine/interface/engine/IGameStateGroups";
import { GameEngineType, GameEngineEnv } from "@core/enums/engine";
import { EngineState, EngineMode, EngineDebugType } from "@engine/enums/engine";
import { PerformanceMonitor } from "@core/utility/PerformanceMonitor";
import { EngineContext } from "@engine/runtime/EngineContext";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { GUIGroup, GUIScene } from "@engine/gui/GUINode";

// Preserve r149-like color appearance until a dedicated color-management pass.
ColorManagement.enabled = false;

export interface GameStateInitializeOptions {
  Game: GameEngineType,
  GameDirectory: string, //path to the local game install directory
  Env: GameEngineEnv,
};

export class GameState implements EngineContext {

  static PerformanceMonitor: typeof PerformanceMonitor;
  static AppearanceManager: typeof AppearanceManager;
  static AutoPauseManager: typeof AutoPauseManager;
  static CameraShakeManager: typeof CameraShakeManager;
  static CharGenManager: typeof CharGenManager;
  static LevelUpManager: typeof LevelUpManager;
  static CheatConsoleManager: typeof CheatConsoleManager;
  /** Assigned by app bootstrap (Node ConfigManager lives in apps/common/config). */
  static ConfigManager: any;
  static CursorManager: typeof CursorManager;
  static DialogMessageManager: typeof DialogMessageManager;
  static FactionManager: typeof FactionManager;
  static FadeOverlayManager: typeof FadeOverlayManager;
  static FeedbackMessageManager: typeof FeedbackMessageManager;
  static GlobalVariableManager: typeof GlobalVariableManager;
  static InventoryManager: typeof InventoryManager;
  static JournalManager: typeof JournalManager;
  static WindManager: typeof WindManager;
  static GrassManager: typeof GrassManager;
  static MenuManager: typeof MenuManager;
  static GameObjectManager: typeof GameObjectManager;
  static PartyManager: typeof PartyManager;
  static ResolutionManager: typeof ResolutionManager;
  static TLKManager: typeof TLKManager;
  static TwoDAManager: typeof TwoDAManager;
  static PazaakManager: typeof PazaakManager;
  static TutorialManager: typeof TutorialManager;
  static UINotificationManager: typeof UINotificationManager;
  static StatusSummaryManager: typeof StatusSummaryManager;
  static GUITimingBarManager: typeof GUITimingBarManager;
  static GameOverManager: typeof GameOverManager;
  static CutsceneManager: typeof CutsceneManager;
  static LegalScreenManager: typeof LegalScreenManager;

  static FollowerCamera: typeof FollowerCamera = FollowerCamera;


  static SWRuleSet: typeof SWRuleSet;

  static Module: typeof Module;
  static NWScript: typeof NWScript;

  static TalentObject: typeof TalentObject;
  static TalentFeat: typeof TalentFeat;
  static TalentSkill: typeof TalentSkill;
  static TalentSpell: typeof TalentSpell;
  static ActionMenuManager: typeof ActionMenuManager;

  static ActionFactory: typeof ActionFactory;
  static GameEffectFactory: typeof GameEffectFactory;
  static GameEventFactory: typeof GameEventFactory;
  static VideoEffectManager: typeof VideoEffectManager;
  static VideoManager: typeof VideoManager;

  static Planetary: typeof Planetary = Planetary;

  static Debugger: typeof Debugger = Debugger;

  static GameKey: GameEngineType = GameEngineType.KOTOR;
  static iniConfig: INIConfig;

  /** Pending Update callback arm (at most one RAF or timeout). */
  static updateLoop = new UpdateLoopArm();

  static Ready = false;
  /** When true, Init skips MainMenu/legal and stays ready for Forge module preview. */
  static forgePreviewHost = false;

  static CameraDebugZoom = 1;

  static raycaster = new Raycaster();
  static mouse = new Vector2();
  static mouseUI = new Vector2();
  static screenCenter = new Vector3();

  static SOLOMODE = false;
  static isLoadingSave = false;
  /** True while the area's enter script runs for an area entered by loading a save. */
  static enterScriptFromSave = false;

  /**
   * Test-only multiplier for damage dealt by the PC / party (1 = normal).
   * Set below 1 (e.g. 0.25) so combat lasts longer while damage math is verified.
   */
  static DEBUG_PC_DAMAGE_SCALE = 1;

  /**
   * When true, combat floaties spawn for any attacker (legacy gate).
   * Default false = : only GetPlayerCreatureId attacker/damager.
   */
  static DEBUG_COMBAT_FLOATY_ALL_ATTACKERS = false;

  /** client turbo_enabled — GetMaxSpeed returns 15 when set. */
  static turboEnabled = false;
  /** party invulnerability cheat (server immortal for party). */
  static cheatInvulnerable = false;
  /** infiniteuses — skip usable item charge/stack consume. */
  static infiniteUses = false;
  /** revealmap toggle — hide minimap fog overlay without wiping explored data. */
  static cheatRevealMap = false;
  /** dancedancemalak GUI / GetCheatCode(0) flag. */
  static danceDanceMalak = false;
  /**
   * NWScript ShipBuild — shipping build builds always return TRUE.
   * Default TRUE to match; cheat console can toggle off for debug scripts.
   */
  static shipBuild = true;
  /** TSL SetInputClass — current input class id. */
  static inputClass = 0;
  /** The number last handed to ExecuteScript; every running script reads the same one. */
  static runScriptVar = 0;
  /** TSL EnableRain. */
  static enableRain = false;
  /** TSL EnableRendering — when false, skip rendering. */
  static enableRendering = true;

  static Flags = {
    EnableAreaVIS: false,
    LogScripts: false,
    EnableOverride: false,
    WalkmeshVisible: false,
    CombatEnabled: false
  }
  static debugMode = false;
  static debug: {[key in EngineDebugType]: boolean} = {
    CONTROLS: false,
    SELECTED_OBJECT: false,
    OBJECT_LABELS: false,
    PATH_FINDING: false,

    ROOM_WALKMESH: false,
    DOOR_WALKMESH: false,
    PLACEABLE_WALKMESH: false,
    COLLISION_HELPERS: false,

    LIGHT_HELPERS: false,
    LIGHT_HELPERS_BOUND_ONLY: false,
    SHADOW_LIGHTS: false,
    MOVEMENT_OWNERSHIP: false,
  };

  static IsPaused = false;

  /** TimeStop effect: world paused with exclusion list (pause bit 1). */
  static timeStopActive = false;
  static timeStopPausedByEffect = false;
  static timeStopExclusions: Set<number> = new Set();

  static Mode: EngineMode = EngineMode.GUI;
  /** camera_mode — default 3 (OnAStick); SetCameraMode / drive gate */
  static clientCameraMode: number = 3;
  /**
   * hsMode — message-panel key sequence sets 1;
   * freelook then enters Navigate (hover) and bumps to 2.
   */
  static cameraHsMode: number = 0;
  static holdWorldFadeInForDialog = false;
  /** True while waiting on area-transition pre-fade before LoadModule. */
  static areaTransitionPending = false;
  /**
   * Pass AI — JumpToPoint / JumpToLocation cross-module spawn override.
   * Consumed by Area.getSpawnLocation after LoadModule.
   */
  static pendingJumpSpawn: {
    x: number;
    y: number;
    z: number;
    ox: number;
    oy: number;
  } | undefined = undefined;
  static autoRun = false;
  static AlphaTest = 0.5;
  static noClickTimer = 0;
  static maxSelectableDistance = 30;
  static maxSelectableDistanceSquared = GameState.maxSelectableDistance * GameState.maxSelectableDistance;

  static delta: number = 0;

  static SaveGame: SaveGame;

  static currentGamepad: Gamepad;
  static videoEffect: number = -1;
  static onScreenShot?: Function;
  static time: number = 0;
  static deltaTime: number = 0;
  static deltaTimeFixed: number = 0;
  /** SetGameSpeed / world timer snapshot scale (death sequence slows this). */
  static timeScale: number = 1;

  /** DOM placeholder — events, focus, CSS scale/contrast, Forge reparent. */
  static canvas: HTMLCanvasElement;
  static rendererUpscaleFactor: number;
  /** Set by DEPTH_TEXTURE emitters during tick; the WebGPU view reads scene depth itself. */
  static softDepthNeeded: boolean = false;
  /**
   * Set by force-distortion emitters (TILE / Gob.distortion) during tick when
   * the area has rooms. The WebGPU view draws the warp for that frame
   * (forcePushBucket nonempty → FrameBufferModifications bit 0x20).
   */
  static forceDistortionNeeded: boolean = false;
  /** Global "distortiontex" from Scene ctor — heat-warp lookup. */
  static forceDistortionTexture: OdysseyTexture | null = null;
  static clock: Timer;
  static stats: PerfStats;

  /**
   * Where scene lighting is prioritized around: the controlled player in
   * play, minigames and free look; the dialog camera in conversations.
   */
  static lightFocus = new Vector3();
  static windManager: WindManager;
  static grassManager: GrassManager;

  /** IGameContext wind accessor — used by model dangly wind. */
  static getWindManager(): WindManager | undefined {
    return GameState.windManager;
  }

  static visible: boolean;

  static scene: Scene;
  static scene_gui: GUIScene;

  //Camera properties
  static frustumMat4: Matrix4;
  static camera: PerspectiveCamera;
  static currentCamera: Camera;
  static followerCamera: PerspectiveCamera;
  static camera_dialog: PerspectiveCamera;
  static camera_animated: PerspectiveCamera;
  static camera_gui: OrthographicCamera;
  static currentCameraPosition: Vector3 = new Vector3(0, 0, 0);
  static staticCameras: PerspectiveCamera[];
  static staticCameraIndex: number;
  static animatedCameraIndex: number;
  static viewportFrustum: Frustum;
  static viewportProjectionMatrix: Matrix4;

  // Scene light-model ambient = ARE DynAmbientColor (SetAmbient during LoadArea).
  // Sun/moon ambient = directional light ambient channel; diffuse = gidy_sun_diff.
  static ambientColor = new Color(0xFFFFFF);
  static sunAmbientColor = new Color(0x000000);
  static sunColor = new Color(0xFFFFFF);
  /** Direction toward gidy_sun at (4000, 4500, 7000) — LoadArea. */
  static sunDirection = new Vector3(4000, 4500, 7000).normalize();
  /** @deprecated Use ambientColor — kept for rare debug callers. */
  static globalLight: { color: Color; intensity: number } | undefined;
  /** @deprecated Use sunColor — kept for rare debug callers. */
  static sunLight: { color: Color; intensity: number; position: Vector3 } | undefined;
  /** global `shadowAlpha` (0–1) from day/night cycle — stencil shadow darkness. */
  static shadowAlpha = 0;
  /**
   * ARE SunShadows / MoonShadows for the active day/night lighting period.
   * When false, stencil disks and creature Fx_Shadow blobs are hidden.
   */
  static areaShadowsEnabled = true;
  /** INI Graphics Options.Shadows — user toggle for all shadow rendering. */
  static userShadowsEnabled = true;
  /** global `beamingProjectionAlpha` (0–0.05) from dawn/dusk — SetBeaming blend alpha. */
  static beamingProjectionAlpha = 0;

  /** Combined shadow enable: INI + area ShadowOpacity curve. */
  static areShadowsEnabled(): boolean {
    return GameState.userShadowsEnabled && GameState.shadowAlpha > 0;
  }
  static currentLeader: Creature;
  static playerFeetOffset: Vector3;
  static collisionList: any[];

  static group: IGameStateGroups = {
    creatures: new Group,
    doors: new Group,
    placeables: new Group,
    rooms: new Group,
    grass: new Group,
    sounds: new Group,
    triggers: new Group,
    waypoints: new Group,
    party: new Group,
    lights: new Group,
    path_helpers: new Group,
    emitters: new Group,
    effects: new Group,
    stunt: new Group,
    weather_effects: new Group,
    room_walkmeshes: new Group,
    spell_instances: new Group,
    debug: new Group,
    collision_helpers: new Group,
  };

  static interactableObjects: any[];

  static scene_cursor_holder: GUIGroup;
  static controls: IngameControls;

  static module: Module;
  static loadingModule: boolean = false;
  static TutorialWindowTracker: number[];
  static audioEmitter: AudioEmitter;
  static guiAudioEmitter: AudioEmitter;
  static State: EngineState;
  static inMenu: boolean;
  static OnReadyCalled: boolean;

  static loadingTextures: boolean;

  static preloadTextures: string[] = ['fx_tex_01', 'fx_tex_02', 'fx_tex_03', 'fx_tex_04', 'fx_tex_05', 'fx_tex_06', 'fx_tex_07', 'fx_tex_08',
    'fx_tex_09', 'fx_tex_10', 'fx_tex_11', 'fx_tex_12', 'fx_tex_13', 'fx_tex_14', 'fx_tex_15', 'fx_tex_16',
    'fx_tex_17', 'fx_tex_18', 'fx_tex_19', 'fx_tex_20', 'fx_tex_21', 'fx_tex_22', 'fx_tex_23', 'fx_tex_24',
    'fx_tex_25', 'fx_tex_26', 'fx_tex_stealth', 'distortiontex', 'filmnoisetex',
    'fx_Fury01', 'fx_Fury02', 'fx_Fury03'];

  static domElement: HTMLElement;

  static setDOMElement(element: HTMLElement){
    GameState.domElement = element;
  }

  /**
   * Resolves once the game data, cursor and menus are loaded. The intro movies
   * can already be playing while it is pending; the main menu waits on it.
   */
  static bootReady: Promise<void> = Promise.resolve();

  /**
   * True from the intro starting until the data, cursor and menus behind it
   * have loaded. The game stays in movie mode meanwhile, even with no movie left.
   */
  static loadingBehindIntro: boolean = false;

  /**
   * Initialize the GameState.
   *
   * `loadGameData` is the data the menus need (2DAs, TLK, rules, saves...).
   * When it is given and the intro plays, the movies start as soon as the
   * renderer is up and the data loads behind them; this returns once they are
   * playing. Otherwise everything loads first, as before.
   */
  static async Init(loadGameData?: () => Promise<void>){
    GameDebuggerBridge.attach();

    GameRuntimeBootstrap.createWorldManagers();
    GameStateEvents.processEventListener('init');

    GameRuntimeBootstrap.createRuntime();
    await GameRuntimeBootstrap.initGpuBackend();
    BootTimeline.mark('gpu');

    GameState.TutorialWindowTracker = [];
    GameRuntimeBootstrap.initAudioEmitters();
    GameState.State = EngineState.RUNNING;
    GameState.inMenu = false;

    const loadRest = async () => {
      if(loadGameData){
        await loadGameData();
      }
      GameRuntimeBootstrap.initWorldManagers();
      await GameRuntimeBootstrap.initCursor();
      await GameRuntimeBootstrap.initMenus();
      GameRuntimeBootstrap.queuePreloadTextures();
      await GameState.CheatConsoleManager?.runStartupFiles?.();
      BootTimeline.mark('menus');
    };

    const moviesFirst = !!loadGameData && GameRuntimeBootstrap.queueIntroMovies();
    try{
      if(moviesFirst){
        // Black movie frames until the first movie decodes; no GUI tick runs
        // against menus that are still loading.
        EngineModeController.SetEngineMode(EngineMode.MOVIE);
        GameState.loadingBehindIntro = true;
        GameState.bootReady = loadRest().then(() => {
          GameState.loadingBehindIntro = false;
        }).catch((e) => {
          console.error(e);
        });
      }else{
        EngineModeController.SetEngineMode(EngineMode.GUI);
        await loadRest();
        GameState.bootReady = Promise.resolve();
      }

      GameState.Ready = true;
      GameLoop.Start();
      // Shake is cached in CameraShakeManager.update; restore after render so it doesn't accumulate
      GameStateEvents.addEventListener('afterRender', () => GameState.CameraShakeManager.afterRender());
      GameState.bootReady.then(() => console.log(PerformanceMonitor.toString()));
    }catch(e){
      console.error(e);
    }
  }


}
