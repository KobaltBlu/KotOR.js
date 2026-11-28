import { TextureUsage } from '../core/constants';
import { Texture } from '../core/Texture';
import { decodeBC, type BCFormat } from './bcDecode';
import { fullMipCount, type MipmapGenerator } from './MipmapGenerator';
import { canUploadCompressed, writeBCLevel, writeRGBALevel, type TextureSource } from './TextureFactory';

export interface TextureLayerPoolDescriptor {
  label?: string;
  width: number;
  height: number;
  /** GPU format; BC formats require block-aligned sizes. */
  format: GPUTextureFormat;
  mipLevelCount?: number;
  initialLayers?: number;
}

/**
 * Same-sized images packed into the layers of one texture_2d_array, so many
 * meshes (e.g. room lightmaps) share one bind group and can live in one
 * render bundle. Layers are reused after free(); growth copies existing
 * layers into a texture twice the size and bumps `generation`.
 */
export class TextureLayerPool {
  texture: Texture;
  generation = 0;
  readonly width: number;
  readonly height: number;
  readonly format: GPUTextureFormat;
  readonly mipLevelCount: number;
  private capacity: number;
  private next = 0;
  private readonly free: number[] = [];

  constructor(readonly device: GPUDevice, readonly descriptor: TextureLayerPoolDescriptor, private readonly mipmaps?: MipmapGenerator) {
    this.width = descriptor.width;
    this.height = descriptor.height;
    this.format = descriptor.format;
    this.mipLevelCount = descriptor.mipLevelCount ?? fullMipCount(this.width, this.height);
    this.capacity = Math.max(1, descriptor.initialLayers ?? 4);
    this.texture = this.create(this.capacity);
  }

  get compressed(): boolean {
    return this.format.startsWith('bc');
  }

  get layerCount(): number {
    return this.next - this.free.length;
  }

  /** Pool key for a source: format + size. */
  static keyFor(source: TextureSource, bc: boolean): string {
    const format = canUploadCompressed(source, bc) ? source.format : 'rgba8';
    return `${format}|${source.width}x${source.height}`;
  }

  /** Allocate a layer and upload `source` (single layer) into it. Returns the layer index. */
  add(source: TextureSource): number {
    if (source.width !== this.width || source.height !== this.height) throw new Error(`Layer size ${source.width}x${source.height} does not match pool ${this.width}x${this.height}`);
    const layer = this.free.pop() ?? this.next++;
    if (layer >= this.capacity) this.grow(layer + 1);
    this.write(layer, source);
    return layer;
  }

  release(layer: number): void {
    this.free.push(layer);
  }

  createView(): GPUTextureView {
    return this.texture.createView({ dimension: '2d-array' });
  }

  dispose(): void {
    this.texture.dispose();
  }

  private write(layer: number, source: TextureSource): void {
    const levels = source.layers[0];
    const handle = this.texture.handle;
    if (this.compressed) {
      const count = Math.min(levels.length, this.mipLevelCount);
      for (let level = 0; level < count; level++) writeBCLevel(this.device, handle, source.format as BCFormat, levels[level], level, layer, this.width, this.height);
      return;
    }
    const given = this.mipmaps ? 1 : Math.min(levels.length, this.mipLevelCount);
    for (let level = 0; level < given; level++) {
      const w = Math.max(1, this.width >> level);
      const h = Math.max(1, this.height >> level);
      const src = levels[level];
      const pixels = source.format.startsWith('bc') ? decodeBC(source.format as BCFormat, src.data, w, h) : bgraToRgba(src.data, source.format === 'bgra8');
      writeRGBALevel(this.device, handle, pixels, w, h, level, layer);
    }
    if (this.mipmaps && this.mipLevelCount > 1) this.mipmaps.generate(this.texture, undefined, layer, 1);
  }

  private grow(count: number): void {
    let capacity = this.capacity;
    while (capacity < count) capacity *= 2;
    const next = this.create(capacity);
    const encoder = this.device.createCommandEncoder({ label: 'layer-pool-grow' });
    for (let level = 0; level < this.mipLevelCount; level++) {
      const w = Math.max(1, this.width >> level);
      const h = Math.max(1, this.height >> level);
      const block = this.compressed ? 4 : 1;
      encoder.copyTextureToTexture(
        { texture: this.texture.handle, mipLevel: level },
        { texture: next.handle, mipLevel: level },
        [Math.ceil(w / block) * block, Math.ceil(h / block) * block, this.capacity],
      );
    }
    this.device.queue.submit([encoder.finish()]);
    this.texture.dispose();
    this.texture = next;
    this.capacity = capacity;
    this.generation++;
  }

  private create(layers: number): Texture {
    const renderable = !this.compressed && !!this.mipmaps;
    return new Texture(this.device, {
      label: this.descriptor.label ?? `layers:${this.format}:${this.width}x${this.height}`,
      size: [this.width, this.height, layers],
      format: this.format,
      mipLevelCount: this.mipLevelCount,
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.COPY_SRC | (renderable ? TextureUsage.RENDER_ATTACHMENT : 0),
    });
  }
}

function bgraToRgba(data: Uint8Array, bgra: boolean): Uint8Array {
  if (!bgra) return data;
  const out = new Uint8Array(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = data[i + 2]; out[i + 1] = data[i + 1]; out[i + 2] = data[i]; out[i + 3] = data[i + 3];
  }
  return out;
}
