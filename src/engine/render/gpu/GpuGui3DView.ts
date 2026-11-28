import { Matrix4, Vector3 } from "@math";
import { GPUCamera, GPUContext, Renderer, Scene, Texture, TextureUsage } from "@gpu";
import { GpuMiniGameVisuals, type MiniGameSceneNode } from "@engine/render/gpu/GpuMiniGameVisuals";
import { GpuParticleSystem, registerParticleShader } from "@engine/render/gpu/GpuParticles";
import { registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { readTexturePixels } from "@engine/render/gpu/readTexturePixels";
import { selectObjectLights, stageLights, type StagedLight } from "@engine/render/gpu/GpuSceneLights";
import { applyShadowTuning, GpuShadowSelector, stageShadows, type ShadowTuning } from "@engine/render/gpu/GpuShadowLights";
import type { GpuOdysseyLight } from "@engine/render/gpu/GpuOdysseyModel";

/** Shadows for a view (Forge): the opacity, the point they gather around and their tuning. */
export interface Gui3DViewShadows extends ShadowTuning {
  /** Shadow opacity (0 draws none). */
  alpha: number;
  focus: { x: number; y: number; z: number };
}

/** What the GPU side reads from a GUI 3D view (character, main menu, galaxy map). */
export interface Gui3DViewSource {
  width: number;
  height: number;
  visible: boolean;
  scene: MiniGameSceneNode;
  /** Shadows from the models' own lights (none when absent). */
  shadows?: Gui3DViewShadows | null;
  currentCamera?: {
    fov?: number;
    near?: number;
    far?: number;
    matrixWorld: { elements: ArrayLike<number> };
  } | null;
}

const _matrix = new Matrix4();
const _position = new Vector3();
const NO_SKIP: ReadonlySet<unknown> = new Set();

/**
 * One GUI 3D view drawn natively: its models built from their MDL data,
 * following the view's scene (placement and clips), lit by their own
 * lights, rendered into a texture the GUI pass shows on the view's control.
 */
export class GpuGui3DView {
  readonly renderer: Renderer;
  readonly scene = new Scene();
  readonly camera = new GPUCamera(22.72, 1, 0.1, 15000, true);
  private readonly particles: GpuParticleSystem;
  readonly models: GpuMiniGameVisuals;
  private color: Texture | null = null;
  private readonly staged: StagedLight[] = [];
  private readonly lit: GpuOdysseyModel[] = [];
  private readonly shadowSelector = new GpuShadowSelector();
  private readonly shadowLights: GpuOdysseyLight[] = [];
  private readonly shadowFocus = new Vector3();

  constructor(gpu: GPUContext, textures: GpuTextureCache) {
    this.renderer = new Renderer(gpu, { autoResize: false });
    registerOdysseyShaders(this.renderer.shaders);
    registerParticleShader(this.renderer.shaders);
    this.particles = new GpuParticleSystem(gpu.device, this.renderer.shaders.composer);
    this.renderer.computeJobs.add(this.particles);
    this.models = new GpuMiniGameVisuals(textures, this.particles, this.scene);
    const env = this.renderer.environment;
    env.clearColor.setRGB(0, 0, 0);
    env.fog.enabled = false;
    // GUI views are lit by their models' own lights only.
    env.ambientColor.setRGB(0, 0, 0);
    env.sun.enabled = false;
  }

  /** The last rendered frame (null before the first). */
  get texture(): Texture | null {
    return this.color;
  }

  /** Follow the view's scene and draw it at the view's size. */
  render(source: Gui3DViewSource, delta: number): void {
    const width = Math.max(1, Math.floor(source.width)), height = Math.max(1, Math.floor(source.height));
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
    this.renderer.render(this.scene, this.camera, this.color);
  }

  /**
   * A still of the view once everything in it is ready: models built,
   * textures bound and pipelines compiled. Top-down RGBA.
   */
  async capture(source: Gui3DViewSource): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    this.render(source, 0);
    await this.models.whenBuilt();
    this.render(source, 0);
    await this.renderer.whenPipelinesReady();
    this.render(source, 0);
    return this.color ? readTexturePixels(this.renderer.gpu.device, this.color) : null;
  }

  /** Follow the view's scene and draw it to the context's canvas (sized by the caller). */
  present(source: Gui3DViewSource, delta: number): void {
    const canvas = this.renderer.gpu.canvas;
    if (!canvas || canvas.width < 1 || canvas.height < 1) return;
    if (!this.prepare(source, canvas.width / canvas.height, delta)) return;
    this.renderer.render(this.scene, this.camera);
  }

  /** Models, camera and lights for this frame; false without a camera. */
  private prepare(source: Gui3DViewSource, aspect: number, delta: number): boolean {
    this.models.sync(source.scene, null, NO_SKIP, delta);
    if (!this.syncCamera(source, aspect)) return false;
    this.updateLights();
    this.updateShadows(source.shadows, delta);
    return true;
  }

  dispose(): void {
    this.models.clear();
    this.particles.disposeAll();
    this.renderer.dispose();
    this.color?.dispose();
    this.color = null;
  }

  private syncCamera(source: Gui3DViewSource, aspect: number): boolean {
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
  private updateShadows(shadows: Gui3DViewShadows | null | undefined, delta: number): void {
    const maps = this.renderer.shadows;
    if (!shadows || shadows.alpha <= 0) {
      maps.begin();
      this.shadowSelector.clear();
      return;
    }
    const all = this.shadowLights;
    all.length = 0;
    for (const model of this.lit) {
      for (const light of model.lights) all.push(light);
      for (const attachment of model.attachments) for (const light of attachment.lights) all.push(light);
    }
    const focus = this.shadowFocus.set(shadows.focus.x, shadows.focus.y, shadows.focus.z);
    const strengthScale = applyShadowTuning(maps, this.shadowSelector, shadows);
    stageShadows(maps, this.shadowSelector.update(all, focus, delta), focus, shadows.alpha, strengthScale);
  }

  /** Every model's own lights, each model lit by the nearest. */
  private updateLights(): void {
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
    for (const model of lit) {
      const indices = selectObjectLights(staged, _position.setFromMatrixPosition(model.matrixWorld), []);
      model.setLights(indices.length ? indices : null);
    }
  }
}
