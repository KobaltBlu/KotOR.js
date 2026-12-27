import { ViewHistory, type TwoViews } from './ViewHistory';
import { Buffer } from '../core/Buffer';
import { BufferUsage, ShaderStage } from '../core/constants';
import { Shader } from '../core/Shader';
import type { GPULogger } from '../core/logger';
import type { Geometry, GeometryAttribute } from '../scene/Geometry';
import type { Skin } from '../scene/Skin';
import { DANGLY_STATE_FLOATS, DanglyMode, type Dangly } from '../scene/Dangly';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import { shaderSources } from '../shaders';
import type { GeometryRecord } from './GeometryPool';

/** Floats per skinned output vertex: position xyz + normal xyz. */
export const SKINNED_VERTEX_FLOATS = 6;
export const SKINNED_VERTEX_STRIDE = SKINNED_VERTEX_FLOATS * 4;
const PARAMS_STRIDE = 256; // minUniformBufferOffsetAlignment
const PARAMS_U32 = 20;
const DANGLY_PARAMS_FLOATS = 20;

interface DanglyJob {
  dangly: Dangly;
  outBase: number;
}

/** A dangly mesh's state buffer on the device. */
class DanglyGpuState {
  constructor(readonly buffer: Buffer) {}
  dispose(): void {
    this.buffer.dispose();
  }
}

interface Job {
  vertexCount: number;
  paletteBase: number;
  outBase: number;
  sources: [Buffer, Buffer, Buffer, Buffer];
  /** [base, stride] in floats for position, normal, skinIndex, skinWeight. */
  streams: [number, number][];
  /** 0 position only, 1 position and normal, 2 two directions (no position). */
  content: 0 | 1 | 2;
}

/**
 * The directions a bump map is read along, one attribute each. A skinned mesh
 * that has them gets two more records per vertex after its positions and
 * normals: the first two directions, then the third.
 */
export const BUMP_FRAME_ATTRIBUTES = ['bumpX', 'bumpY', 'bumpZ'] as const;

/** Which of a skinned mesh's output records an attribute is in. */
export function skinnedRecordOf(name: string): number {
  return name === 'bumpZ' ? 2 : name === 'bumpX' || name === 'bumpY' ? 1 : 0;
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
 *
 * Dangly meshes are simulated in the same pass: each keeps its spring state
 * in its own storage buffer and writes its shape into the same output.
 */
export class GpuSkinner implements TwoViews {
  readonly pipeline: GPUComputePipeline;
  readonly layout: GPUBindGroupLayout;
  /** Skinned output; `generation` bumps when it is reallocated. */
  output: Buffer;
  generation = 0;
  private outputCapacity = 0;
  /**
   * The output as the last keepPrevious() left it (last frame's shapes, at
   * last frame's output offsets), for motion vectors; null until first kept.
   */
  previous: Buffer | null = null;
  private previousCapacity = 0;
  readonly views = new ViewHistory(this, () => ({ previous: null, previousCapacity: 0 }));
  /**
   * Replaced `previous` buffers: the frame that replaced one still draws with
   * it, so each is destroyed only once that frame's work has finished.
   */
  private retired: Buffer[] = [];
  private palette: Buffer;
  private paletteCapacity = 0;
  private paletteData = new Float32Array(0);
  private params: Buffer;
  private paramsCapacity = 0;
  private paramsData = new ArrayBuffer(0);
  private readonly jobs: Job[] = [];
  private readonly danglyJobs: DanglyJob[] = [];
  readonly danglyPipeline: GPUComputePipeline;
  readonly danglyLayout: GPUBindGroupLayout;
  private danglyParams: Buffer;
  private danglyParamsCapacity = 0;
  private danglyParamsData = new Float32Array(0);
  private readonly danglyGroups = new WeakMap<Dangly, { group: GPUBindGroup; generation: number; params: Buffer }>();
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
    const danglyShader = new Shader(device, composer.compose(shaderSources.dangly), 'dangly');
    void danglyShader.check(logger);
    this.danglyLayout = device.createBindGroupLayout({
      label: 'dangly',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: DANGLY_PARAMS_FLOATS * 4 } },
        storage(1, 'storage'), storage(2, 'storage'),
      ],
    });
    this.danglyPipeline = device.createComputePipeline({
      label: 'dangly',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.danglyLayout] }),
      compute: { module: danglyShader.module, entryPoint: 'cs_main' },
    });
    this.danglyParams = this.createDanglyParams(16);
    this.output = this.createOutput(1024);
    this.palette = this.createPalette(64);
    this.params = this.createParams(16);
  }

  get jobCount(): number {
    return this.jobs.length + this.danglyJobs.length;
  }

  reset(): void {
    this.jobs.length = 0;
    this.danglyJobs.length = 0;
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
      content: hasNormal ? 1 : 0,
    };
    // At least one (identity) matrix, so a boneless skin never reads another job's palette.
    const bones = Math.max(1, skin.boneCount);
    this.ensurePalette(this.paletteTotal + bones);
    this.paletteData.set(skin.palette.subarray(0, bones * 16), this.paletteTotal * 16);
    this.paletteTotal += bones;
    this.vertexTotal += record.vertexCount;
    this.jobs.push(job);
    if (BUMP_FRAME_ATTRIBUTES.every((name) => geometry.attributes.has(name))) {
      const [x, y, z] = BUMP_FRAME_ATTRIBUTES.map((name) => ({ buffer: buffers.get(name)!.buffer, stream: stream(name, attribute(name)!) }));
      for (const [first, second] of [[x, y], [z, z]]) {
        this.jobs.push({
          ...job,
          outBase: this.vertexTotal,
          sources: [first.buffer, second.buffer, job.sources[2], job.sources[3]],
          streams: [first.stream, second.stream, job.streams[2], job.streams[3]],
          content: 2,
        });
        this.vertexTotal += record.vertexCount;
      }
    }
    return job.outBase;
  }

  /**
   * Queue a dangly mesh's simulation for this frame. Returns the first output
   * vertex, like `add`. Its inputs are consumed: it holds its shape on later
   * frames until stepped again.
   */
  addDangly(dangly: Dangly): number {
    const outBase = this.vertexTotal;
    this.vertexTotal += dangly.vertexCount;
    this.danglyJobs.push({ dangly, outBase });
    return outBase;
  }

  /** Upload this frame's palettes and params and record one dispatch per job. */
  encode(encoder: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites): void {
    if (this.jobCount === 0) return;
    this.ensureOutput(this.vertexTotal);
    this.ensureParams(Math.max(1, this.jobs.length));
    const u32 = new Uint32Array(this.paramsData);
    this.jobs.forEach((job, i) => {
      const o = (i * PARAMS_STRIDE) / 4;
      u32[o] = job.vertexCount; u32[o + 1] = job.paletteBase; u32[o + 2] = job.outBase; u32[o + 3] = job.content;
      job.streams.forEach(([base, stride], s) => { u32[o + 4 + s * 4] = base; u32[o + 5 + s * 4] = stride; });
    });
    const queue = this.device.queue;
    if (this.jobs.length) {
      queue.writeBuffer(this.params.handle, 0, this.paramsData, 0, this.jobs.length * PARAMS_STRIDE);
      queue.writeBuffer(this.palette.handle, 0, this.paletteData.buffer, 0, this.paletteTotal * 64);
    }
    if (this.danglyJobs.length) this.writeDanglyParams();
    const pass = encoder.beginComputePass({ label: 'skin', timestampWrites });
    if (this.jobs.length) {
      pass.setPipeline(this.pipeline);
      this.jobs.forEach((job, i) => {
        pass.setBindGroup(0, this.bindGroup(job), [i * PARAMS_STRIDE]);
        pass.dispatchWorkgroups(Math.ceil(job.vertexCount / 64));
      });
    }
    if (this.danglyJobs.length) {
      pass.setPipeline(this.danglyPipeline);
      this.danglyJobs.forEach((job, i) => {
        pass.setBindGroup(0, this.danglyBindGroup(job.dangly), [i * PARAMS_STRIDE]);
        pass.dispatchWorkgroups(Math.ceil(job.dangly.vertexCount / 64));
      });
    }
    pass.end();
  }

  /** Copy this frame's skinned output to `previous`, after everything that reads last frame's has run. */
  keepPrevious(encoder: GPUCommandEncoder): void {
    if (this.vertexTotal === 0) return;
    this.destroyRetired();
    if (!this.previous || this.previousCapacity < this.outputCapacity) {
      if (this.previous) this.retired.push(this.previous);
      this.previousCapacity = this.outputCapacity;
      this.previous = new Buffer(this.device, { label: 'skinned-vertices-previous', size: this.previousCapacity * SKINNED_VERTEX_STRIDE, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST });
    }
    encoder.copyBufferToBuffer(this.output.handle, 0, this.previous.handle, 0, this.vertexTotal * SKINNED_VERTEX_STRIDE);
  }

  /**
   * Destroy the buffers retired in earlier frames, once the GPU is done with
   * what has been submitted so far (those frames among it).
   */
  private destroyRetired(): void {
    if (!this.retired.length) return;
    const done = this.retired;
    this.retired = [];
    this.device.queue.onSubmittedWorkDone().then(() => done.forEach((buffer) => buffer.dispose()));
  }

  dispose(): void {
    this.danglyParams.dispose();
    this.retired.forEach((buffer) => buffer.dispose());
    this.retired = [];
    this.previous?.dispose();
    this.views.release();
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

  /** Pack each dangly job's inputs, then mark the mesh as holding until it is stepped again. */
  private writeDanglyParams(): void {
    const count = this.danglyJobs.length;
    if (count > this.danglyParamsCapacity) {
      let capacity = Math.max(16, this.danglyParamsCapacity);
      while (capacity < count) capacity *= 2;
      this.danglyParams.dispose();
      this.danglyParams = this.createDanglyParams(capacity);
    }
    const f32 = this.danglyParamsData;
    const u32 = new Uint32Array(f32.buffer);
    this.danglyJobs.forEach(({ dangly, outBase }, i) => {
      const o = (i * PARAMS_STRIDE) / 4;
      u32[o] = dangly.vertexCount; u32[o + 1] = outBase; u32[o + 2] = dangly.mode; u32[o + 3] = 0;
      const q = dangly.deltaQuaternion;
      f32[o + 4] = q.x; f32[o + 5] = q.y; f32[o + 6] = q.z; f32[o + 7] = q.w;
      f32[o + 8] = dangly.parentDelta.x; f32[o + 9] = dangly.parentDelta.y; f32[o + 10] = dangly.parentDelta.z; f32[o + 11] = dangly.dt;
      f32[o + 12] = dangly.wind.x; f32[o + 13] = dangly.wind.y; f32[o + 14] = dangly.wind.z; f32[o + 15] = 0;
      f32[o + 16] = dangly.displacement; f32[o + 17] = dangly.tightness; f32[o + 18] = dangly.period; f32[o + 19] = 0;
      dangly.mode = DanglyMode.Hold;
    });
    this.device.queue.writeBuffer(this.danglyParams.handle, 0, f32.buffer, 0, count * PARAMS_STRIDE);
  }

  private danglyBindGroup(dangly: Dangly): GPUBindGroup {
    let state = dangly.gpuState as DanglyGpuState | null;
    if (!state) {
      const buffer = new Buffer(this.device, { label: 'dangly-state', size: Math.max(1, dangly.vertexCount) * DANGLY_STATE_FLOATS * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
      const data = dangly.initialState;
      this.device.queue.writeBuffer(buffer.handle, 0, data.buffer, data.byteOffset, data.byteLength);
      dangly.gpuState = state = new DanglyGpuState(buffer);
    }
    const cached = this.danglyGroups.get(dangly);
    if (cached && cached.generation === this.generation && cached.params === this.danglyParams) return cached.group;
    const group = this.device.createBindGroup({
      label: 'dangly',
      layout: this.danglyLayout,
      entries: [
        { binding: 0, resource: { buffer: this.danglyParams.handle, size: DANGLY_PARAMS_FLOATS * 4 } },
        { binding: 1, resource: { buffer: state.buffer.handle } },
        { binding: 2, resource: { buffer: this.output.handle } },
      ],
    });
    this.danglyGroups.set(dangly, { group, generation: this.generation, params: this.danglyParams });
    return group;
  }

  private createDanglyParams(jobs: number): Buffer {
    this.danglyParamsCapacity = jobs;
    this.danglyParamsData = new Float32Array((jobs * PARAMS_STRIDE) / 4);
    return new Buffer(this.device, { label: 'dangly-params', size: jobs * PARAMS_STRIDE, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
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
    return new Buffer(this.device, { label: 'skinned-vertices', size: vertices * SKINNED_VERTEX_STRIDE, usage: BufferUsage.STORAGE | BufferUsage.VERTEX | BufferUsage.COPY_SRC });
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
