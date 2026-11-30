import type { GPULogger } from './logger';

type Entry<T> = { state: 'pending' } | { state: 'ready'; pipeline: T } | { state: 'failed'; error: unknown };

/**
 * Pipelines keyed by what changes the compiled pipeline: shader, vertex
 * layout, render state and target formats. Never key on material revision:
 * uniform/texture changes don't need a new pipeline.
 *
 * `request*` compiles asynchronously and returns undefined until the pipeline
 * is ready, so the renderer can skip a draw for a frame instead of stalling.
 * `get*Sync` compiles synchronously for one-off/internal pipelines.
 */
export class PipelineCache {
  private readonly render = new Map<string, Entry<GPURenderPipeline>>();
  private readonly compute = new Map<string, Entry<GPUComputePipeline>>();
  /** Pipelines still compiling. */
  pendingCount = 0;

  constructor(readonly device: GPUDevice, readonly logger?: GPULogger) {}

  requestRender(key: string, descriptor: () => GPURenderPipelineDescriptor): GPURenderPipeline | undefined {
    return this.request(this.render, key, () => this.device.createRenderPipelineAsync(descriptor()));
  }

  requestCompute(key: string, descriptor: () => GPUComputePipelineDescriptor): GPUComputePipeline | undefined {
    return this.request(this.compute, key, () => this.device.createComputePipelineAsync(descriptor()));
  }

  getRenderSync(key: string, descriptor: () => GPURenderPipelineDescriptor): GPURenderPipeline {
    const entry = this.render.get(key);
    if (entry?.state === 'ready') return entry.pipeline;
    const pipeline = this.device.createRenderPipeline(descriptor());
    this.render.set(key, { state: 'ready', pipeline });
    return pipeline;
  }

  getComputeSync(key: string, descriptor: () => GPUComputePipelineDescriptor): GPUComputePipeline {
    const entry = this.compute.get(key);
    if (entry?.state === 'ready') return entry.pipeline;
    const pipeline = this.device.createComputePipeline(descriptor());
    this.compute.set(key, { state: 'ready', pipeline });
    return pipeline;
  }

  /** Resolves once every pipeline requested so far has finished compiling. */
  async whenIdle(): Promise<void> {
    while (this.pendingCount > 0) await new Promise((r) => setTimeout(r, 0));
  }

  /** Compile state of a requested render or compute pipeline. */
  status(key: string): 'pending' | 'ready' | 'failed' | undefined {
    return (this.render.get(key) ?? this.compute.get(key))?.state;
  }

  get size(): number {
    return this.render.size + this.compute.size;
  }

  clear(): void {
    this.render.clear();
    this.compute.clear();
  }

  private request<T>(map: Map<string, Entry<T>>, key: string, create: () => Promise<T>): T | undefined {
    const entry = map.get(key);
    if (entry) return entry.state === 'ready' ? entry.pipeline : undefined;
    map.set(key, { state: 'pending' });
    this.pendingCount++;
    create().then(
      (pipeline) => { map.set(key, { state: 'ready', pipeline }); },
      (error) => {
        map.set(key, { state: 'failed', error });
        this.logger?.error(`pipeline ${key} failed to compile`, error);
      },
    ).finally(() => { this.pendingCount--; });
    return undefined;
  }
}
