/**
 * @jest-environment node
 *
 * Props modelled without the face underneath (an open-bottomed crate) let
 * light in at an opened lid and out at the bottom, holing their shadow. The
 * model builder closes such bottoms with triangles only the shadow pass draws.
 */
import { describe, expect, it } from "@jest/globals";
import { Geometry, Mesh, Material } from "@gpu";
import { shadowCapIndices } from "@engine/render/gpu/GpuModelBuilder";

// A unit cube's corners: 0-3 at z = 0, 4-7 at z = 1.
const corners = [
  0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
  0, 0, 1, 1, 0, 1, 1, 1, 1, 0, 1, 1,
];
const sides = [
  0, 1, 5, 0, 5, 4,
  1, 2, 6, 1, 6, 5,
  2, 3, 7, 2, 7, 6,
  3, 0, 4, 3, 4, 7,
];
const top = [4, 5, 6, 4, 6, 7];
const bottom = [0, 2, 1, 0, 3, 2];

describe("shadow caps", () => {
  it("close an open bottom", () => {
    const caps = shadowCapIndices(corners, [...sides, ...top]);
    expect(caps).toHaveLength(6);
    expect(new Set(caps)).toEqual(new Set([0, 1, 2, 3]));
  });

  it("close the bottom of an open box, but leave its open top alone", () => {
    const caps = shadowCapIndices(corners, sides);
    expect(caps).toHaveLength(6);
    expect(caps.every((i) => i < 4)).toBe(true);
  });

  it("add nothing to a closed mesh or one open only at the top", () => {
    expect(shadowCapIndices(corners, [...sides, ...top, ...bottom])).toEqual([]);
    expect(shadowCapIndices(corners, [...sides, ...bottom])).toEqual([]);
  });

  it("see through split vertices (UV seams) to the open edge", () => {
    // Corner 0 duplicated as vertex 8 for one side face.
    const split = [...corners, 0, 0, 0];
    const seamSides = [0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 8, 4, 3, 4, 7];
    expect(shadowCapIndices(split, [...seamSides, ...top])).toHaveLength(6);
  });

  it("are drawn by the shadow pass only", () => {
    const geometry = new Geometry();
    geometry.setAttribute("position", new Float32Array(corners), 3);
    geometry.setIndex(new Uint16Array([...sides, ...top, 0, 1, 2, 0, 2, 3]));
    geometry.shadowCapCount = 6;
    const mesh = new Mesh(geometry, new Material());
    expect(mesh.drawCount).toBe(sides.length + top.length);
    expect(mesh.shadowDrawCount).toBe(sides.length + top.length + 6);
    mesh.drawRange = { start: 0, count: 6 };
    expect(mesh.shadowDrawCount).toBe(6);
  });
});
