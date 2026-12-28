import { BinaryReader } from "@core/binary/BinaryReader";
import { BinaryWriter } from "@core/binary/BinaryWriter";
import { ENCODING } from "@core/enums/graphics/tpc/Encoding";
import { TPCObject } from "@core/resource/TPCObject";

const DDS_HEADER_LENGTH = 20;
const FOUR_PC_HEADER_LENGTH = 16;

function buildTPC(width: number, height: number, alpha: number, encoding: ENCODING, mipMapCount: number, dataSize: number, pixels: Uint8Array): Uint8Array {
  const writer = new BinaryWriter(new Uint8Array(0));
  writer.writeUInt32(dataSize);
  writer.writeSingle(alpha);
  writer.writeUInt16(width);
  writer.writeUInt16(height);
  writer.writeUInt8(encoding);
  writer.writeUInt8(mipMapCount);
  const out = new Uint8Array(TPCObject.HEADER_LENGTH + pixels.length);
  out.set(writer.buffer);
  out.set(pixels, TPCObject.HEADER_LENGTH);
  return out;
}

/**
 * The games' own .dds (not the common one) as a .tpc: width, height, bytes per pixel (3 is DXT1,
 * 4 is DXT5), size of the first level and average alpha, then the levels, largest first.
 */
export function ddsToTPC(file: Uint8Array): Uint8Array | undefined {
  if(file.length <= DDS_HEADER_LENGTH) return undefined;
  const reader = new BinaryReader(file.slice(0, DDS_HEADER_LENGTH));
  const width = reader.readUInt32();
  const height = reader.readUInt32();
  const bytesPerPixel = reader.readByte();
  reader.seek(16);
  const alpha = reader.readSingle();

  const encoding = bytesPerPixel === 3 ? ENCODING.RGB : bytesPerPixel === 4 ? ENCODING.RGBA : undefined;
  if(encoding === undefined || !(width > 0 && width <= 0xFFFF) || !(height > 0 && height <= 0xFFFF)) return undefined;

  const levels = TPCObject.generateMipMapCountForDimensions(width, height);
  let count = 0;
  let size = 0;
  for(let i = 0; i < levels; i++){
    const next = TPCObject.getCompressedMipByteLength(Math.max(width >> i, 1), Math.max(height >> i, 1), encoding);
    if(DDS_HEADER_LENGTH + size + next > file.length) break;
    size += next;
    count++;
  }
  if(!count) return undefined;
  const firstLevel = TPCObject.getCompressedMipByteLength(width, height, encoding);
  return buildTPC(width, height, alpha, encoding, count, firstLevel, file.slice(DDS_HEADER_LENGTH, DDS_HEADER_LENGTH + size));
}

/** A .4pc as a .tpc: width, height, average alpha and format, then 16-bit pixels with four bits each of red, green, blue and alpha. */
export function fourPCToTPC(file: Uint8Array): Uint8Array | undefined {
  if(file.length <= FOUR_PC_HEADER_LENGTH) return undefined;
  const reader = new BinaryReader(file.slice(0, FOUR_PC_HEADER_LENGTH));
  const width = reader.readUInt32();
  const height = reader.readUInt32();
  const alpha = reader.readSingle();
  if(!(width > 0 && width <= 0xFFFF) || !(height > 0 && height <= 0xFFFF)) return undefined;
  if(FOUR_PC_HEADER_LENGTH + width * height * 2 > file.length) return undefined;

  const pixels = new Uint8Array(width * height * 4);
  for(let i = 0; i < width * height; i++){
    const low = file[FOUR_PC_HEADER_LENGTH + i * 2];
    const high = file[FOUR_PC_HEADER_LENGTH + i * 2 + 1];
    pixels[i * 4] = (high >> 4) * 17;
    pixels[i * 4 + 1] = (high & 0xF) * 17;
    pixels[i * 4 + 2] = (low >> 4) * 17;
    pixels[i * 4 + 3] = (low & 0xF) * 17;
  }
  return buildTPC(width, height, alpha, ENCODING.RGBA, 1, 0, pixels);
}
