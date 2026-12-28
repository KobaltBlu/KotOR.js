import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import { ResourceLoader } from "@core/loaders/ResourceLoader";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { TXI } from "@core/resource/TXI";
import { TPCLoader } from "@engine/loaders/TPCLoader";
import { loadTextureSettings } from "@engine/loaders/textureSettings";

/** A 4x4 grey .tpc with `text` as its settings. */
function tpcWith(text: string): Uint8Array {
  const file = new Uint8Array(128 + 16 + text.length);
  const view = new DataView(file.buffer);
  view.setUint16(8, 4, true);
  view.setUint16(10, 4, true);
  file[12] = 1;
  file[13] = 1;
  file.set(new TextEncoder().encode(text), 144);
  return file;
}

describe("texture settings", () => {
  let txiFile: Uint8Array | undefined;
  let tpcFile: Uint8Array | undefined;
  beforeEach(() => {
    jest.restoreAllMocks();
    txiFile = tpcFile = undefined;
    jest.spyOn(ResourceLoader, "loadResource").mockImplementation(async (type: number) => (type === ResourceTypes.txi ? txiFile : undefined) as Uint8Array);
    jest.spyOn(TPCLoader.prototype, "findTPC").mockImplementation(async () => {
      if (!tpcFile) throw new Error("none");
      return { pack: 2, buffer: tpcFile };
    });
  });

  it("puts a separate .txi before the text in the .tpc", async () => {
    txiFile = new TextEncoder().encode("envmaptexture CM_Bright\n");
    expect((await loadTextureSettings("wall", new TXI("envmaptexture CM_Dull\n"))).envMapTexture?.toLowerCase()).toBe("cm_bright");
  });

  it("keeps the shipped .tpc's text for a picture replaced by a .tga", async () => {
    tpcFile = tpcWith("envmaptexture CM_Dull\n");
    expect((await loadTextureSettings("wall")).envMapTexture?.toLowerCase()).toBe("cm_dull");
  });

  it("has none when neither file exists", async () => {
    expect((await loadTextureSettings("wall")).envMapTexture ?? null).toBeNull();
  });
});
