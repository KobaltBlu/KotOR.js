/**
 * @jest-environment node
 *
 * Both games lay a steady blue tint over the triggers that lead out of an
 * area: over whatever surface lies within the trigger's highlight height of
 * its outline, above or below.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Group, Mesh, compareTransparent, createShaderComposer, type DrawOrder } from "@gpu";
import { reflectVertexInputs } from "@gpu/core/Shader";
import { ModuleTriggerType } from "@core/enums/module/ModuleTriggerType";
import { EXIT_TINT_LIFT, GpuExitTint, exitTintData, type ExitTintSource } from "@engine/render/gpu/GpuExitTint";
import exitTintSource from "@engine/render/gpu/shaders/odysseyExitTint.wgsl";

const at = (x: number, y: number, z = 0) => ({ x, y, z });
const square = [at(0, 0), at(4, 0), at(4, 4), at(0, 4)];
/** An L: the corner at (4, 4) is cut out. */
const bend = [at(0, 0), at(4, 0), at(4, 2), at(2, 2), at(2, 4), at(0, 4)];

const area2 = (d: Float32Array[], v: number) => {
  const [a, b, c] = d.map((corner) => [corner[v * 4], corner[v * 4 + 1]]);
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
};

const exit = (extra: Partial<ExitTintSource> = {}): ExitTintSource =>
  ({ type: ModuleTriggerType.TRANSITION, highlightHeight: 0.1, worldVertices: square, ...extra });

const meshes = (parent: Group) => parent.children.filter((node): node is Mesh => node instanceof Mesh);

describe("exitTintData", () => {
  it("reaches the highlight height above and below the lifted outline", () => {
    const data = exitTintData(square, 3)!;
    const heights = [...data.positions].filter((_, i) => i % 3 === 2);
    expect(Math.max(...heights)).toBeCloseTo(3 + EXIT_TINT_LIFT);
    expect(Math.min(...heights)).toBeCloseTo(-3 + EXIT_TINT_LIFT);
    expect(data.cornerA[2]).toBeCloseTo(EXIT_TINT_LIFT);
    expect(data.cornerA[3]).toBe(3);
  });

  it("covers a bent outline exactly once", () => {
    const data = exitTintData(bend, 1)!;
    const corners = [data.cornerA, data.cornerB, data.cornerC];
    let area = 0;
    for (let v = 0; v < data.positions.length / 3; v += 6) {
      expect(area2(corners, v)).toBeGreaterThan(0);
      area += area2(corners, v) / 2;
    }
    expect(area).toBeCloseTo(12);
  });

  it("faces every side of a block outwards", () => {
    const { positions: p, index } = exitTintData([at(0, 0), at(4, 0), at(0, 4)], 1)!;
    const point = (i: number) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
    const middle = [4 / 3, 4 / 3, EXIT_TINT_LIFT];
    for (let f = 0; f < index.length; f += 3) {
      const [a, b, c] = [point(index[f]), point(index[f + 1]), point(index[f + 2])];
      const u = b.map((n, i) => n - a[i]), w = c.map((n, i) => n - a[i]);
      const normal = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
      expect(normal.reduce((sum, n, i) => sum + n * (a[i] - middle[i]), 0)).toBeGreaterThan(0);
    }
  });

  it("has nothing to tint for a clockwise outline, a point or no height", () => {
    expect(exitTintData([...square].reverse(), 1)).toBeNull();
    expect(exitTintData([at(0, 0)], 1)).toBeNull();
    expect(exitTintData(square, 0)).toBeNull();
  });
});

describe("GpuExitTint", () => {
  it("tints ways out and no other trigger", () => {
    const scene = new Group();
    new GpuExitTint(scene).sync([exit(), exit({ type: ModuleTriggerType.GENERIC }), exit({ type: ModuleTriggerType.TRAP })]);
    expect(meshes(scene)).toHaveLength(1);
  });

  it("keeps a tint until its trigger moves or goes", () => {
    const scene = new Group();
    const release = jest.fn();
    const tint = new GpuExitTint(scene, release);
    const trigger = exit();
    tint.sync([trigger]);
    const [first] = meshes(scene);
    tint.sync([trigger]);
    expect(meshes(scene)).toEqual([first]);
    trigger.worldVertices = bend;
    tint.sync([trigger]);
    expect(meshes(scene)).toHaveLength(1);
    expect(meshes(scene)[0]).not.toBe(first);
    expect(release).toHaveBeenCalledWith(first.geometry);
    tint.sync([]);
    expect(meshes(scene)).toHaveLength(0);
    expect(release).toHaveBeenCalledTimes(2);
  });

  it("draws after the rest of the scene but under particles, and cannot be picked", () => {
    const scene = new Group();
    new GpuExitTint(scene).sync([exit()]);
    const [mesh] = meshes(scene);
    const item = { renderOrder: 0, pipelineId: 0, materialId: 0 };
    const tint = { ...item, order: mesh.order, depth: 50 };
    const layer = (n: number): DrawOrder => ({ layer: n, fade: 1, late: false, group: null, rank: 0 });
    expect(compareTransparent(tint, { ...item, depth: 1 })).toBeGreaterThan(0);
    expect(compareTransparent(tint, { ...item, order: layer(1), depth: 90 })).toBeLessThan(0);
    expect(mesh.pickable).toBe(false);
    expect(mesh.material).toMatchObject({ transparent: true, depthTest: false, depthWrite: false, side: "back", readsSceneDepth: true });
  });

  it("is a quarter-strength blue, read from the attributes the mesh carries", () => {
    const scene = new Group();
    new GpuExitTint(scene).sync([exit()]);
    const program = createShaderComposer().compose(exitTintSource);
    expect(program).toContain("const TINT = vec4<f32>(0.0, 0.0, 1.0, 0.25);");
    const names = reflectVertexInputs(program).map((input) => input.name);
    expect(names.sort()).toEqual([...meshes(scene)[0].geometry.attributes.keys()].sort());
  });
});
