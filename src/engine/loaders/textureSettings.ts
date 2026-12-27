import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TPCObject } from "@core/resource/TPCObject";
import { TXI } from "@core/resource/TXI";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { TPCLoader } from "@engine/loaders/TPCLoader";

/**
 * A texture's settings go by its name, whichever file its picture came from:
 * a separate .txi first, then the text inside the .tpc of that name (`own`
 * when that is already open), also for a picture read from a .tga.
 */
export async function loadTextureSettings(resRef: string, own?: TXI): Promise<TXI> {
  const buffer = await ResourceLoader.loadResource(ResourceTypes.txi, resRef).catch((): undefined => undefined);
  if (buffer?.length) return new TXI(buffer);
  if (own) return own;
  const found = await new TPCLoader().findTPC(resRef).catch((): null => null);
  return found?.buffer ? new TPCObject({ filename: resRef, file: found.buffer, pack: found.pack }).txi : new TXI('');
}
