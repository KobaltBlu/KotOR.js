import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType as C } from "@core/enums/odyssey/OdysseyModelControllerType";
import {
  PARTICLE_AGE, PARTICLE_FLOATS, PARTICLE_FRAME, PARTICLE_STRIP_SCALE, PARTICLE_STRIP_START,
} from "@engine/odyssey/emitter/emitterMotion";
import { OdysseyLightningEmitter } from "@engine/odyssey/emitter/OdysseyLightningEmitter";
import { supportsGpuEmitter } from "@engine/render/gpu/GpuParticles";

function emitterNode(extra: Record<string, unknown> = {}, controls: [number, number][] = []) {
  return {
    name: 'bolt', renderMode: 'Linked', updateMode: 'Lightning', blendMode: 'Lighten', spaceType: 0,
    textureResRef: 'fx_bolt', chunkResRef: '', deadSpace: 0, gridX: 1, gridY: 1, loop: 1, renderOrder: 0, twoSidedTex: 0,
    branchCount: 0, controlPTSmoothing: 0, nFlags: 0, quaternion: new Quaternion(),
    flags: { isP2P: false, isRandom: false },
    controllers: new Map(controls.map(([type, value]) => [type, { type, data: [{ value }] }])),
    ...extra,
  } as any;
}

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const at = (x: number, y = 0, z = 0, q = new Quaternion()) => new Matrix4().compose(new Vector3(x, y, z), q, new Vector3(1, 1, 1));
const bolt = (extra: Record<string, unknown>, controls: [number, number][], seed = 1) => new OdysseyLightningEmitter(emitterNode(extra, controls), seeded(seed));
const field = (e: OdysseyLightningEmitter, i: number, f: number) => e.writeData[i * PARTICLE_FLOATS + f];
const point = (e: OdysseyLightningEmitter, i: number) => new Vector3(field(e, i, 0), field(e, i, 1), field(e, i, 2));
const points = (e: OdysseyLightningEmitter) => Array.from({ length: e.liveCount }, (_, i) => point(e, i));
const run = (e: OdysseyLightningEmitter, target: Matrix4 | null, dt = 0.05, from = at(0)) => { e.target = target; e.tick(dt, from); return e; };

/** Slow timers: the first shape stands. */
const HELD: [number, number][] = [[C.LightningDelay, 100], [C.ControlPTDelay, 100], [C.LightningSubDiv, 2]];

describe("OdysseyLightningEmitter", () => {
  it("takes lightning only", () => {
    expect(OdysseyLightningEmitter.supports(emitterNode())).toBe(true);
    expect(OdysseyLightningEmitter.supports(emitterNode({ updateMode: 'Fountain' }))).toBe(false);
    expect(supportsGpuEmitter(emitterNode())).toBe(true);
  });

  it("has no points without a target", () => {
    const e = run(bolt({}, [[C.BirthRate, 8], ...HELD]), null);
    expect(e.liveCount).toBe(0);
    expect(run(e, at(10)).liveCount).toBe(22);
    expect(run(e, null).liveCount).toBe(0);
  });

  it("counts its points once, by the first distance, whatever birthrate it was given", () => {
    const e = run(bolt({}, [[C.BirthRate, 5], ...HELD]), at(10));
    expect(e.liveCount).toBe(22);
    expect(run(e, at(20)).liveCount).toBe(22);
  });

  it("runs from the emitter to its target, colours and sizes going by the share of points passed", () => {
    const e = run(bolt({}, [[C.LifeExp, 1], ...HELD]), at(10));
    expect(point(e, 0).x).toBeCloseTo(0);
    expect(point(e, 21).x).toBeCloseTo(10);
    expect(field(e, 11, PARTICLE_AGE)).toBeCloseTo(0.5);
    expect(field(e, 0, PARTICLE_STRIP_START)).toBe(1);
    expect(field(e, 1, PARTICLE_STRIP_START)).toBe(0);
  });

  it("zigzags sideways, most in the middle, within lightningRadius", () => {
    const e = run(bolt({}, [[C.LightningRadius, 0.5], [C.LightningZigZag, 30], ...HELD]), at(10));
    const off = points(e).map((p) => Math.hypot(p.y, p.z));
    expect(off[0]).toBeCloseTo(0);
    expect(off[21]).toBeCloseTo(0);
    expect(Math.max(...off)).toBeGreaterThan(0.1);
    off.forEach((d, i) => expect(d).toBeLessThanOrEqual(2 * Math.min(i / 22, 1 - i / 22) * 0.5 + 1e-5));
  });

  it("lightningScale slides the inner points along the bolt", () => {
    const even = points(run(bolt({}, HELD), at(10)));
    const slid = points(run(bolt({}, [[C.LightningScale, 0.5], ...HELD]), at(10)));
    const moved = slid.map((p, i) => Math.abs(p.x - even[i].x));
    expect(moved[0]).toBe(0);
    expect(moved[21]).toBe(0);
    expect(Math.max(...moved)).toBeGreaterThan(0.02);
    expect(Math.max(...moved)).toBeLessThanOrEqual(10 / 22 * 0.25 + 1e-5);
  });

  it("turns with its target between shapes instead of being picked anew", () => {
    const e = run(bolt({}, [[C.LightningRadius, 0.5], [C.LightningZigZag, 30], ...HELD]), at(10));
    const before = points(e);
    run(e, at(0, 10));
    const middle = point(e, 11);
    expect(middle.y).toBeCloseTo(before[11].x, 0);
    expect(point(e, 21).y).toBeCloseTo(10);
    expect(run(e, at(0, 10)) && points(e)).toEqual(points(e));
    // The bolt keeps the length it had until its next zigzag.
    run(e, at(0, 14));
    expect(point(e, 21).y).toBeCloseTo(10);
  });

  it("keeps its zigzag until lightningDelay is up", () => {
    const e = run(bolt({}, [[C.LightningRadius, 0.5], [C.LightningDelay, 0.12], [C.ControlPTDelay, 100], [C.LightningSubDiv, 2]]), at(10));
    const shape = points(e);
    run(e, at(10)); expect(points(e)).toEqual(shape);
    run(e, at(10)); expect(points(e)).toEqual(shape);
    run(e, at(10)); expect(points(e)).not.toEqual(shape);
  });

  it("leaves along its own Z and arrives by the target's, by tangentLength", () => {
    const e = run(bolt({}, [[C.TangentLength, 1.3], ...HELD]), at(10));
    // Leaving up and arriving along the line lifts the first half most.
    const heights = points(e).map((p) => p.z);
    expect(heights.indexOf(Math.max(...heights))).toBeLessThan(11);
    expect(Math.max(...heights)).toBeGreaterThan(0.4);
  });

  const BENT: [number, number][] = [[C.LightningDelay, 100], [C.ControlPTDelay, 0.1], [C.ControlPTCount, 0.2], [C.ControlPTRadius, 2], [C.LightningSubDiv, 2]];
  const largestStep = (smoothing: number) => {
    const e = run(bolt({ controlPTSmoothing: smoothing }, BENT), at(10), 0.02);
    let last = points(e), most = 0;
    for (let i = 0; i < 60; i++) {
      const next = points(run(e, at(10), 0.02));
      most = Math.max(most, ...next.map((p, k) => p.distanceTo(last[k])));
      last = next;
    }
    return most;
  };

  it("slides from shape to shape with controlptsmoothing, and jumps without", () => {
    expect(largestStep(1)).toBeLessThan(largestStep(0) * 0.45);
    // As shipped files hold it: a whole number 1, whose bits read as a tiny float.
    expect(largestStep(1.401298464324817e-45)).toBeCloseTo(largestStep(1));
  });

  it("targetSize moves the end by up to half of it each way at every zigzag, and holds it", () => {
    for (const bends of [0, 0.2]) {
      const e = run(bolt({}, [[C.TargetSize, 2], [C.ControlPTCount, bends], [C.LightningDelay, 0.07], [C.ControlPTDelay, 100], [C.LightningSubDiv, 2]]), at(10));
      const ends: Vector3[] = [];
      for (let i = 0; i < 40; i++) ends.push(point(run(e, at(10)), 21));
      const distinct = ends.filter((p, i) => i === 0 || p.distanceTo(ends[i - 1]) > 1e-4);
      expect(distinct.length).toBeGreaterThan(15);
      expect(distinct.length).toBeLessThanOrEqual(21);
      for (const p of ends) for (const v of [p.x - 10, p.y, p.z]) expect(Math.abs(v)).toBeLessThanOrEqual(1 + 1e-5);
      expect(Math.max(...ends.map((p) => Math.abs(p.y)))).toBeGreaterThan(0.6);
    }
  });

  it("branches are strips of their own that leave the bolt, sizes scaled", () => {
    let strips = 0, small = 0, big = 0;
    for (let seed = 1; seed < 40; seed++) {
      const e = run(bolt({ branchCount: 5 }, HELD, seed * 7919 * 104729), at(10));
      const main = points(e).slice(0, 22);
      for (let i = 22; i < e.liveCount; i++) {
        if (!field(e, i, PARTICLE_STRIP_START)) continue;
        strips++;
        const scale = field(e, i, PARTICLE_STRIP_SCALE);
        expect(scale).toBeGreaterThanOrEqual(0.1 - 1e-6);
        expect(scale).toBeLessThan(0.9);
        expect(point(e, i).distanceTo(main[Math.trunc(22 * scale + 1e-5)])).toBeLessThan(1e-4);
        let end = i;
        while (end + 1 < e.liveCount && !field(e, end + 1, PARTICLE_STRIP_START)) end++;
        const reaches = point(e, end).distanceTo(new Vector3(10, 0, 0)) < 1e-4;
        expect(reaches).toBe(scale > 0.5 + 1e-6);
        if (reaches) big++; else small++;
      }
      expect(field(e, 0, PARTICLE_STRIP_SCALE)).toBe(1);
    }
    expect(strips).toBeGreaterThan(40);
    expect(small).toBeGreaterThan(5);
    expect(big).toBeGreaterThan(5);
  });

  it("plays its sheet, every point stepping together", () => {
    const e = bolt({ gridX: 2, gridY: 2 }, [[C.FPS, 16], [C.FrameEnd, 3], ...HELD]);
    const frames = new Set<number>();
    for (let i = 0; i < 20; i++) { run(e, at(5), 1 / 30); frames.add(field(e, 0, PARTICLE_FRAME)); expect(field(e, 7, PARTICLE_FRAME)).toBe(field(e, 0, PARTICLE_FRAME)); }
    expect([...frames].sort()).toEqual([0, 1, 2, 3]);
  });
});
