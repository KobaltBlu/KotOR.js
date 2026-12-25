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
import { RangeAllocator } from './RangeAllocator';

/** Floats per skinned output vertex: position xyz + normal xyz. */
export const SKINNED_VERTEX_FLOATS = 6;
export const SKINNED_VERTEX_STRIDE = SKINNED_VERTEX_FLOATS * 4;
const WORKGROUP = 64;
const BATCH_STRIDE = 256; // minUniformBufferOffsetAlignment
const SKIN_JOB_WORDS = 12;
const DANGLY_JOB_WORDS = 20;
/** Dangly vertices the state buffer starts with room for. */
const DANGLY_STATE_VERTICES = 4096;
const DANGLY_STATE_BYTES = DANGLY_STATE_FLOATS * 4;

/** A dangly mesh's vertices in the shared state buffer. */
class DanglyGpuState {
  /** The frame it was last queued in, and its first output vertex there. */
  frame = -1;
  outBase = 0;
  constructor(readonly owner: GpuSkinner, readonly base: number, readonly count: number) {}
  dispose(): void {
    this.owner.freeDangly(this);
  }
}

/**
 * A storage buffer of 32-bit words filled front to back each frame, and
 * uploaded only when what was put differs from what it holds.
 */
class WordBuffer {
  buffer: Buffer;
  words: Uint32Array;
  floats: Float32Array;
  private changed = false;

  constructor(private readonly device: GPUDevice, private readonly label: string, words: number) {
    this.words = new Uint32Array(words);
    this.floats = new Float32Array(this.words.buffer);
    this.buffer = this.create();
  }

  /** Make room for `words`; true when that replaced the buffer. */
  reserve(words: number): boolean {
    if (words <= this.words.length) return false;
    let size = this.words.length;
    while (size < words) size *= 2;
    const old = this.words;
    this.words = new Uint32Array(size);
    this.words.set(old);
    this.floats = new Float32Array(this.words.buffer);
    this.buffer.dispose();
    this.buffer = this.create();
    this.changed = true;
    return true;
  }

  put(at: number, value: number): void {
    if (this.words[at] === value) return;
    this.words[at] = value;
    this.changed = true;
  }

  /** Upload the first `words`; `always` when they were written straight into the arrays. */
  upload(words: number, always = false): void {
    if (!this.changed && !always) return;
    this.changed = false;
    this.device.queue.writeBuffer(this.buffer.handle, 0, this.words.buffer, 0, words * 4);
  }

  private create(): Buffer {
    return new Buffer(this.device, { label: this.label, size: this.words.length * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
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
 * Dangly meshes are simulated in the same pass: their spring states share one
 * storage buffer, and each writes its shape into the same output.
 *
 * All jobs of a kind run in one dispatch (one per set of source buffers):
 * dispatches that write the same buffer wait for one another. A task list
 * gives each workgroup its job and first vertex.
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
  /** Each skinning dispatch's first task, a slot apart. */
  private batches: Buffer;
  private batchCapacity = 0;
  private batchFirst: number[] = [];
  private readonly skinJobs: WordBuffer;
  private readonly skinTasks: WordBuffer;
  /** This frame's distinct source groups and the workgroups each runs. */
  private readonly batchGroups: GPUBindGroup[] = [];
  private readonly batchTasks: number[] = [];
  /** The dynamic offset of the dispatch being recorded. */
  private readonly offset = new Uint32Array(1);
  /** Queued jobs: the first `queued`; the rest are kept to be filled again. */
  private readonly jobs: Job[] = [];
  private queued = 0;
  /** Dangly meshes queued this frame. */
  private readonly danglies: Dangly[] = [];
  readonly danglyPipeline: GPUComputePipeline;
  readonly danglyLayout: GPUBindGroupLayout;
  private readonly danglyJobs: WordBuffer;
  private readonly danglyTasks: WordBuffer;
  /** Every dangly mesh's vertices; ranges of vertices are handed out by `danglyRanges`. */
  private danglyState: Buffer;
  private readonly danglyRanges = new RangeAllocator(DANGLY_STATE_VERTICES);
  private readonly danglyFinalizer = new FinalizationRegistry<DanglyGpuState>((state) => this.danglyRanges.free(state.base, state.count));
  private danglyGroup: GPUBindGroup | null = null;
  private frame = 0;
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
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: 4 } },
        storage(1), storage(2), storage(3), storage(4), storage(5), storage(6, 'storage'), storage(7), storage(8),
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
        storage(0), storage(1, 'storage'), storage(2, 'storage'), storage(3),
      ],
    });
    this.danglyPipeline = device.createComputePipeline({
      label: 'dangly',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.danglyLayout] }),
      compute: { module: danglyShader.module, entryPoint: 'cs_main' },
    });
    this.skinJobs = new WordBuffer(device, 'skin-jobs', 16 * SKIN_JOB_WORDS);
    this.skinTasks = new WordBuffer(device, 'skin-tasks', 256);
    this.danglyJobs = new WordBuffer(device, 'dangly-jobs', 16 * DANGLY_JOB_WORDS);
    this.danglyTasks = new WordBuffer(device, 'dangly-tasks', 64);
    this.danglyState = this.createDanglyState();
    this.output = this.createOutput(1024);
    this.palette = this.createPalette(64);
    this.batches = this.createBatches(4);
  }

  get jobCount(): number {
    return this.queued + this.danglies.length;
  }

  reset(): void {
    this.queued = 0;
    this.danglies.length = 0;
    this.frame++;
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
    let state = dangly.gpuState as DanglyGpuState | null;
    if (state === null || state.owner !== this) dangly.gpuState = state = this.allocateDangly(dangly);
    // Drawn twice in a frame, it is stepped once and both draw the one shape.
    if (state.frame === this.frame) return state.outBase;
    state.frame = this.frame;
    state.outBase = this.vertexTotal;
    this.vertexTotal += dangly.vertexCount;
    this.danglies.push(dangly);
    return state.outBase;
  }

  /** Upload this frame's palettes and jobs and record a dispatch per kind and set of source buffers. */
  encode(encoder: GPUCommandEncoder, timestampWrites?: GPUComputePassTimestampWrites): void {
    if (this.jobCount === 0) return;
    this.ensureOutput(this.vertexTotal);
    if (this.queued) this.writeSkinJobs();
    const danglyGroups = this.danglies.length ? this.writeDanglyJobs() : 0;
    const pass = encoder.beginComputePass({ label: 'skin', timestampWrites });
    if (this.queued) {
      pass.setPipeline(this.pipeline);
      for (let i = 0; i < this.batchGroups.length; i++) {
        this.offset[0] = i * BATCH_STRIDE;
        pass.setBindGroup(0, this.batchGroups[i], this.offset, 0, 1);
        pass.dispatchWorkgroups(this.batchTasks[i]);
      }
    }
    if (danglyGroups) {
      pass.setPipeline(this.danglyPipeline);
      pass.setBindGroup(0, this.danglyBindGroup());
      pass.dispatchWorkgroups(danglyGroups);
    }
    pass.end();
  }

  /** Lay out the skinning jobs and their tasks, those with the same source buffers together. */
  private writeSkinJobs(): void {
    const { jobs, queued, skinJobs, skinTasks, batchGroups, batchTasks } = this;
    let total = 0;
    for (let i = 0; i < queued; i++) total += Math.ceil(jobs[i].vertexCount / WORKGROUP);
    const newJobs = skinJobs.reserve(queued * SKIN_JOB_WORDS), newTasks = skinTasks.reserve(total * 2);
    if (newJobs || newTasks) this.dropBindGroups();
    // More sets of buffers than ever before replaces what the groups hold: name them again.
    if (this.findBatches() > this.batchCapacity) {
      this.batches.dispose();
      this.batches = this.createBatches(batchGroups.length);
      this.findBatches();
    }
    let task = 0;
    for (let b = 0; b < batchGroups.length; b++) {
      const first = task;
      for (let i = 0; i < queued; i++) {
        const job = jobs[i];
        if (job.input.group !== batchGroups[b]) continue;
        const { streams, hasNormal } = job.input;
        const o = i * SKIN_JOB_WORDS;
        skinJobs.put(o, job.vertexCount); skinJobs.put(o + 1, job.paletteBase); skinJobs.put(o + 2, job.outBase); skinJobs.put(o + 3, hasNormal ? 1 : 0);
        for (let s = 0; s < 8; s++) skinJobs.put(o + 4 + s, streams[s]);
        task = putTasks(skinTasks, task, i, job.vertexCount);
      }
      batchTasks[b] = task - first;
      if (this.batchFirst[b] !== first) {
        this.batchFirst[b] = first;
        this.device.queue.writeBuffer(this.batches.handle, b * BATCH_STRIDE, new Uint32Array([first]));
      }
    }
    skinJobs.upload(queued * SKIN_JOB_WORDS);
    skinTasks.upload(total * 2);
    this.device.queue.writeBuffer(this.palette.handle, 0, this.paletteData.buffer, 0, this.paletteTotal * 64);
  }

  /** List the distinct bind groups of the queued jobs; returns how many. */
  private findBatches(): number {
    const groups = this.batchGroups;
    groups.length = 0;
    let last: GPUBindGroup | null = null;
    for (let i = 0; i < this.queued; i++) {
      const group = this.bindGroup(this.jobs[i].input);
      if (group === last) continue;
      last = group;
      if (!groups.includes(group)) groups.push(group);
    }
    return groups.length;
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
    this.skinJobs.buffer.dispose();
    this.skinTasks.buffer.dispose();
    this.danglyJobs.buffer.dispose();
    this.danglyTasks.buffer.dispose();
    this.danglyState.dispose();
    this.retired.forEach((buffer) => buffer.dispose());
    this.retired = [];
    this.previous?.dispose();
    this.views.release();
    this.output.dispose();
    this.palette.dispose();
    this.batches.dispose();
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
          { binding: 0, resource: { buffer: this.batches.handle, size: 4 } },
          ...sources.map((buffer, i) => ({ binding: i + 1, resource: { buffer: buffer.handle } })),
          { binding: 5, resource: { buffer: this.palette.handle } },
          { binding: 6, resource: { buffer: this.output.handle } },
          { binding: 7, resource: { buffer: this.skinJobs.buffer.handle } },
          { binding: 8, resource: { buffer: this.skinTasks.buffer.handle } },
        ],
      });
      this.bindGroups.set(key, group);
    }
    return group;
  }

  /**
   * Pack each dangly mesh's inputs, then mark it as holding until it is
   * stepped again. Returns the workgroups to run.
   */
  private writeDanglyJobs(): number {
    const { danglies, danglyJobs, danglyTasks } = this;
    let total = 0;
    for (const dangly of danglies) total += Math.ceil(dangly.vertexCount / WORKGROUP);
    const newJobs = danglyJobs.reserve(danglies.length * DANGLY_JOB_WORDS), newTasks = danglyTasks.reserve(total * 2);
    if (newJobs || newTasks) this.danglyGroup = null;
    const f32 = danglyJobs.floats;
    const u32 = danglyJobs.words;
    let task = 0;
    for (let i = 0; i < danglies.length; i++) {
      const dangly = danglies[i];
      const state = dangly.gpuState as DanglyGpuState;
      dangly.settleWind();
      const o = i * DANGLY_JOB_WORDS;
      u32[o] = dangly.vertexCount; u32[o + 1] = state.outBase; u32[o + 2] = dangly.mode; u32[o + 3] = state.base;
      const q = dangly.deltaQuaternion;
      f32[o + 4] = q.x; f32[o + 5] = q.y; f32[o + 6] = q.z; f32[o + 7] = q.w;
      f32[o + 8] = dangly.parentDelta.x; f32[o + 9] = dangly.parentDelta.y; f32[o + 10] = dangly.parentDelta.z; f32[o + 11] = dangly.dt;
      f32[o + 12] = dangly.wind.x; f32[o + 13] = dangly.wind.y; f32[o + 14] = dangly.wind.z; f32[o + 15] = 0;
      f32[o + 16] = dangly.displacement; f32[o + 17] = dangly.tightness; f32[o + 18] = dangly.period; f32[o + 19] = 0;
      dangly.mode = DanglyMode.Hold;
      task = putTasks(danglyTasks, task, i, dangly.vertexCount);
    }
    danglyJobs.upload(danglies.length * DANGLY_JOB_WORDS, true);
    danglyTasks.upload(total * 2);
    return total;
  }

  private danglyBindGroup(): GPUBindGroup {
    return this.danglyGroup ??= this.device.createBindGroup({
      label: 'dangly',
      layout: this.danglyLayout,
      entries: [
        { binding: 0, resource: { buffer: this.danglyJobs.buffer.handle } },
        { binding: 1, resource: { buffer: this.danglyState.handle } },
        { binding: 2, resource: { buffer: this.output.handle } },
        { binding: 3, resource: { buffer: this.danglyTasks.buffer.handle } },
      ],
    });
  }

  /** Give a dangly mesh its place in the state buffer, at rest. */
  private allocateDangly(dangly: Dangly): DanglyGpuState {
    const count = Math.max(1, dangly.vertexCount);
    let base = this.danglyRanges.allocate(count);
    if (base < 0) {
      this.growDanglyState(count);
      base = this.danglyRanges.allocate(count);
    }
    const data = dangly.initialState;
    if (data.byteLength) this.device.queue.writeBuffer(this.danglyState.handle, base * DANGLY_STATE_BYTES, data.buffer, data.byteOffset, data.byteLength);
    const state = new DanglyGpuState(this, base, count);
    this.danglyFinalizer.register(dangly, state, state);
    return state;
  }

  /** Give a disposed dangly mesh's place back. One nothing holds any more gives its own back (danglyFinalizer). */
  freeDangly(state: DanglyGpuState): void {
    if (this.danglyFinalizer.unregister(state)) this.danglyRanges.free(state.base, state.count);
  }

  /** A larger state buffer with the same shapes in it. */
  private growDanglyState(needed: number): void {
    const held = this.danglyRanges.capacity;
    let capacity = held;
    while (capacity - held < needed) capacity *= 2;
    const old = this.danglyState;
    this.danglyRanges.grow(capacity);
    this.danglyState = this.createDanglyState();
    this.danglyGroup = null;
    // Submitted now: the new mesh's rest shape is written after it.
    const encoder = this.device.createCommandEncoder({ label: 'dangly-state-grow' });
    encoder.copyBufferToBuffer(old.handle, 0, this.danglyState.handle, 0, held * DANGLY_STATE_BYTES);
    this.device.queue.submit([encoder.finish()]);
    old.dispose();
  }

  private createDanglyState(): Buffer {
    return new Buffer(this.device, { label: 'dangly-state', size: this.danglyRanges.capacity * DANGLY_STATE_BYTES, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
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

  private createOutput(vertices: number): Buffer {
    this.outputCapacity = vertices;
    this.dropBindGroups();
    this.danglyGroup = null;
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

  private createBatches(count: number): Buffer {
    this.batchCapacity = count;
    this.batchFirst = [];
    this.dropBindGroups();
    return new Buffer(this.device, { label: 'skin-batches', size: count * BATCH_STRIDE, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }
}

/** Split a job's vertices over workgroups, from task `at` on; returns the next free task. */
function putTasks(tasks: WordBuffer, at: number, job: number, vertexCount: number): number {
  for (let vertex = 0; vertex < vertexCount; vertex += WORKGROUP) {
    tasks.put(at * 2, job);
    tasks.put(at * 2 + 1, vertex);
    at++;
  }
  return at;
}
