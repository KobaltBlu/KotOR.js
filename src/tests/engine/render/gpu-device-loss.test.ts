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
import { formatDeviceLossReport, isGpuHang, retryWithBackoff } from "@engine/render/gpu/deviceLoss";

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
