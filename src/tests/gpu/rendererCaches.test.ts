import { Geometry } from '@gpu/scene/Geometry';
import { Material } from '@gpu/scene/Material';
import { Skin } from '@gpu/scene/Skin';
import { Dangly, DanglyMode } from '@gpu/scene/Dangly';
import { BoundState } from '@gpu/render/BoundState';
import { GeometryPool } from '@gpu/render/GeometryPool';
import { GpuSkinner } from '@gpu/render/GpuSkinner';
import { MaterialRegistry } from '@gpu/render/MaterialRegistry';
import { TimestampQueryPool } from '@gpu/core/QueryPool';
import { createShaderComposer } from '@gpu';

function fakeDevice() {
  const groups: any[] = [];
  const writes: { label: string; offset: number; words: number[] }[] = [];
  const copies: { from: string; to: string; bytes: number; after: number }[] = [];
  const device = {
    createBuffer: (d: any) => ({ label: d.label, destroy: () => {}, mapAsync: () => Promise.resolve(), getMappedRange: () => new ArrayBuffer(256), unmap: () => {} }),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] as unknown[] }) }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipeline: () => ({}),
    createQuerySet: () => ({}),
    createBindGroup: (d: any) => { groups.push(d); return d; },
    createCommandEncoder: () => ({ copyBufferToBuffer: (from: any, _a: number, to: any, _b: number, bytes: number) => copies.push({ from: from.label, to: to.label, bytes, after: writes.length }), finish: () => ({}) }),
    queue: {
      submit: () => {},
      writeBuffer: (buffer: any, offset: number, data: any, start = 0, bytes = data.byteLength - start) => writes.push({ label: buffer.label, offset, words: Array.from(new Uint32Array(data.buffer ?? data, start, bytes / 4)) }),
    },
  };
  return { device: device as unknown as GPUDevice, groups, writes, copies };
}

const skinned = (vertices: number) => new Geometry()
  .setAttribute('position', new Float32Array(vertices * 3), 3)
  .setAttribute('skinIndex', new Float32Array(vertices * 4), 4)
  .setAttribute('skinWeight', new Float32Array(vertices * 4), 4);

function encode(skinner: GpuSkinner) {
  const dispatches: { group: any; offset: number; workgroups: number }[] = [];
  const pass = {
    setPipeline: () => {}, end: () => {}, 
    dispatchWorkgroups: (workgroups: number) => { dispatches.at(-1)!.workgroups = workgroups; },
    setBindGroup: (_i: number, group: any, data?: Uint32Array, start = 0) => dispatches.push({ group, offset: data ? data[start] : -1, workgroups: 0 }),
  };
  skinner.encode({ beginComputePass: () => pass } as unknown as GPUCommandEncoder);
  return dispatches;
}

describe('GpuSkinner jobs', () => {
  const logger = { error: () => {}, warn: () => {}, info: () => {} } as any;

  it('reuses jobs and bind groups between frames, and drops leftovers of a busier one', () => {
    const { device, groups, writes } = fakeDevice();
    const pool = new GeometryPool(device, 64, 64);
    const skinner = new GpuSkinner(device, createShaderComposer(), logger);
    const a = skinned(8), b = skinned(16);
    skinner.add(a, pool.get(a), new Skin(2));
    expect(skinner.add(b, pool.get(b), new Skin(3))).toBe(8);
    const first = encode(skinner);
    expect(first).toMatchObject([{ offset: 0, workgroups: 2 }]);
    const sent = (label: string) => writes.filter((w) => w.label === label);
    const jobs = sent('skin-jobs').at(-1)!.words;
    expect(jobs).toHaveLength(24);
    expect(jobs.slice(12, 16)).toEqual([16, 2, 8, 0]);
    // b's positions start after a's 8 vertices.
    expect(jobs.slice(16, 18)).toEqual([24, 3]);
    expect(sent('skin-tasks').at(-1)!.words).toEqual([0, 0, 1, 0]);

    // The same meshes again: only their bones are new.
    skinner.reset();
    skinner.add(a, pool.get(a), new Skin(2));
    skinner.add(b, pool.get(b), new Skin(3));
    encode(skinner);
    expect([sent('skin-jobs').length, sent('skin-tasks').length, sent('bone-palette').length]).toEqual([1, 1, 2]);

    const made = groups.length;
    skinner.reset();
    expect(skinner.jobCount).toBe(0);
    expect(skinner.add(b, pool.get(b), new Skin(3))).toBe(0);
    expect(skinner.jobCount).toBe(1);
    expect(encode(skinner)).toHaveLength(1);
    expect(groups.length).toBe(made);
  });

  it('runs meshes from other source buffers in a dispatch of their own', () => {
    const { device, writes } = fakeDevice();
    const pool = new GeometryPool(device, 512, 64);
    const skinner = new GpuSkinner(device, createShaderComposer(), logger);
    const lit = (vertices: number) => skinned(vertices).setAttribute('normal', new Float32Array(vertices * 3), 3);
    // Five layouts, more than the skinner starts with room for, their meshes taking turns.
    const plain = [skinned(65), skinned(130)], odd = [1, 2, 3, 4].map((n) => lit(10).setAttribute(`extra${n}`, new Float32Array(10), 1));
    const meshes = [plain[0], odd[0], plain[1], odd[1], odd[2], odd[3]];
    const bases = meshes.map((mesh) => skinner.add(mesh, pool.get(mesh), new Skin(1)));
    const runs = encode(skinner);
    expect(runs.map((r) => r.workgroups)).toEqual([5, 1, 1, 1, 1]);
    expect(runs.map((r) => r.offset)).toEqual([0, 256, 512, 768, 1024]);
    expect(new Set(runs.map((r) => r.group)).size).toBe(5);
    const firsts = new Map(writes.filter((w) => w.label === 'skin-batches').map((w) => [w.offset, w.words[0]]));
    expect(runs.map((r) => firsts.get(r.offset))).toEqual([0, 5, 6, 7, 8]);
    const last = (label: string) => writes.filter((w) => w.label === label).at(-1)!.words;
    // Every vertex of every mesh, once, a workgroup of 64 at a time.
    expect(last('skin-tasks')).toEqual([0, 0, 0, 64, 2, 0, 2, 64, 2, 128, 1, 0, 3, 0, 4, 0, 5, 0]);
    meshes.forEach((_, i) => expect(last('skin-jobs')[i * 12 + 2]).toBe(bases[i]));
  });

  it('steps all dangly meshes in one dispatch over one state buffer', () => {
    const { device, groups, writes, copies } = fakeDevice();
    const skinner = new GpuSkinner(device, createShaderComposer(), logger);
    const cloth = (vertices: number, x: number) => new Dangly(new Float32Array(vertices * 3).fill(x), null, new Float32Array(vertices), 0.5, 1, 2);
    const a = cloth(70, 1), b = cloth(10, 2);
    expect([skinner.addDangly(a), skinner.addDangly(b)]).toEqual([0, 70]);
    expect(skinner.addDangly(a)).toBe(0); // drawn twice, stepped once
    expect(skinner.jobCount).toBe(2);
    expect(encode(skinner)).toMatchObject([{ offset: -1, workgroups: 3 }]);
    const sent = (label: string) => writes.filter((w) => w.label === label);
    const jobs = sent('dangly-jobs').at(-1)!.words;
    expect([jobs.slice(0, 4), jobs.slice(20, 24)]).toEqual([[70, 0, DanglyMode.Reset, 0], [10, 70, DanglyMode.Reset, 70]]);
    expect(sent('dangly-tasks').at(-1)!.words).toEqual([0, 0, 0, 64, 1, 0]);
    expect(sent('dangly-state').map((w) => w.offset)).toEqual([0, 70 * 64]);

    // Only b next frame: it keeps its place in the state, not in the output.
    const made = groups.length;
    skinner.reset();
    expect(skinner.addDangly(b)).toBe(0);
    encode(skinner);
    expect(sent('dangly-jobs').at(-1)!.words.slice(0, 4)).toEqual([10, 0, DanglyMode.Hold, 70]);
    expect(sent('dangly-state')).toHaveLength(2);
    expect(groups.length).toBe(made);

    // A disposed mesh's place goes to the next that fits it, which starts at rest.
    a.dispose();
    const c = cloth(70, 3);
    skinner.reset();
    skinner.addDangly(c);
    expect(sent('dangly-state').at(-1)).toMatchObject({ offset: 0, words: Array.from(new Uint32Array(c.initialState.buffer)) });

    // Out of room: every shape moves over before the new mesh is written.
    const big = cloth(5000, 4);
    skinner.addDangly(big);
    expect(copies).toEqual([{ from: 'dangly-state', to: 'dangly-state', bytes: 4096 * 64, after: writes.length - 1 }]);
    expect(sent('dangly-state').at(-1)!.words).toHaveLength(5000 * 16);
    encode(skinner);
    expect(groups.length).toBe(made + 1);
  });

  it('binds the new buffers after the pool grows', () => {
    const { device } = fakeDevice();
    const pool = new GeometryPool(device, 16, 64);
    const skinner = new GpuSkinner(device, createShaderComposer(), logger);
    const a = skinned(8);
    skinner.add(a, pool.get(a), new Skin(1));
    const before = encode(skinner)[0].group;
    pool.get(skinned(64));
    skinner.reset();
    skinner.add(a, pool.get(a), new Skin(1));
    const after = encode(skinner)[0].group;
    expect(after).not.toBe(before);
    expect(after.entries[1].resource.buffer).toBe(pool.get(a).attributeBuffers.get('position')!.buffer.handle);
  });
});

describe('caches kept on the scene objects', () => {
  it('keeps one place per pool when two pools draw the same geometry', () => {
    const one = new GeometryPool(fakeDevice().device, 64, 64), two = new GeometryPool(fakeDevice().device, 64, 64);
    const geometry = skinned(4);
    const first = one.get(geometry), second = two.get(geometry);
    expect(second).not.toBe(first);
    expect(one.get(geometry)).toBe(first);
    expect(two.get(geometry)).toBe(second);
    two.delete(geometry);
    expect(one.get(geometry)).toBe(first);
    expect(two.get(geometry)).not.toBe(second);
  });

  it('keeps one slot per registry when two registries draw the same material', () => {
    const one = new MaterialRegistry(fakeDevice().device), two = new MaterialRegistry(fakeDevice().device);
    const material = new Material();
    one.acquire(new Material());
    expect([one.acquire(material), two.acquire(material), one.acquire(material), two.acquire(material)]).toEqual([1, 0, 1, 0]);
    one.release(material);
    expect(one.has(material)).toBe(false);
    expect(two.acquire(material)).toBe(0);
    expect(one.acquire(material)).toBe(1);
  });
});

describe('BoundState', () => {
  it('keeps encoders apart, and binds again once one is forgotten', () => {
    const bound = new BoundState();
    const encoder = () => ({ setPipeline: jest.fn() }) as any;
    const a = encoder(), b = encoder(), pipeline = {} as GPURenderPipeline;
    bound.setPipeline(a, pipeline);
    bound.setPipeline(b, pipeline);
    bound.setPipeline(a, pipeline);
    expect(a.setPipeline).toHaveBeenCalledTimes(1);
    expect(b.setPipeline).toHaveBeenCalledTimes(1);
    bound.forget(a);
    bound.setPipeline(a, pipeline);
    expect(a.setPipeline).toHaveBeenCalledTimes(2);
  });
});

describe('TimestampQueryPool', () => {
  it('times a frame again only after the interval', async () => {
    const clock = jest.spyOn(performance, 'now').mockReturnValue(1000);
    const pool = new TimestampQueryPool(fakeDevice().device, 4);
    expect(pool.timestampWrites('forward')).toBeDefined();
    pool.readBack();
    await new Promise((resolve) => setTimeout(resolve, 0));
    clock.mockReturnValue(1050);
    expect(pool.timestampWrites('forward')).toBeUndefined();
    clock.mockReturnValue(1100);
    expect(pool.timestampWrites('forward')).toBeDefined();
    clock.mockRestore();
  });
});

describe('geometry changed in place', () => {
  const labelled = () => {
    const { device, writes } = fakeDevice();
    const geometry = new Geometry();
    const position = new Float32Array(12), uv = new Float32Array(8);
    geometry.setAttribute('position', position, 3);
    geometry.setAttribute('uv', uv, 2);
    geometry.setIndex([0, 1, 2, 0]);
    const pool = new GeometryPool(device, 64, 64);
    const sent = () => { writes.length = 0; pool.get(geometry); return writes.length; };
    return { geometry, position, uv, pool, writes, sent };
  };

  it('uploads the one array that changed, or everything when none is named', () => {
    const { geometry, position, uv, sent } = labelled();
    expect(sent()).toBe(3);
    expect(sent()).toBe(0);
    geometry.markDataChanged(position);
    expect(sent()).toBe(1);
    geometry.markDataChanged(position);
    geometry.markDataChanged(uv);
    expect(sent()).toBe(2);
    geometry.markDataChanged();
    geometry.markDataChanged(position);
    expect(sent()).toBe(3);
    geometry.markDataChanged(uv);
    expect(sent()).toBe(1);
  });

  it('brings a second pool up to date whatever the first already has', () => {
    const { geometry, position, uv, pool } = labelled();
    const other = fakeDevice(), second = new GeometryPool(other.device, 64, 64);
    pool.get(geometry); second.get(geometry);
    geometry.markDataChanged(position);
    pool.get(geometry);
    geometry.markDataChanged(uv);
    pool.get(geometry);
    other.writes.length = 0;
    second.get(geometry);
    expect(other.writes).toHaveLength(2);
  });
});
