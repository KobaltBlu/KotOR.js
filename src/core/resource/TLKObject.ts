import { BinaryReader } from "@core/binary/BinaryReader";
import { BinaryWriter } from "@core/binary/BinaryWriter";
import { TLKString } from "@core/resource/TLKString";
import { TLKStringFlags } from "@core/enums/resource/TLKStringFlags";
import { encodeWindows1252 } from "@core/binary/windows1252";

export interface TLKStringUpdate {
  Value?: string;
  SoundResRef?: string;
  flags?: number;
  VolumeVariance?: number;
  PitchVariance?: number;
  SoundLength?: number;
}


const TLK_HEADER_SIZE = 20;
const TLK_ENTRY_SIZE = 40;

function isIndexKey(prop: string | symbol): prop is string {
  if(typeof prop !== 'string' || !prop.length) return false;
  const c = prop.charCodeAt(0);
  return c >= 48 && c <= 57 && String(Number(prop) >>> 0) === prop;
}

/**
 * A TLKString[] that builds each entry the first time it is read. Index reads, `length`,
 * `in`, iteration and array methods all behave like a filled array. Any write to the
 * array (set, delete, push, splice, length change) builds every entry first, so edits
 * always work on a plain, complete array.
 */
function createLazyTLKStrings(buffer: Uint8Array, count: number, entriesOffset: number): { strings: TLKString[], materializeAll: () => void } {
  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const decoder = new TextDecoder('latin1');
  const target: TLKString[] = new Array(count);
  let lazy = true;

  const readResRef = (pos: number): string => {
    let s = '';
    for(let i = 0; i < 16; i++){
      const c = buffer[pos + i];
      if(!c) break;
      s += String.fromCharCode(c);
    }
    return s;
  };

  const build = (i: number): TLKString => {
    const pos = TLK_HEADER_SIZE + i * TLK_ENTRY_SIZE;
    const flags = view.getUint32(pos, true) >>> 0;
    const hasText = (flags & TLKStringFlags.TEXT_PRESENT) !== 0;
    const hasSound = (flags & TLKStringFlags.SND_PRESENT) !== 0;
    const hasSoundLength = (flags & TLKStringFlags.SNDLENGTH_PRESENT) !== 0;
    const strOffset = view.getUint32(pos + 28, true);
    const strLen = view.getUint32(pos + 32, true);
    const start = entriesOffset + strOffset;
    const value = hasText && strLen > 0
      ? decoder.decode(buffer.subarray(start, start + strLen)).replace(/\0[\s\S]*$/g, '')
      : '';
    return new TLKString(
      flags,
      hasSound ? readResRef(pos + 4) : '',
      view.getUint32(pos + 20, true),
      view.getUint32(pos + 24, true),
      start,
      hasText ? strLen : 0,
      hasSoundLength ? view.getUint32(pos + 36, true) : 0,
      value
    );
  };

  const ensure = (i: number): TLKString | undefined => {
    let entry = target[i];
    if(entry === undefined && lazy && i < count){
      entry = target[i] = build(i);
    }
    return entry;
  };

  const materializeAll = (): void => {
    if(!lazy) return;
    for(let i = 0; i < count; i++){
      if(target[i] === undefined) target[i] = build(i);
    }
    lazy = false;
  };

  const strings = new Proxy(target, {
    get(t, prop, receiver){
      if(lazy && isIndexKey(prop)) return ensure(+prop);
      return Reflect.get(t, prop, receiver);
    },
    has(t, prop){
      if(lazy && isIndexKey(prop) && +prop < count) return true;
      return Reflect.has(t, prop);
    },
    getOwnPropertyDescriptor(t, prop){
      if(lazy && isIndexKey(prop)) ensure(+prop);
      return Reflect.getOwnPropertyDescriptor(t, prop);
    },
    ownKeys(t){
      materializeAll();
      return Reflect.ownKeys(t);
    },
    set(t, prop, value, receiver){
      materializeAll();
      return Reflect.set(t, prop, value, receiver);
    },
    deleteProperty(t, prop){
      materializeAll();
      return Reflect.deleteProperty(t, prop);
    },
    defineProperty(t, prop, desc){
      materializeAll();
      return Reflect.defineProperty(t, prop, desc);
    },
  });

  return { strings, materializeAll };
}

/**
 * TLKObject class.
 * 
 * Class representing a Talk Table file in memory.
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file TLKObject.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class TLKObject {

  TLKStrings: TLKString[] = [];

  FileType: string;
  FileVersion: string;
  LanguageID: number;
  StringCount: number;
  StringEntriesOffset: number;

  #materializeAll?: () => void;

  /** Build every entry of a lazily loaded table (no-op when loaded eagerly). */
  materializeAll(): void {
    this.#materializeAll?.();
  }

  /**
   * Parses a dialog.tlk buffer in two sequential passes:
   * Pass 1 — reads all 40-byte DataElement records with no random seeks.
   * Pass 2 — decodes string values from the string-data section using
   * Uint8Array.subarray (zero-copy views) and a single TextDecoder.
   *
   * The BinaryReader and raw buffer are released immediately after parsing.
   */
  loadFromBuffer(buffer: Uint8Array, options: { lazy?: boolean } = {}): void {
    const reader = new BinaryReader(buffer);
    reader.seek(0);

    this.FileType             = reader.readChars(4);
    this.FileVersion          = reader.readChars(4);
    this.LanguageID           = reader.readUInt32();
    this.StringCount          = reader.readUInt32();
    this.StringEntriesOffset  = reader.readUInt32();
    this.#materializeAll = undefined;

    if(options.lazy){
      // Keep the file in memory and build each entry the first time it is read.
      const lazy = createLazyTLKStrings(buffer, this.StringCount, this.StringEntriesOffset);
      this.TLKStrings = lazy.strings;
      this.#materializeAll = lazy.materializeAll;
      return;
    }

    // Pass 1: read all DataElement records sequentially (40 bytes each, no seeks)
    reader.seek(20);
    const records: {
      flags: number;
      soundResRef: string;
      volVar: number;
      pitchVar: number;
      strOffset: number;
      strLen: number;
      sndLen: number;
    }[] = new Array(this.StringCount);

    for(let i = 0; i < this.StringCount; i++){
      records[i] = {
        flags:       reader.readUInt32(),
        soundResRef: reader.readChars(16).replace(/\0[\s\S]*$/g, ''),
        volVar:      reader.readUInt32(),
        pitchVar:    reader.readUInt32(),
        strOffset:   reader.readUInt32(),
        strLen:      reader.readUInt32(),
        sndLen:      reader.readUInt32(),
      };
    }

    // Pass 2: decode string values using zero-copy subarray views
    const strSection = buffer.subarray(this.StringEntriesOffset);
    const decoder = new TextDecoder('latin1');

    this.TLKStrings = new Array(this.StringCount);
    for(let i = 0; i < this.StringCount; i++){
      const r = records[i];
      const flags = r.flags >>> 0;
      const hasText = (flags & TLKStringFlags.TEXT_PRESENT) !== 0;
      const hasSound = (flags & TLKStringFlags.SND_PRESENT) !== 0;
      const hasSoundLength = (flags & TLKStringFlags.SNDLENGTH_PRESENT) !== 0;
      const value = hasText && r.strLen > 0
        ? decoder.decode(strSection.subarray(r.strOffset, r.strOffset + r.strLen)).replace(/\0[\s\S]*$/g, '')
        : '';
      this.TLKStrings[i] = new TLKString(
        flags,
        hasSound ? r.soundResRef : '',
        r.volVar,
        r.pitchVar,
        this.StringEntriesOffset + r.strOffset,
        hasText ? r.strLen : 0,
        hasSoundLength ? r.sndLen : 0,
        value
      );
    }
    // Release the reader and buffer — all values are eagerly loaded.
  }

  GetStringById(id: number): string {
    return this.TLKStrings[id]?.getDisplayText() ?? '';
  }

  AddTLKString(tlkString: TLKString){
    this.materializeAll();
    this.TLKStrings.push(tlkString);
    this.StringCount = this.TLKStrings.length;
  }

  /** Append a new empty string at the end of the table. Returns the new index. */
  appendString(entry: TLKString = TLKString.createEmpty()): number {
    this.materializeAll();
    this.TLKStrings.push(entry);
    this.StringCount = this.TLKStrings.length;
    return this.TLKStrings.length - 1;
  }

  /**
   * Insert a new string at `index`, shifting later entries up by one.
   * Returns the index of the inserted string.
   */
  insertStringAt(index: number, entry: TLKString = TLKString.createEmpty()): number {
    this.materializeAll();
    const clamped = Math.max(0, Math.min(index, this.TLKStrings.length));
    this.TLKStrings.splice(clamped, 0, entry);
    this.StringCount = this.TLKStrings.length;
    return clamped;
  }

  /** Remove the string at `index`, shifting later entries down by one. */
  deleteStringAt(index: number): boolean {
    this.materializeAll();
    if (index < 0 || index >= this.TLKStrings.length) {
      return false;
    }
    this.TLKStrings.splice(index, 1);
    this.StringCount = this.TLKStrings.length;
    return true;
  }

  getStringCount(): number {
    return this.TLKStrings.length;
  }

  updateString(index: number, partial: TLKStringUpdate): void {
    const entry = this.TLKStrings[index];
    if (!entry) return;

    if (partial.flags !== undefined) {
      entry.flags = partial.flags >>> 0;
      entry.applyFlagsToFields();
    }

    if (partial.Value !== undefined) {
      entry.Value = partial.Value.replace(/\0[\s\S]*$/g, '');
    }
    if (partial.SoundResRef !== undefined) {
      entry.SoundResRef = partial.SoundResRef;
    }
    if (partial.VolumeVariance !== undefined) {
      entry.VolumeVariance = partial.VolumeVariance >>> 0;
    }
    if (partial.PitchVariance !== undefined) {
      entry.PitchVariance = partial.PitchVariance >>> 0;
    }
    if (partial.SoundLength !== undefined) {
      entry.SoundLength = partial.SoundLength >>> 0;
    }

    if (partial.flags === undefined) {
      entry.syncFlagsFromContent({
        text: partial.Value !== undefined,
        sound: partial.SoundResRef !== undefined,
        soundLength: partial.SoundLength !== undefined,
      });
    } else {
      entry.invalidateSearchCache();
    }
  }

  private padFourChars(s: string): string {
    const x = (s || '').slice(0, 4);
    return x.padEnd(4, ' ');
  }

  private writeSoundResRef(bw: BinaryWriter, resRef: string): void {
    const trimmed = (resRef || '').slice(0, 16);
    const bytes = new Uint8Array(16);
    for (let i = 0; i < trimmed.length; i++) {
      bytes[i] = trimmed.charCodeAt(i) & 0xff;
    }
    bw.writeBytes(bytes);
  }

  /**
   * Serialize the talk table to binary.tlk bytes.
   */
  toExportBuffer(): Uint8Array {
    this.materializeAll();
    const count = this.TLKStrings.length;
    const stringEntriesOffset = 20 + count * 40;
    const offsets = new Array<number>(count);
    const lengths = new Array<number>(count);
    const stringChunks = new Array<Uint8Array>(count);
    let strDataLen = 0;

    for (let i = 0; i < count; i++) {
      const entry = this.TLKStrings[i];
      const flags = entry.flags >>> 0;
      const hasText = (flags & TLKStringFlags.TEXT_PRESENT) !== 0;
      const value = hasText ? (entry.Value ?? '').replace(/\0[\s\S]*$/g, '') : '';
      const bytes = hasText ? encodeWindows1252(value) : new Uint8Array(0);
      stringChunks[i] = bytes;
      offsets[i] = strDataLen;
      lengths[i] = bytes.length;
      strDataLen += bytes.length;
    }

    const totalSize = stringEntriesOffset + strDataLen;
    const out = new Uint8Array(totalSize);
    const bw = new BinaryWriter(out);

    bw.writeChars(this.padFourChars(this.FileType || 'TLK '));
    bw.writeChars(this.padFourChars(this.FileVersion || 'V3.0'));
    bw.writeUInt32(this.LanguageID >>> 0);
    bw.writeUInt32(count >>> 0);
    bw.writeUInt32(stringEntriesOffset >>> 0);

    for (let i = 0; i < count; i++) {
      const entry = this.TLKStrings[i];
      const flags = entry.flags >>> 0;
      const hasSound = (flags & TLKStringFlags.SND_PRESENT) !== 0;
      const hasSoundLength = (flags & TLKStringFlags.SNDLENGTH_PRESENT) !== 0;
      bw.writeUInt32(flags);
      this.writeSoundResRef(bw, hasSound ? String(entry.SoundResRef ?? '') : '');
      bw.writeUInt32(entry.VolumeVariance >>> 0);
      bw.writeUInt32(entry.PitchVariance >>> 0);
      bw.writeUInt32(offsets[i] >>> 0);
      bw.writeUInt32(lengths[i] >>> 0);
      bw.writeUInt32(hasSoundLength ? entry.SoundLength >>> 0 : 0);
    }

    let writePos = stringEntriesOffset;
    for (let i = 0; i < count; i++) {
      const chunk = stringChunks[i];
      out.set(chunk, writePos);
      writePos += chunk.length;
    }

    this.StringCount = count;
    this.StringEntriesOffset = stringEntriesOffset;
    return out;
  }

}
