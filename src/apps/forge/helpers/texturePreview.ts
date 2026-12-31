/**
 * The picture for a texture preview, from wherever the texture is: the open
 * project, the game's Override folder, its texture packs, then its own TGAs.
 *
 * @file texturePreview.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import { PixelManager } from "@apps/forge/KotOR";
import * as KotOR from "@apps/forge/KotOR";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { flipYInPlace, grayToRgba, tgaToDisplayRgba } from "@apps/forge/image/imageIo";
import { assertWholeTga, assertWholeTpc } from "@apps/forge/helpers/imageFileChecks";

export interface TexturePreview {
  width: number;
  height: number;
  /** Top row first. */
  rgba: Uint8Array | Uint8ClampedArray;
}

/** A TPC's first frame, its cube faces (if any) one above the other. */
function tpcPreview(file: Uint8Array, name: string, pack?: number): TexturePreview {
  const tpc = new KotOR.TPCObject({ file, filename: `${name}.tpc`, pack });
  assertWholeTpc(tpc.header, file.length);
  const dds = tpc.getDDS(false, { stitchCycleFrames: true });
  const { width, height, faces } = tpc.header;
  const turned = (data: Uint8Array, quarters: number): Uint8Array =>
    quarters ? turned(PixelManager.Rotate90deg(data, 4, width, height), quarters - 1) : data;

  let pixels: Uint8Array = dds.mipmaps[0].data;
  if (!tpc.txi.procedureType && faces > 1) {
    const each = Array.from({ length: faces }, (_, face) =>
      turned(dds.mipmaps[face].data, faces === 6 ? [3, 1, 0, 2][face] ?? 0 : 0));
    pixels = new Uint8Array(each.reduce((total, data) => total + data.length, 0));
    let at = 0;
    for (const data of each) {
      pixels.set(data, at);
      at += data.length;
    }
  }
  const rows = tpc.txi.procedureType == 1 ? height : height * (faces || 1);
  const rgba = tpc.header.bitsPerPixel == 8 ? grayToRgba(pixels) : pixels.slice(0, 4 * width * rows);
  flipYInPlace(rgba, width, rows);
  return { width, height: rows, rgba };
}

export async function tgaPreview(file: Uint8Array, name: string): Promise<TexturePreview> {
  const tga = new KotOR.TGAObject({ file, filename: `${name}.tga` });
  assertWholeTga(tga.header, file.length);
  const { width, height, bitsPerPixel } = tga.header;
  const pixels = await new Promise<Uint8Array>((resolve) => tga.getPixelData((data: Uint8Array) => resolve(new Uint8Array(data))));
  return { width, height, rgba: tgaToDisplayRgba(pixels, width, height, bitsPerPixel) };
}

/** Undefined when there is no texture of this name anywhere. */
export async function loadTexturePreview(texture: string): Promise<TexturePreview | undefined> {
  const name = String(texture ?? "").trim().toLowerCase();
  if (!name || name === "null" || name === "****") return undefined;

  for (const ext of ["tpc", "tga"] as const) {
    const path = await ProjectFileSystem.locate(`${name}.${ext}`);
    const file = path ? await ProjectFileSystem.readFile(path) : undefined;
    if (file?.length) return ext === "tpc" ? tpcPreview(file, name) : tgaPreview(file, name);
  }
  for (const ext of ["tpc", "tga"] as const) {
    const file = await KotOR.ResourceLoader.searchOverride(KotOR.ResourceTypes[ext], name);
    if (file?.length) return ext === "tpc" ? tpcPreview(file, name) : tgaPreview(file, name);
  }
  const packed = await KotOR.TextureLoader.tpcLoader.findTPC(name).catch((): undefined => undefined);
  if (packed?.buffer?.length) return tpcPreview(packed.buffer, name, packed.pack);
  const file = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.tga, name).catch((): undefined => undefined);
  return file?.length ? tgaPreview(file, name) : undefined;
}
