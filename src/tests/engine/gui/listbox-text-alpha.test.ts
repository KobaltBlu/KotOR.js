/**
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";
import * as THREE from "three";
import { applyProtoTemplateSkin } from "@engine/gui/listrow/applyProtoTemplateSkin";

describe("applyProtoTemplateSkin font bind", () => {
  it("sets uniforms.map and USE_MAP so glyph alpha is available immediately", () => {
    const font = new THREE.Texture();
    const template = {
      guiFont: { name: "fnt_dialog16x16" },
      text: {
        texture: font,
        material: {
          uniforms: { map: { value: font } },
        },
      },
    } as any;

    const rowMat = new THREE.ShaderMaterial({
      uniforms: {
        map: { value: null },
        alphaTest: { value: 1 },
      },
      defines: { GUI_SORT: "" },
    });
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
    // Load TextureLoader + three in one module graph so instanceof Texture matches.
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

    const THREE2 = await import("three");
    const { TextureLoader } = await import("@engine/loaders/TextureLoader");
    const { TextureType } = await import("@core/enums/loaders/TextureType");

    const name = "fnt_test_dialog";
    const cached = new THREE2.Texture() as any;
    TextureLoader.guiTextures.set(name, cached);

    const { GuiMaterial } = await import("@engine/gui/GuiMaterial");
    const material = new GuiMaterial();

    let onLoadCalls = 0;
    let mapAtOnLoad: THREE.Texture | null | undefined;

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

    const THREE2 = await import("three");
    const { TextureLoader } = await import("@engine/loaders/TextureLoader");

    const { GuiMaterial } = await import("@engine/gui/GuiMaterial");

    const texture = new THREE2.Texture();
    const material = new GuiMaterial();
    TextureLoader.assignMaterialTexture(material, texture, 'fillMap');
    expect(material.uniforms.fillMap.value).toBe(texture);
    expect(material.uniforms.hasFillMap.value).toBe(1);
  });
});
