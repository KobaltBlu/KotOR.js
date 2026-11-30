import { Texture, TextureUsage } from "@gpu";

/** 64x64 tiling offsets of up to ±24/255 around neutral grey, for installs without distortiontex. */
export function createNoiseDistortionTexture(device: GPUDevice): Texture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    data[i * 4] = 128 + ((Math.random() * 48) | 0) - 24;
    data[i * 4 + 1] = 128 + ((Math.random() * 48) | 0) - 24;
    data[i * 4 + 2] = 128;
    data[i * 4 + 3] = 255;
  }
  const texture = new Texture(device, { label: 'distortion-noise', size: [size, size], format: 'rgba8unorm', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: texture.handle }, data, { bytesPerRow: size * 4 }, [size, size]);
  return texture;
}
