import { Matrix4, Vector3, type Color } from "@math";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ApplicationProfile } from "@core/utility/ApplicationProfile";
import { GPUCamera, GPUContext, Renderer, Scene, Texture, TextureUsage } from "@gpu";
import { createShaderComposer } from "@gpu/shaders";
import type { Node } from "@gpu/scene/Node";
import { GpuMiniGameVisuals, type MiniGameSceneNode } from "@engine/render/gpu/GpuMiniGameVisuals";
import { GpuParticleSystem, registerParticleShader } from "@engine/render/gpu/GpuParticles";
import { registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { readTexturePixels } from "@engine/render/gpu/readTexturePixels";
import { OdysseyLightSettings } from "@engine/render/OdysseyLightSettings";
import { selectObjectLights, stageLights, stagePooledLights, type StagedLight } from "@engine/render/gpu/GpuSceneLights";
import { GpuLightPool } from "@engine/render/gpu/GpuLightPool";
import { GpuLightGizmos, type LightGizmoOptions } from "@engine/render/gpu/GpuLightGizmos";
import { applyShadowTuning, GpuShadowSelector, stageShadows, type ShadowLightPick, type ShadowTuning } from "@engine/render/gpu/GpuShadowLights";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";

/** Shadows for a view (Forge): the opacity, the point they gather around and their tuning. */
export interface GUI3DViewShadows extends ShadowTuning {
  /** Shadow opacity (0 draws none). */
  alpha: number;
  focus: { x: number; y: number; z: number };
}

/** What the GPU side reads from a GUI 3D view (character, main menu, galaxy map). */
export interface GUI3DViewSource {
  width: number;
  height: number;
  visible: boolean;
  scene: MiniGameSceneNode;
  /** Shadows from the models' own lights (none when absent). */
  shadows?: GUI3DViewShadows | null;
  /** Where the view's scene lights are prioritized around (the camera when absent). */
  lightFocus?: { x: number; y: number; z: number } | null;
  /** Light / shadow-light gizmos to build this frame (see `lightGizmos`); none when absent. */
  lightGizmos?: LightGizmoOptions | null;
  currentCamera?: {
    fov?: number;
    near?: number;
    far?: number;
    matrixWorld: { elements: ArrayLike<number> };
  } | null;
}

/** Seconds between the frames of a film. */
const FILM_STEP = 1 / 30;

const _matrix = new Matrix4();
const _position = new Vector3();

/** Each GUI view's particle system, kept with the view so its models' emitters outlive a dropped GPU view. */
const viewParticles = new WeakMap<object, GpuParticleSystem>();

/** The model whose frame prepares `model` (its host, for attachments, riders and heads), if any. */
function preparedBy(model: GpuOdysseyModel): GpuOdysseyModel | null {
  for (let parent = model.parent; parent; parent = parent.parent) {
    if (!(parent instanceof GpuOdysseyModel)) continue;
    return parent.attachments.includes(model) || parent.riders.includes(model) || parent.head === model ? parent : null;
  }
  return null;
}

/** Visible when it and every ancestor up to `root` are. */
function shown(node: Node, root: Node): boolean {
  for (let current: Node | null = node; current && current !== root; current = current.parent) if (!current.visible) return false;
  return true;
}

/**
 * The GPU models a GUI view's scene holds that nothing else prepares (the
 * game builds and animates them; the view draws them), in `out`, each also
 * added to `skip` so the legacy mirror passes them by.
 */
export function collectViewModels(root: Node, out: GpuOdysseyModel[], skip: Set<unknown>): void {
  const visit = (node: Node): void => {
    if (node instanceof GpuOdysseyModel) {
      skip.add(node);
      if (!preparedBy(node)) out.push(node);
    }
    for (const child of node.children) visit(child);
  };
  for (const child of root.children) visit(child);
}

/**
 * One GUI 3D view drawn natively: its models built from their MDL data,
 * following the view's scene (placement and clips), lit by their own
 * lights, rendered into a texture the GUI pass shows on the view's control.
 */
export class GpuGUI3DView {
  readonly renderer: Renderer;
  readonly scene = new Scene();
  readonly camera = new GPUCamera(22.72, 1, 0.1, 15000, true);
  private readonly particles: GpuParticleSystem;
  readonly models: GpuMiniGameVisuals;
  private color: Texture | null = null;
  private readonly staged: StagedLight[] = [];
  private readonly lit: GpuOdysseyModel[] = [];
  private readonly lightPool = new GpuLightPool();
  /** The source's light gizmos, built each frame while asked for. */
  readonly lightGizmos = new GpuLightGizmos();
  private shadowSelected: ShadowLightPick[] = [];
  private readonly poolLights: GpuOdysseyLight[] = [];
  private readonly shadowSelector = new GpuShadowSelector();
  private readonly shadowFocus = new Vector3();
  /** Whether the particle system is this view's own (else it belongs to the game's view and outlives this). */
  private readonly ownsParticles: boolean;
  /** The game's GPU models in the source scene this frame (drawn directly). */
  private readonly native: GpuOdysseyModel[] = [];
  private readonly nativeSkip = new Set<unknown>();
  /** The view has drawn its first models (whose emitters start already running). */
  private shown = false;
  /** Advances each visible GPU model in the source scene before its frame (an editor's view animating its own models); none leaves that to the game. */
  animateNative: ((model: GpuOdysseyModel, delta: number) => void) | null = null;

  /**
   * The particle system for models built for a GUI view (`source`), shared
   * by every GPU view drawing it.
   */
  static particlesFor(source: object, device: GPUDevice): GpuParticleSystem {
    let particles = viewParticles.get(source);
    // One built on a device since lost is replaced.
    if (!particles || particles.device !== device) {
      particles = new GpuParticleSystem(device, createShaderComposer());
      // GUI views have no area: no walkmesh collision, wind or ambient tint.
      viewParticles.set(source, particles);
    }
    return particles;
  }

  /** Leave what the models don't cover clear, so the art behind the view shows; the frame is then premultiplied. */
  showBehind(): void {
    this.renderer.environment.clearAlpha = 0;
    this.renderer.presentAlpha = true;
  }

  constructor(gpu: GPUContext, textures: GpuTextureCache, particles?: GpuParticleSystem) {
    this.renderer = new Renderer(gpu, { autoResize: false });
    registerOdysseyShaders(this.renderer.shaders);
    registerParticleShader(this.renderer.shaders);
    this.ownsParticles = !particles;
    this.particles = particles ?? new GpuParticleSystem(gpu.device, this.renderer.shaders.composer);
    this.renderer.computeJobs.add(this.particles);
    this.models = new GpuMiniGameVisuals(textures, this.particles, this.scene);
    const env = this.renderer.environment;
    env.clearColor.setRGB(0, 0, 0);
    env.fog.enabled = false;
    // GUI views are lit by their models' own lights and the ambient light the game's menus set.
    env.ambientColor.setRGB(0, 0, 0);
    env.sun.enabled = false;
  }

  /** The ambient light the view's models stand in. */
  get ambient(): Color {
    return this.renderer.environment.ambientColor;
  }

  /** The particle system this view's models emit into. */
  get particleSystem(): GpuParticleSystem {
    return this.particles;
  }

  /** The last rendered frame (null before the first). */
  get texture(): Texture | null {
    return this.color;
  }

  /**
   * Follow the view's scene and draw it at the view's size, times `scale`
   * when it shows larger on screen (a scaled menu, a high-DPI canvas).
   */
  render(source: GUI3DViewSource, delta: number, scale = 1): void {
    const width = Math.max(1, Math.floor(source.width * scale)), height = Math.max(1, Math.floor(source.height * scale));
    if (!this.prepare(source, width / height, delta)) return;
    if (!this.color || this.color.width !== width || this.color.height !== height) {
      this.color?.dispose();
      this.color = new Texture(this.renderer.gpu.device, {
        label: 'gui-3d-view',
        size: [width, height],
        format: 'rgba8unorm',
        usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_SRC,
      });
    }
    this.renderer.render(this.scene, this.camera, this.color, this.native);
  }

  /**
   * A still of the view once everything in it is ready: models built,
   * textures bound and pipelines compiled. Top-down RGBA.
   */
  async capture(source: GUI3DViewSource): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    this.render(source, 0);
    await this.models.whenBuilt();
    // Models of the view's own (thumbnails) finish loading their textures first.
    await Promise.all(this.native.map((model) => model.ready));
    this.render(source, 0);
    await this.renderer.whenPipelinesReady();
    this.render(source, 0);
    return this.color ? readTexturePixels(this.renderer.gpu.device, this.color) : null;
  }

  /**
   * Stills of the view as time goes by, one at each of `moments` (seconds, in order). Its emitters begin with the first
   * step, with nothing in the air yet, and debris is there as soon as it flies. `update` moves the scene on before each
   * step. Top-down RGBA.
   */
  async film(source: GUI3DViewSource, moments: readonly number[], update: (delta: number) => void): Promise<Uint8ClampedArray<ArrayBuffer>[]> {
    this.shown = true;
    const stills: Uint8ClampedArray<ArrayBuffer>[] = [];
    let steps = 0;
    const step = async (): Promise<void> => {
      update(FILM_STEP);
      this.render(source, FILM_STEP);
      if (this.particles.loadingChunks.size) await Promise.all(this.particles.loadingChunks);
      steps++;
    };
    for (const moment of moments) {
      while (steps * FILM_STEP < moment - FILM_STEP / 2) await step();
      // What came into view on the way may have had no pipeline yet.
      await this.renderer.whenPipelinesReady();
      await step();
      if (this.color) stills.push(await readTexturePixels(this.renderer.gpu.device, this.color));
    }
    return stills;
  }

  /** Draw until everything in the view is ready, so its first shown frame is whole. */
  async warm(source: GUI3DViewSource): Promise<void> {
    this.render(source, 0);
    await this.models.whenBuilt();
    await Promise.all(this.native.map((model) => model.ready));
    this.render(source, 0);
    await this.renderer.whenPipelinesReady();
  }

  /** Follow the view's scene and draw it to the context's canvas (sized by the caller). */
  present(source: GUI3DViewSource, delta: number): void {
    const canvas = this.renderer.gpu.canvas;
    if (!canvas || canvas.width < 1 || canvas.height < 1) return;
    if (!this.prepare(source, canvas.width / canvas.height, delta)) return;
    this.renderer.render(this.scene, this.camera, undefined, this.native);
  }

  /** Models, camera and lights for this frame; false without a camera. */
  private prepare(source: GUI3DViewSource, aspect: number, delta: number): boolean {
    const native = this.native;
    native.length = 0;
    this.nativeSkip.clear();
    const scene = source.scene as unknown as Node;
    if (scene?.children) collectViewModels(scene, native, this.nativeSkip);
    // Models from other sources (Forge's) are still built here from theirs.
    this.models.sync(source.scene, null, this.nativeSkip, delta);
    // The game animates its models; their frame (matrices, skins, emitters) is drawn here.
    const aim = this.models.emitterTarget;
    if (!this.shown && native.length) {
      this.shown = true;
      for (const model of native) model.warmEmitters();
    }
    for (const model of native) {
      // An editor's emitter aim (the model viewer's reference node) reaches its own models too.
      if (aim) model.emitterTarget = aim;
      model.visible = shown(model, scene);
      if (!model.visible) continue;
      this.animateNative?.(model, delta);
      model.prepareFrame(delta);
    }
    if (!this.syncCamera(source, aspect)) return false;
    this.particles.environment.cameraPosition!.setFromMatrixPosition(this.camera.matrixWorld);
    const focus = source.lightFocus ?? this.camera.position;
    this.updateLights(focus, delta);
    this.updateShadows(source.shadows, delta);
    const gizmos = source.lightGizmos;
    if (gizmos && (gizmos.lights || gizmos.shadows)) {
      const shadowFocus = source.shadows?.focus ?? focus;
      this.lightGizmos.update(this.poolLights, this.lightPool, this.shadowSelected, this.shadowFocus.set(shadowFocus.x, shadowFocus.y, shadowFocus.z), gizmos);
    } else {
      this.lightGizmos.clear();
    }
    return true;
  }

  dispose(): void {
    this.models.clear();
    if (this.ownsParticles) this.particles.disposeAll();
    else this.renderer.computeJobs.delete(this.particles);
    this.renderer.dispose();
    this.color?.dispose();
    this.color = null;
  }

  private syncCamera(source: GUI3DViewSource, aspect: number): boolean {
    const from = source.currentCamera;
    if (!from?.matrixWorld) return false;
    const camera = this.camera;
    const fov = from.fov ?? camera.fov, near = from.near ?? camera.near, far = from.far ?? camera.far;
    if (camera.fov !== fov || camera.near !== near || camera.far !== far || camera.aspect !== aspect) {
      camera.fov = fov;
      camera.near = near;
      camera.far = far;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.setWorldMatrix(_matrix.fromArray(from.matrixWorld.elements));
    return true;
  }

  /** Shadows from the visible models' lights around the focus, as the game picks and fades them. */
  private updateShadows(shadows: GUI3DViewShadows | null | undefined, delta: number): void {
    const maps = this.renderer.shadows;
    if (!shadows || shadows.alpha <= 0) {
      maps.begin();
      this.shadowSelector.clear();
      this.shadowSelected = [];
      return;
    }
    const focus = this.shadowFocus.set(shadows.focus.x, shadows.focus.y, shadows.focus.z);
    applyShadowTuning(maps, this.shadowSelector, shadows);
    const pick = this.shadowSelector.update(this.lightPool.shadowLight, delta);
    this.shadowSelected = pick ? [pick] : [];
    stageShadows(maps, pick, focus, shadows.knobs.shadowStrength);
  }

  /**
   * Every model's own lights, each model lit by the best that reach it; and the
   * prioritized, faded scene sets around the focus for surfaces that shade
   * with them (height-bumped, lightmapped, static).
   */
  private updateLights(focus: { x: number; y: number; z: number }, delta: number): void {
    const buffer = this.renderer.lights;
    buffer.begin();
    const staged = this.staged;
    staged.length = 0;
    const lit = this.lit;
    lit.length = 0;
    this.scene.traverse((node) => {
      if (node instanceof GpuOdysseyModel && node.visible) {
        lit.push(node);
        stageLights(buffer, node.lights, staged);
      }
    });
    for (const model of this.native) {
      if (!model.visible) continue;
      lit.push(model);
      stageLights(buffer, model.lights, staged);
    }
    for (const model of lit) {
      const indices = selectObjectLights(staged, _position.setFromMatrixPosition(model.matrixWorld), [], OdysseyLightSettings.maxLightsPerObject);
      model.setLights(indices.length ? indices : null);
    }
    const poolLights = this.poolLights;
    poolLights.length = 0;
    for (const model of lit) {
      for (const light of model.lights) poolLights.push(light);
      for (const attachment of model.attachments) for (const light of attachment.lights) poolLights.push(light);
    }
    const pool = this.lightPool;
    pool.switchesRoomLights = ApplicationProfile.GameKey === GameEngineType.TSL;
    pool.update(poolLights, focus, delta);
    const sets = this.renderer.environment.sceneLights;
    stagePooledLights(buffer, pool.room, sets.global);
    stagePooledLights(buffer, pool.lightmap, sets.lightmap);
    stagePooledLights(buffer, pool.bump, sets.bump);
  }
}
