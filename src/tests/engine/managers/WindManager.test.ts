import { describe, expect, it } from "@jest/globals";
import { Vector3 } from "@math";
import { WindManager } from "@engine/managers/WindManager";

/** A manager whose noise is `value` everywhere, or by cell. */
function windy(level: number, value: number | ((cell: number) => number)): WindManager {
  const manager = new WindManager();
  manager.applyWindLevel(level);
  for (const grid of [manager.noiseField0, manager.noiseField1]) {
    for (let i = 0; i < grid.length; i++) grid[i] = typeof value === 'number' ? value : value(i);
  }
  return manager;
}
const compass = (v: Vector3) => Math.atan2(v.y, v.x) * 180 / Math.PI;

describe("WindManager", () => {
  it("carries things about half a metre a second in weak wind and one in strong", () => {
    expect(windy(1, 0.5).getGlobalWind(new Vector3(), 1).length()).toBeCloseTo(0.5);
    expect(windy(2, 0.5).getGlobalWind(new Vector3(), 1).length()).toBeCloseTo(1);
    expect(windy(2, 0.5).getGlobalWind(new Vector3(), 1 / 60).length()).toBeCloseTo(1 / 60);
  });

  it("blows along (1, 1) and turns about the vertical, staying nearly level", () => {
    expect(compass(windy(1, 0.5).getGlobalWind(new Vector3(), 1))).toBeCloseTo(45);
    const turned = windy(2, 0.9).getGlobalWind(new Vector3(), 1);
    // 150 degrees x 0.4, in steps of a 32nd of a circle, applied as a half angle.
    expect(Math.abs(compass(turned) - 45)).toBeGreaterThan(30);
    expect(Math.abs(turned.z)).toBeLessThan(turned.length() * 0.1);
    const other = windy(2, 0.1).getGlobalWind(new Vector3(), 1);
    expect(Math.sign(compass(other) - 45)).not.toBe(Math.sign(compass(turned) - 45));
  });

  it("is the same over a square metre and repeats every four", () => {
    const manager = windy(0, (cell) => cell / 256);
    manager.globalWind.set(1, 0, 0);
    const wind = (x: number, y: number) => manager.getGlobalWind(new Vector3(x, y, 0), 256).x;
    expect(wind(1.2, 2.9)).toBeCloseTo(4 * 16 + 8);
    expect(wind(5.9, 6.1)).toBeCloseTo(4 * 16 + 8);
    expect(wind(-0.5, 0.5)).toBeCloseTo(0);
    expect(wind(-1.5, 0.5)).toBeCloseTo(4 * 16);
  });

  it("gusts push by their full strength 60 times a second, whatever the frame rate", () => {
    const manager = windy(0, 0.5);
    expect(manager.blowing).toBe(false);
    manager.addPointSourceWind(new Vector3(), 4, 1, 1);
    expect(manager.blowing).toBe(true);
    const at = new Vector3(1, 0, 0);
    expect(manager.getGlobalWind(at, 1 / 60).x).toBeCloseTo(0.75);
    expect(manager.getGlobalWind(at, 1 / 30).x).toBeCloseTo(1.5);
    expect(manager.getGlobalWind(new Vector3(5, 0, 0), 1 / 60).x).toBe(0);
  });

  it("hands out the noise blended between its two grids", () => {
    const manager = windy(1, 0);
    manager.noiseField1.fill(1);
    manager.update(0.5);
    const out = new Float32Array(257);
    manager.writeNoise(out, 1);
    expect(out[0]).toBe(0);
    expect(out[1]).toBeCloseTo(0.25);
    expect(out[256]).toBeCloseTo(0.25);
  });
});
