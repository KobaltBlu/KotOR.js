import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { ProtocolError, VersionError } from "@engine/multiplayer/wire/ProtocolError";

/**
 * The version of multiplayer. Players with the same one can play together,
 * whatever version of the program they have. Raise it whenever a message
 * changes, or two builds would no longer understand the same thing by one.
 * It stays the first thing in every message, so that any build can tell.
 */
export const PROTOCOL_VERSION = 13;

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
    throw new VersionError(version, PROTOCOL_VERSION);
  }
  const kind = reader.u8();
  const sequence = reader.u32();
  const body = reader.bytes();
  if(reader.remaining){
    throw new ProtocolError(`${reader.remaining} stray bytes after the message`);
  }
  return { kind, sequence, body };
}
