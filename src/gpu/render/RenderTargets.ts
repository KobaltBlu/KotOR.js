import { Texture } from '../core/Texture';

export interface RenderTargetDescriptor {
  format: GPUTextureFormat;
  usage: number;
  sampleCount?: number;
  /** Size relative to the frame (0.5 = half resolution). */
  scale?: number;
}

/**
 * Frame-sized textures shared by render-graph passes, by name. They are
 * recreated when the frame size or their descriptor changes.
 */
export class RenderTargets {
  width = 1;
  height = 1;
  /** Bumped when any target is (re)created; cached bundles/bind groups over targets check it. */
  generation = 0;
  private readonly targets = new Map<string, { texture: Texture; format: GPUTextureFormat; usage: number; sampleCount: number; width: number; height: number }>();

  constructor(readonly device: GPUDevice) {}

  /** Returns true if the size changed. */
  resize(width: number, height: number): boolean {
    width = Math.max(1, Math.floor(width));
    height = Math.max(1, Math.floor(height));
    if (width === this.width && height === this.height) return false;
    this.width = width;
    this.height = height;
    return true;
  }

  get(name: string, descriptor: RenderTargetDescriptor): Texture {
    const scale = descriptor.scale ?? 1;
    const width = Math.max(1, Math.floor(this.width * scale));
    const height = Math.max(1, Math.floor(this.height * scale));
    const { format, usage, sampleCount = 1 } = descriptor;
    const existing = this.targets.get(name);
    if (existing && existing.width === width && existing.height === height && existing.format === format && existing.usage === usage && existing.sampleCount === sampleCount) return existing.texture;
    existing?.texture.dispose();
    const texture = new Texture(this.device, {
      label: `target:${name}`,
      size: [width, height],
      format,
      usage,
      sampleCount,
    });
    this.targets.set(name, { texture, format, usage, sampleCount, width, height });
    this.generation++;
    return texture;
  }

  /** Free a target that is no longer drawn (e.g. multisampled ones when MSAA is switched off). */
  release(name: string): void {
    const existing = this.targets.get(name);
    if (!existing) return;
    existing.texture.dispose();
    this.targets.delete(name);
    this.generation++;
  }

  dispose(): void {
    for (const { texture } of this.targets.values()) texture.dispose();
    this.targets.clear();
  }
}
