import { packFiles, unpackFiles } from "@engine/multiplayer/snapshot/snapshotPack";
import type { SaveFiles } from "@engine/multiplayer/guest-saves/guestSave";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

/** Late in the game a save is tens of megabytes, unpacked. */
const MOST_BYTES = 512 * 1024 * 1024;

export async function packSave(files: SaveFiles): Promise<Uint8Array> {
  const packed = new Blob([packFiles(files) as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

export async function unpackSave(data: Uint8Array): Promise<SaveFiles> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  for(let next = await reader.read(); !next.done; next = await reader.read()){
    size += next.value.length;
    if(size > MOST_BYTES){
      void reader.cancel();
      throw new ProtocolError('The save is too large');
    }
    parts.push(next.value as BlobPart);
  }
  return unpackFiles(new Uint8Array(await new Blob(parts).arrayBuffer()));
}
