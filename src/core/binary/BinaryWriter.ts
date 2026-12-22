import { Endians } from "@core/enums/resource/Endians";
import { encodeWindows1252 } from "@core/binary/windows1252";

const utf8Encoder = new TextEncoder();

function isUTF8(encoding: string): boolean {
  return encoding == 'utf8' || encoding == 'utf-8';
}

/**
 * BinaryWriter class.
 *
 * Writes little- or big-endian values at a cursor, growing the output as needed.
 * `buffer` is always exactly the bytes written so far (up to the furthest byte reached).
 * A buffer passed to the constructor is written in place for as long as it is big
 * enough, so callers that preallocate get their own array back.
 *
 * Integers wrap to their width (writeUInt8(256) writes 0, writeInt16(-1) writes FF FF).
 * Text is Windows-1252 unless 'utf8' is asked for.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file BinaryWriter.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class BinaryWriter {

  position: number = 0;
  endians: Endians = Endians.LITTLE;

  /** Backing storage; may be larger than the written length. */
  #data: Uint8Array;
  #view: DataView;
  /** Bytes written so far (the furthest byte reached). */
  #length: number = 0;

  /**
   * @param buffer - Optional buffer to write into. Its length counts as already written.
   * @param endians - The byte order of multi-byte values.
   */
  constructor( buffer = new Uint8Array(0), endians = Endians.LITTLE ){
    this.position = 0;
    this.endians = endians;
    this.#setData(buffer);
    this.#length = buffer.length;
  }

  #setData(data: Uint8Array): void {
    this.#data = data;
    this.#view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  get #isLE(): boolean {
    return this.endians != Endians.BIG;
  }

  /** The bytes written so far. */
  get buffer(): Uint8Array {
    if(this.#data.length !== this.#length){
      // Trim the spare capacity so callers get an exactly sized array.
      this.#setData(this.#data.slice(0, this.#length));
    }
    return this.#data;
  }

  set buffer(buffer: Uint8Array) {
    this.#setData(buffer);
    this.#length = buffer.length;
  }

  /** The number of bytes written so far. */
  get length(): number {
    return this.#length;
  }

  /** Drop the buffer. */
  dispose(): void {
    this.buffer = new Uint8Array(0);
    this.position = 0;
  }

  /** Moves the cursor to an absolute position. */
  seek(pos: number){
    this.position = pos;
  }

  /** Moves the cursor forward (or back, if negative). */
  skip(num: number){
    this.position += num;
  }

  /** The cursor position. */
  tell(){
    return this.position;
  }

  /**
   * Make room for `size` bytes at the cursor and return where they go. Capacity at least
   * doubles when it grows, so many small writes cost linear time overall.
   */
  #reserve(size: number): number {
    if(this.position < 0){
      throw new RangeError(`BinaryWriter: cannot write at negative position ${this.position}`);
    }
    const offset = this.position;
    const end = offset + size;
    if(end > this.#data.length){
      const capacity = Math.max(end, this.#data.length * 2, 64);
      const grown = new Uint8Array(capacity);
      grown.set(this.#data.subarray(0, this.#length));
      this.#setData(grown);
    }
    if(end > this.#length){
      this.#length = end;
    }
    this.position = end;
    return offset;
  }

  /** Copy bytes in at the cursor. */
  write(tmpBuffer: Uint8Array){
    if(!tmpBuffer || tmpBuffer.length === 0){ return; }
    const offset = this.#reserve(tmpBuffer.length);
    this.#data.set(tmpBuffer, offset);
  }

  /** Same as write. */
  writeBytes(bytes: Uint8Array){
    this.write(bytes);
  }

  writeInt8(int8: number = 0){
    const at = this.#reserve(1);
    this.#view.setInt8(at, int8);
  }

  writeUInt8(uint8: number = 0){
    const at = this.#reserve(1);
    this.#view.setUint8(at, uint8);
  }

  /** Same as writeUInt8. */
  writeByte(byte: number){
    this.writeUInt8(byte);
  }

  writeInt16(int16: number = 0){
    const at = this.#reserve(2);
    this.#view.setInt16(at, int16, this.#isLE);
  }

  writeUInt16(uint16: number = 0){
    const at = this.#reserve(2);
    this.#view.setUint16(at, uint16, this.#isLE);
  }

  writeInt32(int32: number = 0){
    const at = this.#reserve(4);
    this.#view.setInt32(at, int32, this.#isLE);
  }

  writeUInt32(uint32: number = 0){
    const at = this.#reserve(4);
    this.#view.setUint32(at, uint32, this.#isLE);
  }

  /** Accepts a bigint, or a number (exact up to 2^53). */
  writeInt64(int64: number | bigint = 0){
    const at = this.#reserve(8);
    this.#view.setBigInt64(at, BigInt.asIntN(64, BinaryWriter.#toBigInt(int64)), this.#isLE);
  }

  /** Accepts a bigint, or a number (exact up to 2^53). */
  writeUInt64(uint64: number | bigint = 0){
    const at = this.#reserve(8);
    this.#view.setBigUint64(at, BigInt.asUintN(64, BinaryWriter.#toBigInt(uint64)), this.#isLE);
  }

  static #toBigInt(value: number | bigint): bigint {
    if(typeof value === 'bigint') return value;
    return Number.isFinite(value) ? BigInt(Math.trunc(value)) : BigInt(0);
  }

  writeSingle(single: number = 0){
    const at = this.#reserve(4);
    this.#view.setFloat32(at, single, this.#isLE);
  }

  writeDouble(double: number = 0){
    const at = this.#reserve(8);
    this.#view.setFloat64(at, double, this.#isLE);
  }

  /** The first character of `char`, as one byte (or UTF-8 bytes with 'utf8'). */
  writeChar(char: string, encoding='ascii'){
    if(!char?.length){ return; }
    this.writeChars(char.charAt(0), encoding);
  }

  /**
   * Text, with no terminator. Windows-1252 (characters it can't represent become '?'),
   * or UTF-8 with 'utf8'. An array writes the first character of each element.
   */
  writeChars(chars: string | string[] = [], encoding='ascii'){
    const text = typeof chars === 'string'
      ? chars
      : Array.from(chars || [], (c) => String(c ?? '').charAt(0)).join('');
    if(!text.length){ return; }
    this.write(isUTF8(encoding) ? utf8Encoder.encode(text) : encodeWindows1252(text));
  }

  /** Same as writeChars (no terminator). */
  writeString(string: string, encoding='ascii'){
    this.writeChars(string, encoding);
  }

  /** Text followed by a 0 byte. */
  writeStringNullTerminated(string: string, encoding='ascii'){
    this.writeChars(string, encoding);
    this.writeByte(0);
  }

  /** No-op; kept for callers that close writers. */
  close(){
  }

}
