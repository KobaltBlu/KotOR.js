import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import {
  SABER_RIBBON_LIFE,
  SABER_RIBBON_MAX_SLICES,
  SABER_RIBBON_PROFILE_COUNT,
  SaberTrailRibbon,
} from "@engine/odyssey/SaberTrailRibbon";

/** A saber card like the game's: a centre line up z with glow edges 0.1 to either side. */
function saberStreams() {
  const heights = [-0.04, 0.005, 0.93, 0.98];
  const vertices: number[] = [];
  const uvs: number[] = [];
  for (let column = 0; column < 44; column++) {
    const x = column === 1 ? 0.1 : column === 23 ? -0.1 : 0;
    const u = column === 1 ? 1 : column === 23 ? 0 : 0.5;
    for (let i = 0; i < 4; i++) {
      vertices.push(x, 0, heights[i]);
      uvs.push(u, i / 3);
    }
  }
  return { vertices, uvs };
}

const pose = (x: number, yaw = 0) => new Matrix4().compose(new Vector3(x, 0, 0), new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), yaw), new Vector3(1, 1, 1));

const rows = (ribbon: SaberTrailRibbon) => ribbon.indexCount / ((SABER_RIBBON_PROFILE_COUNT - 1) * 6) + 1;
const vertex = (ribbon: SaberTrailRibbon, row: number, i: number) => Array.from(ribbon.positions.slice((row * 4 + i) * 3, (row * 4 + i) * 3 + 3)).map((v) => +v.toFixed(4));
const u = (ribbon: SaberTrailRibbon, row: number) => +ribbon.uvs[row * 8].toFixed(4);

describe("SaberTrailRibbon", () => {
  it("joins neighbouring rows point to point up the blade, never wrapping tip to hilt", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    expect(Array.from(ribbon.indices.slice(0, 18))).toEqual([0, 4, 1, 1, 4, 5, 1, 5, 2, 2, 5, 6, 2, 6, 3, 3, 6, 7]);
  });

  it("only shows while the blade moves and gives the blade back when it stops", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(1 / 60, pose(0));
    expect(ribbon.active).toBe(false);
    ribbon.update(1 / 60, pose(0));
    expect(ribbon.active).toBe(false);
    ribbon.update(1 / 60, pose(0.05));
    expect(ribbon.active).toBe(true);
    // Still again: the older pose ages out and only the last stays.
    expect(ribbon.update(1 / 60, pose(0.05))).toBe(true);
    expect(ribbon.active).toBe(false);
    expect(ribbon.samples).toBe(1);
    expect(ribbon.update(1 / 60, pose(0.05))).toBe(false);
  });

  it("keeps the last two poses however long a frame is, and the trail's span of history at high frame rates", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    for (let i = 0; i < 5; i++) ribbon.update(0.1, pose(i * 0.1));
    expect(ribbon.samples).toBe(2);
    const fast = new SaberTrailRibbon(vertices, uvs);
    for (let i = 0; i < 20; i++) fast.update(1 / 240, pose(i * 0.01));
    expect(fast.samples).toBe(Math.floor(SABER_RIBBON_LIFE * 240) + 1);
  });

  it("sweeps the same stretch of motion at 60 and 480 frames a second", () => {
    const { vertices, uvs } = saberStreams();
    const tail = (fps: number) => {
      const ribbon = new SaberTrailRibbon(vertices, uvs);
      // The blade moves at 3 units a second.
      for (let i = 0; i <= fps / 10; i++) ribbon.update(1 / fps, pose((i * 3) / fps));
      return -vertex(ribbon, rows(ribbon) - 2, 3)[0];
    };
    expect(tail(60)).toBeCloseTo(3 * 0.012, 2);
    expect(tail(480)).toBeCloseTo(tail(60), 2);
  });

  it("sweeps the centre line back through thin slices and ends in a glow edge", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(1 / 60, pose(0));
    ribbon.update(1 / 60, pose(0.06));
    // A slice is a millisecond of the 1/60 s step: 0.06 / 16.7 per slice.
    const slices = SABER_RIBBON_MAX_SLICES;
    const total = rows(ribbon);
    expect(total).toBe(2 * (slices + 1) + 2);
    const trailEnd = total - 2;
    expect(vertex(ribbon, trailEnd, 3)[0]).toBeCloseTo(-0.06 * 0.06 * slices, 3);
    expect(u(ribbon, trailEnd)).toBe(0.5);
    // Too slow to stream, so the edge sits a glow width out to the side, with the edge UVs.
    expect(vertex(ribbon, total - 1, 3)[0]).toBeCloseTo(vertex(ribbon, trailEnd, 3)[0] + 0.1, 4);
    expect(u(ribbon, total - 1)).toBe(0);
  });

  it("carries the swing on ahead of the blade", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(1 / 60, pose(0));
    ribbon.update(1 / 60, pose(0.06));
    // Row 0 is the leading glow, row 1 the furthest point ahead, the blade's own line after the slices.
    expect(vertex(ribbon, 1, 0)[0]).toBeCloseTo(0.06 * 0.06 * SABER_RIBBON_MAX_SLICES, 3);
    expect(vertex(ribbon, 0, 0)[0]).toBeCloseTo(vertex(ribbon, 1, 0)[0] - 0.1, 4);
    expect(u(ribbon, 0)).toBe(1);
    expect(vertex(ribbon, SABER_RIBBON_MAX_SLICES + 1, 2)).toEqual([0, 0, 0.93]);
  });

  it("streams the glow out along a fast swing", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    const swing = (x: number, angle: number) => new Matrix4().compose(new Vector3(x, 0, 0), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), angle), new Vector3(1, 1, 1));
    ribbon.update(1 / 60, swing(0, 0));
    ribbon.update(1 / 60, swing(0.001, 1.5));
    const total = rows(ribbon);
    const tip = vertex(ribbon, total - 2, 3);
    const edge = vertex(ribbon, total - 1, 3);
    expect(Math.hypot(edge[0] - tip[0], edge[1] - tip[1], edge[2] - tip[2])).toBeCloseTo(0.1, 3);
    // The tip streams along the swing (no sideways glow offset); the slow hilt end keeps its side edge.
    expect(Math.abs(edge[0] - tip[0])).toBeLessThan(0.01);
    const hilt = vertex(ribbon, total - 2, 0);
    expect(vertex(ribbon, total - 1, 0)[0]).toBeCloseTo(hilt[0] + 0.1, 4);
  });

  it("starts over when the blade jumps away", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    ribbon.update(1 / 60, pose(0));
    ribbon.update(1 / 60, pose(0.05));
    expect(ribbon.active).toBe(true);
    ribbon.update(1 / 60, pose(5));
    expect(ribbon.samples).toBe(1);
    expect(ribbon.active).toBe(false);
    ribbon.reset();
    expect(ribbon.indexCount).toBe(0);
  });
});

describe("SaberTrailRibbon texture coordinates", () => {
  it("says when they were rewritten, so a copy taken only then stays right", () => {
    const { vertices, uvs } = saberStreams();
    const ribbon = new SaberTrailRibbon(vertices, uvs);
    const uploaded = new Float32Array(ribbon.uvs.length);
    let rewritten = 0, kept = 0, x = 0;
    for (let frame = 0; frame < 400; frame++) {
      if (frame % 90 < 60) x += 0.05;
      ribbon.update(1 / 60, pose(x, x * 3));
      if (ribbon.uvsChanged) { uploaded.set(ribbon.uvs); rewritten++; }
      else if (ribbon.active) kept++;
      expect(uploaded).toEqual(ribbon.uvs);
      if (ribbon.active) {
        const last = rows(ribbon) - 1;
        expect([u(ribbon, 0), u(ribbon, 1), u(ribbon, last)]).toEqual([1, 0.5, 0]);
      }
    }
    expect(rewritten).toBeGreaterThan(0);
    expect(kept).toBeGreaterThan(rewritten);
  });
});
