import { Endians } from "@core/enums/resource/Endians";
import { decodeWindows1252, windows1252Char } from "@core/binary/windows1252";

const utf8Decoder = new TextDecoder('utf-8');

/**
 * BinaryReader class.
 *
 * Reads little- or big-endian values from a Uint8Array, which may be a view into a
 * larger buffer.
 *
 * Out-of-range reads: every read advances the cursor by its width, whether or not the
 * bytes exist. A number that doesn't fit entirely inside the buffer reads as 0; strings
 * and byte arrays return only the bytes that exist. Nothing throws.
 *
 * Text is Windows-1252 unless 'utf8' is asked for.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file BinaryReader.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class BinaryReader {

  position: number = 0;
  buffer: Uint8Array;
  bufferView: DataView;
  endians: Endians = Endians.LITTLE;
  isLE: boolean;

  /**
   * @param reader - The bytes to read. A subarray reads only its own bytes.
   * @param endians - The byte order of multi-byte values.
   */
  constructor(reader: Uint8Array, endians = Endians.LITTLE){
    this.position = 0;
    this.endians = endians;
    this.isLE = endians == Endians.LITTLE;
    this.#setBuffer(reader);
  }

  #setBuffer(buffer: Uint8Array): void {
    this.buffer = buffer;
    // Respect the view's own window: a subarray must not read its parent's bytes.
    this.bufferView = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  }

  /** True when `size` bytes starting at the cursor are all inside the buffer. */
  #fits(size: number): boolean {
    return this.position >= 0 && this.position + size <= this.buffer.length;
  }

  /** Sets the byte order of multi-byte values. */
  setEndian(endian: Endians){
    this.endians = endian;
    this.isLE = endian == Endians.LITTLE;
  }

  /** Moves the cursor to an absolute position. */
  seek(pos: number): void {
    this.position = pos;
  }

  /** Moves the cursor forward (or back, if negative). */
  skip(num: number): void {
    this.position += num;
  }

  /** The number of bytes in the buffer. */
  length(){
    return this.buffer.length;
  }

  /** The cursor position. */
  tell(): number {
    return this.position;
  }

  readInt8(): number {
    const value = this.#fits(1) ? this.bufferView.getInt8(this.position) : 0;
    this.position += 1;
    return value;
  }

  readUInt8(): number {
    const value = this.#fits(1) ? this.bufferView.getUint8(this.position) : 0;
    this.position += 1;
    return value;
  }

  readInt16(): number {
    const value = this.#fits(2) ? this.bufferView.getInt16(this.position, this.isLE) : 0;
    this.position += 2;
    return value;
  }

  readUInt16(): number {
    const value = this.#fits(2) ? this.bufferView.getUint16(this.position, this.isLE) : 0;
    this.position += 2;
    return value;
  }

  readInt32(): number {
    const value = this.#fits(4) ? this.bufferView.getInt32(this.position, this.isLE) : 0;
    this.position += 4;
    return value;
  }

  readUInt32(): number {
    const value = this.#fits(4) ? this.bufferView.getUint32(this.position, this.isLE) : 0;
    this.position += 4;
    return value;
  }

  readInt64(): bigint {
    const value = this.#fits(8) ? this.bufferView.getBigInt64(this.position, this.isLE) : BigInt(0);
    this.position += 8;
    return value;
  }

  readUInt64(): bigint {
    const value = this.#fits(8) ? this.bufferView.getBigUint64(this.position, this.isLE) : BigInt(0);
    this.position += 8;
    return value;
  }

  readSingle(): number {
    const value = this.#fits(4) ? this.bufferView.getFloat32(this.position, this.isLE) : 0;
    this.position += 4;
    return value;
  }

  readDouble(): number {
    const value = this.#fits(8) ? this.bufferView.getFloat64(this.position, this.isLE) : 0;
    this.position += 8;
    return value;
  }

  /** Same as readUInt8. */
  readByte(): number {
    return this.readUInt8();
  }

  /** Same as readInt8. */
  readSByte(): number {
    return this.readInt8();
  }

  /** One Windows-1252 character; '\0' past the end. */
  readChar(): string {
    if(!this.#fits(1)){
      this.position += 1;
      return '\0';
    }
    return windows1252Char(this.readUInt8());
  }

  /**
   * `num` bytes decoded as text (Windows-1252, or UTF-8 with 'utf8'). Only the bytes
   * that exist are decoded; the cursor still advances by `num`.
   */
  readChars(num: number, encoding: string = 'latin1'): string {
    const bytes = this.#view(num);
    this.position += Math.max(0, num);
    if(encoding == 'utf8' || encoding == 'utf-8'){
      return utf8Decoder.decode(bytes);
    }
    return decodeWindows1252(bytes);
  }

  /** A null-terminated Windows-1252 string. The cursor ends just past the terminator. */
  readString(): string {
    const start = Math.max(0, this.position);
    let end = start;
    while(end < this.buffer.length && this.buffer[end] !== 0){
      end++;
    }
    const value = decodeWindows1252(this.buffer.subarray(start, end));
    // Past the terminator, or to the end of the buffer when there isn't one.
    this.position = end < this.buffer.length ? end + 1 : Math.max(this.position, this.buffer.length);
    return value;
  }

  /** A copy of the next `num` bytes (only those that exist). The cursor advances by `num`. */
  readBytes(num: number): Uint8Array {
    const bytes = this.#view(num).slice();
    this.position += Math.max(0, num);
    return bytes;
  }

  /** The existing bytes in [position, position + num) as a view. */
  #view(num: number): Uint8Array {
    const start = Math.min(Math.max(0, this.position), this.buffer.length);
    const end = Math.min(Math.max(start, this.position + num), this.buffer.length);
    return this.buffer.subarray(start, end);
  }

  /**
   * A new reader over a copy of bytes [offset, end). `end` defaults to the end of the
   * buffer.
   */
  slice(offset = 0, end?: number): BinaryReader {
    const buffer = this.buffer.slice(offset, end ?? this.buffer.length);
    return new BinaryReader(buffer, this.endians);
  }

  /** Read a different buffer from the start. */
  reuse(buffer: Uint8Array){
    this.position = 0;
    this.#setBuffer(buffer);
  }

  /** Drop the buffer. */
  dispose(){
    this.position = 0;
    this.#setBuffer(new Uint8Array(0));
  }

}
