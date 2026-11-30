import { TextureUsage } from '../core/constants';
import { Texture } from '../core/Texture';
import { bcBlockBytes, bcLevelBytes, decodeBC, type BCFormat } from './bcDecode';
import { fullMipCount, type MipmapGenerator } from './MipmapGenerator';

export type TextureSourceFormat = BCFormat | 'rgba8' | 'bgra8';

export interface TextureSourceLevel {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Decoded or block-compressed image data, ready to upload. */
export interface TextureSource {
  label?: string;
  format: TextureSourceFormat;
  width: number;
  height: number;
  /** levels[layer][mip]; a cube map has 6 layers (+X, -X, +Y, -Y, +Z, -Z). */
  layers: TextureSourceLevel[][];
  dimension?: '2d' | 'cube' | '2d-array';
  /** Build missing levels on the GPU (uncompressed only). Default: when only level 0 is given. */
  generateMipmaps?: boolean;
}

export interface UploadedTexture {
  texture: Texture;
  /** View dimension to bind it with. */
  dimension: GPUTextureViewDimension;
  /** True when kept block-compressed on the GPU. */
  compressed: boolean;
  /** False for BC1/DXT1 sources: their alpha is not meaningful. */
  hasAlpha: boolean;
}

export interface TextureFactoryOptions {
  /** Device has 'texture-compression-bc'. */
  bc: boolean;
  mipmaps?: MipmapGenerator;
  /** Extra usage flags (e.g. COPY_SRC for atlases). */
  usage?: number;
}

const BC_GPU_FORMAT: Record<BCFormat, GPUTextureFormat> = {
  bc1: 'bc1-rgba-unorm',
  bc2: 'bc2-rgba-unorm',
  bc3: 'bc3-rgba-unorm',
};

/** True if a BC source can stay compressed (WebGPU needs a block-aligned base level). */
export function canUploadCompressed(source: TextureSource, bc: boolean): boolean {
  return bc && source.format.startsWith('bc') && source.width % 4 === 0 && source.height % 4 === 0;
}

/**
 * Upload a TextureSource. BC data stays compressed when the device supports
 * it and the size is block-aligned; otherwise it is decoded to RGBA8 on the
 * CPU (and gets GPU-generated mips if levels are missing).
 */
export function createTextureFromSource(device: GPUDevice, source: TextureSource, options: TextureFactoryOptions): UploadedTexture {
  const dimension: GPUTextureViewDimension = source.dimension ?? (source.layers.length === 6 ? 'cube' : '2d');
  const layerCount = source.layers.length;
  const hasAlpha = source.format !== 'bc1';
  const compressed = canUploadCompressed(source, options.bc);
  const givenLevels = Math.min(...source.layers.map((l) => l.length));
  if (givenLevels < 1) throw new Error(`Texture ${source.label ?? ''} has no image data`);

  if (compressed) {
    const format = BC_GPU_FORMAT[source.format as BCFormat];
    const mipLevelCount = Math.min(givenLevels, fullMipCount(source.width, source.height));
    const texture = new Texture(device, {
      label: source.label,
      size: [source.width, source.height, layerCount],
      format,
      mipLevelCount,
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | (options.usage ?? 0),
    });
    for (let layer = 0; layer < layerCount; layer++) {
      for (let level = 0; level < mipLevelCount; level++) writeBCLevel(device, texture.handle, source.format as BCFormat, source.layers[layer][level], level, layer, source.width, source.height);
    }
    return { texture, dimension, compressed: true, hasAlpha };
  }

  const format: GPUTextureFormat = source.format === 'bgra8' ? 'bgra8unorm' : 'rgba8unorm';
  const generate = (source.generateMipmaps ?? givenLevels === 1) && !!options.mipmaps;
  const mipLevelCount = generate ? fullMipCount(source.width, source.height) : Math.min(givenLevels, fullMipCount(source.width, source.height));
  const texture = new Texture(device, {
    label: source.label,
    size: [source.width, source.height, layerCount],
    format,
    mipLevelCount,
    usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | (generate ? TextureUsage.RENDER_ATTACHMENT : 0) | (options.usage ?? 0),
  });
  const uploadLevels = generate ? 1 : mipLevelCount;
  for (let layer = 0; layer < layerCount; layer++) {
    for (let level = 0; level < uploadLevels; level++) {
      const src = source.layers[layer][level];
      const width = Math.max(1, source.width >> level);
      const height = Math.max(1, source.height >> level);
      const pixels = source.format.startsWith('bc') ? decodeBC(source.format as BCFormat, src.data, width, height) : src.data;
      writeRGBALevel(device, texture.handle, pixels, width, height, level, layer);
    }
  }
  if (generate) options.mipmaps!.generate(texture);
  return { texture, dimension, compressed: false, hasAlpha };
}

/** Write a BC level, padding short data and rounding small levels up to a whole block. */
export function writeBCLevel(device: GPUDevice, texture: GPUTexture, format: BCFormat, level: TextureSourceLevel, mipLevel: number, layer: number, baseWidth: number, baseHeight: number): void {
  const width = Math.max(1, baseWidth >> mipLevel);
  const height = Math.max(1, baseHeight >> mipLevel);
  const blocksX = Math.ceil(width / 4);
  const blocksY = Math.ceil(height / 4);
  const bytes = bcLevelBytes(format, width, height);
  const data = level.data.length >= bytes ? level.data : padded(level.data, bytes);
  device.queue.writeTexture(
    { texture, mipLevel, origin: [0, 0, layer] },
    data as Uint8Array<ArrayBuffer>,
    { offset: 0, bytesPerRow: blocksX * bcBlockBytes(format), rowsPerImage: blocksY },
    [blocksX * 4, blocksY * 4, 1],
  );
}

export function writeRGBALevel(device: GPUDevice, texture: GPUTexture, data: Uint8Array, width: number, height: number, mipLevel: number, layer: number): void {
  const bytes = width * height * 4;
  const pixels = data.length >= bytes ? data : padded(data, bytes);
  device.queue.writeTexture(
    { texture, mipLevel, origin: [0, 0, layer] },
    pixels as Uint8Array<ArrayBuffer>,
    { offset: 0, bytesPerRow: width * 4, rowsPerImage: height },
    [width, height, 1],
  );
}

function padded(data: Uint8Array, length: number): Uint8Array {
  const out = new Uint8Array(length);
  out.set(data.subarray(0, length));
  return out;
}
