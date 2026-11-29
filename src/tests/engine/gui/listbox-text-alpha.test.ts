/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import { OdysseyTexture } from "@engine/render/three/odyssey/OdysseyTexture";
import { applyProtoTemplateSkin } from "@engine/gui/listrow/applyProtoTemplateSkin";

describe("applyProtoTemplateSkin font bind", () => {
  it("sets uniforms.map and USE_MAP so glyph alpha is available immediately", () => {
    const font = new OdysseyTexture();
    const template = {
      guiFont: { name: "fnt_dialog16x16" },
      text: {
        texture: font,
        material: {
          uniforms: { map: { value: font } },
        },
      },
    } as any;

    const rowMat = {
      uniforms: {
        map: { value: null as unknown },
        alphaTest: { value: 1 },
      },
      defines: { GUI_SORT: "" } as Record<string, string>,
      needsUpdate: false,
      uniformsNeedUpdate: false,
      alphaTest: 1,
      transparent: false,
    };
    const row = {
      guiFont: undefined,
      text: {
        texture: undefined,
        material: rowMat,
      },
    } as any;

    applyProtoTemplateSkin(row, template);

    expect(row.guiFont).toBe(template.guiFont);
    expect(row.text.texture).toBe(font);
    expect(rowMat.uniforms.map.value).toBe(font);
    expect(rowMat.defines.USE_MAP).toBe("");
    expect(rowMat.defines.USE_UV).toBe("");
    expect(rowMat.alphaTest).toBe(0);
    expect(rowMat.transparent).toBe(true);
  });
});

describe("TextureLoader.enQueue cache-hit onLoad order", () => {
  it("does not invoke onLoad until uniforms.map is assigned", async () => {
    jest.resetModules();
    jest.doMock("@engine/loaders/TPCLoader", () => ({
      TPCLoader: jest.fn().mockImplementation(() => ({ fetch: jest.fn() })),
    }));
    jest.doMock("@engine/loaders/TGALoader", () => ({
      TGALoader: jest.fn().mockImplementation(() => ({
        fetch: jest.fn(),
        TextureLoader: undefined,
      })),
    }));

    const { TextureLoader } = await import("@engine/loaders/TextureLoader");
    const { TextureType } = await import("@core/enums/loaders/TextureType");
    const { OdysseyTexture: Tex } = await import("@engine/render/three/odyssey/OdysseyTexture");

    const name = "fnt_test_dialog";
    const cached = new Tex() as any;
    TextureLoader.guiTextures.set(name, cached);

    const { GuiMaterial } = await import("@engine/gui/GuiMaterial");
    const material = new GuiMaterial();

    let onLoadCalls = 0;
    let mapAtOnLoad: unknown;

    TextureLoader.enQueue(name, material, TextureType.TEXTURE, () => {
      onLoadCalls++;
      mapAtOnLoad = material.uniforms.map.value;
    });

    // Premature sync onLoad was the listbox opaque-text flash.
    expect(onLoadCalls).toBe(0);
    expect(material.uniforms.map.value).toBeFalsy();

    for (let i = 0; i < 16 && onLoadCalls === 0; i++) {
      await Promise.resolve();
    }

    expect(onLoadCalls).toBe(1);
    expect(mapAtOnLoad).toBe(cached);
    expect(material.uniforms.map.value).toBe(cached);
    expect(material.defines.USE_MAP).toBe("");

    TextureLoader.guiTextures.delete(name);
  });

  it("assignMaterialTexture binds a uniform slot and its has-flag", async () => {
    jest.resetModules();
    jest.doMock("@engine/loaders/TPCLoader", () => ({
      TPCLoader: jest.fn().mockImplementation(() => ({ fetch: jest.fn() })),
    }));
    jest.doMock("@engine/loaders/TGALoader", () => ({
      TGALoader: jest.fn().mockImplementation(() => ({
        fetch: jest.fn(),
        TextureLoader: undefined,
      })),
    }));

    const { TextureLoader } = await import("@engine/loaders/TextureLoader");
    const { GuiMaterial } = await import("@engine/gui/GuiMaterial");
    const { OdysseyTexture: Tex } = await import("@engine/render/three/odyssey/OdysseyTexture");

    const texture = new Tex();
    const material = new GuiMaterial();
    TextureLoader.assignMaterialTexture(material, texture, 'fillMap');
    expect(material.uniforms.fillMap.value).toBe(texture);
    expect(material.uniforms.hasFillMap.value).toBe(1);
  });
});
