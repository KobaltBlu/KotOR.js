/**
 * @jest-environment node
 *
 * Sea-floor layers painted flush with (or just above) the water are drawn
 * under it while Water Reflections is on: the water's surface always shows
 * over them, whether the layer was authored opaque or transparent. With it
 * off they draw as authored.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Vector3 } from "@math";
import { Geometry, Group, Material, Mesh } from "@gpu";
import { horizontalPlane } from "@engine/render/gpu/GpuPlanarReflections";
import { drawAsUnderlay, GpuWaterUnderlays, isWaterUnderlay, restoreAuthored, UNDERLAY_RENDER_ORDER, type WaterArea } from "@engine/render/gpu/GpuWaterUnderlays";

const box = (x0: number, y0: number, x1: number, y1: number, z0: number, z1 = z0) =>
  new Box3(new Vector3(x0, y0, z0), new Vector3(x1, y1, z1));

/** A 200 x 200 sea at height 19.21 (unk_m41ad). */
const sea: WaterArea = { plane: horizontalPlane(19.21), box: box(-100, -100, 100, 100, 19.21) };

describe("isWaterUnderlay", () => {
  it("takes a sea-sized floor laid just above the water", () => {
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 19.74) }, [sea])).toBe(true);
  });

  it("takes one just below it too", () => {
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 19.0) }, [sea])).toBe(true);
  });

  it("leaves decals and wave sprites that cover a little of the sea", () => {
    expect(isWaterUnderlay({ box: box(0, 0, 20, 20, 19.3) }, [sea])).toBe(false);
  });

  it("leaves a floor round a small pool, which mostly lies beside it", () => {
    const pool: WaterArea = { plane: horizontalPlane(59.09), box: box(0, -6, 10, 4, 59.09) };
    expect(isWaterUnderlay({ box: box(-14, -18, 21.5, 26, 59.16) }, [pool])).toBe(false);
  });

  it("leaves layers well above or below the water", () => {
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 21) }, [sea])).toBe(false);
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 17) }, [sea])).toBe(false);
  });

  it("leaves layers that are not flat", () => {
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 19.3, 20) }, [sea])).toBe(false);
  });

  it("ignores water that is not level", () => {
    const tilted: WaterArea = { plane: { normal: new Vector3(0.6, 0, 0.8), constant: 0 }, box: sea.box };
    expect(isWaterUnderlay({ box: box(-100, -100, 100, 100, 0.2) }, [tilted])).toBe(false);
  });
});

describe("drawAsUnderlay", () => {
  it("draws an opaque floor opaque, after the opaque pass and without depth", () => {
    const mesh = new Mesh(undefined as never, new Material());
    const state = mesh.material.stateVersion;
    drawAsUnderlay(mesh);
    expect(mesh.material.transparent).toBe(true);
    expect(mesh.material.blending).toBe("none");
    expect(mesh.material.depthWrite).toBe(false);
    expect(mesh.material.stateVersion).toBeGreaterThan(state);
    expect(mesh.renderOrder).toBe(UNDERLAY_RENDER_ORDER);
  });

  it("keeps a transparent floor's blending", () => {
    const material = new Material();
    material.transparent = true;
    material.blending = "premultiplied";
    const mesh = new Mesh(undefined as never, material);
    drawAsUnderlay(mesh);
    expect(material.blending).toBe("premultiplied");
    expect(material.depthWrite).toBe(false);
  });

  it("puts back how the layer was authored", () => {
    const mesh = new Mesh(undefined as never, new Material());
    mesh.renderOrder = 3;
    restoreAuthored(mesh, drawAsUnderlay(mesh));
    expect(mesh.material.transparent).toBe(false);
    expect(mesh.material.blending).toBe("normal");
    expect(mesh.material.depthWrite).toBe(true);
    expect(mesh.renderOrder).toBe(3);
  });
});

/** A static 200 x 200 quad at height z. */
function quad(z: number, material = new Material()): Mesh {
  const geometry = new Geometry();
  geometry.setAttribute("position", new Float32Array([-100, -100, z, 100, -100, z, 100, 100, z, -100, 100, z]), 3);
  const mesh = new Mesh(geometry, material);
  mesh.static = true;
  return mesh;
}

describe("GpuWaterUnderlays", () => {
  function room() {
    const waterMaterial = new Material();
    waterMaterial.defines.USE_WATER = 1;
    const water = quad(19.21, waterMaterial);
    const floor = quad(19.74);
    const group = new Group();
    group.add(water, floor);
    return { group, floor };
  }

  it("finds the sea floor but leaves it as authored while reflections are off", () => {
    const underlays = new GpuWaterUnderlays();
    const { group, floor } = room();
    underlays.addRoom(group);
    expect(underlays.underlays).toEqual([floor]);
    expect(floor.material.transparent).toBe(false);
    expect(floor.material.depthWrite).toBe(true);
  });

  it("draws it under the water while reflections are on, and as authored again once off", () => {
    const underlays = new GpuWaterUnderlays();
    const { group, floor } = room();
    underlays.enabled = true;
    underlays.addRoom(group);
    expect(floor.material.depthWrite).toBe(false);
    expect(floor.renderOrder).toBe(UNDERLAY_RENDER_ORDER);
    underlays.enabled = false;
    expect(floor.material.transparent).toBe(false);
    expect(floor.material.depthWrite).toBe(true);
    expect(floor.renderOrder).toBe(0);
    underlays.enabled = true;
    expect(floor.material.depthWrite).toBe(false);
  });
});
