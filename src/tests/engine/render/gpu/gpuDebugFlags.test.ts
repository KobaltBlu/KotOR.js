/**
 * @jest-environment node
 *
 * `gpu=` URL switches for narrowing down a GPU hang on a machine we can't
 * reproduce it on, and their mention in the device-loss report.
 */
import { describe, expect, it } from "@jest/globals";
import { parseGpuDebugFlags } from "@engine/render/gpu/gpuDebugFlags";
import { formatDeviceLossReport } from "@engine/render/gpu/deviceLoss";

describe("parseGpuDebugFlags", () => {
  it("reads the known switches from the gpu parameter", () => {
    expect([...parseGpuDebugFlags("?key=kotor&gpu=noparticles,NoGrass, nocull")]).toEqual(["noparticles", "nograss", "nocull"]);
    expect([...parseGpuDebugFlags("?gpu=nocollision,notimestamps")]).toEqual(["nocollision", "notimestamps"]);
  });

  it("ignores unknown names and pages without the parameter", () => {
    expect(parseGpuDebugFlags("?gpu=fast,noparticle").size).toBe(0);
    expect(parseGpuDebugFlags("?key=tsl").size).toBe(0);
    expect(parseGpuDebugFlags("").size).toBe(0);
  });
});

describe("device loss report flags", () => {
  it("lists the switches the page was loaded with", () => {
    expect(formatDeviceLossReport({ reason: "unknown", message: "hung", flags: ["noparticles", "nograss"] }))
      .toBe("WebGPU device lost (unknown)\ngpu flags: noparticles, nograss\nhung");
  });
});
