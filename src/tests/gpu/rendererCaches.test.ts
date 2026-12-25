import { Geometry } from '@gpu/scene/Geometry';
import { Material } from '@gpu/scene/Material';
import { Skin } from '@gpu/scene/Skin';
import { BoundState } from '@gpu/render/BoundState';
import { GeometryPool } from '@gpu/render/GeometryPool';
import { GpuSkinner } from '@gpu/render/GpuSkinner';
import { MaterialRegistry } from '@gpu/render/MaterialRegistry';
import { TimestampQueryPool } from '@gpu/core/QueryPool';
import { createShaderComposer } from '@gpu';

function fakeDevice() {
  const groups: any[] = [];
  const writes: { label: string; words: number[] }[] = [];
  const device = {
    createBuffer: (d: any) => ({ label: d.label, destroy: () => {}, mapAsync: () => Promise.resolve(), getMappedRange: () => new ArrayBuffer(256), unmap: () => {} }),
    createShaderModule: () => ({ getCompilationInfo: async () => ({ messages: [] as unknown[] }) }),
    createBindGroupLayout: () => ({}),
    createPipelineLayout: () => ({}),
    createComputePipeline: () => ({}),
    createQuerySet: () => ({}),
    createBindGroup: (d: any) => { groups.push(d); return d; },
    createCommandEncoder: () => ({ copyBufferToBuffer: () => {}, finish: () => ({}) }),
    queue: {
      submit: () => {},
      writeBuffer: (buffer: any, _offset: number, data: any) => writes.push({ label: buffer.label, words: Array.from(new Uint32Array(data.buffer ?? data).slice(0, 128)) }),
    },
  };
  return { device: device as unknown as GPUDevice, groups, writes };
}

const skinned = (vertices: number) => new Geometry()
  .setAttribute('position', new Float32Array(vertices * 3), 3)
  .setAttribute('skinIndex', new Float32Array(vertices * 4), 4)
  .setAttribute('skinWeight', new Float32Array(vertices * 4), 4);

function encode(skinner: GpuSkinner) {
  const dispatches: { group: any; offset: number }[] = [];
  const pass = {
    setPipeline: () => {}, end: () => {}, dispatchWorkgroups: () => {},
    setBindGroup: (_i: number, group: any, data: Uint32Array, start: number, length: number) => dispatches.push({ group, offset: Array.from(data.subarray(start, start + length))[0] }),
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
    expect(first.map((d) => d.offset)).toEqual([0, 256]);
    expect(first[0].group).toBe(first[1].group);
    const params = writes.filter((w) => w.label === 'skin-params').at(-1)!.words;
    expect(params.slice(64, 68)).toEqual([16, 2, 8, 0]);
    // b's positions start after a's 8 vertices.
    expect(params.slice(68, 70)).toEqual([24, 3]);

    const made = groups.length;
    skinner.reset();
    expect(skinner.jobCount).toBe(0);
    expect(skinner.add(b, pool.get(b), new Skin(3))).toBe(0);
    expect(skinner.jobCount).toBe(1);
    expect(encode(skinner)).toHaveLength(1);
    expect(groups.length).toBe(made);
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
