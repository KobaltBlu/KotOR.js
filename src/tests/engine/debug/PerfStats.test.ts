/**
 * @jest-environment node
 *
 * The debug console's performance overlay: frame timing history, the readout
 * line and the renderer counters it shows.
 */
import { describe, expect, it } from "@jest/globals";
import type { RenderStats } from "@gpu";
import {
  FrameTimeHistory,
  budgetColor,
  formatCounters,
  formatSummary,
  totalGpuMs,
} from "@engine/debug/PerfStats";

function renderStats(overrides: Partial<RenderStats> = {}): RenderStats {
  return {
    frame: 10, drawCalls: 40, bundles: 3, bundleDraws: 200, culled: 12, gpuCulled: 30,
    pendingDraws: 0, pendingPipelines: 0, objects: 90, materials: 55,
    gpuTimes: new Map([["forward", 2.5], ["shadows", 1.25], ["post", 0.5], ["gui", 0.25], ["cull", 0.1]]),
    ...overrides,
  };
}

describe("FrameTimeHistory", () => {
  it("averages frame and CPU time and keeps the worst frame", () => {
    const history = new FrameTimeHistory(8);
    history.push(16, 4);
    history.push(16, 6);
    history.push(34, 8);
    const summary = history.summary();
    expect(summary.frameMs).toBeCloseTo(22);
    expect(summary.fps).toBeCloseTo(1000 / 22);
    expect(summary.cpuMs).toBeCloseTo(6);
    expect(summary.worstMs).toBe(34);
  });

  it("drops the oldest frames once full and reads oldest first", () => {
    const history = new FrameTimeHistory(3);
    for (const ms of [10, 20, 30, 40]) history.push(ms, 1);
    expect(history.count).toBe(3);
    expect([0, 1, 2].map((i) => history.at(i).frameMs)).toEqual([20, 30, 40]);
    expect(history.summary().frameMs).toBeCloseTo(30);
  });

  it("is empty before the first frame", () => {
    expect(new FrameTimeHistory().summary()).toEqual({ fps: 0, frameMs: 0, cpuMs: 0, worstMs: 0 });
  });
});

describe("readout", () => {
  it("totals the GPU pass times, or n/a without timestamp queries", () => {
    expect(totalGpuMs(renderStats())).toBeCloseTo(4.6);
    expect(totalGpuMs(renderStats({ gpuTimes: new Map() }))).toBeNull();
    expect(totalGpuMs(null)).toBeNull();
    const summary = { fps: 59.6, frameMs: 16.78, cpuMs: 4.04, worstMs: 20 };
    expect(formatSummary(summary, 4.6)).toBe("60 FPS  16.8 ms  CPU 4.0  GPU 4.6");
    expect(formatSummary(summary, null)).toBe("60 FPS  16.8 ms  CPU 4.0  GPU n/a");
  });

  it("colours frame time by the 60 and 30 FPS budgets", () => {
    expect(budgetColor(16.6)).not.toBe(budgetColor(25));
    expect(budgetColor(25)).not.toBe(budgetColor(50));
    expect(budgetColor(16.9)).toBe(budgetColor(10));
  });

  it("lists draws, culling, objects, the slowest passes and the heap", () => {
    const lines = formatCounters(renderStats(), 512.4, 2);
    expect(lines[0]).toBe("draws 240 = 40 + 200 in 3 bundles");
    expect(lines).toContain("culled 12 cpu, 30 sent to gpu cull");
    expect(lines).toContain("objects 90  materials 55");
    expect(lines).toContain("  forward 2.50 ms");
    expect(lines).toContain("  shadows 1.25 ms");
    expect(lines.some((line) => line.includes("post"))).toBe(false);
    expect(lines[lines.length - 1]).toBe("heap 512 MB");
  });

  it("shows pipelines still compiling only while there are some", () => {
    expect(formatCounters(renderStats(), null).some((line) => line.startsWith("compiling"))).toBe(false);
    expect(formatCounters(renderStats({ pendingPipelines: 2, pendingDraws: 7 }), null))
      .toContain("compiling 2 pipelines, 7 draws waiting");
  });
});
