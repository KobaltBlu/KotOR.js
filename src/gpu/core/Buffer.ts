import { BufferUsage, MapMode } from './constants';

const align4 = (v: number) => Math.ceil(v / 4) * 4;

/** A GPUBuffer with its size rounded up to the 4-byte copy alignment. */
export class Buffer {
  readonly handle: GPUBuffer;
  readonly size: number;
  readonly usage: number;

  constructor(readonly device: GPUDevice, descriptor: GPUBufferDescriptor) {
    this.size = align4(Math.max(4, descriptor.size));
    this.usage = descriptor.usage;
    this.handle = device.createBuffer({ ...descriptor, size: this.size });
  }

  static fromTypedArray(device: GPUDevice, data: ArrayBufferView, usage: number, label?: string): Buffer {
    const buffer = new Buffer(device, { label, size: data.byteLength, usage: usage | BufferUsage.COPY_DST });
    buffer.write(data);
    return buffer;
  }

  /** Queue a write. Byte length is padded to 4 as writeBuffer requires. */
  write(data: ArrayBufferView, offset = 0): void {
    const length = align4(data.byteLength);
    if (offset + length > this.size) throw new RangeError('Buffer write exceeds allocation');
    if (length === data.byteLength) {
      this.device.queue.writeBuffer(this.handle, offset, data.buffer, data.byteOffset, data.byteLength);
      return;
    }
    const padded = new Uint8Array(length);
    padded.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    this.device.queue.writeBuffer(this.handle, offset, padded);
  }

  async read(offset = 0, size = this.size - offset): Promise<ArrayBuffer> {
    if (!(this.usage & BufferUsage.MAP_READ)) throw new Error('Buffer was not created with MAP_READ usage');
    await this.handle.mapAsync(MapMode.READ, offset, size);
    const copy = this.handle.getMappedRange(offset, size).slice(0);
    this.handle.unmap();
    return copy;
  }

  dispose(): void {
    this.handle.destroy();
  }
}
