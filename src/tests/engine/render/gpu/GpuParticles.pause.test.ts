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
import { EMITTER_HEADER_SPARE, createGpuEmitter, createParticleQuad, GpuEmitter, GpuParticleSystem, GpuRibbonEmitter, packSimParams } from "@engine/render/gpu/GpuParticles";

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

describe("GpuParticleSystem.encode", () => {
  /** A system on a device that keeps what is written and bound. */
  function realSystem() {
    const uploads: { label: string; data: Float32Array }[] = [];
    const steps: { offset: number; particles: unknown; groups: number }[] = [];
    let offset = -1, particles: unknown = null, bindGroups = 0;
    const device: any = {
      limits: { minUniformBufferOffsetAlignment: 256 },
      queue: {
        writeBuffer: (buffer: any, _at: number, data: Float32Array, start = 0, size = data.length - start) => uploads.push({ label: buffer.label, data: data.slice(start, start + size) }),
        submit: () => {},
      },
      createBuffer: (d: any) => ({ ...d, destroy() {} }),
      createBindGroup: (d: any) => { if (d.label === "odyssey-particle-sim") bindGroups++; return d; },
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
      createShaderModule: () => ({}), createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createComputePipeline: () => ({}),
    };
    const pass = {
      setPipeline() {}, end() {},
      setBindGroup: (i: number, group: any, offsets?: number[]) => { if (i === 0) { offset = offsets![0]; particles = group.entries[1].resource.buffer; } },
      dispatchWorkgroups: (groups: number) => { steps.push({ offset, particles, groups }); },
    };
    const passes: unknown[] = [];
    const cleared: any[] = [];
    const encoder: any = { beginComputePass: () => { passes.push(1); return pass; }, clearBuffer: (buffer: any, offset: number, size: number) => cleared.push([buffer, offset, size, passes.length]) };
    const system = new GpuParticleSystem(device, { compose: () => "" } as any);
    return { system, encoder, uploads, steps, passes, cleared, bindGroups: () => bindGroups };
  }

  it("steps every live emitter from its own slot of one upload, and leaves idle ones alone", () => {
    const { system, encoder, uploads, steps, passes, cleared, bindGroups } = realSystem();
    const make = (rate: number) => createGpuEmitter(system, emitterNode({}, [
      [OdysseyModelControllerType.BirthRate, rate], [OdysseyModelControllerType.LifeExp, 5], [OdysseyModelControllerType.Velocity, 1],
    ]), textures, []) as GpuEmitter;
    const emitters = [make(40), make(0), ...Array.from({ length: 40 }, () => make(30))];
    const live = emitters.filter((_, i) => i !== 1);
    for (let i = 0; i < 5; i++) { emitters.forEach((e, n) => e.update(0.05, at(n))); system.encode(encoder); }
    uploads.length = steps.length = passes.length = cleared.length = 0;
    const made = bindGroups();
    emitters.forEach((e, n) => e.update(0.05, at(n * 3)));
    expect(uploads.some((u) => u.label === "emitter-steps")).toBe(false);
    system.encode(encoder);

    const sent = uploads.filter((u) => u.label === "emitter-steps");
    expect(sent).toHaveLength(1);
    expect(passes).toHaveLength(1);
    expect(steps).toHaveLength(live.length);
    // Each stepped buffer is written to before the pass begins, where its header is 0 anyway.
    expect(cleared).toEqual(steps.map((step) => [step.particles, EMITTER_HEADER_SPARE * 4, 4, 0]));
    live.forEach((emitter, i) => {
      const { offset, particles } = steps[i];
      expect(offset % 256).toBe(0);
      expect(Array.from(sent[0].data.subarray(offset / 4, offset / 4 + 36))).toEqual(Array.from(packSimParams(emitter.control, new Float32Array(36))));
      expect(particles).toBe(emitter.mesh.instances!.buffer);
    });
    expect(new Set(steps.map((s) => s.offset)).size).toBe(live.length);
    expect(bindGroups()).toBe(made); // bound once, not every frame

    // Nothing ticked since: nothing to step.
    system.encode(encoder);
    expect(passes).toHaveLength(1);
    expect(emitters[1].mesh.instances!.count).toBe(0);
  });
});

describe("the emitter header", () => {
  /** A fake system whose buffers keep the last header written to them. */
  function headers() {
    const { system } = fakeSystem();
    let count = 0;
    let last: number[] = [];
    system.device.queue.writeBuffer = (_buffer: unknown, offset: number, data: Float32Array) => {
      if (offset === 0) { count++; last = Array.from(data); }
    };
    return { system, count: () => count, last: () => last };
  }

  it("goes up once, and again only when something in it changes", () => {
    const { system, count, last } = headers();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textures, []) as GpuEmitter;
    for (let i = 0; i < 10; i++) emitter.update(0.05, at(i));
    expect(count()).toBe(1);
    // A value no float32 holds exactly is still the same value next frame.
    emitter.control.sizes[1] = 0.1;
    for (let i = 0; i < 10; i++) emitter.update(0.05, at(i));
    expect(count()).toBe(2);
    expect(last()[17]).toBe(Math.fround(0.1));
    emitter.control.colorEnd.b = 0.3;
    emitter.update(0.05, at(0));
    expect(count()).toBe(3);
    expect(last()[10]).toBe(Math.fround(0.3));
  });

  it("goes up to a buffer that replaced the one it was sent to", () => {
    const { system, count } = headers();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textures, []) as GpuEmitter;
    for (let i = 0; i < 5; i++) emitter.update(0.05, at(0));
    const before = count();
    emitter.control.birthRate = 400;
    emitter.update(0.05, at(0));
    expect(count()).toBe(before + 1);
  });

  it("fades while paused, and goes up again once running", () => {
    const { system, count, last } = headers();
    const emitter = createGpuEmitter(system, emitterNode({}, FOUNTAIN), textures, []) as GpuEmitter;
    for (let i = 0; i < 5; i++) emitter.update(0.05, at(0));
    const before = count();
    emitter.update(0, at(0), 0, null, 0.5);
    expect(count()).toBe(before + 1);
    expect(last()[3]).toBe(0.5);
    emitter.update(0.05, at(0), 0, null, 0.5);
    expect(count()).toBe(before + 2);
    expect(last()[3]).toBe(0.5);
  });

  it("belongs to a mesh that places itself", () => {
    const { system } = headers();
    const fountain = createGpuEmitter(system, emitterNode({ frameBlending: true }, FOUNTAIN), textures, []) as GpuEmitter;
    const trail = createGpuEmitter(system, emitterNode({ renderMode: 'Linked' }, FOUNTAIN), textures, []) as GpuRibbonEmitter;
    expect(fountain.framePasses.length).toBeGreaterThan(0);
    for (const mesh of [fountain.mesh, ...fountain.framePasses, trail.mesh]) expect(mesh.placesItself).toBe(true);
  });
});
