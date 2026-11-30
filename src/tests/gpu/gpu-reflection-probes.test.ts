/**
 * @jest-environment node
 *
 * Room reflection probes capture six faces with a standard camera and blit
 * each into its cube layer mirrored left to right. A direction must land on
 * the same texel a cube lookup reads for it.
 */
import { describe, expect, it } from "@jest/globals";
import { Box3, Vector3, Vector4 } from "@math";
import { GPUCamera, createShaderComposer } from "@gpu";
import { PROBE_FACES, probeFaceMatrix, probeOrigin } from "@engine/render/gpu/GpuReflectionProbes";
import odysseyStaticSource from "@engine/render/gpu/shaders/odysseyStatic.wgsl";

/** Face and (u, v) a cube lookup reads for direction d (sc / tc table of the cube map spec). */
function cubeLookup(d: Vector3): { face: number; u: number; v: number } {
  const ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z);
  let face: number, sc: number, tc: number, ma: number;
  if (ax >= ay && ax >= az) { ma = ax; face = d.x > 0 ? 0 : 1; sc = d.x > 0 ? -d.z : d.z; tc = -d.y; }
  else if (ay >= az) { ma = ay; face = d.y > 0 ? 2 : 3; sc = d.x; tc = d.y > 0 ? d.z : -d.z; }
  else { ma = az; face = d.z > 0 ? 4 : 5; sc = d.z > 0 ? d.x : -d.x; tc = -d.y; }
  return { face, u: (sc / ma + 1) / 2, v: (tc / ma + 1) / 2 };
}

describe("reflection probe faces", () => {
  const origin = new Vector3(3, -2, 1.5);
  const camera = new GPUCamera(90, 1, 0.05, 100, true);
  const directions = [
    new Vector3(1, 0.3, -0.2), new Vector3(-1, -0.4, 0.5), new Vector3(0.2, 1, 0.6),
    new Vector3(-0.5, -1, 0.1), new Vector3(0.3, -0.6, 1), new Vector3(-0.7, 0.2, -1),
  ];

  it("cover the six cube layers in order", () => {
    expect(PROBE_FACES).toHaveLength(6);
    directions.forEach((d, i) => expect(cubeLookup(d).face).toBe(i));
  });

  it("put each direction on the texel the cube lookup reads, after the mirrored blit", () => {
    for (const d of directions) {
      const expected = cubeLookup(d);
      camera.setWorldMatrix(probeFaceMatrix(origin, expected.face));
      const p = new Vector4(origin.x + d.x, origin.y + d.y, origin.z + d.z, 1).applyMatrix4(camera.viewProjectionMatrix);
      const ndcX = p.x / p.w, ndcY = p.y / p.w;
      const renderedU = (ndcX + 1) / 2, renderedV = (1 - ndcY) / 2;
      expect(1 - renderedU).toBeCloseTo(expected.u, 5);
      expect(renderedV).toBeCloseTo(expected.v, 5);
    }
  });

  it("are captured from the middle of the room at eye height", () => {
    const box = new Box3(new Vector3(-4, 2, 0), new Vector3(6, 8, 5));
    expect(probeOrigin(box).toArray()).toEqual([1, 5, 1.6]);
    // A low room: half its height.
    expect(probeOrigin(new Box3(new Vector3(0, 0, 0), new Vector3(2, 2, 2))).z).toBe(1);
  });

  it("stand on the walkable floor nearest the middle of the room", () => {
    const box = new Box3(new Vector3(0, 0, -3), new Vector3(10, 10, 5));
    const floor = [new Vector3(1, 1, 0), new Vector3(6, 4, 0.5), new Vector3(9, 9, 0)];
    expect(probeOrigin(box, floor).toArray()).toEqual([6, 4, 2.1]);
  });

  it("ignore floor points outside the room", () => {
    const box = new Box3(new Vector3(0, 0, 0), new Vector3(10, 10, 5));
    expect(probeOrigin(box, [new Vector3(-200, 50, 300)]).toArray()).toEqual([5, 5, 1.6]);
  });
});

describe("probe lookup", () => {
  it("is box-projected only when the material has a probe", () => {
    const source = createShaderComposer().compose(odysseyStaticSource, { USE_NORMAL: true, USE_UV: true, USE_MAP: true, MAP_BINDING: 0, USE_ENVMAP: true, ENVMAP_BINDING: 2 });
    expect(source).toContain("fn probe_direction(");
    expect(source).toContain("if (origin.w < 0.5) { return r; }");
    expect(source).toContain("probe_direction(input.worldPosition, reflect(viewRay, n), material.params5, material.params6, material.params7)");
  });
});
