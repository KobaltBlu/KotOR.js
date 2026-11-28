import { Buffer } from '../core/Buffer';
import { BufferUsage, ShaderStage } from '../core/constants';
import { Shader } from '../core/Shader';
import type { GPULogger } from '../core/logger';
import type { Geometry, GeometryAttribute } from '../scene/Geometry';
import type { Skin } from '../scene/Skin';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import { shaderSources } from '../shaders';
import type { GeometryRecord } from './GeometryPool';

/** Floats per skinned output vertex: position xyz + normal xyz. */
export const SKINNED_VERTEX_FLOATS = 6;
export const SKINNED_VERTEX_STRIDE = SKINNED_VERTEX_FLOATS * 4;
const PARAMS_STRIDE = 256; // minUniformBufferOffsetAlignment
const PARAMS_U32 = 20;

interface Job {
  vertexCount: number;
  paletteBase: number;
  outBase: number;
  sources: [Buffer, Buffer, Buffer, Buffer];
  /** [base, stride] in floats for position, normal, skinIndex, skinWeight. */
  streams: [number, number][];
  hasNormal: boolean;
}

/** True when a geometry has the float32 streams the skinning pass reads. */
export function isSkinnable(geometry: Geometry): boolean {
  const ok = (name: string, size: number) => {
    const a = geometry.attributes.get(name);
    return !!a && a.array instanceof Float32Array && a.itemSize === size && (!a.format || a.format.startsWith('float32'));
  };
  return ok('position', 3) && ok('skinIndex', 4) && ok('skinWeight', 4);
}

/**
 * Skins vertices on the GPU once per frame. Each job reads a mesh's streams
 * from the geometry pool and writes skinned positions/normals into one shared
 * output buffer; draws then read position/normal from there and everything
 * else from the pool, so the forward, depth and shadow passes all reuse the
 * same skinned result.
 */
export class GpuSkinner {
  readonly pipeline: GPUComputePipeline;
  readonly layout: GPUBindGroupLayout;
  /** Skinned output; `generation` bumps when it is reallocated. */
  output: Buffer;
  generation = 0;
  private outputCapacity = 0;
  private palette: Buffer;
  private paletteCapacity = 0;
  private paletteData = new Float32Array(0);
  private params: Buffer;
  private paramsCapacity = 0;
  private paramsData = new ArrayBuffer(0);
  private readonly jobs: Job[] = [];
  private vertexTotal = 0;
  private paletteTotal = 0;
  private readonly bindGroups = new Map<string, GPUBindGroup>();
  private readonly bufferIds = new WeakMap<Buffer, number>();
  private nextBufferId = 0;

  constructor(readonly device: GPUDevice, composer: ShaderComposer, logger: GPULogger) {
    const shader = new Shader(device, composer.compose(shaderSources.skin), 'skin');
    void shader.check(logger);
    const storage = (binding: number, type: GPUBufferBindingType = 'read-only-storage'): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.COMPUTE, buffer: { type } });
    this.layout = device.createBindGroupLayout({
      label: 'skin',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: PARAMS_U32 * 4 } },
        storage(1), storage(2), storage(3), storage(4), storage(5), storage(6, 'storage'),
      ],
    });
    this.pipeline = device.createComputePipeline({
      label: 'skin',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout] }),
      compute: { module: shader.module, entryPoint: 'cs_main' },
    });
    this.output = this.createOutput(1024);
    this.palette = this.createPalette(64);
    this.params = this.createParams(16);
  }

  get jobCount(): number {
    return this.jobs.length;
  }

  reset(): void {
    this.jobs.length = 0;
    this.vertexTotal = 0;
    this.paletteTotal = 0;
  }

  /**
   * Queue a skinning job for one mesh's geometry. Returns the first output
   * vertex (bind the output at `outBase * SKINNED_VERTEX_STRIDE`).
   */
  add(geometry: Geometry, record: GeometryRecord, skin: Skin): number {
    const attribute = (name: string) => geometry.attributes.get(name);
    const position = attribute('position')!;
    const normal = attribute('normal');
    const hasNormal = !!normal && normal.itemSize === 3 && normal.array instanceof Float32Array;
    const buffers = record.attributeBuffers;
    const stream = (name: string, a: GeometryAttribute): [number, number] => {
      const stride = buffers.get(name)!.stride! / 4;
      return [record.baseVertex * stride + (a.offset ?? 0) / 4, stride];
    };
    const positionBuffer = buffers.get('position')!.buffer;
    const job: Job = {
      vertexCount: record.vertexCount,
      paletteBase: this.paletteTotal,
      outBase: this.vertexTotal,
      sources: [positionBuffer, hasNormal ? buffers.get('normal')!.buffer : positionBuffer, buffers.get('skinIndex')!.buffer, buffers.get('skinWeight')!.buffer],
      streams: [stream('position', position), hasNormal ? stream('normal', normal!) : [0, 0], stream('skinIndex', attribute('skinIndex')!), stream('skinWeight', attribute('skinWeight')!)],
      hasNormal,
    };
    // At least one (identity) matrix, so a boneless skin never reads another job's palette.
    const bones = Math.max(1, skin.boneCount);
    this.ensurePalette(this.paletteTotal + bones);
    this.paletteData.set(skin.palette.subarray(0, bones * 16), this.paletteTotal * 16);
    this.paletteTotal += bones;
    this.vertexTotal += record.vertexCount;
    this.jobs.push(job);
    return job.outBase;
  }

  /** Upload this frame's palettes and params and record one dispatch per job. */
  encode(encoder: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites): void {
    if (this.jobs.length === 0) return;
    this.ensureOutput(this.vertexTotal);
    this.ensureParams(this.jobs.length);
    const u32 = new Uint32Array(this.paramsData);
    this.jobs.forEach((job, i) => {
      const o = (i * PARAMS_STRIDE) / 4;
      u32[o] = job.vertexCount; u32[o + 1] = job.paletteBase; u32[o + 2] = job.outBase; u32[o + 3] = job.hasNormal ? 1 : 0;
      job.streams.forEach(([base, stride], s) => { u32[o + 4 + s * 4] = base; u32[o + 5 + s * 4] = stride; });
    });
    const queue = this.device.queue;
    queue.writeBuffer(this.params.handle, 0, this.paramsData, 0, this.jobs.length * PARAMS_STRIDE);
    queue.writeBuffer(this.palette.handle, 0, this.paletteData.buffer, 0, this.paletteTotal * 64);
    const pass = encoder.beginComputePass({ label: 'skin', timestampWrites });
    pass.setPipeline(this.pipeline);
    this.jobs.forEach((job, i) => {
      pass.setBindGroup(0, this.bindGroup(job), [i * PARAMS_STRIDE]);
      pass.dispatchWorkgroups(Math.ceil(job.vertexCount / 64));
    });
    pass.end();
  }

  dispose(): void {
    this.output.dispose();
    this.palette.dispose();
    this.params.dispose();
  }

  private bindGroup(job: Job): GPUBindGroup {
    const key = job.sources.map((b) => this.bufferId(b)).join(',');
    let group = this.bindGroups.get(key);
    if (!group) {
      group = this.device.createBindGroup({
        label: 'skin',
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.params.handle, size: PARAMS_U32 * 4 } },
          ...job.sources.map((buffer, i) => ({ binding: i + 1, resource: { buffer: buffer.handle } })),
          { binding: 5, resource: { buffer: this.palette.handle } },
          { binding: 6, resource: { buffer: this.output.handle } },
        ],
      });
      this.bindGroups.set(key, group);
    }
    return group;
  }

  private bufferId(buffer: Buffer): number {
    let id = this.bufferIds.get(buffer);
    if (id === undefined) this.bufferIds.set(buffer, id = this.nextBufferId++);
    return id;
  }

  private ensureOutput(vertices: number): void {
    if (vertices <= this.outputCapacity) return;
    let capacity = Math.max(1024, this.outputCapacity);
    while (capacity < vertices) capacity *= 2;
    this.output.dispose();
    this.output = this.createOutput(capacity);
  }

  private ensurePalette(matrices: number): void {
    if (matrices <= this.paletteCapacity) return;
    let capacity = Math.max(64, this.paletteCapacity);
    while (capacity < matrices) capacity *= 2;
    this.palette.dispose();
    this.palette = this.createPalette(capacity);
  }

  private ensureParams(jobs: number): void {
    if (jobs <= this.paramsCapacity) return;
    let capacity = Math.max(16, this.paramsCapacity);
    while (capacity < jobs) capacity *= 2;
    this.paramsData = new ArrayBuffer(capacity * PARAMS_STRIDE);
    this.params.dispose();
    this.params = this.createParams(capacity);
  }

  private createOutput(vertices: number): Buffer {
    this.outputCapacity = vertices;
    this.bindGroups.clear();
    this.generation++;
    return new Buffer(this.device, { label: 'skinned-vertices', size: vertices * SKINNED_VERTEX_STRIDE, usage: BufferUsage.STORAGE | BufferUsage.VERTEX });
  }

  private createPalette(matrices: number): Buffer {
    this.paletteCapacity = matrices;
    const data = new Float32Array(matrices * 16);
    data.set(this.paletteData.subarray(0, Math.min(this.paletteData.length, data.length)));
    this.paletteData = data;
    this.bindGroups.clear();
    return new Buffer(this.device, { label: 'bone-palette', size: matrices * 64, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }

  private createParams(jobs: number): Buffer {
    this.paramsCapacity = jobs;
    this.paramsData = new ArrayBuffer(jobs * PARAMS_STRIDE);
    this.bindGroups.clear();
    return new Buffer(this.device, { label: 'skin-params', size: jobs * PARAMS_STRIDE, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }
}
