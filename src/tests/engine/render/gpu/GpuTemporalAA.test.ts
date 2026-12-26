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
import { GpuTemporalAA, TAA_JITTER, isCameraCut, taaReconstructionWeight } from "@engine/render/gpu/GpuTemporalAA";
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

  it("rebuilds the pixel centre from the neighbour the jitter moved over it", () => {
    // The renderer's jitter on a projection: where a point lands, in pixels (y down).
    const width = 1600, height = 900;
    const camera = cameraAt(new Vector3(0, 0, 2), new Vector3(10, 3, 1));
    const point = new Vector3(8, 4, 1.5);
    const pixelOf = (jitter: readonly [number, number] | null) => {
      const projection = camera.projectionMatrix.clone();
      if (jitter) {
        projection.elements[8] -= (2 * jitter[0]) / width;
        projection.elements[9] += (2 * jitter[1]) / height;
      }
      const c = new Vector4(point.x, point.y, point.z, 1).applyMatrix4(projection.multiply(camera.viewMatrix));
      return [((c.x / c.w) * 0.5 + 0.5) * width, (0.5 - (c.y / c.w) * 0.5) * height];
    };
    const jitter = [0.4, -0.3] as const;
    const still = pixelOf(null), moved = pixelOf(jitter);
    // The scene moves by +jitter, so the neighbour at +jitter holds what belongs at the centre.
    expect(moved[0] - still[0]).toBeCloseTo(jitter[0], 3);
    expect(moved[1] - still[1]).toBeCloseTo(jitter[1], 3);
    const offsets = [-1, 0, 1].flatMap((y) => [-1, 0, 1].map((x) => [x, y] as const));
    const weights = offsets.map((offset) => taaReconstructionWeight(offset, jitter));
    const total = weights.reduce((a, b) => a + b, 0);
    const centroid = offsets.reduce((acc, offset, i) => [acc[0] + offset[0] * weights[i] / total, acc[1] + offset[1] * weights[i] / total], [0, 0]);
    expect(Math.sign(centroid[0])).toBe(Math.sign(jitter[0]));
    expect(Math.sign(centroid[1])).toBe(Math.sign(jitter[1]));
    expect(taaReconstructionWeight([0, 0], [0, 0])).toBe(1);
  });

  it("blends in a way that holds still on a still scene", () => {
    const source = temporalSource as string;
    expect(source).toContain("jitter: vec4<f32>");
    expect(source).toContain("u.jitter.xy");
    expect(source).toContain("clip_to_box(");
    expect(source).toContain("1.0 + luma(");
    expect(source).not.toMatch(/continue/);
  });

  it("writes the scene and the next history from one pass", () => {
    const source = temporalSource as string;
    expect(source).toContain("fn vs_main");
    expect(source).toContain("fn fs_main");
    expect(source).toContain("@location(1) history");
    expect(source).toContain("texture_depth_2d");
  });

  it("binds each history texture once, and again after a resize", () => {
    (globalThis as any).GPUBufferUsage ??= { UNIFORM: 64, COPY_DST: 8 };
    let made = 0;
    const bound: any[] = [];
    const written: { label: string }[] = [];
    const color = { label: "color" };
    const device: any = {
      createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createShaderModule: () => ({}), createSampler: () => ({}), createRenderPipeline: () => ({}),
      createBuffer: () => ({ destroy() {} }),
      createTexture: (d: any) => { const label = `${d.label} ${d.size[0]}`; return { format: d.format, width: d.size[0], height: d.size[1], createView: () => ({ label }), destroy() {} }; },
      createBindGroup: (d: any) => { made++; return d; },
      queue: { writeBuffer() {} },
    };
    const taa = new GpuTemporalAA(device);
    const encoder: any = {
      beginRenderPass: (d: any) => { written.push(d.colorAttachments[1].view); return { setPipeline() {}, setBindGroup: (_i: number, g: any) => bound.push(g), draw() {}, end() {} }; },
    };
    // The scene as the renderer hands it over: read from one texture, drawn into the other.
    const scenes = new Map<number, any>();
    const sceneOf = (width: number) => {
      if (!scenes.has(width)) scenes.set(width, { width, height: 64, handle: {}, createView: () => ({ label: `scene ${width}` }) });
      return scenes.get(width);
    };
    const frame = (width: number, depth: any) => taa.encode(encoder, { color: { width, height: 64, handle: {}, createView: () => color }, replace: () => sceneOf(width), depth, format: "rgba16float", generation: 0 } as any);
    const depth = { createView: () => ({ label: "depth" }) };
    for (let i = 0; i < 6; i++) frame(100, depth);
    expect(made).toBe(2);
    // What one frame writes, the next reads.
    for (let i = 1; i < 6; i++) expect(bound[i].entries[1].resource).toBe(written[i - 1]);
    frame(200, { createView: () => ({ label: "depth 200" }) });
    expect(made).toBe(3);
    for (let i = 0; i < 3; i++) expect(bound[6].entries[i].resource.label).toMatch(/200$/);
  });
});
