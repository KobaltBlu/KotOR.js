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
import { OdysseyLightningEmitter } from "@engine/odyssey/emitter/OdysseyLightningEmitter";
import { Node } from "@gpu";
import { createGpuEmitter, createParticleQuad, GpuEmitter } from "@engine/render/gpu/GpuParticles";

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
    const node = emitterNode({ updateMode: 'Lightning', renderMode: 'Linked' }, [
      [OdysseyModelControllerType.LightningSubDiv, 2], [OdysseyModelControllerType.LifeExp, 1],
      [OdysseyModelControllerType.LightningRadius, 0.5], [OdysseyModelControllerType.LightningZigZag, 4],
      [OdysseyModelControllerType.LightningScale, 1],
    ]);
    const bolt = createGpuEmitter(system, node, textures, []) as GpuEmitter;
    expect(bolt.control).toBeInstanceOf(OdysseyLightningEmitter);
    const target = at(5);
    bolt.update(0.05, at(0), 0, target);
    bolt.update(0.05, at(0), 0, target);
    expect(bolt.control.liveCount).toBeGreaterThan(2);
    const samples = Array.from(bolt.control.writeData);
    for (let i = 0; i < 10; i++) bolt.update(0, at(0), 0, target);
    expect(Array.from(bolt.control.writeData)).toEqual(samples);
  });
});

describe("debris emitters", () => {
  class FakeModel extends Node {
    played: string[] = [];
    updates = 0;
    disposed = false;
    lights: number[] | null = null;
    update() { this.updates++; }
    prepareFrame() {}
    playAnimation(name: string) { this.played.push(name); }
    setLights(indices: number[] | null) { this.lights = indices; }
    dispose() { this.disposed = true; this.removeFromParent(); }
  }

  it("gives each particle its own whole model, at the object's scale and upright", async () => {
    const { system } = fakeSystem();
    const made: FakeModel[] = [];
    system.chunkLoader = async () => { const model = new FakeModel(); made.push(model); return model; };
    const pending: Promise<void>[] = [];
    const node = emitterNode({ chunkResRef: 'rock' }, [
      ...FOUNTAIN, [OdysseyModelControllerType.SizeStart, 0.1], [OdysseyModelControllerType.LifeExp, 0.5],
    ]);
    const emitter = createGpuEmitter(system, node, textures, pending) as GpuEmitter;
    await Promise.all(pending);
    expect(made[0].disposed).toBe(true);
    emitter.setLights([3]);

    const object = new Matrix4().compose(new Vector3(5, 0, 0), new Quaternion(), new Vector3(2, 2, 2));
    for (let i = 0; i < 6; i++) { emitter.update(0.05, object, 0, null, 1, object); await Promise.resolve(); await Promise.resolve(); }
    emitter.update(0.01, object, 0, null, 1, object);
    const carried = emitter.mesh.children as unknown as FakeModel[];
    expect(carried.length).toBeGreaterThan(1);
    expect(carried.length).toBeLessThanOrEqual(emitter.control.liveCount);
    expect(emitter.mesh.instances!.count).toBe(0);
    for (const model of carried) {
      expect(model.played).toEqual(['impact']);
      expect(model.lights).toEqual([3]);
    }
    const first = carried[0];
    expect(first.updates).toBeGreaterThan(0);
    expect(first.scale.x).toBeCloseTo(2);
    expect(Math.abs(first.quaternion.w)).toBeCloseTo(1);

    emitter.dispose();
    expect(made.every((model) => model.disposed)).toBe(true);
  });
});
