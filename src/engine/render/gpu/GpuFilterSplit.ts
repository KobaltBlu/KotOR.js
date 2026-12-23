import { Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";

/**
 * A post effect kept off the left of the picture, to compare a machinima
 * filter with the picture before it. Wraps an effect in the renderer's list;
 * without a `split` it is that effect and nothing more.
 */
export class GpuFilterSplit implements PostEffect {
  readonly stage: PostEffect['stage'];
  /** Where the effect starts, from 0 (all of the picture) to 1 (none of it); null for no split. */
  split: number | null = null;
  private left: Texture | null = null;

  constructor(private readonly device: GPUDevice, private readonly effect: PostEffect) {
    this.stage = effect.stage;
  }

  get enabled(): boolean {
    return this.effect.enabled;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const { width, height } = target.color;
    const columns = splitColumns(this.split, width);
    if (!columns) { this.effect.encode(encoder, target); return; }
    const left = this.ensure(target);
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: left.handle }, [columns, height]);
    this.effect.encode(encoder, target);
    encoder.copyTextureToTexture({ texture: left.handle }, { texture: target.color.handle }, [columns, height]);
  }

  dispose(): void {
    this.left?.dispose();
    this.left = null;
  }

  private ensure(target: PostEffectTarget): Texture {
    const { width, height } = target.color;
    if (this.left && this.left.width === width && this.left.height === height && this.left.handle.format === target.format) return this.left;
    this.left?.dispose();
    this.left = new Texture(this.device, { label: 'filter-split', size: [width, height], format: target.format, usage: TextureUsage.COPY_SRC | TextureUsage.COPY_DST });
    return this.left;
  }
}

/** How many columns of a picture this wide are left as they were. */
export function splitColumns(split: number | null, width: number): number {
  return split === null ? 0 : Math.round(Math.max(0, Math.min(1, split)) * width);
}
