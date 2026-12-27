import { Camera, OrthographicCamera, PerspectiveCamera } from "@gpu/scene/Camera";
import { shouldSkipIntro } from "@engine/runtime/skipIntroOption";
import { Group, Scene } from "@gpu/scene/Node";
import { Frustum, Matrix4, Timer, Vector3 } from "@math";
import { PerfStats } from "@engine/debug/PerfStats";
import { Area } from "@engine/module/area/Area";
import { AreaPresentation } from "@engine/render/AreaPresentation";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";

import { GameState } from "@engine/runtime/GameState";
import { GPUContext } from "@gpu";
import { GpuAreaView } from "@engine/render/gpu/GpuAreaView";
import { IngameControls } from "@engine/controls/IngameControls";
import { TouchControls } from "@engine/controls/TouchControls";
import { ViewportController } from "@engine/runtime/ViewportController";
import { FollowerCamera } from "@engine/render/FollowerCamera";
import { DIALOG_CAMERA_NEAR } from "@engine/managers/cutscene/dialogCamera";
import { EngineDebugType } from "@engine/enums/engine";
import { freezeGuiObject } from "@engine/gui/guiMatrix";
import { orthoFrustumInt } from "@engine/gui/GUICoord";
import {
  WindManager, GrassManager,
} from "@engine/managers";
import { AudioEngine, AudioEmitter } from "@engine/audio";
import { AudioEngineChannel } from "@core/enums/audio/AudioEngineChannel";
import { AudioPriorityGroup } from "@core/enums/audio/AudioPriorityGroup";
import { AudioEmitterType } from "@core/enums/audio/AudioEmitterType";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { PerformanceMonitor } from "@core/utility/PerformanceMonitor";
import { TextureLoader } from "@engine/loaders";
import { TextureType } from "@core/enums/loaders/TextureType";
import { GameEngineType } from "@core/enums/engine";
import { GUIGroup, GUIScene } from "@engine/gui/GUINode";

const namedGroup = (name: string = 'na'): Group => {
  const group = new Group();
  group.name = name;
  // Groups are never translated; freeze so scene.updateMatrixWorld does not
  // force-recompute every child when the group root recomposes each frame.
  group.matrixAutoUpdate = false;
  group.updateMatrix();
  return group;
};

/**
 * WebGPU renderer, scenes, cameras, scene groups, composer hookup, and input/fade wiring.
 */
export class GameRuntimeBootstrap {

  /** Construct light/shadow/wind/grass managers and bind their providers. */
  static createWorldManagers(): void {
    GameState.windManager = new GameState.WindManager();
    WindManager.setInstance(GameState.windManager);
    GameState.grassManager = new GameState.GrassManager();
    GrassManager.setInstance(GameState.grassManager);
  }

  /**
   * INI Sound Options volumes are 0–100; GainNode expects 0–1 (same as GUI sliders).
   */
  static initAudioEmitters(): void {
    const audioEngine = AudioEngine.GetAudioEngine();
    const iniVolumeToGain = (key: string) => {
      const raw = parseInt(GameState.iniConfig.getProperty(key)) || 0;
      return Math.max(0, Math.min(1, raw / 100));
    };
    AudioEngine.setSoundDisabled(!!parseInt(GameState.iniConfig.getProperty('Sound Options.Disable Sound')));
    AudioEngine.GAIN_MUSIC = iniVolumeToGain('Sound Options.Music Volume');
    AudioEngine.GAIN_VO = iniVolumeToGain('Sound Options.Voiceover Volume');
    AudioEngine.GAIN_SFX = iniVolumeToGain('Sound Options.Sound Effects Volume');
    AudioEngine.GAIN_GUI = iniVolumeToGain('Sound Options.Sound Effects Volume');
    AudioEngine.GAIN_MOVIE = iniVolumeToGain('Sound Options.Movie Volume');

    GameState.guiAudioEmitter = new AudioEmitter(audioEngine, AudioEngineChannel.GUI);
    GameState.guiAudioEmitter.maxDistance = 100;
    GameState.guiAudioEmitter.volume = 127;
    GameState.guiAudioEmitter.setPriorityGroupId(AudioPriorityGroup.GUI);
    GameState.guiAudioEmitter.load();

    GameState.audioEmitter = new AudioEmitter(audioEngine);
    GameState.audioEmitter.maxDistance = 50;
    GameState.audioEmitter.type = AudioEmitterType.GLOBAL;
    GameState.audioEmitter.setPriorityGroupId(AudioPriorityGroup.SCRIPTED_PLAYSOUND);
    GameState.audioEmitter.load();
  }

  /** Call init on world managers after the scene graph exists. */
  static initWorldManagers(): void {
    Area.presentation = new AreaPresentation();
    OdysseyLightSettings.reset();
    OdysseyLightSettings.applyVideoQualityLimits(GameState);
    GameState.windManager.init(GameState);
    GameState.grassManager?.init(GameState);
    GameState.debug[EngineDebugType.LIGHT_HELPERS] = !!ConfigClient.get('GameState.debug.light_helpers');
  }

  static async initCursor(): Promise<void> {
    GameState.CursorManager.MenuManager = GameState.MenuManager;
    GameState.CursorManager.selected = undefined;
    GameState.CursorManager.hovered = undefined;
    await GameState.CursorManager.init();

    GameState.scene_cursor_holder.add( GameState.CursorManager.cursor );
    // World sprites: drawn by the GUI pass from their world transform.
    GameState.scene.add( GameState.CursorManager.reticle );
    GameState.scene.add( GameState.CursorManager.reticle2 );
    GameState.scene_gui.add( GameState.CursorManager.arrow );
    console.log('CursorManager: Complete');
  }

  static async initMenus(): Promise<void> {
    PerformanceMonitor.start('PartyManager.Initialize');
    GameState.PartyManager.Initialize();
    PerformanceMonitor.stop('PartyManager.Initialize');

    PerformanceMonitor.start('MenuManager.Init');
    GameState.MenuManager.Init();
    PerformanceMonitor.stop('MenuManager.Init');

    PerformanceMonitor.start('MenuManager.LoadMainGameMenus');
    await GameState.MenuManager.LoadMainGameMenus();
    PerformanceMonitor.stop('MenuManager.LoadMainGameMenus');

    if(GameState.GameKey == GameEngineType.TSL){
      await GameState.LegalScreenManager.Initialize();
    }
  }

  static queuePreloadTextures(): void {
    TextureLoader.enQueue(GameState.preloadTextures,
      undefined,
      TextureType.TEXTURE
    );
  }

  /** Queue the intro movies; false when none play (Skip Intro). */
  static queueIntroMovies(): boolean {
    // Skip Intro (GUI Options, or skip-intro in the URL): no logo movies and no legal screen.
    if(shouldSkipIntro()) return false;

    // BeginIntro: K1 queues leclogo/biologo/legal BIKs; TSL queues
    // leclogo/obsidianent then legal screen texture, not a Legal movie.
    if(GameState.GameKey == GameEngineType.KOTOR){
      GameState.VideoManager.queueMovie('leclogo', true);
      GameState.VideoManager.queueMovie('biologo', true);
      GameState.VideoManager.queueMovie('legal', true);
      return true;
    }else if(GameState.GameKey == GameEngineType.TSL){
      GameState.VideoManager.queueMovie('leclogo', true);
      GameState.VideoManager.queueMovie('obsidianent', true);
      return true;
    }
    return false;
  }

  /**
   * Start the WebGPU renderer that draws every frame. WebGPU is required: with
   * no adapter the game cannot draw, so this throws.
   */
  static async initGpuBackend(): Promise<void> {
    if (!GPUContext.isSupported()) {
      throw new Error('KotOR.js needs WebGPU, which this browser does not provide.');
    }
    await GpuAreaView.enable({ loop: false });
  }

  static createRuntime(): void {
    GameState.VideoEffectManager.SetVideoEffect(-1);
    GameState.onScreenShot = undefined;

    GameState.time = 0;
    GameState.deltaTime = 0;
    GameState.deltaTimeFixed = 0;

    GameState.canvas = document.createElement( 'canvas' );

    GameState.canvas.classList.add('noselect');
    GameState.canvas.setAttribute('tabindex', '1');
    if(GameState.domElement){
      GameState.domElement.appendChild(GameState.canvas);
    }

    GameState.rendererUpscaleFactor = 1;
    ViewportController.setRendererSize(
      GameState.ResolutionManager.getViewportWidth(),
      GameState.ResolutionManager.getViewportHeight(),
    );

    GameState.clock = new Timer();
    GameState.stats = new PerfStats();
    GameState.stats.showPanel(undefined);

    GameState.visible = true;

    /**
     * Initialize the scene graph
     */

    GameState.scene = new Scene();
    GameState.scene_gui = new GUIScene();
    // Scene roots never move; freezing avoids a force-flagged walk of every
    // object when Object3D.updateMatrix unconditionally dirties matrixWorld.
    GameState.scene.matrixAutoUpdate = false;
    GameState.scene.updateMatrix();
    // Dirty roots flush via flushWorldMatrices; the scene root's own world
    // stays identity, so object containers follow it by version and only
    // moved ones recompose when the GPU view draws them.
    // GUI scenes: freeze locals and disable the renderer's per-frame world walk.
    // Children are frozen via childadded; world matrices flush explicitly.
    freezeGuiObject(GameState.scene_gui);
    GameState.scene_gui.matrixWorldAutoUpdate = false;
    GameState.frustumMat4 = new Matrix4();
    GameState.camera = FollowerCamera.camera;

    GameState.camera_dialog = new PerspectiveCamera( 55, GameState.ResolutionManager.getViewportWidth() / GameState.ResolutionManager.getViewportHeight(), DIALOG_CAMERA_NEAR, 15000 );
    GameState.camera_dialog.up = new Vector3( 0, 0, 1 );
    // Animated clip defaults match SetAnimatedCamera (0.1, 10000)
    GameState.camera_animated = new PerspectiveCamera( 55, GameState.ResolutionManager.getViewportWidth() / GameState.ResolutionManager.getViewportHeight(), 0.1, 10000 );
    // Match dialog / follower cameras — Aurora world is Z-up.
    GameState.camera_animated.up = new Vector3( 0, 0, 1 );
    GameState.camera.up = new Vector3( 0, 0, 1 );
    GameState.camera.position.set( .1, 5, 1 );              // offset the camera a bit
    GameState.camera.lookAt(new Vector3( 0, 0, 0 ));

    const guiFrustum = orthoFrustumInt(
      GameState.ResolutionManager.getViewportWidth(),
      GameState.ResolutionManager.getViewportHeight(),
    );
    GameState.camera_gui = new OrthographicCamera(
      guiFrustum.left,
      guiFrustum.right,
      guiFrustum.top,
      guiFrustum.bottom,
      1, 1000
    );
    GameState.camera_gui.up = new Vector3( 0, 0, 1 );
    GameState.camera_gui.position.z = 500;
    GameState.camera_gui.updateProjectionMatrix();

    FollowerCamera.facing = Math.PI/2;
    FollowerCamera.speed = 0;

    //Static Camera's that are in the.git file of the module
    GameState.staticCameras = [];

    GameState.staticCameraIndex = 0;
    GameState.animatedCameraIndex = 0;
    GameState.currentCamera = GameState.camera;

    GameState.viewportFrustum = new Frustum();
    GameState.viewportProjectionMatrix = new Matrix4();

    // DynAmbient + sun ambient/diffuse.
    GameState.ambientColor.setRGB(1, 1, 1);
    GameState.sunAmbientColor.setRGB(0, 0, 0);
    GameState.sunColor.setRGB(1, 1, 1);
    GameState.sunDirection.set(4000, 4500, 7000).normalize();
    GameState.globalLight = { color: GameState.ambientColor, intensity: 1 };
    GameState.sunLight = { color: GameState.sunColor, intensity: 1, position: GameState.sunDirection };

    GameState.currentLeader = undefined;
    GameState.playerFeetOffset = new Vector3(0,0,1);

    GameState.collisionList = [];
    GameState.group = {
      creatures: namedGroup('creatures'),
      doors: namedGroup('doors'),
      placeables: namedGroup('placeables'),
      rooms: namedGroup('rooms'),
      grass: namedGroup('grass'),
      sounds: namedGroup('sounds'),
      triggers: namedGroup('triggers'),
      waypoints: namedGroup('waypoints'),
      party: namedGroup('party'),
      lights: namedGroup('lights'),
      path_helpers: namedGroup('path_helpers'),
      emitters: namedGroup('emitters'),
      effects: namedGroup('effects'),
      stunt: namedGroup('stunt'),
      weather_effects: namedGroup('weather_effects'),
      room_walkmeshes: namedGroup('room_walkmeshes'),
      spell_instances: namedGroup('spell_instances'),
      debug: namedGroup('debug'),
      collision_helpers: namedGroup('collision_helpers'),
    };

    GameState.scene.add(GameState.group.rooms);
    GameState.scene.add(GameState.group.grass);
    GameState.scene.add(GameState.group.placeables);
    GameState.scene.add(GameState.group.doors);
    GameState.scene.add(GameState.group.creatures);
    // GameState.scene.add(GameState.group.waypoints);
    // GameState.scene.add(GameState.group.sounds);
    GameState.scene.add(GameState.group.triggers);
    // GameState.scene.add(GameState.group.stunt);
    GameState.scene.add(GameState.group.weather_effects);

    GameState.scene.add(GameState.group.lights);
    // GameState.scene.add(GameState.group.emitters);
    GameState.scene.add(GameState.group.effects);

    GameState.scene.add(GameState.group.party);
    GameState.scene.add(GameState.group.spell_instances);
    GameState.scene.add(GameState.group.debug);
    GameState.group.debug.add(GameState.group.room_walkmeshes);
    GameState.group.debug.add(GameState.group.path_helpers);
    GameState.group.debug.add(GameState.group.collision_helpers);
    GameState.group.room_walkmeshes.visible = GameState.debug[EngineDebugType.ROOM_WALKMESH] || GameState.debug[EngineDebugType.DOOR_WALKMESH] || GameState.debug[EngineDebugType.PLACEABLE_WALKMESH];
    GameState.group.path_helpers.visible = GameState.debug[EngineDebugType.PATH_FINDING];
    GameState.group.collision_helpers.visible = GameState.debug[EngineDebugType.COLLISION_HELPERS];

    GameState.interactableObjects = [
      GameState.group.placeables,
      GameState.group.doors,
      GameState.group.creatures,
      GameState.group.party,
      //GameState.group.rooms
      GameState.group.room_walkmeshes
    ];

    GameState.scene_cursor_holder = new GUIGroup();
    freezeGuiObject(GameState.scene_cursor_holder);
    GameState.scene_gui.add(GameState.scene_cursor_holder);

    /**
     * Initialize the game controls
     */
    GameState.controls = new IngameControls(GameState.currentCamera, GameState.canvas);
    GameState.controls.touch = new TouchControls(GameState.controls, GameState.canvas);

    /**
     * Initialize the FadeOverlayManager
     */
    GameState.FadeOverlayManager.Initialize();

    window.addEventListener('resize', () => {
      ViewportController.EventOnResize();
    });
  }
}
