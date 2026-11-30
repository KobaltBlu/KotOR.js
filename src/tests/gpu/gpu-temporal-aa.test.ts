/**
 * @jest-environment node
 *
 * Temporal AA cycles frames through eight Halton (2, 3) sub-pixel offsets,
 * drops its history when the camera cuts, and reprojects each pixel to where
 * its surface was last frame through the depth and both cameras.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Vector3, Vector4 } from "@math";
import { GPUCamera } from "@gpu";
import { TAA_JITTER, isCameraCut } from "@engine/render/gpu/GpuTemporalAA";
import temporalSource from "@engine/render/gpu/shaders/odysseyTemporalAA.wgsl";

function cameraAt(position: Vector3, target: Vector3): GPUCamera {
  const camera = new GPUCamera(55, 16 / 9, 0.1, 500, true);
  camera.setWorldMatrix(new Matrix4().lookAt(position, target, new Vector3(0, 0, 1)).setPosition(position.x, position.y, position.z));
  return camera;
}

describe("temporal anti-aliasing", () => {
  it("jitters through eight distinct Halton offsets within half a pixel", () => {
    expect(TAA_JITTER).toHaveLength(8);
    expect(TAA_JITTER[0][0]).toBeCloseTo(0);        // 1/2 - 0.5
    expect(TAA_JITTER[0][1]).toBeCloseTo(1 / 3 - 0.5);
    expect(TAA_JITTER[1][0]).toBeCloseTo(-0.25);
    expect(TAA_JITTER[1][1]).toBeCloseTo(2 / 3 - 0.5);
    for (const [x, y] of TAA_JITTER) {
      expect(Math.abs(x)).toBeLessThan(0.5);
      expect(Math.abs(y)).toBeLessThan(0.5);
    }
    expect(new Set(TAA_JITTER.map(([x, y]) => `${x},${y}`)).size).toBe(8);
  });

  it("treats a jump or a sharp turn as a cut, small moves as not", () => {
    const a = cameraAt(new Vector3(0, 0, 2), new Vector3(10, 0, 2)).matrixWorld;
    expect(isCameraCut(a, cameraAt(new Vector3(0.2, 0, 2), new Vector3(10, 0.5, 2)).matrixWorld)).toBe(false);
    expect(isCameraCut(a, cameraAt(new Vector3(5, 0, 2), new Vector3(15, 0, 2)).matrixWorld)).toBe(true);
    expect(isCameraCut(a, cameraAt(new Vector3(0, 0, 2), new Vector3(0, 10, 2)).matrixWorld)).toBe(true);
  });

  it("reprojects a pixel through its depth to where it was last frame", () => {
    // The shader's math on the CPU: uv + depth -> world -> previous uv.
    const previous = cameraAt(new Vector3(0, 0, 2), new Vector3(10, 3, 1));
    const current = cameraAt(new Vector3(0.3, -0.1, 2), new Vector3(10, 3.2, 1));
    const point = new Vector3(8, 4, 1.5);
    const toUv = (camera: GPUCamera) => {
      const c = new Vector4(point.x, point.y, point.z, 1).applyMatrix4(camera.viewProjectionMatrix);
      return { u: (c.x / c.w) * 0.5 + 0.5, v: 0.5 - (c.y / c.w) * 0.5, depth: c.z / c.w };
    };
    const now = toUv(current), before = toUv(previous);
    const inverse = current.viewProjectionMatrix.clone().invert();
    const world = new Vector4(now.u * 2 - 1, 1 - now.v * 2, now.depth, 1).applyMatrix4(inverse);
    const back = new Vector4(world.x / world.w, world.y / world.w, world.z / world.w, 1).applyMatrix4(previous.viewProjectionMatrix);
    expect(back.x / back.w * 0.5 + 0.5).toBeCloseTo(before.u, 4);
    expect(0.5 - back.y / back.w * 0.5).toBeCloseTo(before.v, 4);
  });

  it("writes the scene and the next history from one pass", () => {
    const source = temporalSource as string;
    expect(source).toContain("fn vs_main");
    expect(source).toContain("fn fs_main");
    expect(source).toContain("@location(1) history");
    expect(source).toContain("texture_depth_2d");
  });
});
