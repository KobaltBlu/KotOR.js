import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import {
  SABER_RIBBON_CAPACITY,
  SABER_RIBBON_MAX_AGE,
  SABER_RIBBON_PROFILE_COUNT,
  SABER_RIBBON_SAMPLE_INTERVAL,
  SaberTrailRibbon,
} from "@engine/odyssey/SaberTrailRibbon";

function saberStreams() {
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (let i = 0; i < 176; i++) {
    vertices.push(i % 2, 0, i * 0.01);
    uvs.push(i % 2, i / 175);
  }
  return { vertices, uvs };
}

const pose = (x: number, yaw = 0) => new Matrix4().compose(new Vector3(x, 0, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), yaw), new Vector3(1, 1, 1));

describe("SaberTrailRibbon", () => {
  it("builds fixed ring topology and profile UVs", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    expect(ribbon.indices.length).toBe(SABER_RIBBON_CAPACITY * SABER_RIBBON_PROFILE_COUNT * 6);
    expect(Math.max(...ribbon.indices)).toBe((SABER_RIBBON_CAPACITY + 1) * SABER_RIBBON_PROFILE_COUNT - 1);
    // Vertex 88 is the first profile vertex.
    expect(ribbon.uvs[1]).toBeCloseTo(88 / 175, 6);
  });

  it("stays hidden while the blade is still and grows while it swings", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    expect(ribbon.update(0.016, pose(0))).toBe(true);
    expect(ribbon.active).toBe(false);
    expect(ribbon.update(0.016, pose(0))).toBe(false);
    ribbon.update(0.016, pose(0, 0.5));
    expect(ribbon.active).toBe(true);
    expect(ribbon.indexCount).toBe(ribbon.samples * SABER_RIBBON_PROFILE_COUNT * 6);
  });

  it("writes positions in the blade's current space, live pose last", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(0.016, pose(0));
    ribbon.update(0.016, pose(1));
    const live = ribbon.samples * SABER_RIBBON_PROFILE_COUNT * 3;
    // The live profile sits at the blade origin in blade space: vertex 88 = (0, 0, 0.88).
    expect(Array.from(ribbon.positions.slice(live, live + 3)).map((v) => +v.toFixed(4))).toEqual([0, 0, 0.88]);
    // The oldest sample was one unit behind.
    expect(+ribbon.positions[0].toFixed(4)).toBe(-1);
  });

  it("ages the tail out once the blade stops and restarts after a long frame", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(0.016, pose(0));
    for (let i = 1; i < 6; i++) ribbon.update(SABER_RIBBON_SAMPLE_INTERVAL, pose(i * 0.1));
    expect(ribbon.samples).toBeGreaterThan(2);
    ribbon.update(SABER_RIBBON_MAX_AGE * 2, pose(0.5));
    expect(ribbon.samples).toBe(1);
    expect(ribbon.active).toBe(false);
    ribbon.update(0.5, pose(3));
    expect(ribbon.samples).toBe(1);
    expect(ribbon.indexCount).toBe(0);
  });
});
