import type { Texture } from "@gpu";

/** Read an rgba8unorm texture back as tightly packed top-down RGBA rows. */
export async function readTexturePixels(device: GPUDevice, texture: Texture, opaque = false): Promise<Uint8ClampedArray<ArrayBuffer>> {
  const width = texture.width, height = texture.height;
  const bytesPerRow = Math.ceil((width * 4) / 256) * 256;
  const buffer = device.createBuffer({ label: 'readback', size: bytesPerRow * height, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  const encoder = device.createCommandEncoder({ label: 'readback' });
  encoder.copyTextureToBuffer({ texture: texture.handle }, { buffer, bytesPerRow }, [width, height]);
  device.queue.submit([encoder.finish()]);
  try {
    await buffer.mapAsync(GPUMapMode.READ);
    const mapped = new Uint8Array(buffer.getMappedRange());
    const pixels = new Uint8ClampedArray(new ArrayBuffer(width * height * 4));
    for (let y = 0; y < height; y++) pixels.set(mapped.subarray(y * bytesPerRow, y * bytesPerRow + width * 4), y * width * 4);
    if (opaque) for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
    buffer.unmap();
    return pixels;
  } finally {
    buffer.destroy();
  }
}
