import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TPCObject } from "@core/resource/TPCObject";
import { TextureLoader } from "@engine/loaders/TextureLoader";

export interface TextureSize {
  width: number;
  height: number;
}

const sizes = new Map<string, Promise<TextureSize | null>>();

/** Pixel size of a texture resref (from the file the game would draw) read from its header, without decoding it. */
export function textureSize(name: string): Promise<TextureSize | null> {
  const key = name.toLowerCase();
  let size = sizes.get(key);
  if (!size) sizes.set(key, size = readTextureSize(key));
  return size;
}

async function readTextureSize(name: string): Promise<TextureSize | null> {
  const tga = await TextureLoader.tpcLoader.prefersTPC(name) ? undefined : await ResourceLoader.loadResource(ResourceTypes.tga, name).catch((): Uint8Array | undefined => undefined);
  if (tga && tga.length >= 18) return { width: tga[12] | (tga[13] << 8), height: tga[14] | (tga[15] << 8) };
  const found = await TextureLoader.tpcLoader.findPicture(name).catch((): null => null);
  if (!found?.buffer) return null;
  const header = new TPCObject({ filename: name, file: found.buffer, pack: found.pack }).header;
  return { width: header.width, height: header.height };
}
