/**
 * @jest-environment node
 *
 * A GPU hang on an integrated Intel chip (DXGI_ERROR_DEVICE_HUNG) lost the
 * device on entering the game, and recovery asked for a new device at once,
 * while the GPU was still removed, so it failed for good. Recovery now backs
 * off between attempts, and the loss is logged with what the renderer was
 * doing.
 */
import { describe, expect, it, jest } from "@jest/globals";
import type { RenderStats } from "@gpu";
import { formatDeviceLossReport, isGpuHang, pipelineLabel, recentPipelineUses, retryWithBackoff } from "@engine/render/gpu/deviceLoss";
import { PipelineCache } from "@gpu/core/PipelineCache";

const HUNG = "ID3D12Device::GetDeviceRemovedReason failed with DXGI_ERROR_DEVICE_HUNG (0x887A0006)";

describe("retryWithBackoff", () => {
  it("keeps trying through the delays until a device comes back", async () => {
    let calls = 0;
    const waits: number[] = [];
    const result = await retryWithBackoff(
      async () => { if (++calls < 3) throw new Error("DXGI_ERROR_DEVICE_REMOVED"); return "device"; },
      [10, 20, 40],
      async (ms) => { waits.push(ms); },
    );
    expect(result).toBe("device");
    expect(calls).toBe(3);
    expect(waits).toEqual([10, 20]);
  });

  it("gives up with the last error after the final delay", async () => {
    const attempt = jest.fn(async () => { throw new Error("still removed"); });
    await expect(retryWithBackoff(attempt, [1, 2], async () => {})).rejects.toThrow("still removed");
    expect(attempt).toHaveBeenCalledTimes(3);
  });

  it("stops early once something else has brought the view back", async () => {
    const attempt = jest.fn(async () => { throw new Error("removed"); });
    let restored = false;
    await expect(retryWithBackoff(attempt, [1, 2, 3], async () => { restored = true; }, () => restored)).rejects.toThrow("removed");
    expect(attempt).toHaveBeenCalledTimes(1);
  });
});

describe("device loss report", () => {
  it("recognises a driver reset of a hung GPU", () => {
    expect(isGpuHang(HUNG)).toBe(true);
    expect(isGpuHang("Device was destroyed.")).toBe(false);
  });

  it("names the adapter, area, load and last GPU pass times", () => {
    const stats: RenderStats = {
      frame: 1200, drawCalls: 840, bundles: 4, bundleDraws: 106, culled: 76, gpuCulled: 378,
      pendingDraws: 0, pendingPipelines: 2, objects: 749, materials: 668,
      gpuTimes: new Map([["forward", 41.25], ["skin", 3.5]]),
      cpuTimes: { walk: 0, prepare: 0, upload: 0, encode: 0, submit: 0 },
    };
    const report = formatDeviceLossReport({
      reason: "unknown",
      message: HUNG,
      adapter: { vendor: "intel", architecture: "gen-12lp", description: "Intel(R) Iris(R) Xe Graphics" },
      canvas: { width: 2880, height: 1800 },
      pixelRatio: 2,
      sampleCount: 4,
      volumetricFog: true,
      enhancedWater: false,
      shadowMaps: 3,
      shadowMapSize: 2048,
      grassPatches: 12,
      emitters: 40,
      area: "231TEL",
      stats,
    });
    const lines = report.split("\n");
    expect(lines[0]).toBe("WebGPU device lost (unknown) - GPU hang");
    expect(report).toContain("adapter: intel / gen-12lp / Intel(R) Iris(R) Xe Graphics");
    expect(report).toContain("area: 231TEL");
    expect(report).toContain("canvas: 2880x1800 at 2x");
    expect(report).toContain("msaa 4x, volumetric fog on, enhanced water off, shadow maps 3 at 2048, grass patches 12, emitters 40");
    expect(report).toContain("last frame 1200: draws 840 + 106 in bundles, objects 749, compiling 2");
    expect(report).toContain("gpu passes: forward 41.25 ms, skin 3.50 ms");
    expect(lines[lines.length - 1]).toBe(HUNG);
  });

  it("still reports the message with no view to describe", () => {
    expect(formatDeviceLossReport({ reason: "", message: "lost" })).toBe("WebGPU device lost (unknown)\nlost");
  });
});

describe("pipelines first drawn before a loss", () => {
  const key = "odysseyStatic|MAP_BINDING=0,USE_MAP=true,USE_SHADOWS=true|0:float32x3:40:0|odysseyStatic|||map:2d";

  it("shortens a cache key to its shader and defines", () => {
    expect(pipelineLabel(key)).toBe("odysseyStatic [MAP_BINDING=0,USE_MAP=true,USE_SHADOWS=true]");
    expect(pipelineLabel("present")).toBe("present");
  });

  it("keeps the last few first uses inside the window, newest last", () => {
    const uses = [
      { key: "old|A=1", time: 0 },
      { key: "a|B=1", time: 15000 },
      { key: "b|C=1", time: 19000 },
      { key: "c|D=1", time: 19900 },
    ];
    expect(recentPipelineUses(uses, 20000, 2)).toEqual([
      { key: "b|C=1", msBeforeLoss: 1000 },
      { key: "c|D=1", msBeforeLoss: 100 },
    ]);
    expect(recentPipelineUses(uses, 20000).map((use) => use.key)).toEqual(["a|B=1", "b|C=1", "c|D=1"]);
  });

  it("lists them in the report", () => {
    const report = formatDeviceLossReport({ reason: "unknown", message: "hung", recentPipelines: [{ key, msBeforeLoss: 41.6 }] });
    expect(report).toBe(
      "WebGPU device lost (unknown)\npipelines first drawn before the loss:\n"
      + "  42 ms before: odysseyStatic [MAP_BINDING=0,USE_MAP=true,USE_SHADOWS=true]\nhung",
    );
  });
});

describe("PipelineCache first uses", () => {
  it("records each pipeline the first time a draw gets it, in order", () => {
    const device = {
      createRenderPipeline: () => ({}),
      createComputePipeline: () => ({}),
    } as unknown as GPUDevice;
    const cache = new PipelineCache(device);
    cache.getRenderSync("a|X=1", () => ({}) as GPURenderPipelineDescriptor);
    cache.getRenderSync("a|X=1", () => ({}) as GPURenderPipelineDescriptor);
    cache.getComputeSync("b|Y=1", () => ({}) as GPUComputePipelineDescriptor);
    expect(cache.firstUses.map((use) => use.key)).toEqual(["a|X=1", "b|Y=1"]);
    for (let i = 0; i < PipelineCache.FIRST_USES + 5; i++) cache.getRenderSync(`k${i}`, () => ({}) as GPURenderPipelineDescriptor);
    expect(cache.firstUses.length).toBe(PipelineCache.FIRST_USES);
    expect(cache.firstUses[cache.firstUses.length - 1].key).toBe(`k${PipelineCache.FIRST_USES + 4}`);
    cache.clear();
    expect(cache.firstUses.length).toBe(0);
  });
});
