import { PerspectiveCamera } from "@gpu/scene/Camera";
import { Mesh } from "@gpu/scene/Mesh";
import { Box3, Matrix4, Quaternion, Raycaster, Vector3, type Frustum } from "@math";
import { GPUCamera, GPUContext, Group, Renderer, Scene, Texture, TextureUsage, type Node, type RenderStats } from "@gpu";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Area } from "@engine/module/area/Area";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import { restingPartLocator } from "@engine/module/area/RoomPartSounds";
import type { ModelPlayEvent } from "@engine/render/sceneNode";
import type { GameObject } from "@engine/module/game-object/GameObject";
import { ODYSSEY_STATIC_SHADER, buildGpuModel, registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import { GpuScreenSpace } from "@engine/render/gpu/GpuScreenSpace";
import { GpuReflectionProbes, probeLightingChanged } from "@engine/render/gpu/GpuReflectionProbes";
import { GLASS_REFLECTION_PLANES, GpuPlanarReflections } from "@engine/render/gpu/GpuPlanarReflections";
import { GpuWaterUnderlays } from "@engine/render/gpu/GpuWaterUnderlays";
import { GpuToneMapping } from "@engine/render/gpu/GpuToneMapping";
import { GpuTemporalAA } from "@engine/render/gpu/GpuTemporalAA";
import { INI_AMBIENT_OCCLUSION, INI_CONTACT_SHADOWS, INI_SCREEN_SPACE_REFLECTIONS, INI_REFLECTION_PROBES, INI_WATER_REFLECTIONS, INI_GLASS_REFLECTIONS, INI_REFLECTION_UNDERSIDES, REFLECTION_UNDERSIDE_MODES, INI_TONE_MAPPING, INI_AUTO_EXPOSURE, INI_TEMPORAL_AA, INI_DEPTH_OF_FIELD, INI_DEPTH_OF_FIELD_STRENGTH, INI_CINEMA_GRAIN, INI_CINEMA_GRAIN_STRENGTH, INI_FILM_GLOW, INI_FILM_GLOW_STRENGTH, INI_CHROMATIC_ABERRATION, INI_CHROMATIC_ABERRATION_STRENGTH, effectStrength, INI_GRASS, INI_GRASS_QUALITY, INI_GRASS_DISTANCE, INI_ENHANCED_GRASS, INI_DIRT, INI_TEXTURE_UPSCALING, INI_MOVIE_UPSCALING, INI_MINIGAME_SIDE_BARS, enhancedGraphicsValue, lightCountLimit, setDeviceGraphicsDefaults, deviceGraphicsDefaults, iniSwitch, screenEffectSwitches, type ScreenEffectSwitches } from "@engine/render/gpu/enhancedGraphicsOptions";
import { GpuTextureCache, type GpuTextureEntry } from "@engine/render/gpu/GpuTextureCache";
import { GameModels } from "@engine/render/gpu/GameModels";
import { GpuOdysseyModel, type GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";
import { AnimatorPathCulling } from "@engine/render/gpu/AnimatorPathCulling";
import { isTrapModelShown } from "@engine/render/gpu/trapModelVisibility";
import { applyShadowTuning, castsShadowAt, GpuShadowSelector, SHADOW_CASTER_REACH, SHADOW_CASTER_REACH_TSL, stageShadows, type ShadowLightPick } from "@engine/render/gpu/GpuShadowLights";
import { AreaSunLight, collectStaticModelLights, fadeObjectLights, stageLights, stagePooledLights, type ObjectLightFades, type StagedLight } from "@engine/render/gpu/GpuSceneLights";
import { GpuLightPool, type PoolLight } from "@engine/render/gpu/GpuLightPool";
import { GpuLightGizmos } from "@engine/render/gpu/GpuLightGizmos";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import { GpuGrassLean } from "@engine/render/gpu/GpuGrassLean";
import { GpuGrass, GpuGrassCuller, GpuGrassGusts, GpuGrassTrample, registerGrassShader } from "@engine/render/gpu/GpuGrass";
import { GpuParticleSystem, registerParticleShader, type ParticleChunkModel } from "@engine/render/gpu/GpuParticles";
import type { WindSample } from "@engine/odyssey/emitter/emitterMotion";
import { GpuWeather } from "@engine/render/gpu/GpuWeather";
import { layoutRoomGrass } from "@engine/managers/grass/grassPlacement";
import { grassDetail, type GrassDetail } from "@engine/render/gpu/grassDetail";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { GpuBloom } from "@engine/render/gpu/GpuBloom";
import { CLAIRVOYANCE_TEXTURE, GpuVideoEffects, OverlayCycle, allowedVideoEffect, splitVideoEffect, type VideoEffectState } from "@engine/render/gpu/GpuVideoEffects";
import { GpuDepthOfField, type DepthOfFieldState } from "@engine/render/gpu/GpuDepthOfField";
import { CutsceneDepthOfField } from "@engine/render/gpu/cutsceneDepthOfField";
import { GpuSpeedBlur, SPEED_BLUR_DEFAULT_RATIO } from "@engine/render/gpu/GpuSpeedBlur";
import { GpuOverbrighten } from "@engine/render/gpu/GpuOverbrighten";
import { GpuLensFlares, computeFlareElements, type FlareLight } from "@engine/render/gpu/GpuLensFlares";
import { FORCE_SIGHT_DESATURATION, FORCE_SIGHT_NO_GLOW_RACE, forceGlowColor, forceSightGrey, forceSightPulse } from "@engine/render/gpu/GpuForceSight";
import { GameObjectType } from "@core/enums/module/GameObjectType";
import { BitWise } from "@core/utility/BitWise";
import { sceneHitCheckSegment } from "@engine/render/sceneHitCheck";
import { GpuGUIRenderer } from "@engine/render/gpu/GpuGUIRenderer";
import { GpuGUI3DView } from "@engine/render/gpu/GpuGUI3DView";
import { GUI_MASK_PREFIX, GUI_RENDER_TARGETS, GUI_RENDER_TARGET_PREFIX } from "@engine/gui/GUIDrawState";
import { EngineMode } from "@engine/enums/engine/EngineMode";
import { GpuGUITargets, guiAmbient } from "@engine/render/gpu/GpuGUITargets";
import { GpuGUIDrawList, type GUISceneNode, type GUIWorldSprites } from "@engine/render/gpu/GpuGUIDrawList";
import { fontPicture } from "@engine/gui/screenTextScale";
import { getSharpText } from "@engine/gui/sharpTextOption";
import { realFontPicture } from "@engine/render/gpu/realFontSheets";
import { GpuAspectMask } from "@engine/render/gpu/GpuAspectMask";
import { ABERRATION_LOOK, GpuChromaticAberration } from "@engine/render/gpu/GpuChromaticAberration";
import { GpuFilmGrain } from "@engine/render/gpu/GpuFilmGrain";
import { FILM_GLOW_LOOK, GpuFilmGlow, NO_FILM_GLOW, strongestGlow } from "@engine/render/gpu/GpuFilmGlow";
import { GpuPictureLayers, type PictureLayer } from "@engine/render/gpu/GpuPictureLayers";
import { GpuFilterSplit } from "@engine/render/gpu/GpuFilterSplit";
import { GpuPictureFilter, type PictureFilterState } from "@engine/render/gpu/GpuPictureFilter";
import { GpuShotTransition, type ShotTransitionState } from "@engine/render/gpu/GpuShotTransition";
import { GpuMovie } from "@engine/render/gpu/GpuMovie";
import { setOverlay } from "@engine/render/gpu/GpuMiniGameVisuals";
import { RingDistortionTexture } from "@engine/render/gpu/GpuDistortionTexture";
import { MINIGAME_SAFE_ASPECT, resolveMiniGameAspectMaskPass } from "@engine/render/shaders/pass/MiniGameAspectMaskGates";
import { MotionBlurController } from "@engine/render/MotionBlurController";
import { forceSpeedEffectEnabled } from "@engine/render/gpu/forceSpeedOption";
import { frameBufferEffectsEnabled, resolveAlwaysOnFrameBufferPasses, resolveSpeedBlurPass } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { volumetricFogEnabled } from "@engine/render/gpu/volumetricFogOption";
import { antiAliasSampleCount } from "@engine/render/gpu/antiAliasOption";
import { brightnessGamma, readBrightness } from "@engine/render/gpu/brightnessOption";
import { enhancedWaterEnabled, waterFoamEnabled, waterRefractionEnabled, waterRipplesEnabled } from "@engine/render/gpu/enhancedWaterOption";
import { WaterRipples, WaterSurfaces, type RippleSource } from "@engine/render/gpu/GpuWaterRipples";
import { buildShoreMap, type ShoreMap } from "@engine/render/gpu/GpuWaterShore";
import { enhancedWaterActive, setEnhancedWater, setWaterFoam, setWaterRefraction } from "@engine/render/gpu/gpuWater";
import { gpuDebugFlag, gpuDebugFlags } from "@engine/render/gpu/gpuDebugFlags";
import { formatDeviceLossReport, recentPipelineUses, retryWithBackoff, type DeviceLossState } from "@engine/render/gpu/deviceLoss";
import { startsWithRoom } from "@engine/module/area/roomLoopClips";
import { animatedRoomLights, animatedRoomNodes, playRoomScriptClips, roomObjectNodes, roomHasEmitters, roomHasReferences } from "@engine/render/gpu/gpuRoomAnimation";
import { GpuDebugLines } from "@engine/render/gpu/GpuDebugLines";
import { GpuMarkers } from "@engine/render/gpu/GpuMarkers";
import { debugSolidMarkers, isDebugSolid } from "@engine/render/gpu/gpuDebugSolids";
import { readTexturePixels } from "@engine/render/gpu/readTexturePixels";
import { DebugDraw, DebugDrawChannel } from "@engine/debug/DebugDraw";
import { WalkmeshDebugView } from "@engine/debug/WalkmeshDebugView";
import { TextSprite3D } from "@engine/render/TextSprite3D";
import { TextureLoader } from "@engine/loaders/TextureLoader";
import { OdysseyLightingDebug } from "@engine/render/odysseyLightingDebug";
import { GpuPlaceableLightmaps, staticBakeLights, type BakeLight, type BakePlaceable } from "@engine/render/gpu/GpuPlaceableLightmaps";
import { GpuWalkmeshes } from "@engine/render/gpu/GpuWalkmeshes";
import { EngineDebugType, EngineState } from "@engine/enums/engine";

const _matrix = new Matrix4();
const _roomBox = new Box3();
const _roomSize = new Vector3();

/** A machinima transition as the frame about to be drawn shows it. */
export interface ShotTransitionFrame extends ShotTransitionState {
  /** Another one gives another transition, whose old shot is the one on screen until now. */
  key: string;
  /** The shot underneath, when it shows along with the one on screen: its camera, and its focus seen from there. */
  under?: {
    camera: PerspectiveCamera;
    focus: (view: Matrix4) => DepthOfFieldState | null;
    /** What was on screen until now, held still: without a focus of its own it keeps the one it had. */
    still?: boolean;
  };
}

/** The room model's AABB (walkmesh) node, which grass falls back to and takes lightmap UVs from. */
function findAabbNode(node: OdysseyModelNode | undefined): OdysseyModelNodeAABB | undefined {
  if (!node) return undefined;
  if ((node.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB) return node as OdysseyModelNodeAABB;
  for (const child of node.children ?? []) {
    const found = findAabbNode(child);
    if (found) return found;
  }
  return undefined;
}

async function loadMdl(resref: string | undefined): Promise<OdysseyModel | undefined> {
  if (!resref) return undefined;
  return MDLLoader.loader.load(resref).catch((): undefined => undefined);
}

/** Where GpuAreaView.frame() spends CPU time, in ms, for one frame (see {@link GpuAreaView.cpuTimes}). */
export interface AreaViewCpuTimes {
  sync: number;
  objects: number;
  /** Minigame parts, room animators, weather. */
  animators: number;
  /** Area and object lights, placeable lightmaps, lens flares. */
  lights: number;
  grass: number;
  /** Animated textures, ring distortion, lightmap bindings. */
  textures: number;
  /** Debug lines and the GUI (menus, HUD and their render targets). */
  gui: number;
  /** Water ripples and shore foam. */
  ripples: number;
  planar: number;
  render: number;
  probes: number;
}

/** A pattern laid over the whole screen, and the picture of its cycle it is at. */
interface ScreenOverlay {
  entry: GpuTextureEntry | null;
  cycle: OverlayCycle;
  /** Drawn since the cycle last moved on. */
  shown: boolean;
}

/** The parts of a room that are lit together as one object, and the fades of its lights. */
interface RoomObject {
  meshes: Mesh[];
  fades: ObjectLightFades;
}

/**
 * Where an object picks its lights from: its own position, or, while a
 * cutscene pose draws it elsewhere in the area, the place it is drawn at.
 */
function objectLightPosition(object: GameObject, model: GpuOdysseyModel, out: Vector3): Vector3 {
  const placed = object.worldSpaceAnimationPose ? model.getObjectByName('cutscenedummy') : undefined;
  return placed ? placed.getWorldPosition(out) : out.copy(object.position);
}

/**
 * Debug view of the WebGPU backend, drawn with the game camera into a canvas
 * laid over the game's: the area's rooms (static bundles, lightmaps, fog, VIS)
 * and its placeables, doors and creatures as native GpuOdysseyModels (built
 * from MDL data, animated by their own animation manager, GPU skinned).
 *
 * Until game objects own their render models, each object's model plays the
 * clip the game's animation state names, placed from the object's position
 * and rotation.
 *
 * Toggle from devtools: `KotOR.GpuAreaView.enable()` / `.disable()`;
 * `view.opacity` fades the canvas.
 */
export class GpuAreaView {
  static instance: GpuAreaView | null = null;
  /** Machinima takes: draw no HUD, menus, cursor or floating text (fades still draw). */
  static hideHud = false;
  /** Machinima takes: skip the Force Speed / swoop speed blur, which smears recordings. */
  static suppressSpeedBlur = false;
  /** Machinima takes with the HUD showing: skip the mouse cursor (it still moves and picks). */
  static hideCursor = false;
  /** Machinima: the filter to draw this frame, asked for once a frame (null for none). */
  static pictureFilter: (() => PictureFilterState | null) | null = null;
  /** Machinima: the focus of the camera with this world matrix, asked for once a frame (null when all is sharp). */
  static depthOfField: ((view: Matrix4) => DepthOfFieldState | null) | null = null;
  /** Machinima: the transition between two shots this frame shows, asked for once a frame (null for none). */
  static shotTransition: (() => ShotTransitionFrame | null) | null = null;
  /** Machinima: what to lay over this frame of the given aspect (bars, fades), asked for once a frame. */
  static pictureLayers: ((aspect: number) => readonly PictureLayer[]) | null = null;
  /**
   * Machinima output: draw at this many pixels, fitted into the game's box
   * with black bars around it, instead of at the window's size. Set through
   * {@link GpuAreaView.setOutputSize}.
   */
  static outputSize: { width: number; height: number } | null = null;
  /**
   * Frame-by-frame recording: each frame advances animation and shader time by
   * this many seconds instead of the wall time since the last (null: the wall clock).
   */
  static fixedFrameDelta: number | null = null;

  /** Render at a fixed size (null: the window's), applied at once so a recording starts at that size. */
  static setOutputSize(size: { width: number; height: number } | null): void {
    GpuAreaView.outputSize = size ? { width: Math.round(size.width), height: Math.round(size.height) } : null;
    GpuAreaView.instance?.placeCanvas();
  }
  /** While capturing: draw into this instead of the canvas. */
  private captureTarget: Texture | null = null;
  private readonly cutsceneFocus = new CutsceneDepthOfField();
  private captureWithoutGui = false;

  readonly scene = new Scene();
  /** Drawn instead of the area while a movie shows. */
  private readonly movieScene = new Scene();
  private readonly movie: GpuMovie;
  readonly camera = new GPUCamera(55, 1, 0.1, 1000, true);
  readonly renderer: Renderer;
  readonly textures: GpuTextureCache;
  /** Rain / snow / lightning from the area's weather state. */
  private readonly weather: GpuWeather;
  private readonly debugLines: GpuDebugLines;
  /** DebugDraw's filled trigger / encounter polygons and collision spheres. */
  private readonly debugSolids: GpuMarkers;
  /** Room, door and placeable walkmeshes, while a walkmesh debug toggle is on. */
  private readonly debugWalkmeshes: GpuWalkmeshes;
  private readonly rooms = new Map<string, Group>();
  /** Each built room's MDL lights, fixed in world space. */
  private readonly roomLights = new Map<string, GpuOdysseyLight[]>();
  /** Every room's static lights, for room static vertex lighting (once all room models are in). */
  /** Runtime lightmaps baked into placeables (ambient, sun, static lights). */
  private readonly placeableLightmaps: GpuPlaceableLightmaps;
  /** Models whose textures are bound (a bake must see their final materials). */
  private readonly readyModels = new WeakSet<GpuOdysseyModel>();
  /** Each room's grass (ARE grass over its grass faces). */
  private readonly grass = new Map<string, GpuGrass>();
  private trample: GpuGrassTrample | null = null;
  private grassGusts: GpuGrassGusts | null = null;
  private grassLean: GpuGrassLean | null = null;
  /** The menu's grass detail, rebuilt only when its levels change. */
  private grassDetail: { quality: number; distance: number; detail: GrassDetail } | null = null;
  /** Culls each room's grass on the GPU (a renderer compute job). */
  private readonly grassCuller: GpuGrassCuller;
  private staged: StagedLight[] = [];
  private readonly shadowSelector = new GpuShadowSelector();
  private readonly sceneLights: GpuOdysseyLight[] = [];
  /** The prioritized, faded lights around the light focus (room, lightmap and bump sets). */
  private readonly lightPool = new GpuLightPool();
  /** Lights the pool considers: VIS-active rooms' and visible objects' lights. */
  private readonly poolLights: PoolLight[] = [];
  /** The staged lights each room holds this frame, and what an object in a room can take (null: any room). */
  private readonly stagedRooms = new Map<AreaRoom, StagedLight[]>();
  private readonly roomReach = new Map<AreaRoom | null, StagedLight[]>();
  private objectFades = new WeakMap<GpuOdysseyModel, ObjectLightFades>();
  private readonly sunLights = { ambient: new AreaSunLight(true), direct: new AreaSunLight(false) };
  private readonly lightGizmos = new GpuLightGizmos();
  private shadowLights: ShadowLightPick[] = [];
  private readonly focus = new Vector3();
  private readonly lightProbe = new Vector3();
  private readonly building = new Set<string>();
  /** Placeables, doors and creatures with the models they own (drawn where the game places them). */
  private readonly objects = new Map<GameObject, GpuOdysseyModel>();
  /** The objects' containers in the game's scene, drawn with this view's scene. */
  private readonly objectRoots: Node[] = [];
  /** Models this view has set up (wind, ready tracking). */
  private readonly adopted = new WeakSet<GpuOdysseyModel>();
  /** Particle simulation every emitter joins (a renderer compute job). */
  private readonly particles: GpuParticleSystem;
  /** Odyssey convolution bloom over the scene. */
  private readonly bloom: GpuBloom;
  private readonly screenSpace: GpuScreenSpace;
  private readonly probes: GpuReflectionProbes;
  /** The lighting the probes were last captured with. */
  private readonly probeLighting: number[] = [];
  private readonly planar: GpuPlanarReflections;
  /** The rooms' water and the ripple rings on it (Water Ripples option). */
  private readonly waterSurfaces = new WaterSurfaces();
  private readonly ripples = new WaterRipples(this.waterSurfaces);
  private ripplesOn = false;
  /** The water surfaces' revision the shore map was built from, and one waiting to settle. */
  private shoreRevision = -1;
  private shorePending = -1;
  private shoreDue = 0;
  /** The last shore map built (kept for the debug console). */
  shoreMap: ShoreMap | null = null;
  private readonly rippleRay = new Raycaster();
  private readonly rippleOrigin = new Vector3();
  private readonly rippleDown = new Vector3(0, 0, -1);
  /** Sea-floor layers laid on the water, drawn under it. */
  readonly waterUnderlays = new GpuWaterUnderlays();
  /** Force Speed / swoop accumulation blur (runs first, before bloom). */
  private readonly depthOfField: GpuDepthOfField;
  private readonly speedBlur: GpuSpeedBlur;
  private readonly overbrighten: GpuOverbrighten;
  /**
   * Free-standing models drawn with the objects: effects in the world
   * (projectiles, muzzle flashes, location impacts) and, while a swoop /
   * turret game runs, its tracks, racers, guns, obstacles and camera HUD.
   */
  private readonly looseModels: GpuOdysseyModel[] = [];
  /** Loose models drawn in the overlay pass (the minigame camera HUD). */
  private readonly overlaid = new WeakSet<GpuOdysseyModel>();
  /** The objects' containers (the minigame walk skips them). */
  private readonly objectContainers = new Set<unknown>();
  /** Swoop / turret 4:3 bars (last before the GUI). */
  private readonly pictureFilter: GpuPictureFilter;
  private readonly filmGrain: GpuFilmGrain;
  /** The Chromatic Aberration option and the colour fringe of a machinima filter. */
  private readonly aberration: GpuChromaticAberration;
  /** The Film Glow option and the glow of a machinima filter. */
  private readonly filmGlow: GpuFilmGlow;
  /** The effects a machinima filter can turn on, each able to leave the left of the picture alone. */
  private readonly splits: Record<'filter' | 'speedBlur' | 'overbrighten' | 'videoEffects' | 'videoGrade', GpuFilterSplit>;
  private readonly aspectMask: GpuAspectMask;
  private readonly layers: GpuPictureLayers;
  /** The game GUI, drawn last over the frame. */
  private readonly gui: GpuGUIRenderer;
  private readonly guiTargets: GpuGUITargets;
  /** GUI 3D views drawn natively, by texture name, with the frame each was last shown. */
  /** GUI alpha masks (map fog) uploaded as r8 textures, with the revision uploaded. */
  private readonly guiProjection = new Matrix4();
  private readonly guiView = new Matrix4();
  /** Lens flares of the lights around the party leader (after the video effects). */
  private readonly lensFlares: GpuLensFlares;
  private readonly toneMapping: GpuToneMapping;
  private readonly temporalAA: GpuTemporalAA;
  private readonly transition: GpuShotTransition;
  /** Which transition the second camera's history belongs to. */
  private transitionKey: string | null = null;
  private readonly secondCamera = new GPUCamera(55, 16 / 9, 0.1, 1000, true);
  /** How far each flare light has faded in for the second camera (the lights themselves keep the main one's). */
  private flareFades = new WeakMap<FlareLight, number>();
  /** The focus of the frame before, and of the shot underneath a transition as it was last on screen. */
  private shownFocus: DepthOfFieldState | null = null;
  private heldFocus: DepthOfFieldState | null = null;
  private readonly flareLights: FlareLight[] = [];
  private readonly flareRooms = new Set<AreaRoom>();
  /** Film grade / noise, clairvoyance and fury (videoeffects.2da). */
  private readonly videoEffects: GpuVideoEffects;
  /** The effect's saturation and tint, over the lens flares. */
  private readonly videoGrade: GpuVideoEffects;
  /** Screen textures the video effects sample, by resref (null while loading or missing). */
  private readonly screenTextures = new Map<string, Texture | null>();
  /** Screen textures still loading. */
  private readonly screenTextureLoads = new Map<string, Promise<void>>();
  /** The install's distortiontex (the clairvoyance and fury overlays don't bend the picture without it, unlike force distortion's noise stand-in). */
  private distortionMap: Texture | null = null;
  /** The game's procedural distortiontex (rings redrawn each frame), when the install has no image for it. */
  private ringDistortion: RingDistortionTexture | null = null;
  /** The film noise's texture, asked for on first use. */
  private noise: Promise<void> | null = null;
  private noiseEntry: GpuTextureEntry | null = null;
  private readonly overlays = new Map<string, ScreenOverlay>();
  /** Which of the original screen effects the player has on, read each frame. */
  /** The machinima filter this frame shows, if any. */
  private picture: PictureFilterState | null = null;
  private screenEffects: ScreenEffectSwitches = screenEffectSwitches(null, true);
  /** Each room's live model (loop clips, dangly meshes, emitters), when it has moving parts. */
  private readonly roomAnimators = new Map<string, GpuOdysseyModel>();
  /** Each room's still parts that are lit as an object in it, by room name. */
  private readonly roomObjects = new Map<string, RoomObject>();
  /** The live parts of a room's animator that belong to the room, not to the object standing in it. */
  private readonly roomParts = new WeakMap<GpuOdysseyModel, { meshes: Mesh[]; shown: boolean }>();
  /** Each room animator's out-of-view culling, built on its first posed frame. */
  private readonly animatorCulling = new WeakMap<GpuOdysseyModel, AnimatorPathCulling>();
  private readonly animatorsPosed = new WeakSet<GpuOdysseyModel>();
  /**
   * CPU time of the last frame() by stage, in ms. `sync` mirrors the area
   * (rooms, objects added or removed, camera, environment, effects), `objects`
   * updates the game objects' models, then the rest the frame draws (room
   * animators and weather, lights, grass, textures, GUI, water ripples),
   * planar reflections, the renderer and the reflection probes.
   */
  readonly cpuTimes: AreaViewCpuTimes = {
    sync: 0, objects: 0, animators: 0, lights: 0, grass: 0, textures: 0, gui: 0, ripples: 0, planar: 0, render: 0, probes: 0,
  };
  private frameDelta = 0;
  /** Seconds the world advanced this frame: the frame's time, or 0 while the game is paused. */
  private worldDelta = 0;
  /** The area once it has been shown with its objects in place. */
  private shownArea: Area | null = null;
  private worldPaused = false;
  private area: Area | null = null;
  private frameHandle = 0;
  private lastFrameTime = 0;
  /** The stepped clock (ms) while {@link GpuAreaView.fixedFrameDelta} is set. */
  private steppedTime: number | null = null;
  private disposed = false;
  /** Room walkmeshes in the particle collision world (rebuilt when more load). */
  private collisionWalkmeshes = 0;

  private constructor(readonly canvas: HTMLCanvasElement, readonly gpu: GPUContext) {
    setDeviceGraphicsDefaults(deviceGraphicsDefaults(gpu.capabilities));
    // Hidden models (VIS-culled creatures) skip their matrix walk until shown.
    this.renderer = new Renderer(gpu, {
      autoResize: true,
      visibleMatricesOnly: true,
      gpuCulling: !gpuDebugFlag('nocull'),
      timestamps: !gpuDebugFlag('notimestamps'),
    });
    registerOdysseyShaders(this.renderer.shaders);
    this.renderer.normalShaders.add(ODYSSEY_STATIC_SHADER);
    this.renderer.solidDepthShaders.add(ODYSSEY_STATIC_SHADER);
    // Grass can write its own sway into the motion vectors (motionShaders),
    // but it is left out: its sway moves under 0.1 px a frame, which TAA's
    // history clip absorbs, while writing it costs 1-2 ms of forward pass on
    // integrated graphics. Camera motion over grass comes from the depth.
    this.screenSpace = new GpuScreenSpace(gpu.device);
    this.renderer.opaqueEffects.push(this.screenSpace);
    this.probes = new GpuReflectionProbes(gpu.device);
    this.planar = new GpuPlanarReflections(gpu.device);
    this.planar.probes = this.probes;
    registerGrassShader(this.renderer.shaders);
    this.grassCuller = new GpuGrassCuller(gpu.device);
    this.renderer.computeJobs.add(this.grassCuller);
    registerParticleShader(this.renderer.shaders);
    this.particles = new GpuParticleSystem(gpu.device, this.renderer.shaders.composer);
    this.particles.chunkLoader = (resref) => this.loadParticleChunk(resref);
    this.particles.environment.onBlast = (position, radius, length) => GameState.windManager?.addPointSourceWind(position, radius, length, 1.0);
    if (!gpuDebugFlag('noparticles')) this.renderer.computeJobs.add(this.particles);
    // Temporal AA takes the scene first, before anything blurs or overlays it.
    this.temporalAA = new GpuTemporalAA(gpu.device);
    this.renderer.postEffects.push(this.temporalAA);
    this.depthOfField = new GpuDepthOfField(gpu.device);
    this.renderer.postEffects.push(this.depthOfField);
    // The minigame camera HUD is part of the scene: speed blur softens it too.
    this.renderer.postEffects.push(this.renderer.overlay);
    this.speedBlur = new GpuSpeedBlur(gpu.device);
    const speedBlur = new GpuFilterSplit(gpu.device, this.speedBlur);
    this.renderer.postEffects.push(speedBlur);
    // Overbrighten (debug visualisation) sits between speed blur and bloom.
    this.overbrighten = new GpuOverbrighten(gpu.device);
    const overbrighten = new GpuFilterSplit(gpu.device, this.overbrighten);
    this.renderer.postEffects.push(overbrighten);
    this.bloom = new GpuBloom(gpu.device);
    this.renderer.postEffects.push(this.bloom);
    this.videoEffects = new GpuVideoEffects(gpu.device);
    const videoEffects = new GpuFilterSplit(gpu.device, this.videoEffects);
    this.renderer.postEffects.push(videoEffects);
    this.lensFlares = new GpuLensFlares(gpu.device);
    this.lensFlares.textureFor = (name) => this.screenTexture(name);
    this.renderer.postEffects.push(this.lensFlares);
    // The saturation and tint of a camera view colour its lens flares too.
    this.videoGrade = new GpuVideoEffects(gpu.device);
    const videoGrade = new GpuFilterSplit(gpu.device, this.videoGrade);
    this.renderer.postEffects.push(videoGrade);
    // The lens, then the light in it and the film, so before the curve that makes a picture of it.
    this.aberration = new GpuChromaticAberration(gpu.device);
    this.renderer.postEffects.push(this.aberration);
    this.filmGlow = new GpuFilmGlow(gpu.device);
    this.renderer.postEffects.push(this.filmGlow);
    // Tone mapping and auto exposure take the finished scene (bloom and flares included).
    this.toneMapping = new GpuToneMapping(gpu.device);
    this.renderer.postEffects.push(this.toneMapping);
    // Between shots, so the filter and everything laid over the picture cover both.
    this.transition = new GpuShotTransition(gpu.device);
    this.renderer.postEffects.push(this.transition);
    // Under the bars, the fades and the HUD.
    this.pictureFilter = new GpuPictureFilter(gpu.device);
    const filter = new GpuFilterSplit(gpu.device, this.pictureFilter);
    this.renderer.postEffects.push(filter);
    this.splits = { filter, speedBlur, overbrighten, videoEffects, videoGrade };
    // Over whatever colours the filter leaves, as film has it.
    this.filmGrain = new GpuFilmGrain(gpu.device);
    this.renderer.postEffects.push(this.filmGrain);
    this.aspectMask = new GpuAspectMask(gpu.device);
    this.renderer.postEffects.push(this.aspectMask);
    this.movie = new GpuMovie(gpu.device);
    this.renderer.postEffects.push(this.movie);
    this.gui = new GpuGUIRenderer(gpu.device);
    this.gui.textureFor = (name) => this.guiTargets.texture(name);
    this.gui.additiveFor = (texture) => this.textures.isAdditive(texture);
    this.gui.premultipliedFor = (name) => this.guiTargets.premultiplied(name);
    this.renderer.postEffects.push(this.gui);
    // Machinima bars and fades, over everything.
    this.layers = new GpuPictureLayers(gpu.device);
    this.renderer.postEffects.push(this.layers);
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    // Running water scrolls its texture along the stream: the shore map keeps how fast.
    this.waterSurfaces.scrollOf = (material) => this.textures.uvScroll(material);
    this.textures.upscaleMode = enhancedGraphicsValue(GameState.iniConfig, INI_TEXTURE_UPSCALING);
    // Game objects load the models this view draws on its cache and particle system.
    GameModels.bind(this.textures, this.particles);
    // Models built for a GUI 3D view simulate in that view's particle system.
    GameModels.particlesFor = (context) => {
      const name = (context as { textureName?: unknown } | null)?.textureName;
      return typeof name === 'string' && GUI_RENDER_TARGETS.get(name) === context
        ? GpuGUI3DView.particlesFor(context as object, gpu.device)
        : null;
    };
    this.guiTargets = new GpuGUITargets(this.gpu, this.textures, (name) => this.screenTexture(name));
    this.debugLines = new GpuDebugLines(this.scene);
    this.debugSolids = new GpuMarkers(this.scene, (geometry) => this.renderer.geometries.delete(geometry));
    this.debugWalkmeshes = new GpuWalkmeshes(this.scene);
    this.placeableLightmaps = new GpuPlaceableLightmaps(gpu.device);
    this.weather = new GpuWeather(this.scene, this.textures, this.particles, loadMdl);
    this.renderer.visibleBundleGroups = new Set();
    void this.loadDistortionTexture();
  }

  /** The GUI camera's projection × view, or null before there is one. */
  private guiViewProjection(): Matrix4 | null {
    const camera = GameState.camera_gui;
    if (!camera) return null;
    camera.updateMatrixWorld();
    return this.guiProjection.fromArray(camera.projectionMatrix.elements)
      .multiply(this.guiView.fromArray(camera.matrixWorldInverse.elements));
  }

  /** This frame's GUI from the game's GUI scene, seen through the GUI camera. */
  private syncGui(withWorldSprites = false): void {
    const viewProjection = this.guiViewProjection();
    if (!viewProjection) return;
    const cursor = GameState.CursorManager;
    const legal = GameState.LegalScreenManager;
    if (GpuAreaView.hideHud && !legal?.active) {
      // Machinima takes: no menus, HUD, cursor or floating text; screen fades still show.
      this.gui.update(GameState.FadeOverlayManager?.plane as unknown as GUISceneNode | undefined, viewProjection.elements);
      this.guiTargets.render(this.gui, this.frameDelta, this.canvas.width, this.canvas.height);
      return;
    }
    let world: GUIWorldSprites | undefined;
    if (withWorldSprites) {
      // Floating combat text and object labels, then the target reticles over them.
      const nodes = TextSprite3D.visibleTextMeshes(GameState.scene) as unknown as GUISceneNode[];
      if (cursor?.reticle) nodes.push(cursor.reticle as unknown as GUISceneNode, cursor.reticle2 as unknown as GUISceneNode);
      if (nodes.length) world = { nodes, view: this.camera.viewMatrix.elements, projection: this.camera.projectionMatrix.elements };
    }
    const root = legal?.active ? legal.scene : GameState.scene_gui;
    const holder = GpuAreaView.hideCursor && !legal?.active ? GameState.scene_cursor_holder : undefined;
    const cursorShown = holder?.visible ?? false;
    if (holder) holder.visible = false;
    this.gui.update(root as unknown as GUISceneNode, viewProjection.elements, world);
    if (holder) holder.visible = cursorShown;
    this.guiTargets.render(this.gui, this.frameDelta, this.canvas.width, this.canvas.height);
  }

  /** The swoop / turret 4:3 mask while a minigame runs. */
  private syncMiniGame(area: Area): void {
    const game = area.miniGame;
    this.aspectMask.enabled = resolveMiniGameAspectMaskPass({ engineMode: GameState.Mode, hasMiniGame: !!game, miniGameType: game?.type, barsOn: enhancedGraphicsValue(GameState.iniConfig, INI_MINIGAME_SIDE_BARS) > 0 });
    this.aspectMask.safeAspect = MINIGAME_SAFE_ASPECT;
    this.syncLayers();
    // A filter's vignette follows the frame that the bars leave.
    const bars = this.layers.layers.find((layer) => layer.kind === 'bars');
    this.pictureFilter.letterbox = this.aspectMask.enabled ? MINIGAME_SAFE_ASPECT : bars?.aspect ?? null;
  }

  /** Only what the filter turned on is split: an effect the game runs belongs to both sides. */
  private syncSplits(): void {
    const { picture, splits } = this;
    const at = picture?.split ?? null;
    splits.filter.split = at;
    splits.speedBlur.split = picture?.speedBlur ? at : null;
    splits.overbrighten.split = picture?.overbrighten ? at : null;
    splits.videoEffects.split = splits.videoGrade.split = picture?.videoEffect ? at : null;
  }

  /** Film Grain, in play and in cutscenes alike, but not on captures (save pictures). `now` in ms. */
  private syncFilmGrain(now: number): void {
    const ini = GameState.iniConfig;
    const on = !this.captureTarget && enhancedGraphicsValue(ini, INI_CINEMA_GRAIN) > 0;
    this.filmGrain.strength = on ? effectStrength(ini, INI_CINEMA_GRAIN_STRENGTH) : 0;
    this.filmGrain.time = now / 1000;
  }

  /** Chromatic Aberration, in play and in cutscenes alike, or the filter's if that is stronger; not on captures. */
  private syncAberration(): void {
    const ini = GameState.iniConfig;
    const on = !this.captureTarget && enhancedGraphicsValue(ini, INI_CHROMATIC_ABERRATION) > 0;
    const option = on ? ABERRATION_LOOK * effectStrength(ini, INI_CHROMATIC_ABERRATION_STRENGTH) : 0;
    if (this.picture) this.aberration.set(Math.max(option, this.picture.values.fringe), option, this.picture.split ?? null);
    else this.aberration.set(option);
  }

  /** Film Glow, in play and in cutscenes alike, with what the filter adds to it; not on captures. */
  private syncFilmGlow(): void {
    const ini = GameState.iniConfig;
    const strength = !this.captureTarget && enhancedGraphicsValue(ini, INI_FILM_GLOW) > 0 ? effectStrength(ini, INI_FILM_GLOW_STRENGTH) : 0;
    const option = strength > 0 ? { halation: FILM_GLOW_LOOK.halation * strength, diffusion: FILM_GLOW_LOOK.diffusion * strength } : NO_FILM_GLOW;
    if (this.picture) this.filmGlow.set(strongestGlow(option, this.picture.values), option, this.picture.split ?? null);
    else this.filmGlow.set(option);
  }

  private syncLayers(): void {
    this.layers.layers = GpuAreaView.pictureLayers?.(this.canvas.width / Math.max(1, this.canvas.height)) ?? [];
  }

  /** Speed blur follows SWMG_SetSpeedBlurEffect / Force Speed, its ratio the runner's speed. */
  private syncSpeedBlur(): void {
    MotionBlurController.syncMotionBlurRatio();
    if (this.picture?.speedBlur) {
      this.speedBlur.ratio = SPEED_BLUR_DEFAULT_RATIO * this.picture.effectAmount;
      this.speedBlur.enabled = true;
      return;
    }
    this.speedBlur.ratio = MotionBlurController.speedBlurRatio;
    this.speedBlur.enabled = !GpuAreaView.suppressSpeedBlur && this.forceSpeedAllowed() && resolveSpeedBlurPass({
      frameBufferIniEnabled: frameBufferEffectsEnabled(GameState.iniConfig),
      enableSpeedBlur: MotionBlurController.speedBlurEnabled,
      visualizeSpeedBlur: this.screenEffects.speedBlur,
    });
  }

  /** TSL's graphics menu can switch the blur off. */
  private forceSpeedAllowed(): boolean {
    return GameState.GameKey !== GameEngineType.TSL || forceSpeedEffectEnabled(GameState.iniConfig);
  }

  /** The active video effect, with the noise / fury textures it samples (loaded on first use). */
  private syncVideoEffects(): void {
    const manager = GameState.VideoEffectManager;
    // A filter's effect is part of the shot, so it draws whatever the player has switched off.
    const chosen = this.picture?.videoEffect ?? null;
    const active = frameBufferEffectsEnabled(GameState.iniConfig) ? (manager?.videoEffect as unknown as VideoEffectState & { furyLevel?: number } | undefined) : undefined;
    const effect = chosen ?? (active ? allowedVideoEffect(active, this.screenEffects) : undefined);
    const fx = this.videoEffects;
    const { picture: under, grade } = splitVideoEffect(effect);
    fx.effect = under;
    this.videoGrade.effect = grade;
    fx.amount = this.videoGrade.amount = chosen ? this.picture!.effectAmount : 1;
    fx.noiseTexture = effect?.enableScanNoise ? this.filmNoise() : null;
    const level = Math.max(1, Math.min(3, ((chosen ? chosen.furyLevel : manager?.furyLevel || effect?.furyLevel) || 1) | 0));
    fx.dreamTexture = effect?.enableClairVoyance || effect?.enableClairVoyanceFull ? this.overlayTexture(CLAIRVOYANCE_TEXTURE) : null;
    // The power turns its view on anew every frame, which starts the pattern over each time: it never moves.
    fx.furyTexture = effect?.enableFury ? this.overlayTexture(`fx_fury0${level}`, !chosen && !!manager?.furyHeld) : null;
    fx.distortionTexture = this.distortionMap ?? this.ringDistortion?.texture ?? null;
    if (effect?.enableClairVoyance || effect?.enableClairVoyanceFull || effect?.enableFury) this.ringDistortion?.flush();
    fx.update();
    this.videoGrade.update();
  }

  /** The film noise, drawn anew for this frame (null until it has loaded). */
  private filmNoise(): Texture | null {
    if (!this.noise) this.noise = this.textures.load('filmnoisetex').then((entry) => { this.noiseEntry = entry; });
    if (!this.noiseEntry) return null;
    this.textures.redraw(this.noiseEntry, this.frameDelta);
    return this.noiseEntry.uploaded.texture;
  }

  /** The picture a full-screen pattern shows now (null until it has loaded). */
  private overlayTexture(name: string, still = false): Texture | null {
    let overlay = this.overlays.get(name);
    if (!overlay) {
      const added: ScreenOverlay = overlay = { entry: null, cycle: new OverlayCycle(), shown: false };
      this.overlays.set(name, added);
      void this.textures.load(name).then((entry) => { added.entry = entry; }).catch(() => {});
    }
    overlay.shown = true;
    if (still) overlay.cycle.restart();
    return overlay.entry?.frames[overlay.cycle.index]?.texture ?? null;
  }

  /** Move the patterns on screen on by one frame; one no longer shown starts over next time. */
  private updateOverlays(): void {
    for (const overlay of this.overlays.values()) {
      if (overlay.shown && overlay.entry) overlay.cycle.advance(this.worldDelta, overlay.entry.fps, overlay.entry.frames.length);
      else overlay.cycle.restart();
      overlay.shown = false;
    }
  }

  private screenTexture(name: string): Texture | null {
    if (this.screenTextures.has(name)) return this.screenTextures.get(name)!;
    this.screenTextures.set(name, null);
    this.screenTextureLoads.set(name, this.textures.load(name).then((entry) => {
      if (!this.disposed && entry) this.screenTextures.set(name, entry.uploaded.texture);
    }).catch(() => {}).finally(() => this.screenTextureLoads.delete(name)));
    return null;
  }

  /**
   * Load every texture a GUI subtree draws with (as it stands now), so it can
   * show whole on its first frame instead of popping in as each one uploads.
   */
  async preloadGui(root: GUISceneNode): Promise<void> {
    const viewProjection = this.guiViewProjection();
    if (!viewProjection) return;
    const list = new GpuGUIDrawList();
    list.build(root, viewProjection.elements);
    const names = new Set<string>();
    for (const batch of list.batches) {
      if (batch.border) names.add(batch.border);
      if (batch.highlight) names.add(batch.highlight);
    }
    await Promise.all([this.preloadScreenTextures(names), this.guiTargets.warm(names)]);
  }

  /** Load screen (GUI, cursor) textures by name ahead of their first draw. */
  async preloadScreenTextures(names: Iterable<string>): Promise<void> {
    const loads: Promise<void>[] = [];
    for (const name of names) {
      if (name.startsWith(GUI_RENDER_TARGET_PREFIX) || name.startsWith(GUI_MASK_PREFIX)) continue;
      this.screenTexture(name);
      const load = this.screenTextureLoads.get(name);
      if (load) loads.push(load);
    }
    await Promise.all(loads);
  }

  /**
   * The game's screen distortion map, distortiontex. The game ships it as a
   * procedural texture (rings redrawn each frame), so unless the install
   * holds an image of that name the rings are drawn here.
   */
  private async loadDistortionTexture(): Promise<void> {
    const entry = await this.textures.load('distortiontex').catch((): null => null);
    if (this.disposed) return;
    this.distortionMap = entry?.uploaded.texture ?? null;
    if (!this.distortionMap) this.ringDistortion = new RingDistortionTexture(this.gpu.device);
    this.renderer.environment.distortion.texture = this.distortionMap ?? this.ringDistortion!.texture;
    const rings = this.ringDistortion;
    this.renderer.environment.distortion.prepare = rings ? () => rings.flush() : undefined;
  }

  /**
   * Draw a frame now at the given size and read it back: RGBA rows top-down,
   * alpha forced opaque. Without the GUI it is the bare scene (save thumbnails).
   */
  async capture(width: number, height: number, withGui: boolean): Promise<Uint8ClampedArray<ArrayBuffer>> {
    const device = this.gpu.device;
    width = Math.max(1, Math.floor(width));
    height = Math.max(1, Math.floor(height));
    const target = new Texture(device, {
      label: 'capture',
      size: [width, height],
      format: 'rgba8unorm',
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_SRC,
    });
    this.captureTarget = target;
    this.captureWithoutGui = !withGui;
    try {
      this.frame();
    } finally {
      this.captureTarget = null;
      this.captureWithoutGui = false;
    }
    try {
      return await readTexturePixels(device, target, true);
    } finally {
      target.dispose();
    }
  }

  /**
   * Create the view over the page. With `loop: false` the game loop draws it
   * through {@link GpuAreaView.present}; otherwise it draws every animation frame.
   */
  static async enable(options: { loop?: boolean } = {}): Promise<GpuAreaView> {
    if (GpuAreaView.instance) return GpuAreaView.instance;
    GpuAreaView.enableOptions = options;
    const canvas = document.createElement('canvas');
    canvas.dataset.gpuAreaView = '';
    const style = canvas.style;
    style.position = 'fixed';
    style.pointerEvents = 'none';
    style.zIndex = '1';
    document.body.appendChild(canvas);
    let gpu: GPUContext;
    try {
      gpu = await GPUContext.create(canvas, {
        alphaMode: 'opaque',
        onDeviceLost: (info) => { void GpuAreaView.recoverFromDeviceLoss(info, options); },
      });
    } catch (error) {
      // No device (yet): don't leave a dead canvas behind for each retry.
      canvas.remove();
      throw error;
    }
    const view = new GpuAreaView(canvas, gpu);
    GpuGUIDrawList.fontPicture = (font, scale) =>
      (getSharpText() ? realFontPicture(font, scale, (name) => view.preloadScreenTextures([name])) : null) ?? fontPicture(font);
    GpuAreaView.instance = view;
    // Models built for an earlier view (disabled, or its device lost) move onto this one.
    view.rebindGameModels();
    if (options.loop !== false) view.loop();
    return view;
  }

  /** The options the view was last enabled with (rebuilt views keep them). */
  private static enableOptions: { loop?: boolean } = {};

  /**
   * Build the view again on a fresh device and texture cache, every game
   * model rebuilt on it in place (as after a device loss), for settings that
   * change how textures load. Wait on {@link whenReady} for the area to draw
   * whole.
   */
  static async rebuild(): Promise<GpuAreaView> {
    GpuAreaView.disable();
    return GpuAreaView.enable(GpuAreaView.enableOptions);
  }

  /** Recoveries in a row that failed to bring a device back; gives up past a few. */
  private static failedRecoveries = 0;
  /** The report logged at the last device loss (for the debug console and bug reports). */
  static lastDeviceLossReport: string | null = null;

  /**
   * The device was lost (a driver reset, the GPU process restarting): log what
   * the renderer was doing, then build the view again on a new device and
   * rebuild every game model's meshes and emitters on it in place. After a
   * reset the GPU stays removed until the browser restarts its GPU process, so
   * the new device is asked for with backoff. Rooms, grass, GUI and effect
   * passes are rebuilt by the new view; anything still holding the old
   * device's textures is skipped until its owner rebuilds it.
   */
  static async recoverFromDeviceLoss(info: GPUDeviceLostInfo, options: { loop?: boolean }): Promise<void> {
    if (info.reason === 'destroyed') return;
    const lost = GpuAreaView.instance;
    const report = formatDeviceLossReport(GpuAreaView.deviceLossState(lost, info));
    GpuAreaView.lastDeviceLossReport = report;
    console.error(report);
    if (lost) {
      try { lost.dispose(); } catch { /* the device is already gone */ }
      if (GpuAreaView.instance === lost) GpuAreaView.instance = null;
    }
    if (GpuAreaView.failedRecoveries >= 3) {
      console.error('GpuAreaView: WebGPU device lost again; giving up after repeated recoveries');
      return;
    }
    try {
      // Another recovery (or a manual enable) may have brought a view back meanwhile.
      await retryWithBackoff(() => GpuAreaView.enable(options), undefined, undefined, () => !!GpuAreaView.instance);
      GpuAreaView.failedRecoveries = 0;
    } catch (error) {
      GpuAreaView.failedRecoveries++;
      console.error('GpuAreaView: could not recreate the WebGPU device', error);
      return;
    }
    console.warn(`GpuAreaView: WebGPU device restored after loss (${info.reason || 'unknown'})`);
  }

  /** What the lost view was drawing, for the device-loss report. */
  private static deviceLossState(view: GpuAreaView | null, info: GPUDeviceLostInfo): DeviceLossState {
    const state: DeviceLossState = { reason: info.reason, message: info.message };
    if (!view) return state;
    const renderer = view.renderer;
    const adapter = renderer.gpu.adapter as GPUAdapter & { info?: GPUAdapterInfo };
    const canvas = renderer.gpu.canvas;
    return {
      ...state,
      adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture, description: adapter.info.description, device: adapter.info.device } : null,
      canvas: canvas ? { width: canvas.width, height: canvas.height } : null,
      pixelRatio: renderer.pixelRatio,
      sampleCount: renderer.sampleCount,
      volumetricFog: renderer.volumetricActive,
      enhancedWater: enhancedWaterActive(),
      shadowMaps: renderer.shadows.count,
      shadowMapSize: renderer.shadows.size,
      grassPatches: view.grass.size,
      emitters: view.particles.emitters.size,
      area: GameState.module?.filename ?? null,
      flags: [...gpuDebugFlags()],
      recentPipelines: recentPipelineUses(renderer.pipelines.firstUses, performance.now()),
      stats: renderer.stats,
    };
  }

  /**
   * Move every model the game holds onto this view's device: those in the
   * scene groups (objects, their equipment and heads, effects) and every
   * area object's and party member's, wherever it is parented.
   */
  rebindGameModels(): number {
    const models = new Set<GpuOdysseyModel>();
    const collect = (node: Node | null | undefined): void => {
      node?.traverse((child) => { if (child instanceof GpuOdysseyModel) models.add(child); });
    };
    for (const group of Object.values(GameState.group ?? {})) collect(group as Node);
    // Menu 3D views (character, party, store) draw models of their own.
    for (const target of GUI_RENDER_TARGETS.values()) collect((target as { scene?: Node }).scene);
    const area = GameState.module?.area;
    for (const list of [area?.creatures, area?.placeables, area?.doors, area?.items, GameState.PartyManager?.party] as (readonly GameObject[] | undefined)[]) {
      for (const object of list ?? []) collect(object?.container ?? (object?.model as Node | undefined));
    }
    let rebound = 0;
    for (const model of models) {
      if (model.usesTextures(this.textures)) continue;
      try {
        const particles = (model.context != null ? GameModels.particlesFor?.(model.context) : null) ?? this.particles;
        model.rebindDevice(this.textures, particles);
        rebound++;
      } catch (error) {
        console.warn('GpuAreaView: model rebuild after device loss failed', model.name, error);
      }
    }
    return rebound;
  }


  /** Draw the current frame (the game loop's present step). */
  static present(): void {
    const view = GpuAreaView.instance;
    if (!view || view.disposed) return;
    try {
      view.frame();
    } catch (error) {
      console.error('GpuAreaView: frame failed', error);
    }
  }

  static disable(): void {
    GpuAreaView.instance?.dispose();
    GpuAreaView.instance = null;
  }

  get opacity(): number {
    return Number(this.canvas.style.opacity || 1);
  }

  set opacity(value: number) {
    this.canvas.style.opacity = String(value);
  }

  get stats(): RenderStats {
    return this.renderer.stats;
  }

  /** Rooms mirrored so far. */
  get roomCount(): number {
    return this.rooms.size;
  }

  /** Placeables, doors and creatures built so far. */
  get objectCount(): number {
    return this.objects.size;
  }

  /** Resolves once every room requested so far is built and its pipelines compiled. */
  async whenReady(): Promise<void> {
    while (this.building.size) await new Promise((r) => setTimeout(r, 50));
    await Promise.all([...this.objects.values()].map((model) => model.ready));
    await this.renderer.whenPipelinesReady();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.particles.collision.dispose();
    this.particles.wind.dispose();
    this.renderer.dispose();
    this.trample?.dispose();
    this.grassGusts?.dispose();
    this.grassLean?.dispose();
    this.depthOfField.dispose();
    this.speedBlur.dispose();
    this.screenSpace.dispose();
    this.probes.dispose();
    this.planar.dispose();
    this.bloom.dispose();
    this.videoEffects.dispose();
    this.videoGrade.dispose();
    this.lensFlares.dispose();
    this.toneMapping.dispose();
    this.temporalAA.dispose();
    this.transition.dispose();
    this.renderer.views.release();
    this.pictureFilter.dispose();
    this.filmGrain.dispose();
    this.aberration.dispose();
    this.filmGlow.dispose();
    for (const split of Object.values(this.splits)) split.dispose();
    this.aspectMask.dispose();
    this.layers.dispose();
    this.gui.dispose();
    this.movie.dispose();
    this.guiTargets.dispose();
    this.textures.dispose();
    this.gpu.dispose();
    this.canvas.remove();
  }

  /** Draw one frame now (also driven by requestAnimationFrame). */
  frame(): void {
    const cpu = this.cpuTimes;
    cpu.sync = cpu.objects = cpu.animators = cpu.lights = cpu.grass = cpu.textures = cpu.gui = cpu.ripples = 0;
    cpu.planar = cpu.render = cpu.probes = 0;
    let mark = performance.now();
    // The graphics options' anisotropy, on world and lightmap textures.
    this.renderer.anisotropy = TextureLoader.Anisotropy;
    // The Brightness option on the scene and GUI, not on captures. The first
    // game's covers its movies too; the second shows them as they were recorded.
    const asRecorded = GameState.Mode === EngineMode.MOVIE && GameState.GameKey === GameEngineType.TSL;
    this.renderer.displayGamma = this.captureTarget || asRecorded ? 1 : brightnessGamma(readBrightness(GameState.iniConfig), GameState.GameKey === GameEngineType.TSL);
    this.movie.upscaleMode = enhancedGraphicsValue(GameState.iniConfig, INI_MOVIE_UPSCALING);
    // Set again below when there is an area to film.
    this.pictureFilter.state = null;
    this.filmGrain.strength = 0;
    this.aberration.set(0);
    this.filmGlow.set(NO_FILM_GLOW);
    this.transition.state = null;
    this.depthOfField.set(null);
    if (this.movie.sync(GameState.VideoManager?.movieFrame)) {
      this.frameMovie();
      return;
    }
    this.gui.enabled = !this.captureWithoutGui;
    const area = GameState.module?.area ?? null;
    if (area !== this.area) this.switchArea(area);
    if (!area) {
      this.frameWithoutArea();
      return;
    }
    this.syncRooms(area);
    this.syncCollision(area);
    this.syncObjects(area);
    this.placeCanvas();
    if (!this.syncCamera()) return;
    const transition = this.captureTarget ? null : GpuAreaView.shotTransition?.() ?? null;
    this.followTransition(transition);
    this.syncEnvironment(area);
    const frameBuffer = frameBufferEffectsEnabled(GameState.iniConfig);
    const effects = this.screenEffects = screenEffectSwitches(GameState.iniConfig, frameBuffer);
    this.renderer.environment.distortion.enabled = effects.forceDistortion;
    // Convolution bloom is on in rooms while frame buffer effects and Bloom are; overbrighten only while visualised.
    const passes = resolveAlwaysOnFrameBufferPasses({
      frameBufferIniEnabled: frameBuffer,
      roomedArea: (area.rooms?.length ?? 0) > 0,
      visualizeOverbrighten: !!GameState.VideoEffectManager?.debugVisualizeOverbrighten,
      visualizeConvolution: effects.bloom,
    });
    this.bloom.enabled = passes.convolution;
    this.picture = (this.captureTarget ? null : GpuAreaView.pictureFilter?.()) ?? null;
    this.pictureFilter.state = this.picture;
    this.syncSplits();
    this.depthOfField.set(this.captureTarget ? null : this.focusNow(), this.camera.projectionMatrix.elements);
    if (!this.captureTarget) this.shownFocus = this.depthOfField.state && { ...this.depthOfField.state };
    this.overbrighten.enabled = passes.overbrighten || (!!this.picture?.overbrighten && this.picture.effectAmount >= 0.5);
    const now = this.frameClock();
    // A fixed step as it is: taken from the clock it is off by a hair, enough for a particle to be born a frame sooner or later.
    this.frameDelta = GpuAreaView.fixedFrameDelta ?? (this.lastFrameTime ? (now - this.lastFrameTime) / 1000 : 0);
    this.lastFrameTime = now;
    this.syncFilmGrain(now);
    this.syncAberration();
    this.syncFilmGlow();
    // Paused (or under a modal) the world holds still, as the module's paused tick does.
    this.worldPaused = GameState.State === EngineState.PAUSED || (GameState.MenuManager?.activeModals?.length ?? 0) > 0;
    this.worldDelta = this.worldPaused ? 0 : this.frameDelta;
    this.renderer.timeScale = this.worldPaused ? 0 : 1;
    this.syncSpeedBlur();
    this.syncVideoEffects();
    this.syncForceSight(now);
    this.syncParticleEnvironment();
    let next = performance.now();
    cpu.sync = next - mark;
    mark = next;
    this.updateObjects();
    next = performance.now();
    cpu.objects = next - mark;
    mark = next;
    this.syncMiniGame(area);
    this.updateRoomAnimators(area);
    this.weather.update(area.weather?.visual, this.worldDelta);
    next = performance.now();
    cpu.animators = next - mark;
    mark = next;
    this.updateLights(area);
    this.updatePlaceableLightmaps(area);
    next = performance.now();
    cpu.lights = next - mark;
    mark = next;
    this.textures.updateAnimations(this.worldDelta);
    this.ringDistortion?.update(this.worldDelta);
    this.updateOverlays();
    this.textures.refreshLightmapBindings();
    next = performance.now();
    cpu.textures = next - mark;
    mark = next;
    this.syncDebugLines();
    this.syncGui(true);
    next = performance.now();
    cpu.gui = next - mark;
    mark = next;
    this.updateRipples(area);
    next = performance.now();
    cpu.ripples = next - mark;
    mark = next;
    const under = transition?.under;
    if (under) this.drawSecond(area, under);
    this.drawView(area, this.camera, under ? 'second' : 'only');
    mark = performance.now();
    // Captures draw the static bundles as recorded: a draw whose pipeline is
    // still compiling is missing from them, so wait for those too.
    if (!this.captureTarget) this.probes.update(this.renderer, this.building.size === 0 && this.renderer.bundles.pendingDraws === 0);
    cpu.probes = performance.now() - mark;
  }

  /** Everything about the frame that depends on the camera, and the frame itself. */
  private drawView(area: Area, camera: GPUCamera, turn: 'only' | 'first' | 'second'): void {
    const cpu = this.cpuTimes;
    let mark = performance.now();
    this.updateLensFlares(area, camera, turn === 'first' ? this.flareFades : null);
    let next = performance.now();
    cpu.lights += next - mark;
    mark = next;
    this.updateGrass(area, camera);
    next = performance.now();
    cpu.grass += next - mark;
    mark = next;
    this.planar.update(this.renderer, camera, this.renderer.visibleBundleGroups, this.canvas.width, this.canvas.height, turn);
    next = performance.now();
    cpu.planar += next - mark;
    mark = next;
    this.temporalAA.beginFrame(this.renderer, camera);
    this.renderer.keepSolidDepth = this.depthOfField.enabled;
    this.renderer.sameMoment = turn === 'second';
    this.renderer.render(this.scene, camera, this.captureTarget ?? undefined, this.objectRoots);
    this.renderer.sameMoment = false;
    cpu.render += performance.now() - mark;
  }

  /** What each camera of a frame keeps a history in. */
  private get twoViews(): Array<{ swap(): void; release(): void }> {
    return [this.renderer.views, this.temporalAA.views, this.screenSpace.views, this.speedBlur.views, this.toneMapping.views];
  }

  /**
   * As a transition starts, the shot on screen until now becomes the one
   * underneath: it keeps its history, so nothing about it changes, and the new
   * shot starts with none. Once over, that history is freed.
   */
  private followTransition(frame: ShotTransitionFrame | null): void {
    this.transition.state = frame;
    const key = frame?.under ? frame.key : null;
    if (key === this.transitionKey) return;
    this.transitionKey = key;
    this.heldFocus = key ? this.shownFocus : null;
    const views = this.twoViews;
    for (const view of views) view.release();
    this.flareFades = new WeakMap();
    if (key) for (const view of views) view.swap();
    else this.transition.release();
  }

  /** Draw the shot underneath a transition, for the transition to keep. */
  private drawSecond(area: Area, under: NonNullable<ShotTransitionFrame['under']>): void {
    const views = this.twoViews;
    const camera = this.secondCamera;
    this.placeCamera(camera, under.camera);
    const focus = this.depthOfField.state;
    this.depthOfField.set(under.focus(camera.matrixWorld) ?? (under.still ? this.heldFocus : null), camera.projectionMatrix.elements);
    for (const view of views) view.swap();
    this.transition.keep = true;
    this.renderer.stopAfter = this.transition;
    try {
      this.drawView(area, camera, 'first');
    } finally {
      this.renderer.stopAfter = null;
      this.transition.keep = false;
      for (const view of views) view.swap();
      this.depthOfField.set(focus, this.camera.projectionMatrix.elements);
    }
  }

  /**
   * Water Ripples: rings from the characters in the water and ambient rings
   * near the camera, on enhanced water only. Uploaded every frame (a
   * kilobyte); emptied once when the option goes off.
   */
  private updateRipples(area: Area): void {
    if (enhancedWaterActive() && waterFoamEnabled(GameState.iniConfig)) this.updateShoreMap(area);
    const on = enhancedWaterActive() && waterRipplesEnabled(GameState.iniConfig);
    if (!on) {
      if (this.ripplesOn) {
        this.ripples.clear();
        this.renderer.setWaterRipples(this.ripples.data);
        this.ripplesOn = false;
      }
      return;
    }
    this.ripplesOn = true;
    const sources: RippleSource[] = [];
    for (const list of [area.creatures, GameState.PartyManager?.party] as (readonly GameObject[] | undefined)[]) {
      if (list) for (const creature of list) if (creature?.position) sources.push(creature);
    }
    this.ripples.update({
      time: this.renderer.shaderTime,
      delta: this.worldDelta,
      camera: this.camera.position,
      sources,
      covered: (x, y, z) => this.groundAbove(area, x, y, z),
    });
    this.renderer.setWaterRipples(this.ripples.data);
  }

  /**
   * Shoreline Foam's shore map, rebuilt once the area's water stops changing
   * (rooms still building add theirs) for half a second.
   */
  private updateShoreMap(area: Area): void {
    const revision = this.waterSurfaces.revision;
    if (revision === this.shoreRevision) return;
    const now = performance.now();
    if (revision !== this.shorePending) {
      this.shorePending = revision;
      this.shoreDue = now + 500;
      return;
    }
    if (now < this.shoreDue) return;
    this.shoreRevision = revision;
    const map = buildShoreMap(this.waterSurfaces.triangles, this.walkmeshTriangles(area), this.waterSurfaces.ground, this.waterSurfaces.flows);
    this.shoreMap = map;
    this.renderer.setWaterShore(map);
    if (map) this.ripples.setShore(map.minX, map.minY, 1 / map.cell);
    else this.ripples.setShore(0, 0, 0);
    this.renderer.setWaterRipples(this.ripples.data);
  }

  /** The area's room walkmeshes as world-space triangles, one array a room. */
  private walkmeshTriangles(area: Area): Float32Array[] {
    const out: Float32Array[] = [];
    for (const room of area.rooms) {
      const walkmesh = room.collisionManager?.walkmesh;
      if (!walkmesh?.faces?.length) continue;
      const e = walkmesh.matrixWorld.elements;
      const v = walkmesh.vertices;
      const triangles = new Float32Array(walkmesh.faces.length * 9);
      let o = 0;
      for (const face of walkmesh.faces) {
        for (const index of [face.a, face.b, face.c]) {
          const p = v[index];
          if (!p) { o += 3; continue; }
          triangles[o++] = e[0] * p.x + e[4] * p.y + e[8] * p.z + e[12];
          triangles[o++] = e[1] * p.x + e[5] * p.y + e[9] * p.z + e[13];
          triangles[o++] = e[2] * p.x + e[6] * p.y + e[10] * p.z + e[14];
        }
      }
      out.push(triangles);
    }
    return out;
  }

  /** True when a walkmesh lies above the water at (x, y, z), hiding it. */
  private groundAbove(area: Area, x: number, y: number, z: number): boolean {
    this.rippleOrigin.set(x, y, z + 30);
    this.rippleRay.set(this.rippleOrigin, this.rippleDown);
    for (const room of area.rooms) {
      const walkmesh = room.collisionManager?.walkmesh;
      if (!walkmesh) continue;
      for (const hit of walkmesh.raycast(this.rippleRay)) if (hit.point.z > z + 0.05) return true;
    }
    return false;
  }

  /** DebugDraw's triggers, paths, collision shapes and light gizmos, on the channels the debug toggles show. */
  private syncDebugLines(): void {
    const debug = GameState.debug;
    this.debugLines.begin();
    const shown = (channel: DebugDrawChannel): boolean =>
      channel === DebugDrawChannel.PATHS ? !!debug[EngineDebugType.PATH_FINDING]
        : channel === DebugDrawChannel.COLLISION ? !!debug[EngineDebugType.COLLISION_HELPERS]
          : true;
    const entries = Array.from(DebugDraw.all());
    // Polygons and spheres are filled solids; lines and boxes stay lines.
    this.debugLines.addDebugDraw(entries.filter((entry) => !isDebugSolid(entry)), shown);
    this.debugSolids.sync(debugSolidMarkers(entries, shown));
    // Light and shadow-light gizmos, while their debug toggles are on.
    for (const set of this.lightGizmos.lineSets()) this.debugLines.builder.lines(set);
    // Walkmeshes coloured by surface, with their edge normals.
    const walkmeshes = WalkmeshDebugView.anyEnabled() ? WalkmeshDebugView.entries() : [];
    this.debugWalkmeshes.sync(walkmeshes.map((entry) => ({ wok: entry.wok, matrix: entry.matrix, opacity: 1, visible: true })));
    for (const arrow of WalkmeshDebugView.edgeArrows(walkmeshes)) this.debugLines.builder.arrow(arrow.origin, arrow.dir, arrow.length, arrow.color);
    this.debugLines.end();
  }

  /** A movie alone: no area, no GUI. */
  private frameMovie(): void {
    this.placeCanvas();
    this.bloom.enabled = false;
    this.overbrighten.enabled = false;
    this.speedBlur.enabled = false;
    this.videoEffects.enabled = this.videoGrade.enabled = false;
    this.lensFlares.enabled = false;
    this.aspectMask.enabled = false;
    this.syncLayers();
    this.syncMovieNotice();
    this.toneMapping.enabled = false;
    this.temporalAA.enabled = false;
    this.temporalAA.beginFrame(this.renderer, this.camera);
    this.frameClock();
    this.lastFrameTime = 0;
    this.syncCamera();
    this.renderer.render(this.movieScene, this.camera);
  }

  /** Over a movie there is no GUI but the line that says who is being waited for. */
  private syncMovieNotice(): void {
    const notice = GameState.MenuManager?.InGameTalkNotice;
    const viewProjection = notice?.isVisible() ? this.guiViewProjection() : null;
    this.gui.enabled = !!viewProjection;
    if (!viewProjection) return;
    this.gui.update(notice.menuGroup as unknown as GUISceneNode, viewProjection.elements);
    this.guiTargets.render(this.gui, this.frameDelta, this.canvas.width, this.canvas.height);
  }

  /** Menus and loading screens with no area: just the GUI over black. */
  private frameWithoutArea(): void {
    this.placeCanvas();
    this.renderer.environment.clearColor.setRGB(0, 0, 0);
    this.renderer.environment.fog.enabled = false;
    this.bloom.enabled = false;
    this.overbrighten.enabled = false;
    this.speedBlur.enabled = false;
    this.videoEffects.enabled = this.videoGrade.enabled = false;
    this.lensFlares.enabled = false;
    this.aspectMask.enabled = false;
    this.layers.layers = [];
    const now = this.frameClock();
    this.frameDelta = this.lastFrameTime ? Math.min((now - this.lastFrameTime) / 1000, 0.1) : 0;
    this.lastFrameTime = now;
    this.toneMapping.enabled = false;
    this.temporalAA.enabled = false;
    this.temporalAA.beginFrame(this.renderer, this.camera);
    this.syncCamera();
    this.syncGui();
    this.renderer.render(this.scene, this.camera, this.captureTarget ?? undefined);
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      this.frame();
    } catch (error) {
      console.error('GpuAreaView: frame failed', error);
    }
    this.frameHandle = requestAnimationFrame(() => this.loop());
  }

  private switchArea(area: Area | null): void {
    for (const group of this.rooms.values()) {
      this.scene.remove(group);
      group.traverse((node) => { if (node instanceof Mesh) this.textures.release(node.material); });
    }
    this.weather.clear();
    // Game objects, effects and minigames own their models' emitters (disposed
    // with them); the view's own emitters go with the weather and room animators.
    this.particles.collision.clear();
    this.collisionWalkmeshes = 0;
    for (const model of this.roomAnimators.values()) {
      this.scene.remove(model);
      model.disposeEmitters();
      model.releaseMaterials();
    }
    this.roomAnimators.clear();
    this.roomObjects.clear();
    for (const grass of this.grass.values()) {
      this.scene.remove(grass.group);
      grass.dispose();
    }
    this.grass.clear();
    this.rooms.clear();
    this.probes.clear();
    this.planar.clear();
    this.waterSurfaces.clear();
    this.ripples.clear();
    this.waterUnderlays.clear();
    this.toneMapping.reset();
    this.temporalAA.reset();
    this.roomLights.clear();
    this.lightPool.clear();
    this.objectFades = new WeakMap();
    this.lightGizmos.clear();
    this.shadowLights = [];
    this.placeableLightmaps.clear();
    this.shadowSelector.clear();
    this.textures.defaultEnvMap = area?.defaultEnvMap ?? '';
    // Dirt overlays are TSL data the game itself never draws.
    this.textures.setDirt(area && GameState.GameKey === GameEngineType.TSL && iniSwitch(GameState.iniConfig, INI_DIRT, false) ? area.dirt : null);
    this.objects.clear();
    this.objectRoots.length = 0;
    this.looseModels.length = 0;
    this.area = area;
    this.shownArea = null;
  }

  /** Put the area's room walkmeshes (floors and walls) on the GPU for bouncing particles. */
  private syncCollision(area: Area): void {
    const walkmeshes = [];
    for (const room of area.rooms ?? []) {
      const wok = room.collisionManager?.walkmesh;
      if (wok?.faces?.length) walkmeshes.push(wok);
    }
    if (walkmeshes.length === this.collisionWalkmeshes || gpuDebugFlag('nocollision')) return;
    this.collisionWalkmeshes = walkmeshes.length;
    this.particles.collision.setWalkmeshes(walkmeshes);
  }

  private syncRooms(area: Area): void {
    const visible = this.renderer.visibleBundleGroups as Set<string | number>;
    visible.clear();
    for (const room of area.rooms ?? []) {
      const name = room.roomName;
      if (!name) continue;
      if (room.model?.visible) visible.add(name);
      for (const mesh of this.roomObjects.get(name)?.meshes ?? []) mesh.visible = true;
      if (this.rooms.has(name) || this.building.has(name)) continue;
      const source = room.model?.sourceModel;
      if (!source) continue;
      this.building.add(name);
      void this.buildRoom(room, name, area).finally(() => this.building.delete(name));
    }
  }

  private async buildRoom(room: AreaRoom, name: string, area: Area): Promise<void> {
    const source = room.model.sourceModel;
    const roomObjects = roomObjectNodes(source, name);
    const animated = animatedRoomNodes(source, roomObjects);
    const exclude = (node: OdysseyModelNode): boolean => animated.has((node.name ?? '').toLowerCase());
    const group = await buildGpuModel(source, { textures: this.textures, static: true, bundleGroup: name, receiveShadow: true, exclude, roomLighting: true, roomObjects, origin: room.position });
    if (this.disposed || this.area !== GameState.module?.area) return;
    group.name = name;
    group.position.copy(room.position);
    this.scene.add(group);
    group.updateMatrixWorld(true);
    this.rooms.set(name, group);
    const meshes: Mesh[] = [];
    group.traverse((node) => { const mesh = node as Mesh; if (mesh.isMesh && !mesh.static) meshes.push(mesh); });
    if (roomObjects.size) this.roomObjects.set(name, { meshes, fades: new Map() });
    const linked = () => room.linkedRoomsArray.map((linked) => linked.roomName);
    this.probes.addRoom(name, group, linked, () => roomFloor(room));
    this.planar.addRoom(name, group, linked);
    this.waterSurfaces.addRoom(group);
    this.waterUnderlays.addRoom(group);
    this.roomLights.set(name, collectStaticModelLights(room.model.sourceModel, room.position));
    await this.buildRoomAnimator(room, name, source, animated, roomObjects);
    // Lights the room's loops drive shine as they are now, not as at rest.
    const live = this.roomAnimators.get(name);
    const driven = animatedRoomLights(source, animated);
    if (live && driven.size && this.area === GameState.module?.area) {
      const running = new Map(live.lights.map((light) => [((light.node as { name?: string }).name ?? '').toLowerCase(), light]));
      this.roomLights.set(name, collectStaticModelLights(source, room.position, (node) => driven.has(node) ? running.get(node) : undefined));
    }
    await this.buildGrass(room, name);
  }

  /** A copy of the model a chunk emitter's particle carries. */
  private async loadParticleChunk(resref: string): Promise<ParticleChunkModel | null> {
    const mdl = await loadMdl(resref);
    if (!mdl) return null;
    const model = await GpuOdysseyModel.create(mdl, this.textures, { particles: this.particles, lighting: true });
    model.animatedByOwner = true;
    return model;
  }

  /**
   * A room's moving parts on a live model: meshes its loop clips keyframe
   * (and dangly ones), with every emitter. The static bundle has the rest;
   * the live model's copies of those stay hidden.
   */
  private async buildRoomAnimator(room: AreaRoom, name: string, source: OdysseyModel, animated: ReadonlySet<string>, roomObjects: ReadonlySet<OdysseyModelNode>): Promise<void> {
    if (!animated.size && !roomHasEmitters(source) && !roomHasReferences(source) && !room.partSounds.some((sound) => sound.event)) {
      room.startPartSounds(restingPartLocator(source, room.position));
      return;
    }
    const model = await GpuOdysseyModel.create(source, this.textures, { static: true, receiveShadow: true, roomLighting: true, roomObjects, particles: this.particles });
    if (this.disposed || this.area !== GameState.module?.area) {
      model.disposeEmitters();
      return;
    }
    model.holdStill((node) => roomObjects.has(node));
    const own: Mesh[] = [];
    for (const mesh of model.meshes) {
      const node = mesh.userData.odysseyModelNode as OdysseyModelNode | undefined;
      if (!animated.has((node?.name ?? '').toLowerCase())) mesh.visible = false;
      else if (node && !roomObjects.has(node)) own.push(mesh);
    }
    for (const { node, emitter } of model.emitters) {
      if (node.odysseyModelNode && !roomObjects.has(node.odysseyModelNode)) own.push(emitter.mesh);
    }
    if (roomObjects.size) this.roomParts.set(model, { meshes: own, shown: true });
    model.animLoops = model.animations.filter((clip) => startsWithRoom(clip.name));
    model.wind = (position, dt) => GameState.windManager?.getGlobalWind(position, dt) ?? { x: 0, y: 0, z: 0 };
    model.swaysWhilePaused = true;
    model.name = name;
    model.position.copy(room.position);
    this.scene.add(model);
    this.roomAnimators.set(name, model);
    // Animated water (a running stream) is built here, not in the static room.
    model.updateMatrixWorld(true);
    room.startPartSounds((part, out) => model.getNodeWorldPosition(part, out));
    model.addEventListener('playEvent' as never, ((event: ModelPlayEvent) => room.soundingParts?.onEvent(event.event)) as never);
    this.waterSurfaces.addRoom(model);
    model.warmEmitters();
  }

  /** Animate rooms VIS shows (hidden rooms pause), with any PlayRoomAnimation loop. */
  private updateRoomAnimators(area: Area): void {
    if (!this.roomAnimators.size) return;
    // Parts seen only from the camera: no reflection, capture or probe may see the rest.
    const frustum = AnimatorPathCulling.enabled && !this.captureTarget && !this.planar.reflects && !this.probes.capturing && !this.transitionKey ? this.camera.frustum : null;
    for (const room of area.rooms ?? []) {
      const model = room.roomName ? this.roomAnimators.get(room.roomName) : undefined;
      if (!model) continue;
      const shown = !!room.model?.visible;
      model.visible = shown || this.objectShowsAlone(room);
      if (!model.visible) continue;
      this.showRoomParts(model, shown);
      playRoomScriptClips(model, room.scriptAnimations, GameState.GameKey === GameEngineType.TSL);
      // Parts that sound are heard out of view too, so they are always posed.
      this.cullAnimatorPaths(model, room.soundingParts || !shown ? null : frustum);
      model.update(this.worldDelta);
      room.soundingParts?.update();
      model.prepareFrame(this.worldDelta);
    }
  }

  /**
   * Whether a room VIS hides still shows the object standing in it (its moving
   * scenery, see roomObjectNodes), which is drawn wherever the camera sees it.
   */
  private objectShowsAlone(room: AreaRoom): boolean {
    if (!room.roomName || !this.roomObjects.has(room.roomName) || room.model?.userData?.visActive) return false;
    if (!room.box || room.box.isEmpty()) return true;
    // Moving scenery can leave its room: allow it a room's length each way.
    _roomBox.copy(room.box).expandByVector(room.box.getSize(_roomSize));
    return this.camera.frustum.intersectsBox(_roomBox);
  }

  /** Show or hide the live parts of a room that are not its object's. */
  private showRoomParts(model: GpuOdysseyModel, shown: boolean): void {
    const parts = this.roomParts.get(model);
    if (!parts || parts.shown === shown) return;
    parts.shown = shown;
    for (const mesh of parts.meshes) mesh.visible = shown;
  }

  /** Skip sampling the parts of a room animator's loop whose whole path is out of view. */
  private cullAnimatorPaths(model: GpuOdysseyModel, frustum: Frustum | null): void {
    const manager = model.animationManager;
    // Most rooms play nothing, and hold nothing hidden.
    if (model.animLoops.length === 0 && !model.worldVisibleOnly && manager && !manager.poseSkip) return;
    const loop = model.animLoops.length === 1 ? model.animLoops[0] : undefined;
    if (!manager || !loop || !model.bonesInitialized) {
      if (manager) manager.poseSkip = null;
      this.animatorCulling.get(model)?.release();
      model.worldVisibleOnly = false;
      return;
    }
    let cull = this.animatorCulling.get(model);
    if (cull && cull.bound !== manager.boundAnimation(loop)) {
      cull.release();
      cull = undefined;
    }
    if (!cull) {
      // Built once the model has been posed, so its world matrices are in place.
      if (!this.animatorsPosed.has(model)) { this.animatorsPosed.add(model); manager.poseSkip = null; return; }
      cull = new AnimatorPathCulling(model, manager.boundAnimation(loop));
      this.animatorCulling.set(model, cull);
    }
    if (!cull.cullable) { manager.poseSkip = null; return; }
    cull.prepare(frustum);
    manager.poseSkip = cull;
    // Parts the culling hid are passed by in the world update until they are shown.
    model.worldVisibleOnly = true;
  }

  private readonly windSample: WindSample = (position, seconds) => GameState.windManager.getGlobalWind(position, seconds);

  private syncParticleEnvironment(): void {
    const env = this.particles.environment;
    env.cameraPosition!.copy(this.camera.position);
    const wind = GameState.windManager;
    env.wind = wind?.blowing ? this.windSample : null;
    if (wind) this.particles.wind.update(wind);
  }

  /** Grow the area's ARE grass over the room's grass faces. */
  private async buildGrass(room: AreaRoom, name: string): Promise<void> {
    if (gpuDebugFlag('nograss')) return;
    const area = room.area;
    const look = area?.grass;
    if (!look) return;
    const layout = layoutRoomGrass(room, look, findAabbNode(room.model.sourceModel.rootNode), this.grownEnhanced);
    if (!layout) return;
    const field = GameState.grassManager?.trample;
    if (field && !this.trample) this.trample = new GpuGrassTrample(this.gpu.device, field.size);
    this.grassGusts ??= new GpuGrassGusts(this.gpu.device);
    this.grassLean ??= new GpuGrassLean(this.gpu.device);
    const grass = await GpuGrass.create(layout, look, this.textures, this.grassCuller, this.trample, this.grassGusts, this.grassLean);
    if (!grass) return;
    if (this.disposed || this.area !== GameState.module?.area) {
      grass.dispose();
      return;
    }
    // The option changed while this grew: the later build stands.
    if (grass.plain === this.grownEnhanced) {
      grass.dispose();
      return;
    }
    this.dropGrass(name);
    grass.group.name = `grass_${name}`;
    this.scene.add(grass.group);
    grass.group.updateMatrixWorld(true);
    this.grass.set(name, grass);
  }

  /** The Enhanced Grass option, as it is now; off grows the originals' grass. */
  private enhancedGrass(): boolean {
    return enhancedGraphicsValue(GameState.iniConfig, INI_ENHANCED_GRASS) > 0;
  }

  private dropGrass(name: string): void {
    const grass = this.grass.get(name);
    if (!grass) return;
    this.scene.remove(grass.group);
    grass.dispose();
    this.grass.delete(name);
  }

  /** The option the rooms' grass was grown with. */
  private grownEnhanced = false;

  /** Grow every room's grass again when the Enhanced Grass option changed. */
  private regrowGrass(area: Area): void {
    const enhanced = this.enhancedGrass();
    if (enhanced === this.grownEnhanced) return;
    this.grownEnhanced = enhanced;
    for (const room of area.rooms ?? []) {
      // One still being built grows its grass once it is.
      if (!room.roomName || !room.model || !this.rooms.has(room.roomName)) continue;
      this.dropGrass(room.roomName);
      void this.buildGrass(room, room.roomName).catch((error) => console.warn('GpuAreaView: grass', error));
    }
  }

  /** Grass LOD, wind and trample for the rooms VIS shows. */
  private updateGrass(area: Area, view: GPUCamera): void {
    // Rooms schedule their culling again as they update.
    this.grassCuller.begin();
    this.regrowGrass(area);
    if (GameState.grassManager) GameState.grassManager.grown = this.grass.size > 0;
    if (!this.grass.size) return;
    const field = GameState.grassManager?.trample;
    if (field && this.trample) this.trample.sync(field);
    if (!this.enhancedGrass()) this.grassLean?.update(GameState.windManager, view.position, area.grass?.quadSize ?? 1, this.worldDelta);
    // Enhanced grass parts for the player by being trampled, so only blasts bend it here.
    this.grassGusts?.update(GameState.windManager?.pointSourceWinds.filter((wind) => !wind.walker) ?? [], view.position);
    const wind = GameState.windManager?.globalWind ?? { x: 0, y: 0, z: 0 };
    const camera = view.position;
    // The graphics options' Grass box, as it is now (it writes the INI as it changes).
    const wanted = iniSwitch(GameState.iniConfig, INI_GRASS);
    const detail = this.currentGrassDetail();
    for (const room of area.rooms ?? []) {
      const grass = room.roomName ? this.grass.get(room.roomName) : undefined;
      if (!grass) continue;
      grass.group.visible = wanted && !!room.model?.visible;
      if (grass.group.visible) grass.update(camera, view.frustum, wind, field && this.trample ? field.window : null, detail);
    }
  }

  /** The Enhanced Graphics menu's Grass Quality and Draw Distance, as they are now. */
  private currentGrassDetail(): GrassDetail {
    const quality = enhancedGraphicsValue(GameState.iniConfig, INI_GRASS_QUALITY);
    const distance = enhancedGraphicsValue(GameState.iniConfig, INI_GRASS_DISTANCE);
    let cached = this.grassDetail;
    if (!cached || cached.quality !== quality || cached.distance !== distance) {
      cached = this.grassDetail = { quality, distance, detail: grassDetail(quality, distance) };
    }
    return cached.detail;
  }

  /** Draw each placeable's, door's and creature's own model, where the game placed it. */
  private syncObjects(area: Area): void {
    const objects = this.objects;
    objects.clear();
    const roots = this.objectRoots;
    roots.length = 0;
    const lists = [area.placeables, area.doors, area.creatures, GameState.PartyManager?.party] as (readonly GameObject[] | undefined)[];
    for (const list of lists) {
      for (const object of list ?? []) {
        const model = object?.model;
        if (!(model instanceof GpuOdysseyModel) || !model.sourceModel || objects.has(object)) continue;
        objects.set(object, model);
        roots.push(object.container ?? model);
        // Creatures keep their envmaps: screen-space reflections on their
        // small, curved, moving parts come out as grain.
        model.setScreenReflections(!BitWise.InstanceOf(object.objectType, GameObjectType.Creature));
        if (!this.adopted.has(model)) {
          this.adopted.add(model);
          model.wind = (position, dt) => GameState.windManager?.getGlobalWind(position, dt) ?? { x: 0, y: 0, z: 0 };
          void model.ready.then(() => this.readyModels.add(model));
        }
        model.setForceShield(object.forceShieldTexture ?? '');
        if (model.distortion !== !!object.distortion) model.setDistortion(!!object.distortion);
      }
    }
    this.syncTrapModels(area);
    this.syncLooseModels(area);
  }

  /** Mines the party knows about (detected, or set by the party) show their trap model. */
  private syncTrapModels(area: Area): void {
    const party = GameState.PartyManager?.party ?? [];
    for (const trigger of area.triggers ?? []) {
      const model = trigger?.trapModel;
      if (!(model instanceof GpuOdysseyModel) || !model.sourceModel || this.objects.has(trigger)) continue;
      if (!isTrapModelShown(trigger, party)) continue;
      this.objects.set(trigger, model);
      this.objectRoots.push(trigger.container ?? model);
      if (!this.adopted.has(model)) {
        this.adopted.add(model);
        void model.ready.then(() => this.readyModels.add(model));
      }
    }
  }

  /**
   * World effect models (and placeholders holding them) in the game's effects
   * group, and the minigame's tree under the creature group (objects aside),
   * drawn as extra roots; their models are collected for the frame.
   */
  private syncLooseModels(area: Area): void {
    const roots = this.objectRoots;
    const loose = this.looseModels;
    loose.length = 0;
    for (const child of GameState.group?.effects?.children ?? []) {
      if (child instanceof GpuOdysseyModel || child.children.some((inner) => inner instanceof GpuOdysseyModel)) {
        roots.push(child);
        this.collectLoose(child, false);
      }
    }
    const game = area.miniGame;
    if (!game) return;
    const containers = this.objectContainers;
    containers.clear();
    for (const object of this.objects.keys()) containers.add(object.container ?? object.model);
    this.hud = (game.player as { camera?: unknown } | undefined)?.camera ?? null;
    for (const child of GameState.group?.creatures?.children ?? []) {
      if (containers.has(child)) continue;
      roots.push(child);
      this.collectLoose(child, false);
    }
  }

  private hud: unknown = null;

  /** Models under `node` that nothing else prepares (not riding on, or attached to, another model). */
  private collectLoose(node: Node, overlay: boolean): void {
    const isHud = overlay || node === this.hud;
    if (node instanceof GpuOdysseyModel && !node.mountedOn) {
      if (isHud !== this.overlaid.has(node)) {
        setOverlay(node, isHud);
        if (isHud) this.overlaid.add(node);
        else this.overlaid.delete(node);
      }
      if (!this.adopted.has(node)) {
        this.adopted.add(node);
        node.wind = (position, dt) => GameState.windManager?.getGlobalWind(position, dt) ?? { x: 0, y: 0, z: 0 };
        void node.ready.then(() => this.readyModels.add(node));
      }
      this.looseModels.push(node);
    }
    for (const child of node.children) this.collectLoose(child, isHud);
  }

  /** The light indices of the object being asked about (reused). */
  private readonly lightScratch: number[] = [];

  /**
   * Stage room lights, then object lights, into the frame's light buffer and
   * give each object the best three of those in its room and the rooms seen
   * from it (or as many as the Light Count option allows), eased in and out;
   * then pick the shadow lights around the party leader.
   */
  private updateLights(area: Area): void {
    OdysseyLightSettings.maxLightsPerObject = lightCountLimit(GameState.iniConfig);
    const buffer = this.renderer.lights;
    buffer.begin();
    const sun = this.sunLights, lighting = area.renderSettings.lighting;
    sun.ambient.color.copy(lighting.sunAmbient);
    sun.direct.color.copy(lighting.sunColor);
    // The sun's lights come first in every object's pick, and shade it on their own.
    const perObject = Math.max(0, OdysseyLightSettings.maxLightsPerObject - (sun.ambient.lit ? 1 : 0) - (sun.direct.lit ? 1 : 0));
    const staged = this.staged;
    staged.length = 0;
    this.stagedRooms.clear();
    this.roomReach.clear();
    const rooms = area.rooms ?? [];
    for (const room of rooms) {
      const lights = room.roomName ? this.roomLights.get(room.roomName) : undefined;
      if (!lights) continue;
      const first = staged.length;
      stageLights(buffer, lights, staged);
      this.stagedRooms.set(room, staged.slice(first));
    }
    // Moving lights belong to every room they stand in, or to all of them.
    const stageMoving = (model: GpuOdysseyModel) => {
      const first = staged.length;
      stageLights(buffer, model.lights, staged);
      for (const attachment of model.attachments) stageLights(buffer, attachment.lights, staged);
      for (let i = first; i < staged.length; i++) this.placeStagedLight(staged[i], rooms);
    };
    for (const model of this.objects.values()) if (model.visible) stageMoving(model);
    // Free-standing models (effects, minigame parts) light from their own pose; the HUD stays unlit.
    for (const model of this.looseModels) if (model.visible) stageMoving(model);
    // Weather lights (the lightning flash) light everything in reach.
    for (const model of this.weather.litModels()) stageMoving(model);
    const at = this.lightProbe;
    for (const [object, model] of this.objects) {
      const room = (object as GameObject & { room?: AreaRoom }).room ?? null;
      this.lightModel(model, objectLightPosition(object, model, at), room, perObject);
    }
    for (const room of rooms) {
      const object = room.roomName ? this.roomObjects.get(room.roomName) : undefined;
      if (!object) continue;
      const indices = fadeObjectLights(buffer, this.lightsReaching(room), at.copy(room.position), object.fades, this.worldDelta, [], perObject);
      const lights = indices.length ? indices : null;
      for (const mesh of object.meshes) mesh.lights = lights;
      for (const mesh of this.roomAnimators.get(room.roomName)?.meshes ?? []) mesh.lights = lights;
    }
    for (const model of this.looseModels) {
      if (this.overlaid.has(model)) continue;
      this.lightModel(model, at.setFromMatrixPosition(model.matrixWorld), null, perObject);
    }
    this.updateScenePool(area);
    this.updateShadows(area);
    const debug = GameState.debug;
    this.lightGizmos.update(this.sceneLights, this.lightPool, this.shadowLights, this.focus, {
      lights: !!debug[EngineDebugType.LIGHT_HELPERS],
      boundOnly: !!debug[EngineDebugType.LIGHT_HELPERS_BOUND_ONLY],
      shadows: !!debug[EngineDebugType.SHADOW_LIGHTS],
    });
  }

  private placeStagedLight(light: StagedLight, rooms: readonly AreaRoom[]): void {
    const { x, y } = light.position;
    let placed = false;
    for (const room of rooms) {
      const { min, max } = room.objectBox;
      if (x < min.x || y < min.y || x > max.x || y > max.y) continue;
      placed = true;
      this.addRoomLight(room, light);
    }
    if (!placed) for (const room of rooms) this.addRoomLight(room, light);
  }

  private addRoomLight(room: AreaRoom, light: StagedLight): void {
    const lights = this.stagedRooms.get(room);
    if (lights) lights.push(light);
    else this.stagedRooms.set(room, [light]);
  }

  /** The staged lights an object in `room` can take: that room's and those of the rooms seen from it; every light with no room. */
  private lightsReaching(room: AreaRoom | null): readonly StagedLight[] {
    if (!room) return this.staged;
    let reach = this.roomReach.get(room);
    if (!reach) {
      const found = new Set<StagedLight>(this.stagedRooms.get(room));
      for (const linked of room.linkedRoomsArray) for (const light of this.stagedRooms.get(linked) ?? []) found.add(light);
      this.roomReach.set(room, reach = [...found]);
    }
    return reach;
  }

  private lightModel(model: GpuOdysseyModel, position: Vector3, room: AreaRoom | null, max: number): void {
    let fades = this.objectFades.get(model);
    if (!fades) this.objectFades.set(model, fades = new Map());
    model.setLightList(fadeObjectLights(this.renderer.lights, this.lightsReaching(room), position, fades, this.worldDelta, this.lightScratch, max));
  }

  /**
   * Prioritize the lights of VIS-active rooms and visible objects around the
   * light focus (effects such as bolts and blasts, and the area sun, among
   * them), fade them, and stage the room, lightmap and bump sets the static
   * geometry shades with.
   */
  private updateScenePool(area: Area): void {
    const lights = this.poolLights;
    lights.length = 0;
    for (const room of area.rooms ?? []) {
      const model = room.model as { visible?: boolean; userData?: { visActive?: boolean } } | undefined;
      const active = model?.userData?.visActive ?? model?.visible;
      if (!active) continue;
      const roomLights = room.roomName ? this.roomLights.get(room.roomName) : undefined;
      if (roomLights) for (const light of roomLights) lights.push(light);
    }
    for (const model of this.objects.values()) {
      if (!model.visible) continue;
      for (const light of model.lights) lights.push(light);
      for (const attachment of model.attachments) for (const light of attachment.lights) lights.push(light);
    }
    for (const model of this.looseModels) {
      if (!model.visible || this.overlaid.has(model)) continue;
      for (const light of model.lights) lights.push(light);
      for (const attachment of model.attachments) for (const light of attachment.lights) lights.push(light);
    }
    for (const model of this.weather.litModels()) for (const light of model.lights) lights.push(light);
    const { ambient, direct } = this.sunLights;
    if (ambient.lit) lights.push(ambient);
    if (direct.lit) lights.push(direct);
    const pool = this.lightPool;
    pool.switchesRoomLights = GameState.GameKey === GameEngineType.TSL;
    pool.reach = this.camera.far * 2;
    pool.update(lights, GameState.lightFocus, this.worldDelta);
    const buffer = this.renderer.lights;
    const sets = this.renderer.environment.sceneLights;
    stagePooledLights(buffer, pool.room, sets.global);
    stagePooledLights(buffer, pool.lightmap, sets.lightmap);
    stagePooledLights(buffer, pool.bump, sets.bump);
    this.renderer.environment.sun.bump = pool.bump.some((pooled) => pooled.light === direct);
  }

  /** Bake (and keep current) the placeables' runtime lightmaps once their models are placed and textured. */
  private updatePlaceableLightmaps(area: Area): void {
    const placeables: [BakePlaceable, GpuOdysseyModel][] = [];
    for (const placeable of area.placeables ?? []) {
      const model = this.objects.get(placeable as unknown as GameObject);
      if (model && this.readyModels.has(model)) placeables.push([placeable as unknown as BakePlaceable, model]);
    }
    const lighting = area.renderSettings.lighting;
    const env = {
      ambient: {
        r: lighting.ambient.r + lighting.sunAmbient.r,
        g: lighting.ambient.g + lighting.sunAmbient.g,
        b: lighting.ambient.b + lighting.sunAmbient.b,
      },
      sunColor: lighting.sunColor,
      sunDirection: lighting.sunDirection,
    };
    this.placeableLightmaps.update(placeables, env, () => {
      const lights: BakeLight[] = [];
      for (const room of area.rooms ?? []) staticBakeLights((room.roomName ? this.roomLights.get(room.roomName) : undefined) ?? [], lights);
      for (const model of this.objects.values()) {
        staticBakeLights(model.lights, lights);
        for (const attachment of model.attachments) staticBakeLights(attachment.lights, lights);
      }
      return lights;
    }, this.worldDelta);
  }

  /**
   * Flare lights in the party leader's room and the rooms linked to it (every
   * room when the leader has none), faded by line of sight to the camera. The
   * lights hold their fades, unless `fades` holds them for another camera.
   */
  private updateLensFlares(area: Area, camera: GPUCamera, fades: WeakMap<FlareLight, number> | null): void {
    const rooms = this.flareRooms;
    rooms.clear();
    const leader = (GameState.PartyManager?.getCurrentPlayer?.() ?? GameState.PartyManager?.party?.[0]) as (GameObject & { room?: AreaRoom }) | undefined;
    const current = leader?.room;
    if (current) {
      rooms.add(current);
      for (const linked of (current as AreaRoom & { linkedRoomsArray?: AreaRoom[] }).linkedRoomsArray ?? []) rooms.add(linked);
    }
    const inScope = (room: AreaRoom | undefined) => !rooms.size || (!!room && rooms.has(room));
    const lights = this.flareLights;
    lights.length = 0;
    for (const room of area.rooms ?? []) {
      if (!inScope(room)) continue;
      for (const light of (room.roomName ? this.roomLights.get(room.roomName) : undefined) ?? []) if (light.flare) lights.push(light);
    }
    for (const [object, model] of this.objects) {
      if (!model.visible || !inScope((object as GameObject & { room?: AreaRoom }).room)) continue;
      for (const light of model.lights) if (light.flare) lights.push(light);
    }
    const kept = fades && lights.map((light) => light.flareOcclusionFade);
    if (fades) for (const light of lights) light.flareOcclusionFade = fades.get(light) ?? light.flareOcclusionFade;
    computeFlareElements(lights, camera, {
      delta: this.frameDelta,
      occluded: (from, to) => sceneHitCheckSegment(area, from, to),
    }, this.lensFlares.elements);
    if (fades) lights.forEach((light, i) => { fades.set(light, light.flareOcclusionFade); light.flareOcclusionFade = kept![i]; });
    this.lensFlares.enabled = this.screenEffects.lensFlares && this.lensFlares.elements.length > 0;
  }

  private updateShadows(area: Area): void {
    const all = this.sceneLights;
    all.length = 0;
    for (const room of area.rooms ?? []) {
      const lights = room.roomName ? this.roomLights.get(room.roomName) : undefined;
      if (lights) for (const light of lights) all.push(light);
    }
    for (const model of this.objects.values()) {
      if (!model.visible) continue;
      for (const light of model.lights) all.push(light);
      for (const attachment of model.attachments) for (const light of attachment.lights) all.push(light);
    }
    this.focus.copy(GameState.lightFocus);
    // The area's own shadow opacity plays no part: the games never darken by it.
    const enabled = GameState.userShadowsEnabled !== false;
    // With no shadows wanted, surfaces draw without the shadow-receiving code at all.
    this.renderer.shadowReceivers = enabled;
    // The lighting debug knobs (lightset / the debug panel) and the graphics options.
    const maps = this.renderer.shadows;
    applyShadowTuning(maps, this.shadowSelector, { knobs: OdysseyLightingDebug.values, soft: OdysseyLightSettings.softShadows });
    const pick = enabled ? this.shadowSelector.update(this.lightPool.shadowLight, this.frameDelta) : null;
    this.shadowLights = pick ? [pick] : [];
    stageShadows(maps, pick, this.focus, OdysseyLightingDebug.values.shadowStrength);
    if (!pick || !maps.count) return;
    const reach = GameState.GameKey === GameEngineType.TSL ? SHADOW_CASTER_REACH_TSL : SHADOW_CASTER_REACH;
    for (const [object, model] of this.objects) {
      if (model.visible) model.setShadowCasting(castsShadowAt(objectLightPosition(object, model, this.lightProbe), this.focus, pick.light, reach));
    }
  }

  /**
   * Bring each drawn model's pose to the frame: the game's tick animated it;
   * world matrices, skin palettes, dangly sway, saber trails and emitters
   * follow here, once per drawn frame.
   */
  /**
   * Force Sight (TSL): the scene draws desaturated, fog turns grey, and
   * every creature's body and head glow by alignment (droids excepted) and
   * draw after the rest of the scene.
   */
  private syncForceSight(now: number): void {
    const active = (GameState.GameKey === GameEngineType.TSL && !!GameState.VideoEffectManager?.forceSightActive)
      // The grey scene is all or nothing, so a filter turns it on at half strength.
      || (!!this.picture?.videoEffect?.enableForceSight && this.picture.effectAmount >= 0.5);
    const env = this.renderer.environment;
    env.desaturate.factor = active ? FORCE_SIGHT_DESATURATION : 0;
    env.desaturate.pulse = forceSightPulse(now);
    if (active) {
      const fog = env.fog.color;
      const grey = forceSightGrey(fog.r, fog.g, fog.b);
      fog.setRGB(grey, grey, grey);
    }
    this.lensFlares.desaturate = env.desaturate.factor;
    GpuOdysseyModel.forceSightActive = active;
    if (!active) return;
    for (const [object, model] of this.objects) {
      if (!BitWise.InstanceOf(object.objectType, GameObjectType.Creature)) continue;
      const creature = object as GameObject & { goodEvil?: number; getRace?(): number };
      const glow = forceGlowColor(creature.goodEvil ?? 50);
      model.setForceGlow(creature.getRace?.() !== FORCE_SIGHT_NO_GLOW_RACE, glow.r, glow.g, glow.b, glow.a);
      model.setNonForceBlending(true);
    }
  }

  /** Emitters present when the area is first shown start already running. */
  private warmFirstView(): void {
    if (this.shownArea === this.area) return;
    for (const model of this.objects.values()) model.warmEmitters();
    for (const model of this.looseModels) model.warmEmitters();
    if (GameState.module?.readyToProcessEvents) this.shownArea = this.area;
  }

  private updateObjects(): void {
    this.warmFirstView();
    for (const [object, model] of this.objects) {
      if (!model.visible) {
        model.skipFrame();
        continue;
      }
      model.prepareFrame(this.objectDelta(object));
    }
    // Free-standing models: their owners animate most (bolts, minigame parts); the rest animate here.
    for (const model of this.looseModels) {
      if (!model.animatedByOwner) model.update(this.worldDelta);
      if (model.visible) model.prepareFrame(this.worldDelta);
    }
  }

  /** An object's animation step: frozen while paused, unless Time Stop leaves it moving. */
  private objectDelta(object: GameObject): number {
    if (!this.worldPaused) return this.frameDelta;
    return GameState.timeStopActive && GameState.timeStopExclusions?.has(object.id) ? this.frameDelta : 0;
  }

  /**
   * This frame's time in ms: the wall clock, or while recording frame by frame
   * a clock that steps {@link GpuAreaView.fixedFrameDelta} a frame, so grass,
   * weather and animated textures move as far as the game did.
   */
  private frameClock(): number {
    const step = GpuAreaView.fixedFrameDelta;
    this.renderer.fixedDelta = step;
    if (step === null) {
      if (this.steppedTime !== null) {
        // Back on the wall clock: start its deltas afresh.
        this.steppedTime = null;
        this.lastFrameTime = 0;
      }
      return performance.now();
    }
    this.steppedTime = (this.steppedTime ?? (this.lastFrameTime || performance.now())) + step * 1000;
    return this.steppedTime;
  }

  /** The game canvas's box this one was last laid over (null: placed otherwise). */
  private placedAt: DOMRect | null = null;

  private placeCanvas(): void {
    const target = GameState.canvas;
    if (!target) return;
    // A host page's panel (Forge's preview pane) can stack over the page body,
    // so the view joins that panel while it hosts the game.
    const parent = (GameState.forgePreviewHost && target.parentElement) || document.body;
    if (this.canvas.parentElement !== parent) parent.appendChild(this.canvas);
    const rect = target.getBoundingClientRect();
    const style = this.canvas.style;
    const output = GpuAreaView.outputSize;
    if (!output) {
      this.renderer.autoResize = true;
      const placed = this.placedAt;
      if (placed && placed.left === rect.left && placed.top === rect.top && placed.width === rect.width && placed.height === rect.height) return;
      this.placedAt = rect;
      style.boxShadow = '';
      style.left = `${rect.left}px`;
      style.top = `${rect.top}px`;
      style.width = `${rect.width}px`;
      style.height = `${rect.height}px`;
      return;
    }
    // The drawing size is the output's; the box keeps its shape inside the game's,
    // so the camera's aspect (read from the box) matches the frames recorded.
    this.renderer.autoResize = false;
    this.placedAt = null;
    if (this.canvas.width !== output.width) this.canvas.width = output.width;
    if (this.canvas.height !== output.height) this.canvas.height = output.height;
    const scale = Math.min(rect.width / output.width, rect.height / output.height);
    const width = output.width * scale;
    const height = output.height * scale;
    style.left = `${rect.left + (rect.width - width) / 2}px`;
    style.top = `${rect.top + (rect.height - height) / 2}px`;
    style.width = `${width}px`;
    style.height = `${height}px`;
    // Black out the rest of the window, which would otherwise show the page behind.
    style.boxShadow = '0 0 0 100vmax #000';
  }

  /** This frame's focus: a machinima take's own, else the cutscene's while the Depth of Field option is on. */
  private focusNow(): DepthOfFieldState | null {
    const take = GpuAreaView.depthOfField?.(this.camera.matrixWorld);
    if (take) return take;
    if (enhancedGraphicsValue(GameState.iniConfig, INI_DEPTH_OF_FIELD) === 0) return null;
    const look = this.cutsceneFocus.update(this.camera, performance.now() / 1000);
    return look && { ...look, amount: look.amount * effectStrength(GameState.iniConfig, INI_DEPTH_OF_FIELD_STRENGTH) };
  }

  private syncCamera(): boolean {
    const source = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!source || !(source as PerspectiveCamera).isPerspectiveCamera) return false;
    this.placeCamera(this.camera, source);
    return true;
  }

  private placeCamera(camera: GPUCamera, source: PerspectiveCamera): void {
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    if (camera.fov !== source.fov || camera.near !== source.near || camera.far !== source.far || camera.aspect !== aspect) {
      camera.fov = source.fov;
      camera.near = source.near;
      camera.far = source.far;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.setWorldMatrix(_matrix.fromArray(source.matrixWorld.elements));
  }

  private syncEnvironment(area: Area): void {
    const settings = area.renderSettings;
    const env = this.renderer.environment;
    env.clearColor.copy(settings.clearColor);
    env.fog.enabled = settings.fog.enabled;
    env.fog.color.copy(settings.fog.color);
    env.fog.near = settings.fog.near;
    env.fog.far = settings.fog.far;
    env.volumetricFog.enabled = volumetricFogEnabled(GameState.iniConfig);
    // The Anti Aliasing graphics option; applies as soon as the menu saves it.
    this.renderer.sampleCount = antiAliasSampleCount(GameState.iniConfig);
    // The Enhanced Water graphics option swaps every water material in place.
    setEnhancedWater(enhancedWaterEnabled(GameState.iniConfig));
    setWaterRefraction(waterRefractionEnabled(GameState.iniConfig));
    setWaterFoam(waterFoamEnabled(GameState.iniConfig));
    this.textures.setBeamingAlpha(settings.beamingAlpha);
    const lighting = settings.lighting;
    // Models in menus stand in the ambient light of the area last drawn.
    guiAmbient.copy(lighting.ambient);
    env.ambientColor.setRGB(
      lighting.ambient.r + lighting.sunAmbient.r,
      lighting.ambient.g + lighting.sunAmbient.g,
      lighting.ambient.b + lighting.sunAmbient.b,
    );
    const sun = lighting.sunColor;
    env.sun.enabled = sun.r > 0 || sun.g > 0 || sun.b > 0;
    env.sun.color.copy(sun);
    env.sun.direction.copy(lighting.sunDirection);
    // Probes show the room as lit and fogged when captured: capture again when that changes.
    if (probeLightingChanged(env, this.probeLighting)) this.probes.invalidate();
    this.syncScreenSpace();
  }

  /** Ambient occlusion, contact shadows and reflections from the Enhanced Graphics options. */
  private syncScreenSpace(): void {
    const ini = GameState.iniConfig;
    const screenSpace = this.screenSpace;
    screenSpace.apply({
      ambientOcclusion: enhancedGraphicsValue(ini, INI_AMBIENT_OCCLUSION) > 0,
      contactShadows: enhancedGraphicsValue(ini, INI_CONTACT_SHADOWS) > 0,
      reflections: enhancedGraphicsValue(ini, INI_SCREEN_SPACE_REFLECTIONS) > 0,
      temporalNoise: enhancedGraphicsValue(ini, INI_TEMPORAL_AA) > 0 && !this.captureTarget,
    });
    // Contact shadows reach toward the sun, or straight up indoors.
    const sun = this.renderer.environment.sun;
    if (sun.enabled) screenSpace.lightDirection.copy(sun.direction);
    else screenSpace.lightDirection.set(0, 0, 1);
    this.renderer.sceneNormals = screenSpace.enabled;
    this.probes.enabled = enhancedGraphicsValue(ini, INI_REFLECTION_PROBES) > 0;
    this.planar.enabled = enhancedGraphicsValue(ini, INI_WATER_REFLECTIONS) > 0;
    this.planar.glassPlanes = GLASS_REFLECTION_PLANES[enhancedGraphicsValue(ini, INI_GLASS_REFLECTIONS)] ?? 0;
    this.planar.undersides = REFLECTION_UNDERSIDE_MODES[enhancedGraphicsValue(ini, INI_REFLECTION_UNDERSIDES)] ?? 'off';
    // Sea floors laid on the water draw under it only with reflections on.
    this.waterUnderlays.enabled = this.planar.enabled;
    this.toneMapping.apply(enhancedGraphicsValue(ini, INI_TONE_MAPPING), enhancedGraphicsValue(ini, INI_AUTO_EXPOSURE) > 0);
    this.toneMapping.delta = this.frameDelta;
    this.temporalAA.enabled = enhancedGraphicsValue(ini, INI_TEMPORAL_AA) > 0 && !this.captureTarget;
  }
}

/** A room's walkable face centres in world space (where reflection probes stand). */
function roomFloor(room: AreaRoom): Vector3[] {
  const wok = room.collisionManager?.walkmesh;
  if (!wok?.walkableFaces?.length) return [];
  const matrix = wok.matrixWorld;
  return wok.walkableFaces.filter((face) => face.centroid).map((face) => face.centroid.clone().applyMatrix4(matrix));
}
