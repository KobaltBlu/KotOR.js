import { GPUCamera, GPUContext, Geometry, Material, Mesh, Renderer, Scene } from "@gpu";
import { Euler, MathUtils, Matrix4, Vector3 } from "@math";
import { TXI } from "@core/resource/TXI";
import { ODYSSEY_STATIC_SHADER, applyOdysseyTextures, registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

/** The name the previewed image is held under in its texture cache. */
const PREVIEW_TEXTURE = '__texture_preview__';
const CAMERA_FOV = 45;
const MIN_DISTANCE = 0.6, MAX_DISTANCE = 12;

const _euler = new Euler();
const _target = new Vector3();
const _eye = new Vector3();
const _up = new Vector3(0, 1, 0);
const _matrix = new Matrix4();

/** The image a texture preview shows: top-down RGBA pixels and the TXI text that styles them. */
export interface TexturePreviewImage {
  pixels: Uint8Array | Uint8ClampedArray;
  width: number;
  height: number;
  txi: string;
}

/**
 * A texture shown on a quad with the game's own model material, so its TXI
 * (blending, cycle frames, envmap, bump and water) looks as it would in game.
 * Drawn with WebGPU on the canvas it is given; drag to turn it, wheel to zoom.
 * It slowly turns by itself until dragged.
 */
export class GpuTexturePreview {
  private readonly renderer: Renderer;
  private readonly textures: GpuTextureCache;
  private readonly scene = new Scene();
  private readonly camera = new GPUCamera(CAMERA_FOV, 1, 0.05, 100, true);
  private readonly mesh: Mesh;
  private aspect = 0;
  private generation = 0;
  private frameHandle = 0;
  private lastTime = 0;
  private disposed = false;
  private yaw = 0;
  private pitch = 0;
  private distance = 2.25;
  private time = 0;
  private dragged = false;
  private drag: { x: number; y: number } | null = null;
  private readonly detach: () => void;

  private constructor(private readonly canvas: HTMLCanvasElement, gpu: GPUContext) {
    this.renderer = new Renderer(gpu, { autoResize: false });
    registerOdysseyShaders(this.renderer.shaders);
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    const env = this.renderer.environment;
    env.clearColor.setRGB(0x0d / 255, 0x11 / 255, 0x18 / 255);
    env.fog.enabled = false;
    env.ambientColor.setRGB(0.55, 0.55, 0.55);
    env.sun.enabled = true;
    env.sun.color.setRGB(0.8, 0.8, 0.8);
    env.sun.direction.set(0.4, 0.6, 1).normalize();
    this.mesh = new Mesh(createQuad(1, 1), new Material());
    this.mesh.material.visible = false;
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
    this.detach = this.listen();
  }

  /**
   * Start drawing a preview on a canvas (null without WebGPU). `onDeviceLost`
   * runs if the device is lost: dispose this preview and attach a new one.
   */
  static async attach(canvas: HTMLCanvasElement, onDeviceLost?: () => void): Promise<GpuTexturePreview | null> {
    if (!GPUContext.isSupported()) return null;
    const gpu = await GPUContext.create(canvas, {
      alphaMode: 'opaque',
      onDeviceLost: (info) => { if (info.reason !== 'destroyed') onDeviceLost?.(); },
    });
    const preview = new GpuTexturePreview(canvas, gpu);
    preview.loop();
    return preview;
  }

  /** Show an image: re-uploaded and re-styled by its TXI. */
  show(image: TexturePreviewImage): void {
    if (this.disposed || image.width < 1 || image.height < 1) return;
    const generation = ++this.generation;
    const aspect = image.width / image.height;
    if (aspect !== this.aspect) {
      this.aspect = aspect;
      this.renderer.geometries.delete(this.mesh.geometry);
      // The longer side is one unit.
      this.mesh.geometry = createQuad(Math.min(1, aspect), Math.min(1, 1 / aspect));
    }
    const txi = new TXI(image.txi || '');
    const material = new Material();
    material.name = 'texture-preview';
    material.shader = ODYSSEY_STATIC_SHADER;
    material.side = 'double';
    material.visible = false;
    void this.textures.define(PREVIEW_TEXTURE, image.pixels, image.width, image.height, txi)
      .then(() => applyOdysseyTextures(material, PREVIEW_TEXTURE, '', this.textures))
      .then(() => {
        if (this.disposed || generation !== this.generation) return;
        const previous = this.mesh.material;
        this.textures.stopUVAnimation(previous);
        this.mesh.material = material;
      })
      .catch((error) => console.warn('GpuTexturePreview: could not show image', error));
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.detach();
    this.textures.dispose();
    this.renderer.dispose();
    this.renderer.gpu.dispose();
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      this.frame();
    } catch (error) {
      console.error('GpuTexturePreview: frame failed', error);
    }
    this.frameHandle = requestAnimationFrame(() => this.loop());
  }

  private frame(): void {
    const canvas = this.canvas;
    if (!canvas.isConnected || !canvas.clientWidth || !canvas.clientHeight) return;
    const ratio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(canvas.clientWidth * ratio));
    const height = Math.max(1, Math.round(canvas.clientHeight * ratio));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;

    const now = performance.now();
    const delta = this.lastTime ? Math.min((now - this.lastTime) / 1000, 0.1) : 0;
    this.lastTime = now;
    this.time += delta;
    if (!this.dragged) {
      this.yaw += delta * 0.5;
      this.pitch = Math.sin(this.time) * 0.12;
    }
    this.mesh.quaternion.setFromEuler(_euler.set(this.pitch, this.yaw, 0, 'YXZ'));

    const camera = this.camera;
    if (camera.aspect !== width / height) {
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    }
    _eye.set(0, 0, this.distance);
    camera.setWorldMatrix(_matrix.lookAt(_eye, _target, _up).setPosition(_eye));

    this.textures.updateAnimations(delta);
    this.renderer.lights.begin();
    this.renderer.render(this.scene, camera);
  }

  /** Drag to turn the quad, wheel to move the camera in and out. */
  private listen(): () => void {
    const canvas = this.canvas;
    const down = (e: PointerEvent) => {
      this.drag = { x: e.clientX, y: e.clientY };
      this.dragged = true;
      canvas.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      if (!this.drag) return;
      this.yaw += (e.clientX - this.drag.x) * 0.01;
      this.pitch = MathUtils.clamp(this.pitch + (e.clientY - this.drag.y) * 0.01, -1.5, 1.5);
      this.drag = { x: e.clientX, y: e.clientY };
    };
    const up = () => { this.drag = null; };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      this.distance = MathUtils.clamp(this.distance * (e.deltaY > 0 ? 1.1 : 1 / 1.1), MIN_DISTANCE, MAX_DISTANCE);
    };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    return () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
    };
  }
}

/** A width × height quad facing +z, centred on the origin, laid out like a static MDL mesh. */
function createQuad(width: number, height: number): Geometry {
  const w = width / 2, h = height / 2;
  // position, normal, uv, uv1 — v runs up the image (bottom-up rows).
  const vertices = new Float32Array([
    -w, -h, 0, 0, 0, 1, 0, 0, 0, 0,
    w, -h, 0, 0, 0, 1, 1, 0, 1, 0,
    w, h, 0, 0, 0, 1, 1, 1, 1, 1,
    -w, h, 0, 0, 0, 1, 0, 1, 0, 1,
  ]);
  const stride = 10 * 4;
  const geometry = new Geometry();
  geometry.name = 'texture-preview';
  geometry.setAttribute('position', vertices, 3, { stride, offset: 0 });
  geometry.setAttribute('normal', vertices, 3, { stride, offset: 12 });
  geometry.setAttribute('uv', vertices, 2, { stride, offset: 24 });
  geometry.setAttribute('uv1', vertices, 2, { stride, offset: 32 });
  geometry.setIndex(new Uint16Array([0, 1, 2, 0, 2, 3]));
  return geometry;
}
