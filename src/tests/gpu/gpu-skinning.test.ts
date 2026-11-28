/**
 * @jest-environment node
 *
 * Phase 5 pieces that run without a GPU: the skinning shader's interface,
 * skin palettes and mesh draw ranges.
 */
import { describe, expect, it } from "@jest/globals";
import { Geometry, Material, Mesh, Skin, isSkinnable, createShaderComposer, reflectBindings, shaderSources } from "@gpu";

describe("skin.wgsl", () => {
  it("declares params, four source streams, the palette and the output", () => {
    const bindings = reflectBindings(createShaderComposer().compose(shaderSources.skin));
    expect(bindings.map((b) => b.binding).sort()).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("Skin / isSkinnable", () => {
  it("starts with identity bones", () => {
    const skin = new Skin(2);
    expect(Array.from(skin.palette.subarray(16, 32))).toEqual([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  });

  it("needs float32 position, skinIndex and skinWeight", () => {
    const geometry = new Geometry().setAttribute('position', new Float32Array(3), 3);
    expect(isSkinnable(geometry)).toBe(false);
    geometry.setAttribute('skinIndex', new Float32Array(4), 4).setAttribute('skinWeight', new Float32Array(4), 4);
    expect(isSkinnable(geometry)).toBe(true);
    geometry.setAttribute('skinIndex', new Uint16Array(4) as unknown as Float32Array, 4);
    expect(isSkinnable(geometry)).toBe(false);
  });
});

describe("Mesh.drawRange", () => {
  it("overrides and clamps against the geometry", () => {
    const geometry = new Geometry().setAttribute('position', new Float32Array(12), 3).setIndex([0, 1, 2, 2, 3, 0]);
    const mesh = new Mesh(geometry, new Material());
    expect([mesh.drawStart, mesh.drawCount]).toEqual([0, 6]);
    mesh.drawRange = { start: 3, count: 100 };
    expect([mesh.drawStart, mesh.drawCount]).toEqual([3, 3]);
  });
});
