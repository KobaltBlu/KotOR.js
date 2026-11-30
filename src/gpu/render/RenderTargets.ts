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
  private readonly targets = new Map<string, { texture: Texture; key: string }>();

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
    const key = `${descriptor.format}|${descriptor.usage}|${descriptor.sampleCount ?? 1}|${width}x${height}`;
    const existing = this.targets.get(name);
    if (existing && existing.key === key) return existing.texture;
    existing?.texture.dispose();
    const texture = new Texture(this.device, {
      label: `target:${name}`,
      size: [width, height],
      format: descriptor.format,
      usage: descriptor.usage,
      sampleCount: descriptor.sampleCount ?? 1,
    });
    this.targets.set(name, { texture, key });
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
