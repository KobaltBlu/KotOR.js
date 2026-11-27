interface BufferWrite { buffer: GPUBuffer; offset: number; data: ArrayBufferView }
interface TextureWrite {
  destination: GPUTexelCopyTextureInfo;
  data: ArrayBufferView;
  layout: GPUTexelCopyBufferLayout;
  size: GPUExtent3D;
}

/**
 * Batches buffer/texture writes made during a frame and flushes them in
 * order before the frame's command buffer is submitted.
 */
export class ResourceUploader {
  private bufferWrites: BufferWrite[] = [];
  private textureWrites: TextureWrite[] = [];

  constructor(readonly device: GPUDevice) {}

  enqueueBuffer(buffer: GPUBuffer, data: ArrayBufferView, offset = 0): void {
    this.bufferWrites.push({ buffer, offset, data });
  }

  enqueueTexture(destination: GPUTexelCopyTextureInfo, data: ArrayBufferView, layout: GPUTexelCopyBufferLayout, size: GPUExtent3D): void {
    this.textureWrites.push({ destination, data, layout, size });
  }

  get pendingWrites(): number {
    return this.bufferWrites.length + this.textureWrites.length;
  }

  flush(): void {
    const queue = this.device.queue;
    for (const w of this.bufferWrites) queue.writeBuffer(w.buffer, w.offset, w.data as GPUAllowSharedBufferSource);
    for (const w of this.textureWrites) queue.writeTexture(w.destination, w.data, w.layout, w.size);
    this.bufferWrites = [];
    this.textureWrites = [];
  }
}
