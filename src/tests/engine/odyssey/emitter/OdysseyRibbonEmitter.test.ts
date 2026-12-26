import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import {
  LIGHTNING_MAX_SAMPLES, OdysseyRibbonEmitter, RIBBON_LIFE, RIBBON_SAMPLE_FLOATS, RIBBON_SIZE_SCALE,
  RIBBON_STRIP_END,
} from "@engine/odyssey/emitter/OdysseyRibbonEmitter";
import { supportsGpuEmitter } from "@engine/render/gpu/GpuParticles";

function emitterNode(extra: Record<string, unknown> = {}, controls: [number, number][] = []) {
  return {
    name: 'trail', renderMode: 'Linked', updateMode: 'Fountain', blendMode: 'Lighten', spaceType: 0,
    textureResRef: 'fx_trail', chunkResRef: '', deadSpace: 0, gridX: 1, gridY: 1, loop: 1, renderOrder: 0, twoSidedTex: 0,
    branchCount: 0, controlPTSmoothing: 0,
    flags: { isP2P: false, isRandom: false, canInherit: false, canInheritPart: false, canInheritLocal: false, canInheritVelocity: false, affectedByWind: false, isTinted: false },
    controllers: new Map(controls.map(([type, value]) => [type, { type, data: [{ value }] }])),
    ...extra,
  } as any;
}

const seeded = (seed = 1) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const at = (x: number, y = 0, z = 0) => new Matrix4().compose(new Vector3(x, y, z), new Quaternion(), new Vector3(1, 1, 1));
const sample = (e: OdysseyRibbonEmitter, i: number, field: number) => e.samples[i * RIBBON_SAMPLE_FLOATS + field];

describe("OdysseyRibbonEmitter", () => {
  it("takes lightning, whatever its render mode", () => {
    expect(OdysseyRibbonEmitter.supportsRibbon(emitterNode({ updateMode: 'Lightning' }))).toBe(true);
    expect(OdysseyRibbonEmitter.supportsRibbon(emitterNode())).toBe(false);
    expect(OdysseyRibbonEmitter.supportsRibbon(emitterNode({ renderMode: 'Normal', updateMode: 'Lightning' }))).toBe(true);
    expect(OdysseyRibbonEmitter.supportsRibbon(emitterNode({ renderMode: 'Normal' }))).toBe(false);
    expect(supportsGpuEmitter(emitterNode())).toBe(true);
    expect(supportsGpuEmitter(emitterNode({ renderMode: 'Normal', flags: { isP2P: true } }))).toBe(true);
    expect(supportsGpuEmitter(emitterNode({ renderMode: 'Normal', chunkResRef: 'chunk01' }))).toBe(true);
  });

  it("draws no lightning without a target", () => {
    const e = new OdysseyRibbonEmitter(emitterNode({ updateMode: 'Lightning' }, [[OdysseyModelControllerType.BirthRate, 8]]), seeded());
    e.tick(0.1, at(0));
    expect(e.sampleCount).toBe(0);
  });

  it("runs a birthRate-sample bolt from the emitter to its target, jittered only in between", () => {
    const e = new OdysseyRibbonEmitter(emitterNode({ updateMode: 'Lightning' }, [
      [OdysseyModelControllerType.BirthRate, 8], [OdysseyModelControllerType.LightningRadius, 0.5], [OdysseyModelControllerType.LightningZigZag, 30],
    ]), seeded());
    e.lightningTarget = new Vector3(10, 0, 0);
    e.tick(0.1, at(0));
    expect(e.sampleCount).toBe(8);
    expect(sample(e, 0, 0)).toBeCloseTo(0);
    expect(sample(e, 7, 0)).toBeCloseTo(10);
    expect(sample(e, 7, 1)).toBeCloseTo(0);
    expect(sample(e, 7, RIBBON_STRIP_END)).toBe(1);
    const off = Array.from({ length: 6 }, (_, i) => Math.hypot(sample(e, i + 1, 1), sample(e, i + 1, 2)));
    expect(Math.max(...off)).toBeGreaterThan(0);
    expect(Math.max(...off)).toBeLessThanOrEqual(0.5);
    expect(sample(e, 4, RIBBON_LIFE)).toBeCloseTo(0.5);
  });

  it("sizes the bolt by subDiv when birthRate is 0 and appends branch strips", () => {
    const e = new OdysseyRibbonEmitter(emitterNode({ updateMode: 'Lightning', branchCount: 8 }, [[OdysseyModelControllerType.LightningSubDiv, 2]]), seeded(7));
    e.lightningTarget = new Vector3(0, 0, 5);
    let branched = false;
    for (let i = 0; i < 20 && !branched; i++) {
      e.tick(0.1, at(0));
      branched = e.sampleCount > 12;
    }
    expect(branched).toBe(true);
    expect(sample(e, 11, RIBBON_STRIP_END)).toBe(1);
    expect(sample(e, 12, RIBBON_SIZE_SCALE)).toBeLessThan(1);
    expect(e.sampleCount).toBeLessThanOrEqual(e.sampleCapacity);
    expect(e.sampleCapacity).toBeGreaterThanOrEqual(LIGHTNING_MAX_SAMPLES);
  });
});
