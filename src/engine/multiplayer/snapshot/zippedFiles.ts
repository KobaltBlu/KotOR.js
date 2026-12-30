import { packFiles, unpackFiles } from "@engine/multiplayer/snapshot/snapshotPack";
import { ProtocolError } from "@engine/multiplayer/wire/ProtocolError";

/** Late in the game a save is tens of megabytes, unpacked. */
const MOST_BYTES = 512 * 1024 * 1024;

/** For what is sent while people wait or play: saves and mods get many times smaller. */
export async function zipFiles(files: ReadonlyMap<string, Uint8Array>): Promise<Uint8Array> {
  const packed = new Blob([packFiles(files) as BlobPart]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(packed).arrayBuffer());
}

export async function unzipFiles(data: Uint8Array): Promise<Map<string, Uint8Array>> {
  const reader = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: BlobPart[] = [];
  let size = 0;
  for(let next = await reader.read(); !next.done; next = await reader.read()){
    size += next.value.length;
    if(size > MOST_BYTES){
      void reader.cancel();
      throw new ProtocolError('The files are too large');
    }
    parts.push(next.value as BlobPart);
  }
  return unpackFiles(new Uint8Array(await new Blob(parts).arrayBuffer()));
}
