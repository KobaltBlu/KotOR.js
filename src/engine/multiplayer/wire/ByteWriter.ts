const ENCODER = new TextEncoder();

/** Growable little-endian byte buffer. */
export class ByteWriter {
  #bytes: Uint8Array;
  #view: DataView;
  #length = 0;

  constructor(capacity = 256){
    this.#bytes = new Uint8Array(capacity);
    this.#view = new DataView(this.#bytes.buffer);
  }

  get length(): number {
    return this.#length;
  }

  #reserve(count: number): number {
    const at = this.#length;
    const needed = at + count;
    if(needed > this.#bytes.length){
      const grown = new Uint8Array(Math.max(needed, this.#bytes.length * 2));
      grown.set(this.#bytes.subarray(0, at));
      this.#bytes = grown;
      this.#view = new DataView(grown.buffer);
    }
    this.#length = needed;
    return at;
  }

  u8(value: number): this { const at = this.#reserve(1); this.#view.setUint8(at, value); return this; }
  u16(value: number): this { const at = this.#reserve(2); this.#view.setUint16(at, value, true); return this; }
  u32(value: number): this { const at = this.#reserve(4); this.#view.setUint32(at, value >>> 0, true); return this; }
  i32(value: number): this { const at = this.#reserve(4); this.#view.setInt32(at, value, true); return this; }
  f32(value: number): this { const at = this.#reserve(4); this.#view.setFloat32(at, value, true); return this; }
  bool(value: boolean): this { return this.u8(value ? 1 : 0); }

  raw(value: Uint8Array): this {
    const at = this.#reserve(value.length);
    this.#bytes.set(value, at);
    return this;
  }

  bytes(value: Uint8Array): this {
    return this.u32(value.length).raw(value);
  }

  string(value: string): this {
    return this.bytes(ENCODER.encode(value));
  }

  /** Writes a u32 length, then whatever `body` writes, so a reader can skip what it does not know. */
  block(body: (writer: ByteWriter) => void): this {
    const at = this.#reserve(4);
    body(this);
    this.#view.setUint32(at, this.#length - at - 4, true);
    return this;
  }

  finish(): Uint8Array {
    return this.#bytes.slice(0, this.#length);
  }
}
