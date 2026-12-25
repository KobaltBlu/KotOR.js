import { ByteReader } from "@engine/multiplayer/wire/ByteReader";
import { ByteWriter } from "@engine/multiplayer/wire/ByteWriter";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";
import { bytes, list, struct, text } from "@engine/multiplayer/wire/codec";

const MAX_FILES = 512;
const files = list(struct({ name: text(64), data: bytes }), MAX_FILES);

/** A bare file name: a host must not be able to write outside the guest's snapshot folder. */
const SAFE_NAME = /^[a-z0-9_][a-z0-9_ .-]*$/i;

export function packFiles(entries: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const writer = new ByteWriter();
  files.write(writer, [...entries].map(([name, data]) => ({ name, data })));
  return writer.finish();
}

export function unpackFiles(packed: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  for(const { name, data } of files.read(new ByteReader(packed))){
    if(!SAFE_NAME.test(name) || name.includes('..')) throw new ProtocolError(`Bad file name in snapshot: ${name}`);
    out.set(name, data);
  }
  return out;
}
