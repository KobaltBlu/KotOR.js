/**
 * BitReaderLE class.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file BitReaderLE.ts
 * @autthor Lachjames <https://github.com/Lachjames> (Ported from FFmpeg)
 * @author KobaltBlu <https://github.com/KobaltBlu> (Modified for KotOR JS)
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class BitReaderLE {
  readonly buf: Uint8Array;
  private bitPos: number; // absolute bit position into buffer
  private bitSize: number; // total bits
  private view: DataView; // reads a whole word from any byte offset
  private wordEnd: number; // last byte offset a whole word can be read from

  constructor(buffer: Uint8Array, bitOffset = 0, bitLength?: number) {
    this.buf = buffer;
    this.bitPos = bitOffset >>> 0;
    const totalBits = (buffer.byteLength << 3) >>> 0;
    this.bitSize = bitLength !== undefined ? Math.min(bitLength, totalBits) : totalBits;
    this.view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
    this.wordEnd = buffer.byteLength - 4;
  }

  bitsLeft(): number {
    return this.bitSize - this.bitPos;
  }

  align32(): void {
    const mis = this.bitPos & 31;
    if (mis) this.bitPos += (32 - mis);
  }

  skipBits(n: number): void {
    this.bitPos += n >>> 0;
  }

  /** Move to a position reached by reading buf directly */
  seek(bitPos: number): void {
    if (bitPos > this.bitSize) throw new RangeError('readBits beyond end');
    this.bitPos = bitPos;
  }

  /** Read a single bit */
  readBit(): number {
    const pos = this.bitPos;
    if (pos >= this.bitSize) throw new RangeError('readBits beyond end');
    this.bitPos = pos + 1;
    return (this.buf[pos >>> 3] >>> (pos & 7)) & 1;
  }

  // Read n bits (n <= 32) little-endian order
  readBits(n: number): number {
    if (n === 0) return 0;
    if (n < 0 || n > 32) throw new RangeError('readBits n out of range');
    if (this.bitPos + n > this.bitSize) throw new RangeError('readBits beyond end');

    const pos = this.bitPos;
    const byteIndex = pos >>> 3;
    const bitInByte = pos & 7;

    // One word holds the whole value when it is 25 bits or fewer, whatever bit it starts on
    if (n <= 25 && byteIndex <= this.wordEnd) {
      this.bitPos = pos + n;
      return (this.view.getUint32(byteIndex, true) >>> bitInByte) & ((1 << n) - 1);
    }

    // Wider values, and the last bytes of the buffer
    let out = 0;
    let bitsRead = 0;
    let currentPos = pos;

    while (bitsRead < n) {
      const currentByteIndex = currentPos >>> 3;
      const currentBitInByte = currentPos & 7;
      const bitsThisRound = Math.min(8 - currentBitInByte, n - bitsRead);

      const b = this.buf[currentByteIndex];
      const mask = ((1 << bitsThisRound) - 1) << currentBitInByte;
      const v = (b & mask) >>> currentBitInByte;

      out |= v << bitsRead;
      bitsRead += bitsThisRound;
      currentPos += bitsThisRound;
    }

    this.bitPos = currentPos;
    return out >>> 0;
  }

  /**
   * The next n bits (n <= 25) without advancing. Bits past the end of the buffer
   * read as 0, so the caller has to check bitsLeft() before using them.
   */
  peekBitsPadded(n: number): number {
    const byteIndex = this.bitPos >>> 3;
    let word = 0;
    if (byteIndex <= this.wordEnd) {
      word = this.view.getUint32(byteIndex, true);
    } else {
      for (let i = byteIndex; i < this.buf.length; i++) word |= this.buf[i] << ((i - byteIndex) << 3);
    }
    return (word >>> (this.bitPos & 7)) & ((1 << n) - 1);
  }

  /** Peek at the next n bits without advancing the read position */
  peekBits(n: number): number {
    const save = this.bitPos;
    const v = this.readBits(n);
    this.bitPos = save;
    return v;
  }

  /** Return the current absolute bit position (for debugging / alignment checks) */
  getBitPos(): number {
    return this.bitPos;
  }

  /** Read signed value: n-bit unsigned then sign-extend */
  readSigned(width: number): number {
    const u = this.readBits(width);
    const signBit = 1 << (width - 1);
    return (u ^ signBit) - signBit;
  }

  // Read n bits in big-endian order for testing
  readBitsBE(n: number): number {
    if (n === 0) return 0;
    if (n < 0 || n > 32) throw new RangeError('readBitsBE n out of range');
    if (this.bitPos + n > this.bitSize) throw new RangeError('readBitsBE beyond end');

    let out = 0;
    let pos = this.bitPos;

    for (let i = 0; i < n; i++) {
      const byteIndex = (pos >>> 3) | 0;
      const bitInByte = 7 - (pos & 7); // MSB first
      const b = this.buf[byteIndex];
      const bit = (b >> bitInByte) & 1;
      out = (out << 1) | bit;
      pos++;
    }

    this.bitPos = pos;
    return out >>> 0;
  }
}