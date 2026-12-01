/**
 * @jest-environment node
 *
 * Planar water reflections draw the scene from the camera mirrored in the
 * water plane, with a standard camera (so triangles keep their winding) and
 * an oblique near plane on the water. The water then reads the reflection at
 * its own pixel mirrored left to right.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Matrix4, Vector3, Vector4 } from "@math";
import { GPUCamera, createShaderComposer } from "@gpu";
import { MAX_WATER_PLANES, horizontalPlane, mirroredCameraMatrix, obliqueProjection, pickWaterPlane, pickWaterPlanes, viewSpacePlane, waterLevel, waterPlane } from "@engine/render/gpu/GpuPlanarReflections";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

function project(camera: GPUCamera, p: Vector3, matrix = camera.viewProjectionMatrix): Vector3 {
  const v = new Vector4(p.x, p.y, p.z, 1).applyMatrix4(matrix);
  return new Vector3(v.x / v.w, v.y / v.w, v.z / v.w);
}

describe("planar reflections", () => {
  const water = 2;
  const main = new GPUCamera(55, 16 / 9, 0.1, 500, true);
  main.setWorldMatrix(new Matrix4().lookAt(new Vector3(0, 0, 8), new Vector3(10, 14, 1), new Vector3(0, 0, 1)).setPosition(0, 0, 8));
  const mirrored = new GPUCamera(55, 16 / 9, 0.1, 500, true);
  mirrored.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, horizontalPlane(water)));

  it("show a point where the water it is seen in sits, mirrored left to right", () => {
    const eye = mirrored.position;
    expect(eye.toArray()).toEqual([0, 0, -4]);
    for (const q of [new Vector3(9, 15, 5), new Vector3(4, 12, 3), new Vector3(12, 10, 9)]) {
      // Where the line from the mirrored eye to q crosses the water.
      const t = (water - eye.z) / (q.z - eye.z);
      const w = eye.clone().add(q.clone().sub(eye).multiplyScalar(t));
      const seen = project(main, w);
      const reflected = project(mirrored, q);
      expect(reflected.x).toBeCloseTo(-seen.x, 5);
      expect(reflected.y).toBeCloseTo(seen.y, 5);
    }
  });

  it("clip what is under the water and keep what is above inside the depth range", () => {
    const oblique = obliqueProjection(mirrored.projectionMatrix, viewSpacePlane(mirrored.matrixWorld, horizontalPlane(water)));
    const matrix = new Matrix4().multiplyMatrices(oblique, mirrored.viewMatrix);
    const above = project(mirrored, new Vector3(9, 15, 4), matrix);
    const higher = project(mirrored, new Vector3(9, 15, 12), matrix);
    const under = project(mirrored, new Vector3(9, 15, 1), matrix);
    expect(above.z).toBeGreaterThan(0);
    expect(above.z).toBeLessThan(1);
    expect(under.z).toBeGreaterThan(1);
    // Same screen position as the plain projection: only depth changes.
    const plain = project(mirrored, new Vector3(9, 15, 4));
    expect(above.x).toBeCloseTo(plain.x, 6);
    expect(above.y).toBeCloseTo(plain.y, 6);
    expect(higher.z).toBeGreaterThanOrEqual(0);
  });

  it("keep nearer surfaces in front along a ray (reversed depth)", () => {
    const oblique = obliqueProjection(mirrored.projectionMatrix, viewSpacePlane(mirrored.matrixWorld, horizontalPlane(water)));
    const matrix = new Matrix4().multiplyMatrices(oblique, mirrored.viewMatrix);
    const eye = mirrored.position;
    const direction = new Vector3(9, 15, 6).sub(eye).normalize();
    const near = project(mirrored, eye.clone().addScaledVector(direction, 10), matrix);
    const far = project(mirrored, eye.clone().addScaledVector(direction, 20), matrix);
    expect(near.z).toBeGreaterThan(far.z);
  });

  it("mirror in a tilted plane the same way", () => {
    const plane = waterPlane([new Vector3(0, 0, 2), new Vector3(40, 0, 2.8), new Vector3(0, 40, 2), new Vector3(40, 40, 2.8), new Vector3(20, 20, 2.4)])!;
    expect(plane).not.toBeNull();
    expect(plane.normal.z).toBeGreaterThan(0.99);
    const tilted = new GPUCamera(55, 16 / 9, 0.1, 500, true);
    tilted.setWorldMatrix(mirroredCameraMatrix(main.matrixWorld, plane));
    const eye = tilted.position;
    const q = new Vector3(9, 15, 5);
    // Where the line from the mirrored eye to q crosses the plane.
    const de = plane.normal.dot(eye) + plane.constant, dq = plane.normal.dot(q) + plane.constant;
    const w = eye.clone().lerp(q, de / (de - dq));
    const seen = project(main, w), reflected = project(tilted, q);
    expect(reflected.x).toBeCloseTo(-seen.x, 4);
    expect(reflected.y).toBeCloseTo(seen.y, 4);
  });

  it("fit a gently sloped river and refuse uneven water", () => {
    const river = [];
    for (let i = 0; i < 30; i++) river.push(new Vector3(i * 3, (i % 5) * 2, 94 + i * 0.07));
    const plane = waterPlane(river)!;
    expect(plane).not.toBeNull();
    for (const p of river) expect(Math.abs(plane.normal.dot(p) + plane.constant)).toBeLessThan(0.01);
    const uneven = river.map((p, i) => new Vector3(p.x, p.y, p.z + (i % 2 ? 1 : -1)));
    expect(waterPlane(uneven)).toBeNull();
  });

  it("take the water level from the height most of the water shares", () => {
    // A river surface with sloped banks in one mesh.
    expect(waterLevel([96.1, 96.1, 96.1, 96.12, 96.1, 95.4, 94.6, 94])).toBeCloseTo(96.1, 1);
    expect(waterLevel([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])).toBeNull();
    expect(waterLevel([])).toBeNull();
  });

  it("read the reflection in place of the envmap only with USE_PLANAR_REFLECTION", () => {
    const defines = { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_ENVMAP: true, ENVMAP_BINDING: 2, USE_WATER: true };
    const plain = createShaderComposer().compose(odysseyStaticSource, defines);
    expect(plain).not.toContain("planar_reflection(");
    const planar = createShaderComposer().compose(odysseyStaticSource, { ...defines, USE_PLANAR_REFLECTION: true, REFLECTIONMAP_BINDING: 4 });
    expect(planar).toContain("var reflectionTexture: texture_2d<f32>;");
    expect(planar).toContain("let planar = planar_reflection(input.position.xy, n);");
    expect(planar).toContain("env = mix(env, planar, planar_weight(input.worldPosition, normalize(input.normal), material.params5));");
  });
  it("reflect the nearest water in view, not a nearer pool behind the camera", () => {
    const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => new Box3(new Vector3(x0, y0, z), new Vector3(x1, y1, z));
    const pool = { room: "plaza", box: flat(-6, -6, -2, -2, 4), plane: horizontalPlane(4) };
    const sea = { room: "sea", box: flat(5, 5, 60, 60, water), plane: horizontalPlane(water) };
    expect(pickWaterPlane([pool, sea], main)).toBe(sea.plane);
    const ahead = { ...pool, box: flat(3, 4, 6, 7, 4) };
    expect(pickWaterPlane([ahead, sea], main)).toBe(ahead.plane);
    expect(pickWaterPlane([ahead, sea], main, new Set(["sea"]))).toBe(sea.plane);
    expect(pickWaterPlane([pool], main)).toBeNull();
  });

  it("keep the sea's reflection when a nearer pool comes into view", () => {
    const flat = (x0: number, y0: number, x1: number, y1: number, z: number) => new Box3(new Vector3(x0, y0, z), new Vector3(x1, y1, z));
    const pool = { room: "plaza", box: flat(3, 4, 6, 7, 4), plane: horizontalPlane(4) };
    const sea = { room: "sea", box: flat(5, 5, 60, 60, water), plane: horizontalPlane(water) };
    const seaEdge = { room: "sea", box: flat(-60, 5, 5, 60, water), plane: horizontalPlane(water + 0.01) };
    expect(pickWaterPlanes([pool, sea, seaEdge], main)).toEqual([pool.plane, sea.plane]);
    expect(pickWaterPlanes([pool, sea], main, undefined, 1)).toEqual([pool.plane]);
    expect(MAX_WATER_PLANES).toBeGreaterThanOrEqual(2);
  });
});
