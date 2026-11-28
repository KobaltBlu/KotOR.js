import { GPUContext } from "@gpu";
import { GpuGui3DView, type Gui3DViewSource } from "@engine/render/gpu/GpuGui3DView";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import type { MiniGameSceneNode } from "@engine/render/gpu/GpuMiniGameVisuals";
import { GpuDebugLines, type LineBuilder } from "@engine/render/gpu/GpuDebugLines";

/** What the GPU side reads from a Forge 3D viewport. */
export interface ForgeViewportSource {
  /** The viewport's own canvas; the GPU canvas sits exactly over it. */
  canvas?: HTMLCanvasElement | null;
  scene: MiniGameSceneNode;
  currentCamera?: Gui3DViewSource['currentCamera'];
  clearColor: { r: number; g: number; b: number };
  /** Preview lighting: flat ambient and a sun. */
  ambient: { r: number; g: number; b: number };
  sun: { r: number; g: number; b: number };
  enabled: boolean;
  /** Editor lines for this frame (grids, selection bounds), in world space. */
  drawLines?(lines: LineBuilder): void;
}

/**
 * A Forge 3D viewport drawn with WebGPU: its models built natively from
 * their MDL data, following the editor scene and camera, on a canvas laid
 * over the viewport's own.
 */
export class GpuForgeView {
  private readonly view: GpuGui3DView;
  private readonly textures: GpuTextureCache;
  private readonly lines: GpuDebugLines;
  private frameHandle = 0;
  private lastTime = 0;
  private disposed = false;

  private constructor(private readonly source: ForgeViewportSource, private readonly canvas: HTMLCanvasElement, private readonly gpu: GPUContext) {
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    this.view = new GpuGui3DView(gpu, this.textures);
    this.lines = new GpuDebugLines(this.view.scene);
  }

  /** Lay a GPU canvas over the viewport and start drawing it. */
  static async attach(source: ForgeViewportSource): Promise<GpuForgeView | null> {
    const target = source.canvas;
    const parent = target?.parentElement;
    if (!target || !parent || !GPUContext.isSupported()) return null;
    const canvas = document.createElement('canvas');
    canvas.dataset.gpuForgeView = '';
    canvas.style.position = 'absolute';
    canvas.style.pointerEvents = 'none';
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    parent.insertBefore(canvas, target.nextSibling);
    const gpu = await GPUContext.create(canvas, { alphaMode: 'opaque' });
    const view = new GpuForgeView(source, canvas, gpu);
    view.loop();
    return view;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.lines.dispose();
    this.view.dispose();
    this.textures.dispose();
    this.gpu.dispose();
    this.canvas.remove();
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      this.frame();
    } catch (error) {
      console.error('GpuForgeView: frame failed', error);
    }
    this.frameHandle = requestAnimationFrame(() => this.loop());
  }

  private frame(): void {
    const source = this.source, target = source.canvas;
    if (!source.enabled || !target || !target.isConnected) {
      this.canvas.style.display = 'none';
      return;
    }
    this.canvas.style.display = '';
    this.place(target);
    const now = performance.now();
    const delta = this.lastTime ? Math.min((now - this.lastTime) / 1000, 0.1) : 0;
    this.lastTime = now;
    const env = this.view.renderer.environment;
    const clear = source.clearColor, ambient = source.ambient, sun = source.sun;
    env.clearColor.setRGB(clear.r, clear.g, clear.b);
    env.ambientColor.setRGB(ambient.r, ambient.g, ambient.b);
    env.sun.enabled = true;
    env.sun.color.setRGB(sun.r, sun.g, sun.b);
    source.drawLines?.(this.lines.begin());
    this.lines.end();
    this.view.present({ width: this.canvas.width, height: this.canvas.height, visible: true, scene: source.scene, currentCamera: source.currentCamera }, delta);
  }

  /** Match the viewport canvas's box and pixel size. */
  private place(target: HTMLCanvasElement): void {
    const style = this.canvas.style;
    const left = `${target.offsetLeft}px`, top = `${target.offsetTop}px`;
    const width = `${target.clientWidth}px`, height = `${target.clientHeight}px`;
    if (style.left !== left) style.left = left;
    if (style.top !== top) style.top = top;
    if (style.width !== width) style.width = width;
    if (style.height !== height) style.height = height;
    if (this.canvas.width !== target.width) this.canvas.width = target.width;
    if (this.canvas.height !== target.height) this.canvas.height = target.height;
  }
}
