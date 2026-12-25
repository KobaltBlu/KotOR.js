import { ViewHistory, type TwoViews } from './ViewHistory';
import { Buffer } from '../core/Buffer';
import { BufferUsage, ShaderStage } from '../core/constants';
import { Shader } from '../core/Shader';
import type { GPULogger } from '../core/logger';
import type { Geometry } from '../scene/Geometry';
import type { Skin } from '../scene/Skin';
import { DANGLY_STATE_FLOATS, DanglyMode, type Dangly } from '../scene/Dangly';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import { shaderSources } from '../shaders';
import type { GeometryRecord, PooledBuffer } from './GeometryPool';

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
  input: SkinInput;
}

/** Where the skinning pass finds one geometry's streams: position, normal, skinIndex, skinWeight. */
export interface SkinInput {
  sources: readonly PooledBuffer[];
  /** [base, stride] in floats, a stream after the other. */
  streams: readonly number[];
  hasNormal: boolean;
  /** The bind group over the sources, as of `groupsVersion` and the buffers it was made for. */
  group: GPUBindGroup | null;
  groupsVersion: number;
  buffers: Buffer[];
}

function skinInput(geometry: Geometry, record: GeometryRecord): SkinInput {
  const pools = record.attributeBuffers;
  const normal = geometry.attributes.get('normal');
  const hasNormal = !!normal && normal.itemSize === 3 && normal.array instanceof Float32Array;
  const streams: number[] = [];
  const add = (name: string) => {
    const stride = pools.get(name)!.stride! / 4;
    streams.push(record.baseVertex * stride + (geometry.attributes.get(name)!.offset ?? 0) / 4, stride);
  };
  add('position');
  if (hasNormal) add('normal');
  else streams.push(0, 0);
  add('skinIndex');
  add('skinWeight');
  const position = pools.get('position')!;
  return {
    sources: [position, hasNormal ? pools.get('normal')! : position, pools.get('skinIndex')!, pools.get('skinWeight')!],
    streams, hasNormal, group: null, groupsVersion: -1, buffers: [],
  };
}

/** True when a geometry has the float32 streams the skinning pass reads. */
export function isSkinnable(geometry: Geometry): boolean {
  // Asked every frame for every skinned mesh: streams only change through a new revision.
  if (geometry.skinnableOf !== geometry.revision) {
    geometry.skinnable = hasSkinStreams(geometry);
    geometry.skinnableOf = geometry.revision;
  }
  return geometry.skinnable;
}

function hasSkinStreams(geometry: Geometry): boolean {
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
  private paramsData = new Uint32Array(0);
  /** The dynamic offset of the dispatch being recorded. */
  private readonly offset = new Uint32Array(1);
  /** Queued jobs: the first `queued`; the rest are kept to be filled again. */
  private readonly jobs: Job[] = [];
  private queued = 0;
  private readonly danglyJobs: DanglyJob[] = [];
  readonly danglyPipeline: GPUComputePipeline;
  readonly danglyLayout: GPUBindGroupLayout;
  private danglyParams: Buffer;
  private danglyParamsCapacity = 0;
  private danglyParamsData = new Float32Array(0);
  private danglyParamsWords = new Uint32Array(0);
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
    return this.queued + this.danglyJobs.length;
  }

  reset(): void {
    this.queued = 0;
    this.danglyJobs.length = 0;
    this.vertexTotal = 0;
    this.paletteTotal = 0;
  }

  /**
   * Queue a skinning job for one mesh's geometry. Returns the first output
   * vertex (bind the output at `outBase * SKINNED_VERTEX_STRIDE`).
   */
  add(geometry: Geometry, record: GeometryRecord, skin: Skin): number {
    const job = this.jobs[this.queued] ??= {} as Job;
    this.queued++;
    job.vertexCount = record.vertexCount;
    job.paletteBase = this.paletteTotal;
    job.outBase = this.vertexTotal;
    job.input = record.skinInput ??= skinInput(geometry, record);
    // At least one (identity) matrix, so a boneless skin never reads another job's palette.
    const bones = Math.max(1, skin.boneCount);
    this.ensurePalette(this.paletteTotal + bones);
    const palette = skin.palette;
    this.paletteData.set(palette.length === bones * 16 ? palette : palette.subarray(0, bones * 16), this.paletteTotal * 16);
    this.paletteTotal += bones;
    this.vertexTotal += record.vertexCount;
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
    const count = this.queued;
    this.ensureParams(Math.max(1, count));
    const u32 = this.paramsData;
    for (let i = 0; i < count; i++) {
      const job = this.jobs[i];
      const { streams, hasNormal } = job.input;
      const o = (i * PARAMS_STRIDE) / 4;
      u32[o] = job.vertexCount; u32[o + 1] = job.paletteBase; u32[o + 2] = job.outBase; u32[o + 3] = hasNormal ? 1 : 0;
      for (let s = 0; s < 4; s++) { u32[o + 4 + s * 4] = streams[s * 2]; u32[o + 5 + s * 4] = streams[s * 2 + 1]; }
    }
    const queue = this.device.queue;
    if (count) {
      queue.writeBuffer(this.params.handle, 0, this.paramsData.buffer, 0, count * PARAMS_STRIDE);
      queue.writeBuffer(this.palette.handle, 0, this.paletteData.buffer, 0, this.paletteTotal * 64);
    }
    if (this.danglyJobs.length) this.writeDanglyParams();
    const pass = encoder.beginComputePass({ label: 'skin', timestampWrites });
    const offset = this.offset;
    if (count) {
      pass.setPipeline(this.pipeline);
      for (let i = 0; i < count; i++) {
        const job = this.jobs[i];
        offset[0] = i * PARAMS_STRIDE;
        pass.setBindGroup(0, this.bindGroup(job.input), offset, 0, 1);
        pass.dispatchWorkgroups(Math.ceil(job.vertexCount / 64));
      }
    }
    if (this.danglyJobs.length) {
      pass.setPipeline(this.danglyPipeline);
      for (let i = 0; i < this.danglyJobs.length; i++) {
        const dangly = this.danglyJobs[i].dangly;
        offset[0] = i * PARAMS_STRIDE;
        pass.setBindGroup(0, this.danglyBindGroup(dangly), offset, 0, 1);
        pass.dispatchWorkgroups(Math.ceil(dangly.vertexCount / 64));
      }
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

  /** Bumped whenever a buffer every group holds is replaced. */
  private groupsVersion = 0;

  private bindGroup(input: SkinInput): GPUBindGroup {
    const { sources, buffers } = input;
    if (input.group !== null && input.groupsVersion === this.groupsVersion
      && buffers[0] === sources[0].buffer && buffers[1] === sources[1].buffer && buffers[2] === sources[2].buffer && buffers[3] === sources[3].buffer) return input.group;
    for (let i = 0; i < 4; i++) buffers[i] = sources[i].buffer;
    input.groupsVersion = this.groupsVersion;
    return input.group = this.sharedBindGroup(buffers);
  }

  /** One group for all geometries that live in the same buffers. */
  private sharedBindGroup(sources: readonly Buffer[]): GPUBindGroup {
    const key = sources.map((b) => this.bufferId(b)).join(',');
    let group = this.bindGroups.get(key);
    if (!group) {
      group = this.device.createBindGroup({
        label: 'skin',
        layout: this.layout,
        entries: [
          { binding: 0, resource: { buffer: this.params.handle, size: PARAMS_U32 * 4 } },
          ...sources.map((buffer, i) => ({ binding: i + 1, resource: { buffer: buffer.handle } })),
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
    const u32 = this.danglyParamsWords;
    for (let i = 0; i < count; i++) {
      const { dangly, outBase } = this.danglyJobs[i];
      dangly.settleWind();
      const o = (i * PARAMS_STRIDE) / 4;
      u32[o] = dangly.vertexCount; u32[o + 1] = outBase; u32[o + 2] = dangly.mode; u32[o + 3] = 0;
      const q = dangly.deltaQuaternion;
      f32[o + 4] = q.x; f32[o + 5] = q.y; f32[o + 6] = q.z; f32[o + 7] = q.w;
      f32[o + 8] = dangly.parentDelta.x; f32[o + 9] = dangly.parentDelta.y; f32[o + 10] = dangly.parentDelta.z; f32[o + 11] = dangly.dt;
      f32[o + 12] = dangly.wind.x; f32[o + 13] = dangly.wind.y; f32[o + 14] = dangly.wind.z; f32[o + 15] = 0;
      f32[o + 16] = dangly.displacement; f32[o + 17] = dangly.tightness; f32[o + 18] = dangly.period; f32[o + 19] = 0;
      dangly.mode = DanglyMode.Hold;
    }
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
    this.danglyParamsWords = new Uint32Array(this.danglyParamsData.buffer);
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
    this.params.dispose();
    this.params = this.createParams(capacity);
  }

  private createOutput(vertices: number): Buffer {
    this.outputCapacity = vertices;
    this.dropBindGroups();
    this.generation++;
    return new Buffer(this.device, { label: 'skinned-vertices', size: vertices * SKINNED_VERTEX_STRIDE, usage: BufferUsage.STORAGE | BufferUsage.VERTEX | BufferUsage.COPY_SRC });
  }

  private createPalette(matrices: number): Buffer {
    this.paletteCapacity = matrices;
    const data = new Float32Array(matrices * 16);
    data.set(this.paletteData.subarray(0, Math.min(this.paletteData.length, data.length)));
    this.paletteData = data;
    this.dropBindGroups();
    return new Buffer(this.device, { label: 'bone-palette', size: matrices * 64, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
  }

  private dropBindGroups(): void {
    this.bindGroups.clear();
    this.groupsVersion++;
  }

  private createParams(jobs: number): Buffer {
    this.paramsCapacity = jobs;
    this.paramsData = new Uint32Array((jobs * PARAMS_STRIDE) / 4);
    this.dropBindGroups();
    return new Buffer(this.device, { label: 'skin-params', size: jobs * PARAMS_STRIDE, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }
}
