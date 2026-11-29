import { PerspectiveCamera } from "@gpu/scene/Camera";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { GPUCamera, GPUContext, Group, Renderer, Scene, Texture, TextureUsage, type RenderStats } from "@gpu";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import type { Area } from "@engine/module/Area";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import type { GameObject } from "@engine/module/GameObject";
import { buildGpuModel, registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { GpuOdysseyModel, type GpuOdysseyLight, type GpuOdysseyModelOptions } from "@engine/render/gpu/GpuOdysseyModel";
import { applyShadowTuning, GpuShadowSelector, stageShadows } from "@engine/render/gpu/GpuShadowLights";
import { collectStaticModelLights, selectObjectLights, stageLights, type StagedLight } from "@engine/render/gpu/GpuSceneLights";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import { GpuGrass, GpuGrassGusts, GpuGrassTrample, registerGrassShader } from "@engine/render/gpu/GpuGrass";
import { GpuParticleSystem, registerParticleShader, type ParticleChunk } from "@engine/render/gpu/GpuParticles";
import { GpuWeather } from "@engine/render/gpu/GpuWeather";
import { layoutRoomGrass } from "@engine/managers/grass/grassPlacement";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { isAnimation2DAFlagSet } from "@engine/module/animation/animation2daFlag";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { GpuBloom } from "@engine/render/gpu/GpuBloom";
import { GpuVideoEffects, type VideoEffectState } from "@engine/render/gpu/GpuVideoEffects";
import { GpuSpeedBlur } from "@engine/render/gpu/GpuSpeedBlur";
import { GpuOverbrighten } from "@engine/render/gpu/GpuOverbrighten";
import { GpuLensFlares, computeFlareElements, type FlareLight } from "@engine/render/gpu/GpuLensFlares";
import { sceneHitCheckSegment } from "@engine/render/scene-hit-check";
import { GpuGuiRenderer } from "@engine/render/gpu/GpuGuiRenderer";
import { GpuGuiTargets } from "@engine/render/gpu/GpuGuiTargets";
import type { GuiSceneNode, GuiWorldSprites } from "@engine/render/gpu/GpuGuiDrawList";
import { GpuAspectMask } from "@engine/render/gpu/GpuAspectMask";
import { GpuMovie } from "@engine/render/gpu/GpuMovie";
import { GpuMiniGameVisuals, type MiniGameSceneNode } from "@engine/render/gpu/GpuMiniGameVisuals";
import { createNoiseDistortionTexture } from "@engine/render/gpu/GpuDistortionTexture";
import { resolveMiniGameAspectMaskPass } from "@engine/render/shaders/pass/MiniGameAspectMaskGates";
import { MotionBlurController } from "@engine/render/MotionBlurController";
import { frameBufferEffectsEnabled, resolveAlwaysOnFrameBufferPasses, resolveSpeedBlurPass } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import { GpuEffectVisuals, type EffectGroupLike, type SpellCastLike } from "@engine/render/gpu/GpuEffectVisuals";
import { animatedRoomNodes, roomHasEmitters } from "@engine/render/gpu/GpuRoomAnimation";
import { GpuDebugLines } from "@engine/render/gpu/GpuDebugLines";
import { GpuMarkers } from "@engine/render/gpu/GpuMarkers";
import { debugSolidMarkers, isDebugSolid } from "@engine/render/gpu/GpuDebugSolids";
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
const _quaternion = new Quaternion();
const _unit = new Vector3(1, 1, 1);

/** What a creature's render model is assembled from (game data, no render state). */
interface CreatureParts {
  body: string;
  bodyTexture?: string;
  head?: string;
  headTexture?: string;
  rhand?: string;
  lhand?: string;
  helm?: string;
  /** appearance.2da ENVMAP for the body ("DEFAULT" when blank). */
  bodyEnvMap: string;
  /** baseitems PartEnvMap per equipped model. */
  rhandEnvMap?: boolean;
  lhandEnvMap?: boolean;
  helmEnvMap?: boolean;
  hologram: boolean;
}

interface EquipmentLike { getModelResRef?(): string; baseItem?: { partEnvMap?: boolean }; poweredDesired?: boolean }

function creatureParts(object: GameObject): CreatureParts | null {
  const creature = object as GameObject & {
    bodyModel?: string; bodyTexture?: string; headModel?: string; headTexture?: string;
    equipment?: Record<string, EquipmentLike | undefined>;
    creatureAppearance?: { envmap?: string }; isHologram?: boolean | number;
  };
  if (!creature.bodyModel) return null;
  const item = (slot: string): string | undefined => {
    const resref = creature.equipment?.[slot]?.getModelResRef?.();
    return resref && resref !== 'i_null' ? resref : undefined;
  };
  return {
    body: creature.bodyModel,
    bodyTexture: creature.bodyTexture || undefined,
    head: creature.headModel || undefined,
    headTexture: creature.headTexture || undefined,
    rhand: item('RIGHTHAND'),
    lhand: item('LEFTHAND'),
    helm: item('HEAD'),
    bodyEnvMap: creature.creatureAppearance?.envmap || 'DEFAULT',
    rhandEnvMap: !!creature.equipment?.RIGHTHAND?.baseItem?.partEnvMap,
    lhandEnvMap: !!creature.equipment?.LEFTHAND?.baseItem?.partEnvMap,
    helmEnvMap: !!creature.equipment?.HEAD?.baseItem?.partEnvMap,
    hologram: !!creature.isHologram,
  };
}

function partsKey(parts: CreatureParts | null): string {
  return parts ? [parts.body, parts.bodyTexture, parts.head, parts.headTexture, parts.rhand, parts.lhand, parts.helm, parts.bodyEnvMap, parts.hologram].join('|') : '';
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
 * Toggle from devtools: `KotOR.GpuAreaView.enable()` / `.disable()`, and
 * `view.opacity` to compare against the three.js frame.
 */
export class GpuAreaView {
  static instance: GpuAreaView | null = null;
  /** While capturing: draw into this instead of the canvas. */
  private captureTarget: Texture | null = null;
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
  /** Runtime lightmaps baked into placeables (ambient, sun, static lights). */
  private readonly placeableLightmaps: GpuPlaceableLightmaps;
  /** Models whose textures are bound (a bake must see their final materials). */
  private readonly readyModels = new WeakSet<GpuOdysseyModel>();
  /** The game animation run each model last started a clip for. */
  private readonly mirroredRuns = new WeakMap<GpuOdysseyModel, object>();
  /** Each room's grass (ARE grass over its grass faces). */
  private readonly grass = new Map<string, GpuGrass>();
  private trample: GpuGrassTrample | null = null;
  private grassGusts: GpuGrassGusts | null = null;
  private staged: StagedLight[] = [];
  private readonly shadowSelector = new GpuShadowSelector();
  private readonly sceneLights: GpuOdysseyLight[] = [];
  private readonly focus = new Vector3();
  private readonly lightProbe = new Vector3();
  private readonly building = new Set<string>();
  /** Placeables, doors and creatures with their native models. */
  private readonly objects = new Map<GameObject, GpuOdysseyModel>();
  private readonly buildingObjects = new Set<GameObject>();
  /** Creature part list each built model came from; a change rebuilds it. */
  private readonly objectParts = new Map<GameObject, string>();
  /** Weapon models in a creature's hands with the items they show (lightsaber power state). */
  private readonly weapons = new Map<GameObject, { model: GpuOdysseyModel; slot: 'RIGHTHAND' | 'LEFTHAND' }[]>();
  /** Overlay clip each model was last told to play. */
  private readonly overlays = new WeakMap<GpuOdysseyModel, string>();
  /** Particle simulation every emitter joins (a renderer compute job). */
  private readonly particles: GpuParticleSystem;
  /** Odyssey convolution bloom over the scene. */
  private readonly bloom: GpuBloom;
  /** Force Speed / swoop accumulation blur (runs first, before bloom). */
  private readonly speedBlur: GpuSpeedBlur;
  private readonly overbrighten: GpuOverbrighten;
  /** Swoop / turret models (tracks, racers, guns, obstacles, camera HUD). */
  private readonly miniGame: GpuMiniGameVisuals;
  /** Regular objects' game models, which the minigame walk skips. */
  private readonly objectModels = new Set<unknown>();
  /** Swoop / turret 4:3 bars (last before the GUI). */
  private readonly aspectMask: GpuAspectMask;
  /** The game GUI, drawn last over the frame. */
  private readonly gui: GpuGuiRenderer;
  private readonly guiTargets: GpuGuiTargets;
  /** GUI 3D views drawn natively, by texture name, with the frame each was last shown. */
  /** GUI alpha masks (map fog) uploaded as r8 textures, with the revision uploaded. */
  private readonly guiProjection = new Matrix4();
  private readonly guiView = new Matrix4();
  /** Lens flares of the lights around the party leader (after the video effects). */
  private readonly lensFlares: GpuLensFlares;
  private readonly flareLights: FlareLight[] = [];
  private readonly flareRooms = new Set<AreaRoom>();
  /** Film grade / noise, clairvoyance and fury (videoeffects.2da). */
  private readonly videoEffects: GpuVideoEffects;
  /** Screen textures the video effects sample, by resref (null while loading or missing). */
  private readonly screenTextures = new Map<string, Texture | null>();
  /** The install's distortiontex (the dream and fury warps skip without it, unlike force distortion's noise stand-in). */
  private distortionMap: Texture | null = null;
  /** Game effect models (impact VFX, beams) on their hosts. */
  private readonly effects: GpuEffectVisuals;
  private readonly particleChunks = new Map<string, Promise<ParticleChunk | null>>();
  /** Each room's live model (loop clips, dangly meshes, emitters), when it has moving parts. */
  private readonly roomAnimators = new Map<string, GpuOdysseyModel>();
  private frameDelta = 0;
  /** Seconds the world advanced this frame: the frame's time, or 0 while the game is paused. */
  private worldDelta = 0;
  private worldPaused = false;
  private area: Area | null = null;
  private frameHandle = 0;
  private lastFrameTime = 0;
  private disposed = false;
  /** Room walkmeshes in the particle collision world (rebuilt when more load). */
  private collisionWalkmeshes = 0;

  private constructor(readonly canvas: HTMLCanvasElement, readonly gpu: GPUContext) {
    // Hidden models (VIS-culled creatures) skip their matrix walk until shown.
    this.renderer = new Renderer(gpu, { autoResize: true, visibleMatricesOnly: true });
    registerOdysseyShaders(this.renderer.shaders);
    registerGrassShader(this.renderer.shaders);
    registerParticleShader(this.renderer.shaders);
    this.particles = new GpuParticleSystem(gpu.device, this.renderer.shaders.composer);
    this.particles.chunkLoader = (resref) => this.loadParticleChunk(resref);
    this.particles.environment.onBlast = (position, radius, length) => GameState.windManager?.addPointSourceWind(position, radius, length, 1.0);
    this.renderer.computeJobs.add(this.particles);
    this.speedBlur = new GpuSpeedBlur(gpu.device);
    this.renderer.postEffects.push(this.speedBlur);
    // The minigame camera HUD draws after speed blur, before bloom.
    this.renderer.postEffects.push(this.renderer.overlay);
    // Overbrighten (debug visualisation) sits between the HUD and bloom.
    this.overbrighten = new GpuOverbrighten(gpu.device);
    this.renderer.postEffects.push(this.overbrighten);
    this.bloom = new GpuBloom(gpu.device);
    this.renderer.postEffects.push(this.bloom);
    this.videoEffects = new GpuVideoEffects(gpu.device);
    this.renderer.postEffects.push(this.videoEffects);
    this.lensFlares = new GpuLensFlares(gpu.device);
    this.lensFlares.textureFor = (name) => this.screenTexture(name);
    this.renderer.postEffects.push(this.lensFlares);
    this.aspectMask = new GpuAspectMask(gpu.device);
    this.renderer.postEffects.push(this.aspectMask);
    this.gui = new GpuGuiRenderer(gpu.device);
    this.gui.textureFor = (name) => this.guiTargets.texture(name);
    this.gui.additiveFor = (texture) => this.textures.isAdditive(texture);
    this.renderer.postEffects.push(this.gui);
    this.movie = new GpuMovie(gpu.device);
    this.renderer.postEffects.push(this.movie);
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    this.guiTargets = new GpuGuiTargets(this.gpu, this.textures, (name) => this.screenTexture(name));
    this.debugLines = new GpuDebugLines(this.scene);
    this.debugSolids = new GpuMarkers(this.scene, (geometry) => this.renderer.geometries.delete(geometry));
    this.debugWalkmeshes = new GpuWalkmeshes(this.scene);
    this.placeableLightmaps = new GpuPlaceableLightmaps(gpu.device);
    this.weather = new GpuWeather(this.scene, this.textures, this.particles, loadMdl);
    this.effects = new GpuEffectVisuals(this.textures, this.particles, this.scene);
    this.miniGame = new GpuMiniGameVisuals(this.textures, this.particles, this.scene);
    this.renderer.visibleBundleGroups = new Set();
    void this.loadDistortionTexture();
  }

  /** This frame's GUI from the game's GUI scene, seen through the GUI camera. */
  private syncGui(withWorldSprites = false): void {
    const camera = GameState.camera_gui;
    if (!camera) return;
    camera.updateMatrixWorld();
    const viewProjection = this.guiProjection.fromArray(camera.projectionMatrix.elements)
      .multiply(this.guiView.fromArray(camera.matrixWorldInverse.elements));
    const cursor = GameState.CursorManager;
    let world: GuiWorldSprites | undefined;
    if (withWorldSprites) {
      // Floating combat text and object labels, then the target reticles over them.
      const nodes = TextSprite3D.visibleTextMeshes(GameState.scene) as unknown as GuiSceneNode[];
      if (cursor?.reticle) nodes.push(cursor.reticle as unknown as GuiSceneNode, cursor.reticle2 as unknown as GuiSceneNode);
      if (nodes.length) world = { nodes, view: this.camera.viewMatrix.elements, projection: this.camera.projectionMatrix.elements };
    }
    const legal = GameState.LegalScreenManager;
    const root = legal?.active ? legal.scene : GameState.scene_gui;
    this.gui.update(root as unknown as GuiSceneNode, viewProjection.elements, world);
    this.guiTargets.render(this.gui, this.frameDelta);
  }

  /** Minigame models while a swoop / turret game runs, and its 4:3 mask. */
  private syncMiniGame(area: Area): void {
    const game = area.miniGame;
    this.aspectMask.enabled = resolveMiniGameAspectMaskPass({ engineMode: GameState.Mode, hasMiniGame: !!game, miniGameType: game?.type });
    const models = this.objectModels;
    models.clear();
    if (game) for (const object of this.objects.keys()) if (object.model) models.add(object.model);
    const root = game ? GameState.group?.creatures as unknown as MiniGameSceneNode : undefined;
    this.miniGame.sync(root, game?.player?.camera, models, this.worldDelta);
  }

  /** Speed blur follows SWMG_SetSpeedBlurEffect / Force Speed, its ratio the runner's speed. */
  private syncSpeedBlur(): void {
    MotionBlurController.syncMotionBlurRatio();
    this.speedBlur.ratio = MotionBlurController.speedBlurRatio;
    this.speedBlur.enabled = resolveSpeedBlurPass({
      frameBufferIniEnabled: frameBufferEffectsEnabled(GameState.iniConfig),
      enableSpeedBlur: MotionBlurController.speedBlurEnabled,
    });
  }

  /** The active video effect, with the noise / fury textures it samples (loaded on first use). */
  private syncVideoEffects(): void {
    const manager = GameState.VideoEffectManager;
    const effect = frameBufferEffectsEnabled(GameState.iniConfig) ? (manager?.videoEffect as unknown as VideoEffectState & { furyLevel?: number } | undefined) : undefined;
    const fx = this.videoEffects;
    fx.effect = effect ?? null;
    fx.noiseTexture = effect?.enableScanNoise ? this.screenTexture('filmnoisetex') : null;
    const level = Math.max(1, Math.min(3, (manager?.furyLevel || effect?.furyLevel || 1) | 0));
    fx.furyTexture = effect?.enableFury ? this.screenTexture(`fx_fury0${level}`) : null;
    fx.distortionTexture = this.distortionMap;
    fx.update(this.frameDelta);
  }

  private screenTexture(name: string): Texture | null {
    if (this.screenTextures.has(name)) return this.screenTextures.get(name)!;
    this.screenTextures.set(name, null);
    void this.textures.load(name).then((entry) => {
      if (!this.disposed && entry) this.screenTextures.set(name, entry.uploaded.texture);
    }).catch(() => {});
    return null;
  }

  /** The game's screen distortion map (distortiontex), or tiling noise when the install has none. */
  private async loadDistortionTexture(): Promise<void> {
    const entry = await this.textures.load('distortiontex').catch((): null => null);
    if (this.disposed) return;
    this.distortionMap = entry?.uploaded.texture ?? null;
    this.renderer.environment.distortion.texture = this.distortionMap ?? createNoiseDistortionTexture(this.gpu.device);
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
    const canvas = document.createElement('canvas');
    canvas.dataset.gpuAreaView = '';
    const style = canvas.style;
    style.position = 'fixed';
    style.pointerEvents = 'none';
    style.zIndex = '1';
    document.body.appendChild(canvas);
    const gpu = await GPUContext.create(canvas, { alphaMode: 'opaque' });
    const view = new GpuAreaView(canvas, gpu);
    GpuAreaView.instance = view;
    if (options.loop !== false) view.loop();
    return view;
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
    while (this.building.size || this.buildingObjects.size) await new Promise((r) => setTimeout(r, 50));
    await this.renderer.whenPipelinesReady();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.effects.clear();
    this.miniGame.clear();
    this.particles.collision.dispose();
    this.particles.pointWind.dispose();
    this.renderer.dispose();
    this.trample?.dispose();
    this.grassGusts?.dispose();
    this.speedBlur.dispose();
    this.overbrighten.dispose();
    this.bloom.dispose();
    this.videoEffects.dispose();
    this.lensFlares.dispose();
    this.aspectMask.dispose();
    this.gui.dispose();
    this.movie.dispose();
    this.guiTargets.dispose();
    this.textures.dispose();
    this.gpu.dispose();
    this.canvas.remove();
  }

  /** Draw one frame now (also driven by requestAnimationFrame). */
  frame(): void {
    // The graphics options' anisotropy, on world and lightmap textures.
    this.renderer.anisotropy = TextureLoader.Anisotropy;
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
    this.syncEnvironment(area);
    // Convolution bloom is always on in rooms while frame buffer effects are; overbrighten only while visualised.
    const passes = resolveAlwaysOnFrameBufferPasses({
      frameBufferIniEnabled: frameBufferEffectsEnabled(GameState.iniConfig),
      roomedArea: (area.rooms?.length ?? 0) > 0,
      visualizeOverbrighten: !!GameState.VideoEffectManager?.debugVisualizeOverbrighten,
      visualizeConvolution: true,
    });
    this.bloom.enabled = passes.convolution;
    this.overbrighten.enabled = passes.overbrighten;
    const now = performance.now();
    this.frameDelta = this.lastFrameTime ? (now - this.lastFrameTime) / 1000 : 0;
    this.lastFrameTime = now;
    // Paused (or under a modal) the world holds still, as the module's paused tick does.
    this.worldPaused = GameState.State === EngineState.PAUSED || (GameState.MenuManager?.activeModals?.length ?? 0) > 0;
    this.worldDelta = this.worldPaused ? 0 : this.frameDelta;
    this.renderer.timeScale = this.worldPaused ? 0 : 1;
    this.syncSpeedBlur();
    this.syncVideoEffects();
    this.syncParticleEnvironment();
    this.updateObjects();
    this.effects.sync(this.objects, GameState.group?.effects as unknown as EffectGroupLike | undefined, this.worldDelta, area.spellInstances as unknown as SpellCastLike[]);
    this.syncMiniGame(area);
    this.updateRoomAnimators(area);
    this.weather.update(area.weather?.visual, this.worldDelta);
    this.updateLights(area);
    this.updatePlaceableLightmaps(area);
    this.updateLensFlares(area);
    this.updateGrass(area);
    this.textures.updateAnimations(this.worldDelta);
    this.textures.refreshLightmapBindings();
    this.syncDebugLines();
    this.syncGui(true);
    this.renderer.render(this.scene, this.camera, this.captureTarget ?? undefined);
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
    for (const set of GameState.lightManager?.gizmoLines() ?? []) this.debugLines.builder.lines(set);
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
    this.videoEffects.enabled = false;
    this.lensFlares.enabled = false;
    this.aspectMask.enabled = false;
    this.gui.enabled = false;
    this.lastFrameTime = 0;
    this.syncCamera();
    this.renderer.render(this.movieScene, this.camera);
  }

  /** Menus and loading screens with no area: just the GUI over black. */
  private frameWithoutArea(): void {
    this.placeCanvas();
    this.renderer.environment.clearColor.setRGB(0, 0, 0);
    this.renderer.environment.fog.enabled = false;
    this.bloom.enabled = false;
    this.overbrighten.enabled = false;
    this.speedBlur.enabled = false;
    this.videoEffects.enabled = false;
    this.lensFlares.enabled = false;
    this.aspectMask.enabled = false;
    const now = performance.now();
    this.frameDelta = this.lastFrameTime ? Math.min((now - this.lastFrameTime) / 1000, 0.1) : 0;
    this.lastFrameTime = now;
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
    for (const group of this.rooms.values()) this.scene.remove(group);
    for (const group of this.objects.values()) {
      this.scene.remove(group);
      group.disposeEmitters();
    }
    this.effects.clear();
    this.miniGame.clear();
    this.weather.clear();
    this.particles.disposeAll();
    this.particles.collision.clear();
    this.collisionWalkmeshes = 0;
    for (const model of this.roomAnimators.values()) {
      this.scene.remove(model);
      model.disposeEmitters();
    }
    this.roomAnimators.clear();
    for (const grass of this.grass.values()) this.scene.remove(grass.group);
    this.grass.clear();
    this.rooms.clear();
    this.roomLights.clear();
    this.placeableLightmaps.clear();
    this.shadowSelector.clear();
    this.textures.clearUVAnimations();
    this.textures.defaultEnvMap = area?.defaultEnvMap ?? '';
    // Dirt overlays are a TSL feature; KotOR has no dirt textures.
    this.textures.setDirt(area && GameState.GameKey === GameEngineType.TSL ? area.dirt : null);
    this.objects.clear();
    this.weapons.clear();
    this.objectParts.clear();
    this.area = area;
  }

  /** Put the area's room walkmeshes (floors and walls) on the GPU for bouncing particles. */
  private syncCollision(area: Area): void {
    const walkmeshes = [];
    for (const room of area.rooms ?? []) {
      const wok = room.collisionManager?.walkmesh;
      if (wok?.faces?.length) walkmeshes.push(wok);
    }
    if (walkmeshes.length === this.collisionWalkmeshes) return;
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
      if (this.rooms.has(name) || this.building.has(name)) continue;
      const source = room.model?.sourceModel;
      if (!source) continue;
      this.building.add(name);
      void this.buildRoom(room, name).finally(() => this.building.delete(name));
    }
  }

  private async buildRoom(room: AreaRoom, name: string): Promise<void> {
    const source = room.model.sourceModel;
    const animated = animatedRoomNodes(source);
    const exclude = (node: OdysseyModelNode): boolean => animated.has((node.name ?? '').toLowerCase());
    const group = await buildGpuModel(source, { textures: this.textures, static: true, bundleGroup: name, receiveShadow: true, exclude });
    if (this.disposed || this.area !== GameState.module?.area) return;
    group.name = name;
    group.position.copy(room.position);
    this.scene.add(group);
    group.updateMatrixWorld(true);
    this.rooms.set(name, group);
    this.roomLights.set(name, collectStaticModelLights(room.model.sourceModel, room.position));
    await this.buildRoomAnimator(room, name, source, animated);
    await this.buildGrass(room, name);
  }

  /** A chunk emitter's model, built once per resref: its first textured mesh. */
  private loadParticleChunk(resref: string): Promise<ParticleChunk | null> {
    let chunk = this.particleChunks.get(resref);
    if (!chunk) {
      chunk = loadMdl(resref).then(async (mdl): Promise<ParticleChunk | null> => {
        if (!mdl) return null;
        const model = await GpuOdysseyModel.create(mdl, this.textures);
        await model.ready;
        const mesh = model.meshes.find((m) => m.material.textures.has('map'));
        return mesh ? { geometry: mesh.geometry, texture: mesh.material.textures.get('map')! } : null;
      });
      this.particleChunks.set(resref, chunk);
    }
    return chunk;
  }

  /**
   * A room's moving parts on a live model: meshes its loop clips keyframe
   * (and dangly ones), with every emitter. The static bundle has the rest;
   * the live model's copies of those stay hidden.
   */
  private async buildRoomAnimator(room: AreaRoom, name: string, source: OdysseyModel, animated: ReadonlySet<string>): Promise<void> {
    if (!animated.size && !roomHasEmitters(source)) return;
    const model = await GpuOdysseyModel.create(source, this.textures, { static: true, receiveShadow: true, particles: this.particles });
    if (this.disposed || this.area !== GameState.module?.area) {
      model.disposeEmitters();
      return;
    }
    for (const mesh of model.meshes) {
      const node = mesh.userData.odysseyModelNode as OdysseyModelNode | undefined;
      if (!animated.has((node?.name ?? '').toLowerCase())) mesh.visible = false;
    }
    model.animLoops = model.animations.filter((clip) => (clip.name ?? '').toLowerCase().includes('animloop'));
    model.wind = (position, dt) => GameState.windManager?.getGlobalWind(position, dt) ?? { x: 0, y: 0, z: 0 };
    model.name = name;
    model.position.copy(room.position);
    this.scene.add(model);
    this.roomAnimators.set(name, model);
  }

  /** Animate rooms VIS shows (hidden rooms pause), with any PlayRoomAnimation loop. */
  private updateRoomAnimators(area: Area): void {
    if (!this.roomAnimators.size) return;
    for (const room of area.rooms ?? []) {
      const model = room.roomName ? this.roomAnimators.get(room.roomName) : undefined;
      if (!model) continue;
      model.visible = !!room.model?.visible;
      if (!model.visible) continue;
      const script = room.scriptAnimation;
      if (script && model.getOverlayName()?.toLowerCase() !== script) model.playOverlay(script, true);
      model.update(this.worldDelta);
    }
  }

  private syncParticleEnvironment(): void {
    const env = this.particles.environment;
    env.cameraPosition!.copy(this.camera.position);
    env.windLevel = GameState.windManager?.windLevel ?? 0;
    this.particles.setPointWinds(GameState.windManager?.pointSourceWinds ?? []);
    const ambient = GameState.ambientColor;
    env.ambient = ambient ? { r: ambient.r, g: ambient.g, b: ambient.b } : { r: 1, g: 1, b: 1 };
  }

  /** Grow the area's ARE grass over the room's grass faces. */
  private async buildGrass(room: AreaRoom, name: string): Promise<void> {
    const area = room.area;
    const look = area?.grass;
    if (!look) return;
    const layout = layoutRoomGrass(room, look, findAabbNode(room.model.sourceModel.rootNode));
    if (!layout) return;
    const field = GameState.grassManager?.trample;
    if (field && !this.trample) this.trample = new GpuGrassTrample(this.gpu.device, field.size);
    this.grassGusts ??= new GpuGrassGusts(this.gpu.device);
    const grass = await GpuGrass.create(layout, look, this.textures, this.trample, this.grassGusts);
    if (!grass || this.disposed || this.area !== GameState.module?.area) return;
    grass.group.name = `grass_${name}`;
    this.scene.add(grass.group);
    grass.group.updateMatrixWorld(true);
    this.grass.set(name, grass);
  }

  /** Grass LOD, wind and trample for the rooms VIS shows. */
  private updateGrass(area: Area): void {
    if (!this.grass.size) return;
    const field = GameState.grassManager?.trample;
    if (field && this.trample) this.trample.sync(field.pixels, field.version);
    this.grassGusts?.update(GameState.windManager?.pointSourceWinds ?? [], this.camera.position);
    const wind = GameState.windManager?.globalWind ?? { x: 0, y: 0, z: 0 };
    const camera = this.camera.position;
    for (const room of area.rooms ?? []) {
      const grass = room.roomName ? this.grass.get(room.roomName) : undefined;
      if (!grass) continue;
      grass.group.visible = !!room.model?.visible;
      if (grass.group.visible) grass.update(camera, wind, field && this.trample ? field.window : null);
    }
  }

  /** Build a native model for each placeable, door and creature; drop ones that left the area. */
  private syncObjects(area: Area): void {
    const live = new Set<GameObject>();
    const sources = [...(area.placeables ?? []), ...(area.doors ?? []), ...(area.creatures ?? []), ...(GameState.PartyManager?.party ?? [])] as GameObject[];
    for (const object of sources) {
      const source = object?.model?.sourceModel;
      if (!source || live.has(object)) continue;
      live.add(object);
      if (this.buildingObjects.has(object)) continue;
      const built = this.objects.get(object);
      if (built && this.objectParts.get(object) === partsKey(creatureParts(object))) {
        built.setForceShield((object as GameObject & { forceShieldTexture?: string }).forceShieldTexture ?? '');
        continue;
      }
      this.buildingObjects.add(object);
      void this.buildObject(object).finally(() => this.buildingObjects.delete(object));
    }
    for (const [object, model] of this.objects) {
      if (live.has(object)) continue;
      this.scene.remove(model);
      model.disposeEmitters();
      this.objects.delete(object);
      this.objectParts.delete(object);
      this.weapons.delete(object);
    }
  }

  private async buildObject(object: GameObject): Promise<void> {
    const parts = creatureParts(object);
    const weapons: { model: GpuOdysseyModel; slot: 'RIGHTHAND' | 'LEFTHAND' }[] = [];
    const model = parts ? await this.buildCreature(parts, weapons) : await GpuOdysseyModel.create(object.model.sourceModel, this.textures, { ...this.lightingOptions(object), particles: this.particles });
    if (!model || this.disposed || this.area !== GameState.module?.area) return;
    model.matrixAutoUpdate = false;
    model.wind = (position, dt) => GameState.windManager?.getGlobalWind(position, dt) ?? { x: 0, y: 0, z: 0 };
    const previous = this.objects.get(object);
    if (previous) {
      this.scene.remove(previous);
      previous.disposeEmitters();
    }
    this.scene.add(model);
    this.objects.set(object, model);
    void model.ready.then(() => this.readyModels.add(model));
    this.objectParts.set(object, partsKey(parts));
    this.weapons.set(object, weapons);
  }

  /** Body with its texture variation, the head under the headhook, weapons in the hands and the helmet on the head. */
  private async buildCreature(parts: CreatureParts, weapons: { model: GpuOdysseyModel; slot: 'RIGHTHAND' | 'LEFTHAND' }[] = []): Promise<GpuOdysseyModel | null> {
    const [bodyMdl, headMdl, rhandMdl, lhandMdl, helmMdl] = await Promise.all([
      loadMdl(parts.body), loadMdl(parts.head), loadMdl(parts.rhand), loadMdl(parts.lhand), loadMdl(parts.helm),
    ]);
    if (!bodyMdl) return null;
    const textures = this.textures;
    const hologram = parts.hologram;
    const item = (envMap: boolean | undefined): GpuOdysseyModelOptions => ({ lighting: true, castShadow: true, hologram, envMapOverride: envMap ? 'DEFAULT' : undefined, particles: this.particles });
    const [body, head, rhand, lhand, helm] = await Promise.all([
      GpuOdysseyModel.create(bodyMdl, textures, { textureVar: parts.bodyTexture, castShadow: true, hologram, envMapOverride: parts.bodyEnvMap, particles: this.particles }),
      headMdl ? GpuOdysseyModel.create(headMdl, textures, { textureVar: parts.headTexture, castShadow: true, hologram, particles: this.particles }) : undefined,
      rhandMdl ? GpuOdysseyModel.create(rhandMdl, textures, item(parts.rhandEnvMap)) : undefined,
      lhandMdl ? GpuOdysseyModel.create(lhandMdl, textures, item(parts.lhandEnvMap)) : undefined,
      helmMdl ? GpuOdysseyModel.create(helmMdl, textures, item(parts.helmEnvMap)) : undefined,
    ]);
    if (head) body.attachHead(head);
    for (const [hook, weapon, slot] of [['rhand', rhand, 'RIGHTHAND'], ['lhand', lhand, 'LEFTHAND']] as const) {
      if (weapon && body.attachToHook(hook, weapon)) {
        weapon.playAnimation('off', true);
        weapons.push({ model: weapon, slot });
      }
    }
    if (helm) body.attachToHook('gogglehook', helm, head ?? body);
    return body;
  }

  /**
   * Placeables are always lit and cast shadows; doors follow their meshes'
   * flags, are unlit when static and receive shadows; creatures cast them.
   * Both honour the object's UseTweakColor.
   */
  private lightingOptions(object: GameObject): GpuOdysseyModelOptions {
    const area = this.area;
    const useTweakColor = !!object.useTweakColor;
    if (area?.placeables?.includes(object as never)) return { lighting: true, castShadow: true, useTweakColor };
    if (area?.doors?.includes(object as never)) return { castShadow: false, receiveShadow: true, static: !!(object as GameObject & { static?: boolean }).static, useTweakColor };
    return { castShadow: true };
  }

  /**
   * Stage room lights, then object lights, into the frame's light buffer and
   * give each object the first three that reach it; then pick the shadow
   * lights around the party leader.
   */
  private updateLights(area: Area): void {
    const buffer = this.renderer.lights;
    buffer.begin();
    const staged = this.staged;
    staged.length = 0;
    for (const room of area.rooms ?? []) {
      const lights = room.roomName ? this.roomLights.get(room.roomName) : undefined;
      if (lights) stageLights(buffer, lights, staged);
    }
    for (const model of this.objects.values()) {
      if (!model.visible) continue;
      stageLights(buffer, model.lights, staged);
      for (const attachment of model.attachments) stageLights(buffer, attachment.lights, staged);
    }
    // Minigame models (swoop bike, track obstacles, enemies) light from their own pose.
    const miniGame = [...this.miniGame.litModels()];
    for (const model of miniGame) {
      if (!model.visible) continue;
      stageLights(buffer, model.lights, staged);
      for (const attachment of model.attachments) stageLights(buffer, attachment.lights, staged);
    }
    for (const [object, model] of this.objects) {
      const indices = selectObjectLights(staged, object.position, []);
      model.setLights(indices.length ? indices : null);
    }
    const at = this.lightProbe;
    for (const model of miniGame) {
      at.setFromMatrixPosition(model.matrix);
      const indices = selectObjectLights(staged, at, []);
      model.setLights(indices.length ? indices : null);
    }
    this.updateShadows(area);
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
   * room when the leader has none), faded by line of sight to the camera.
   */
  private updateLensFlares(area: Area): void {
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
    computeFlareElements(lights, this.camera, {
      delta: this.frameDelta,
      occluded: (from, to) => sceneHitCheckSegment(area, from, to),
    }, this.lensFlares.elements);
    this.lensFlares.enabled = this.lensFlares.elements.length > 0;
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
    const leader = GameState.PartyManager?.party?.[0];
    if (leader?.position) this.focus.copy(leader.position);
    else this.focus.copy(this.camera.position);
    const enabled = GameState.userShadowsEnabled !== false;
    const shadowAlpha = enabled ? (area as Area & { shadowAlpha?: number }).shadowAlpha ?? 0 : 0;
    // The lighting debug knobs (lightset / the debug panel) and the graphics options.
    const lightManager = GameState.lightManager;
    const maps = this.renderer.shadows;
    const strengthScale = applyShadowTuning(maps, this.shadowSelector, {
      knobs: OdysseyLightingDebug.values,
      soft: !!lightManager?.softShadowsEnabled,
      maxShadowLights: lightManager?.maxShadowLights ?? 3,
    });
    const selected = shadowAlpha > 0 ? this.shadowSelector.update(all, this.focus, this.frameDelta) : [];
    stageShadows(maps, selected, this.focus, shadowAlpha, strengthScale);
  }

  /** Place each model from its object and play the clip the game's animation state names. */
  private updateObjects(): void {
    for (const [object, model] of this.objects) {
      model.visible = object.model?.visible !== false;
      model.animateFrame = this.shouldPose(object, model.visible);
      _quaternion.setFromEuler(object.rotation);
      // Only a moved object re-places its model; flagging every frame would
      // recompose each idle model's whole graph.
      _matrix.compose(object.position, _quaternion, _unit);
      if (!_matrix.equals(model.matrix)) {
        model.matrix.copy(_matrix);
        model.matrixWorldNeedsUpdate = true;
      }
      // Start a clip when the game starts one (a new run), not whenever the
      // names differ: a finished one-shot (open2close) must hold its last pose.
      const manager = object.model?.animationManager;
      const wanted = manager?.currentAnimation;
      const name = wanted?.name?.toLowerCase();
      const run = manager?.getActiveBaseRun?.() ?? wanted;
      if (name && run && run !== this.mirroredRuns.get(model)) {
        model.playAnimation(name, !!manager.currentAnimationState?.loop);
        this.mirroredRuns.set(model, run);
      }
      this.syncOverlay(object, model);
      model.lip = (object as GameObject & { lipObject?: GpuOdysseyModel['lip'] }).lipObject ?? null;
      const look = object as GameObject & { headTrackingAngle?: number; headTrackingPitch?: number };
      if (typeof look.headTrackingAngle === 'number') model.setHeadLook(look.headTrackingAngle, look.headTrackingPitch ?? 0);
      const equipment = (object as GameObject & { equipment?: Record<string, EquipmentLike | undefined> }).equipment;
      for (const weapon of this.weapons.get(object) ?? []) weapon.model.setPowered(!!equipment?.[weapon.slot]?.poweredDesired);
      model.update(this.objectDelta(object));
    }
  }

  /**
   * Pose what is drawn. Hidden creatures keep posing when the game keeps their
   * engine model posing (party, cutscenes, dialog); hidden placeables and doors
   * wait, since a pose is sampled from clip time and catches up when shown.
   * The engine's distance / fog LOD is not applied to drawn models.
   */
  private shouldPose(object: GameObject, visible: boolean): boolean {
    if (visible) return true;
    const creature = (object as GameObject & { animationService?: unknown }).animationService !== undefined;
    return creature && object.model?.animateFrame !== false;
  }

  /** An object's animation step: frozen while paused, unless Time Stop leaves it moving. */
  private objectDelta(object: GameObject): number {
    if (!this.worldPaused) return this.frameDelta;
    return GameState.timeStopActive && GameState.timeStopExclusions?.has(object.id) ? this.frameDelta : 0;
  }

  /** Follow the creature's overlay animation (gestures, talk) on its body and head. */
  private syncOverlay(object: GameObject, model: GpuOdysseyModel): void {
    const overlay = (object as GameObject & { overlayAnimationState?: { animationName?: string; animation?: { looping?: unknown }; started?: boolean; stopFlag?: number } }).overlayAnimationState;
    if (!overlay) return;
    const wanted = overlay.started ? overlay.animationName?.toLowerCase().trim() || '' : '';
    const playing = this.overlays.get(model) ?? '';
    if (wanted === playing) return;
    if (playing) model.stopOverlay(overlay.stopFlag || undefined);
    if (wanted) {
      model.playOverlay(wanted, isAnimation2DAFlagSet(overlay.animation?.looping as never));
    }
    this.overlays.set(model, wanted);
  }

  private placeCanvas(): void {
    const target = GameState.canvas;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const style = this.canvas.style;
    style.left = `${rect.left}px`;
    style.top = `${rect.top}px`;
    style.width = `${rect.width}px`;
    style.height = `${rect.height}px`;
  }

  private syncCamera(): boolean {
    const source = GameState.currentCamera as PerspectiveCamera | undefined;
    if (!source || !(source as PerspectiveCamera).isPerspectiveCamera) return false;
    const camera = this.camera;
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    if (camera.fov !== source.fov || camera.near !== source.near || camera.far !== source.far || camera.aspect !== aspect) {
      camera.fov = source.fov;
      camera.near = source.near;
      camera.far = source.far;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.setWorldMatrix(_matrix.fromArray(source.matrixWorld.elements));
    return true;
  }

  private syncEnvironment(area: Area): void {
    const settings = area.renderSettings;
    const env = this.renderer.environment;
    env.clearColor.copy(settings.clearColor);
    env.fog.enabled = settings.fog.enabled;
    env.fog.color.copy(settings.fog.color);
    env.fog.near = settings.fog.near;
    env.fog.far = settings.fog.far;
    this.textures.setBeamingAlpha(settings.beamingAlpha);
    const lighting = settings.lighting;
    env.ambientColor.setRGB(
      lighting.ambient.r + lighting.sunAmbient.r,
      lighting.ambient.g + lighting.sunAmbient.g,
      lighting.ambient.b + lighting.sunAmbient.b,
    );
    const sun = lighting.sunColor;
    env.sun.enabled = sun.r > 0 || sun.g > 0 || sun.b > 0;
    env.sun.color.copy(sun);
    env.sun.direction.copy(lighting.sunDirection);
  }
}
