/**
 * @jest-environment node
 *
 * Emitters hold still while the game is paused: an update with a delta of 0
 * (the area view's step while paused) neither births, ages nor queues a
 * simulation step, and lightning keeps its bolt instead of re-randomising.
 */
import { describe, expect, it } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { createGpuEmitter, createParticleQuad, GpuEmitter, GpuRibbonEmitter } from "@engine/render/gpu/GpuParticles";

function emitterNode(extra: Record<string, unknown> = {}, controls: [number, number][] = []) {
  return {
    name: 'fx', renderMode: 'Normal', updateMode: 'Fountain', blendMode: 'Lighten', spaceType: 0,
    textureResRef: 'null', chunkResRef: '', deadSpace: 0, gridX: 1, gridY: 1, loop: 1, renderOrder: 0, twoSidedTex: 0,
    branchCount: 0, controlPTSmoothing: 0,
    flags: { isP2P: false, isRandom: false, canInherit: false, canInheritPart: false, canInheritLocal: false, canInheritVelocity: false, affectedByWind: false, isTinted: false },
    controllers: new Map(controls.map(([type, value]) => [type, { type, data: [{ value }] }])),
    ...extra,
  } as any;
}

function fakeSystem() {
  const writes: number[] = [];
  const system = {
    device: {
      queue: { writeBuffer: () => { writes.push(1); } },
      createBuffer: () => ({ destroy() {} }),
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
    },
    createBindGroup: () => ({}),
    quad: createParticleQuad(),
    emitters: new Set(),
    ribbons: new Set(),
    environment: {},
    collision: { loaded: false },
  };
  (system.device.queue as any).submit = () => {};
  return { system: system as any, writes };
}

const textures = { load: () => Promise.resolve(null) } as any;
const at = (x: number) => new Matrix4().compose(new Vector3(x, 0, 0), new Quaternion(), new Vector3(1, 1, 1));

const FOUNTAIN: [number, number][] = [
  [OdysseyModelControllerType.BirthRate, 20],
  [OdysseyModelControllerType.LifeExp, 2],
  [OdysseyModelControllerType.Velocity, 1],
];

describe("GpuEmitter while paused", () => {
  it("holds its particles on a zero delta and resumes afterwards", () => {
    const { system, writes } = fakeSystem();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textures, []) as GpuEmitter;
    expect(emitter).toBeInstanceOf(GpuEmitter);
    for (let i = 0; i < 10; i++) { emitter.update(0.05, at(0)); emitter.takeStep(); }
    const ages = Array.from((emitter.control as any).ages as Float32Array);
    const live = emitter.control.liveCount;
    const drawn = emitter.mesh.instances!.count;
    expect(live).toBeGreaterThan(0);

    const before = writes.length;
    for (let i = 0; i < 30; i++) emitter.update(0, at(0));
    expect(emitter.takeStep()).toBe(0);
    expect(writes.length).toBe(before);
    expect(Array.from((emitter.control as any).ages as Float32Array)).toEqual(ages);
    expect(emitter.control.liveCount).toBe(live);
    expect(emitter.mesh.instances!.count).toBe(drawn);

    emitter.update(0.05, at(0));
    expect(emitter.takeStep()).toBeGreaterThan(0);
    expect(Array.from((emitter.control as any).ages as Float32Array)).not.toEqual(ages);
  });

  it("still initialises an emitter first seen while paused", () => {
    const { system } = fakeSystem();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textures, []) as GpuEmitter;
    emitter.update(0, at(0));
    expect(emitter.takeStep()).toBeGreaterThanOrEqual(0);
    expect((emitter.control as any).hasPose).toBe(true);
  });

  it("keeps a lightning bolt's shape on a zero delta", () => {
    const { system } = fakeSystem();
    const node = emitterNode({ updateMode: 'Lightning', renderMode: 'Normal' }, [
      [OdysseyModelControllerType.BirthRate, 10], [OdysseyModelControllerType.LifeExp, 1],
      [OdysseyModelControllerType.LightningRadius, 0.5], [OdysseyModelControllerType.LightningZigZag, 4],
      [OdysseyModelControllerType.LightningScale, 1],
    ]);
    const ribbon = createGpuEmitter(system, node, textures, []) as GpuRibbonEmitter;
    expect(ribbon).toBeInstanceOf(GpuRibbonEmitter);
    const target = at(5);
    ribbon.update(0.05, at(0), 0, target);
    ribbon.update(0.05, at(0), 0, target);
    expect(ribbon.control.sampleCount).toBeGreaterThan(2);
    const samples = Array.from((ribbon.control as any).samples as Float32Array);
    for (let i = 0; i < 10; i++) ribbon.update(0, at(0), 0, target);
    expect(Array.from((ribbon.control as any).samples as Float32Array)).toEqual(samples);
  });
});
