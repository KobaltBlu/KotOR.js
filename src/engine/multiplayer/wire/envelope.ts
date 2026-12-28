import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { ProtocolError, VersionError } from "@engine/multiplayer/wire/ProtocolError";

/** Raised whenever a message changes in a way older builds cannot read. */
export const PROTOCOL_VERSION = 6;

/** "KJ" */
const MAGIC = 0x4a4b;
const HEADER_BYTES = 12;

/** Larger data, such as the joining snapshot, travels in chunks. */
export const MAX_MESSAGE_BYTES = 256 * 1024;

export interface Envelope {
  kind: number;
  sequence: number;
  body: Uint8Array;
}

export function sealEnvelope(kind: number, sequence: number, body: Uint8Array): Uint8Array {
  if(body.length + HEADER_BYTES > MAX_MESSAGE_BYTES){
    throw new ProtocolError(`Message of ${body.length} bytes is too large to send`);
  }
  return new ByteWriter(HEADER_BYTES + body.length)
    .u16(MAGIC)
    .u8(PROTOCOL_VERSION)
    .u8(kind)
    .u32(sequence)
    .bytes(body)
    .finish();
}

export function openEnvelope(data: Uint8Array): Envelope {
  if(data.length > MAX_MESSAGE_BYTES){
    throw new ProtocolError(`Message of ${data.length} bytes is over the limit`);
  }
  const reader = new ByteReader(data);
  if(reader.u16() !== MAGIC){
    throw new ProtocolError('Not a multiplayer message');
  }
  const version = reader.u8();
  if(version !== PROTOCOL_VERSION){
    throw new VersionError(`Protocol version ${version}, expected ${PROTOCOL_VERSION}`);
  }
  const kind = reader.u8();
  const sequence = reader.u32();
  const body = reader.bytes();
  if(reader.remaining){
    throw new ProtocolError(`${reader.remaining} stray bytes after the message`);
  }
  return { kind, sequence, body };
}
