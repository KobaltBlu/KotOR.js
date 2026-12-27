import { Buffer } from '../core/Buffer';
import { BufferUsage } from '../core/constants';

/**
 * A storage buffer of 32-bit words filled front to back each frame, and
 * uploaded only when what was put differs from what it holds.
 */
export class WordBuffer {
  buffer: Buffer;
  words: Uint32Array;
  floats: Float32Array;
  private changed = false;

  constructor(private readonly device: GPUDevice, private readonly label: string, words: number) {
    this.words = new Uint32Array(words);
    this.floats = new Float32Array(this.words.buffer);
    this.buffer = this.create();
  }

  /** Make room for `words`; true when that replaced the buffer. */
  reserve(words: number): boolean {
    if (words <= this.words.length) return false;
    let size = this.words.length;
    while (size < words) size *= 2;
    const old = this.words;
    this.words = new Uint32Array(size);
    this.words.set(old);
    this.floats = new Float32Array(this.words.buffer);
    this.buffer.dispose();
    this.buffer = this.create();
    this.changed = true;
    return true;
  }

  put(at: number, value: number): void {
    if (this.words[at] === value) return;
    this.words[at] = value;
    this.changed = true;
  }

  /** Upload the first `words`; `always` when they were written straight into the arrays. */
  upload(words: number, always = false): void {
    if (!this.changed && !always) return;
    this.changed = false;
    this.device.queue.writeBuffer(this.buffer.handle, 0, this.words.buffer, 0, words * 4);
  }

  private create(): Buffer {
    return new Buffer(this.device, { label: this.label, size: this.words.length * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }
}
