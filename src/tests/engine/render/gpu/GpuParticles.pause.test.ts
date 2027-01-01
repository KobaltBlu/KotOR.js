/**
 * @jest-environment node
 *
 * Emitters hold still while the game is paused: an update with a delta of 0
 * (the area view's step while paused) neither births, ages nor queues a
 * simulation step, and lightning keeps its bolt instead of re-randomising.
 */
import { describe, expect, it, jest } from "@jest/globals";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyLightningEmitter } from "@engine/odyssey/emitter/OdysseyLightningEmitter";
import { Node } from "@gpu";
import { EMITTER_HEADER_FLOATS, createGpuEmitter, createParticleQuad, GpuEmitter, GpuParticleSystem, packSimParams } from "@engine/render/gpu/GpuParticles";
import { ParticleStore } from "@engine/render/gpu/ParticleStore";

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
    loadingChunks: new Set(),
    device: {
      queue: { writeBuffer: () => { writes.push(1); } },
      createBuffer: () => ({ destroy() {} }),
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
    },
    quad: createParticleQuad(),
    emitters: new Set(),
    environment: {},
    collision: { loaded: false },
  };
  (system.device.queue as any).submit = () => {};
  (system as any).store = new ParticleStore(system.device as any, () => {});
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
    bolt.update(0.05, at(0), target);
    bolt.update(0.05, at(0), target);
    expect(bolt.control.liveCount).toBeGreaterThan(2);
    const samples = Array.from(bolt.control.writeData);
    for (let i = 0; i < 10; i++) bolt.update(0, at(0), target);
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
    for (let i = 0; i < 6; i++) { emitter.update(0.05, object, null, 1, object); await Promise.resolve(); await Promise.resolve(); }
    emitter.update(0.01, object, null, 1, object);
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

describe("GpuParticleSystem.encode", () => {
  /** A system on a device that keeps what is written, bound and dispatched. */
  function realSystem() {
    const uploads: { label: string; offset: number; words: Uint32Array; floats: Float32Array }[] = [];
    const dispatches: { group: any; groups: number }[] = [];
    let bindGroups = 0, group: any = null;
    const device: any = {
      queue: {
        writeBuffer: (buffer: any, offset: number, data: any, start = 0, size?: number) => {
          const unit = data.BYTES_PER_ELEMENT ?? 1;
          const from = (data.byteOffset ?? 0) + start * unit;
          const bytes = (data.buffer ?? data).slice(from, from + (size ?? data.byteLength / unit - start) * unit);
          uploads.push({ label: buffer.label, offset, words: new Uint32Array(bytes), floats: new Float32Array(bytes) });
        },
        submit: () => {}, onSubmittedWorkDone: () => Promise.resolve(),
      },
      createBuffer: (d: any) => ({ ...d, destroy() {} }),
      createBindGroup: (d: any) => { if (d.label === "odyssey-particle-sim") bindGroups++; return d; },
      createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
      createShaderModule: () => ({}), createBindGroupLayout: () => ({}), createPipelineLayout: () => ({}), createComputePipeline: () => ({}),
    };
    const pass = {
      setPipeline() {}, end() {},
      setBindGroup: (i: number, bound: any) => { if (i === 0) group = bound; },
      dispatchWorkgroups: (groups: number) => { dispatches.push({ group, groups }); },
    };
    const encoder: any = { beginComputePass: () => pass };
    const system = new GpuParticleSystem(device, { compose: () => "", has: () => true } as any);
    return { system, encoder, uploads, dispatches, bindGroups: () => bindGroups };
  }

  const fountain = (system: GpuParticleSystem, rate: number) => createGpuEmitter(system, emitterNode({}, [
    [OdysseyModelControllerType.BirthRate, rate], [OdysseyModelControllerType.LifeExp, 5], [OdysseyModelControllerType.Velocity, 1],
  ]), textures, []) as GpuEmitter;

  it("steps every live emitter in one dispatch, each slot once, and leaves idle ones alone", () => {
    const { system, encoder, uploads, dispatches, bindGroups } = realSystem();
    const emitters = [fountain(system, 400), fountain(system, 0), ...Array.from({ length: 40 }, () => fountain(system, 30))];
    const live = emitters.filter((_, i) => i !== 1);
    for (let i = 0; i < 5; i++) { emitters.forEach((e, n) => e.update(0.05, at(n))); system.encode(encoder); }
    const random = jest.spyOn(Math, "random").mockReturnValue(0.5);
    uploads.length = dispatches.length = 0;
    const made = bindGroups();
    emitters.forEach((e, n) => e.update(0.05, at(n * 3)));
    system.encode(encoder);

    expect(dispatches).toHaveLength(1);
    const { group, groups } = dispatches[0];
    expect(group.entries[2].resource.buffer).toBe(system.store.buffer);
    const steps = uploads.filter((u) => u.label === "emitter-steps");
    expect(steps).toHaveLength(1);
    live.forEach((emitter, i) => {
      expect(Array.from(steps[0].floats.subarray(i * 36, i * 36 + 36))).toEqual(Array.from(packSimParams(emitter.control, new Float32Array(36))));
    });
    random.mockRestore();
    // The tasks name every slot of every emitter once, in the emitter's own range.
    const tasks = (system as any).tasks.words as Uint32Array;
    const slots = live.map((): number[] => []);
    for (let g = 0; g < groups; g++) {
      const [step, first, count] = tasks.subarray(g * 4);
      expect(count).toBeGreaterThan(0);
      expect(count).toBeLessThanOrEqual(64);
      for (let i = 0; i < count; i++) slots[step].push(first + i);
    }
    live.forEach((emitter, i) => {
      const { range } = emitter.mesh.instances!;
      const first = range!.offset / 96 + 2;
      const { first: oldest, liveCount, capacity } = emitter.control;
      expect(slots[i]).toEqual(Array.from({ length: liveCount }, (_, n) => first + (oldest + n) % capacity));
      expect(Math.max(...slots[i], 0) * 96).toBeLessThan(range!.offset + range!.size);
    });
    expect(live[0].control.liveCount).toBeGreaterThan(64);
    expect(bindGroups()).toBe(made); // bound once, not every frame

    // Nothing ticked since: nothing to step.
    system.encode(encoder);
    expect(dispatches).toHaveLength(1);
    expect(emitters[1].mesh.instances!.count).toBe(0);
  });

  it("points every emitter at the store's new buffer when it grows", () => {
    const { system } = realSystem();
    const first = createGpuEmitter(system, emitterNode({ frameBlending: true }, FOUNTAIN), textures, []) as GpuEmitter;
    const before = system.store.buffer;
    const { range } = first.mesh.instances!;
    while (system.store.buffer === before) fountain(system, 400);
    for (const mesh of [first.mesh, ...first.framePasses]) {
      expect(mesh.instances!.buffer).toBe(system.store.buffer);
      expect(mesh.instances!.range).toBe(range);
    }
  });

  it("gives a disposed emitter's range back once, and lets it touch nothing after", () => {
    const { system, uploads } = realSystem();
    const old = fountain(system, 30);
    old.update(0.05, at(0));
    const { range } = old.mesh.instances!;
    old.dispose();
    expect(old.mesh.instances!.count).toBe(0);
    uploads.length = 0;
    const next = fountain(system, 30);
    expect(next.mesh.instances!.range!.offset).toBe(range!.offset);
    // The last owner's particles are cleared: every slot is free.
    expect(uploads).toHaveLength(1);
    expect(uploads[0].offset).toBe(range!.offset);
    expect(uploads[0].words.length * 4).toBe(next.mesh.instances!.range!.size);
    expect(uploads[0].words.every((word) => word === 0)).toBe(true);
    old.dispose();
    old.update(0.05, at(0));
    old.update(0, at(0), null, 0.5);
    expect(uploads).toHaveLength(1);
    expect(fountain(system, 30).mesh.instances!.range!.offset).not.toBe(range!.offset);
  });
});

describe("ParticleStore", () => {
  function store() {
    const copies: { from: any; at: number; to: any; toAt: number; size: number }[] = [];
    const writes: { buffer: any; offset: number }[] = [];
    let moved = 0;
    const device: any = {
      createBuffer: (d: any) => ({ ...d, destroy() {} }),
      createCommandEncoder: () => ({ copyBufferToBuffer: (from: any, at: number, to: any, toAt: number, size: number) => copies.push({ from, at, to, toAt, size }), finish: () => ({}) }),
      queue: { submit() {}, onSubmittedWorkDone: () => Promise.resolve(), writeBuffer: (buffer: any, offset: number) => writes.push({ buffer, offset }) },
    };
    return { store: new ParticleStore(device, () => { moved++; }), copies, writes, moved: () => moved };
  }

  it("hands out ranges that a draw can bind and that never overlap", () => {
    const { store: s } = store();
    const ranges = [1, 4, 5, 100, 3000, 2, 6000].map((n) => s.allocate(n)).sort((a, b) => a.offset - b.offset);
    ranges.forEach((range, i) => {
      expect(range.offset % 256).toBe(0);
      expect(range.size).toBe((2 + range.capacity) * 96);
      expect(range.offset + range.size).toBeLessThanOrEqual(ranges[i + 1]?.offset ?? s.buffer.size);
    });
  });

  it("keeps what it holds when it grows", () => {
    const { store: s, copies, moved, writes } = store();
    s.allocate(4000);
    const old = s.buffer;
    expect(moved()).toBe(0);
    s.allocate(4000);
    expect(moved()).toBe(1);
    expect(copies).toEqual([{ from: old, at: 0, to: s.buffer, toAt: 0, size: old.size }]);
    expect(writes).toHaveLength(0); // never used: still the zeros it was made with
  });

  it("enlarges a range by way of another buffer, header and all", () => {
    const { store: s, copies } = store();
    const range = s.allocate(10);
    const larger = s.enlarge(range, 50);
    expect(larger.capacity).toBe(50);
    expect(copies[0]).toMatchObject({ from: s.buffer, at: range.offset, size: range.size });
    expect(copies[0].to).not.toBe(s.buffer);
    expect(moves(copies, larger.offset)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    // The old place is free again.
    expect(s.allocate(10).offset).toBe(range.offset);
  });

  it("puts the oldest particle first when it enlarges a range", () => {
    const { store: s, copies } = store();
    const larger = s.enlarge(s.allocate(10), 50, 7);
    expect(moves(copies, larger.offset)).toEqual([0, 1, 9, 10, 11, 2, 3, 4, 5, 6, 7, 8]);
  });

  /** Which of the old range's records each record of the new one was copied from. */
  function moves(copies: { at: number; toAt: number; size: number }[], offset: number): number[] {
    const out: number[] = [];
    for (const { at, toAt, size } of copies.slice(1)) for (let i = 0; i < size / 96; i++) out[(toAt - offset) / 96 + i] = at / 96 + i;
    return out;
  }
});

describe("the emitter header", () => {
  /** A fake system whose buffers keep the last header written to them. */
  function headers() {
    const { system } = fakeSystem();
    let count = 0;
    let last: number[] = [];
    system.device.queue.writeBuffer = (_buffer: unknown, _offset: number, data: Float32Array) => {
      if (data.length === EMITTER_HEADER_FLOATS) { count++; last = Array.from(data); }
    };
    return { system, count: () => count, last: () => last };
  }

  it("goes up once, and again only when something in it changes", () => {
    const { system, count, last } = headers();
    const emitter = createGpuEmitter(system, emitterNode({ updateMode: 'Single' }, FOUNTAIN), textures, []) as GpuEmitter;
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

  it("goes up again to the larger range its particles moved to", () => {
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
    emitter.update(0, at(0), null, 0.5);
    expect(count()).toBe(before + 1);
    expect(last()[3]).toBe(0.5);
    emitter.update(0.05, at(0), null, 0.5);
    expect(count()).toBe(before + 2);
    expect(last()[3]).toBe(0.5);
  });

  it("belongs to a mesh that places itself", () => {
    const { system } = headers();
    const fountain = createGpuEmitter(system, emitterNode({ frameBlending: true }, FOUNTAIN), textures, []) as GpuEmitter;
    const trail = createGpuEmitter(system, emitterNode({ renderMode: 'Linked' }, FOUNTAIN), textures, []) as GpuEmitter;
    expect(fountain.framePasses.length).toBeGreaterThan(0);
    for (const mesh of [fountain.mesh, ...fountain.framePasses, trail.mesh]) expect(mesh.placesItself).toBe(true);
  });
});
