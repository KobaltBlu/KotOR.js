import { Texture, TextureUsage } from "@gpu";
import { GpuGuiRenderer } from "@engine/render/gpu/GpuGuiRenderer";
import type { GuiSceneNode } from "@engine/render/gpu/GpuGuiDrawList";

/** What the GPU side reads from a GUI 2D view (the area map): a GUI scene seen through an orthographic camera. */
export interface Gui2DViewSource {
  width: number;
  height: number;
  visible: boolean;
  scene: GuiSceneNode;
  currentCamera?: {
    left: number;
    right: number;
    top: number;
    bottom: number;
    position: { x: number; y: number };
  } | null;
}

/** Orthographic projection × view (column-major) for a camera at (x, y) looking down -z. */
export function orthoViewProjection(camera: NonNullable<Gui2DViewSource['currentCamera']>, out: Float64Array = new Float64Array(16)): Float64Array {
  const sx = 2 / Math.max(camera.right - camera.left, 1e-6);
  const sy = 2 / Math.max(camera.top - camera.bottom, 1e-6);
  out.fill(0);
  out[0] = sx;
  out[5] = sy;
  out[10] = 1;
  out[12] = -(camera.left + camera.right) / (camera.right - camera.left) - camera.position.x * sx;
  out[13] = -(camera.top + camera.bottom) / (camera.top - camera.bottom) - camera.position.y * sy;
  out[15] = 1;
  return out;
}

/**
 * One GUI 2D view drawn natively: its scene's sprites built into a GUI draw
 * list and drawn over black into a texture the GUI pass shows on the view's
 * control.
 */
export class GpuGui2DView {
  readonly gui: GpuGuiRenderer;
  private color: Texture | null = null;
  private readonly projection = new Float64Array(16);

  constructor(private readonly device: GPUDevice) {
    this.gui = new GpuGuiRenderer(device);
    this.gui.clearColor = { r: 0, g: 0, b: 0, a: 1 };
  }

  get texture(): Texture | null {
    return this.color;
  }

  /** Build the view's draw list (then resolve the textures it names, then {@link draw}). */
  prepare(source: Gui2DViewSource): boolean {
    const camera = source.currentCamera;
    if (!camera) return false;
    const width = Math.max(1, Math.floor(source.width)), height = Math.max(1, Math.floor(source.height));
    if (!this.color || this.color.width !== width || this.color.height !== height) {
      this.color?.dispose();
      this.color = new Texture(this.device, {
        label: 'gui-2d-view',
        size: [width, height],
        format: 'rgba8unorm',
        usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
      });
    }
    this.gui.update(source.scene, orthoViewProjection(camera, this.projection));
    return true;
  }

  draw(): void {
    if (!this.color) return;
    const encoder = this.device.createCommandEncoder({ label: 'gui-2d-view' });
    this.gui.encode(encoder, { color: this.color, format: this.color.format, generation: 0 });
    this.device.queue.submit([encoder.finish()]);
  }

  dispose(): void {
    this.gui.dispose();
    this.color?.dispose();
    this.color = null;
  }
}
