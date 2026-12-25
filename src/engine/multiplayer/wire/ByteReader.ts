import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

const DECODER = new TextDecoder('utf-8', { fatal: true });

/** Bounds-checked little-endian reader. Every read past the end throws a ProtocolError. */
export class ByteReader {
  #bytes: Uint8Array;
  #view: DataView;
  #at = 0;

  constructor(bytes: Uint8Array){
    this.#bytes = bytes;
    this.#view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }

  get remaining(): number {
    return this.#bytes.length - this.#at;
  }

  #take(count: number): number {
    if(count > this.remaining){
      throw new ProtocolError(`Needed ${count} bytes, ${this.remaining} left`);
    }
    const at = this.#at;
    this.#at += count;
    return at;
  }

  u8(): number { return this.#view.getUint8(this.#take(1)); }
  u16(): number { return this.#view.getUint16(this.#take(2), true); }
  u32(): number { return this.#view.getUint32(this.#take(4), true); }
  i32(): number { return this.#view.getInt32(this.#take(4), true); }
  bool(): boolean { return this.u8() !== 0; }

  /** Only finite numbers: a NaN position would spread through the simulation. */
  f32(): number {
    const value = this.#view.getFloat32(this.#take(4), true);
    if(!Number.isFinite(value)){
      throw new ProtocolError('Number is not finite');
    }
    return value;
  }

  raw(count: number): Uint8Array {
    const at = this.#take(count);
    return this.#bytes.subarray(at, at + count);
  }

  bytes(): Uint8Array {
    return this.raw(this.u32());
  }

  string(maxBytes = 4096): string {
    const length = this.u32();
    if(length > maxBytes){
      throw new ProtocolError(`Text of ${length} bytes is over the ${maxBytes} byte limit`);
    }
    try{
      return DECODER.decode(this.raw(length));
    }catch(e){
      if(e instanceof ProtocolError) throw e;
      throw new ProtocolError('Text is not valid UTF-8');
    }
  }

  /** Counterpart of ByteWriter.block: a reader limited to the block, which is then skipped whole. */
  block(): ByteReader {
    return new ByteReader(this.bytes());
  }
}
