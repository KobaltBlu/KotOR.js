import { Buffer } from '../core/Buffer';
import { BufferUsage, ShaderStage } from '../core/constants';
import { Shader } from '../core/Shader';
import type { GPULogger } from '../core/logger';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import { shaderSources } from '../shaders';

/** u32s per indirect draw (drawIndexedIndirect layout; drawIndirect uses the first 4). */
export const INDIRECT_ARGS_U32 = 5;
export const INDIRECT_ARGS_BYTES = INDIRECT_ARGS_U32 * 4;

/**
 * Frustum-culls dynamic draws on the GPU. Each frame the renderer fills the
 * draw list (object index + indirect args with instanceCount 1); the compute
 * pass zeroes instanceCount for draws whose object's bounding sphere is
 * outside the frustum, and the forward pass issues the draws indirectly.
 */
export class GpuCuller {
  readonly pipeline: GPUComputePipeline;
  readonly groupLayout: GPUBindGroupLayout;
  private paramsBuffer: Buffer;
  private objectsBuffer: Buffer;
  argsBuffer: Buffer;
  private capacity = 0;
  private bindGroup: GPUBindGroup | null = null;
  private drawObjects = new Uint32Array(0);
  private drawArgs = new Uint32Array(0);
  count = 0;

  constructor(readonly device: GPUDevice, composer: ShaderComposer, frameGroupLayout: GPUBindGroupLayout, logger: GPULogger) {
    const shader = new Shader(device, composer.compose(shaderSources.cull), 'cull');
    void shader.check(logger);
    this.groupLayout = device.createBindGroupLayout({
      label: 'cull',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform' } },
        { binding: 1, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.pipeline = device.createComputePipeline({
      label: 'cull',
      layout: device.createPipelineLayout({ bindGroupLayouts: [frameGroupLayout, this.groupLayout] }),
      compute: { module: shader.module, entryPoint: 'cs_main' },
    });
    this.paramsBuffer = new Buffer(device, { label: 'cull-params', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.objectsBuffer = new Buffer(device, { label: 'cull-objects', size: 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.argsBuffer = new Buffer(device, { label: 'cull-args', size: INDIRECT_ARGS_BYTES, usage: BufferUsage.STORAGE | BufferUsage.INDIRECT | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
    this.ensureCapacity(256);
  }

  /** Start a frame's draw list. */
  reset(): void {
    this.count = 0;
  }

  /** Append a draw; returns its index (byte offset = index * INDIRECT_ARGS_BYTES). */
  add(objectIndex: number, indexed: boolean, count: number, first: number, baseVertex = 0): number {
    const i = this.count++;
    if (i >= this.capacity) this.ensureCapacity(i + 1);
    this.drawObjects[i] = objectIndex;
    const a = i * INDIRECT_ARGS_U32;
    const args = this.drawArgs;
    if (indexed) {
      args[a] = count; args[a + 1] = 1; args[a + 2] = first; args[a + 3] = baseVertex; args[a + 4] = objectIndex;
    } else {
      args[a] = count; args[a + 1] = 1; args[a + 2] = first; args[a + 3] = objectIndex; args[a + 4] = 0;
    }
    return i;
  }

  private readonly params = new Uint32Array(4);

  /** Upload this frame's draws and record the cull dispatch. */
  encode(encoder: GPUCommandEncoder, frameBindGroup: GPUBindGroup, timestampWrites?: GPUComputePassTimestampWrites): void {
    if (this.count === 0) return;
    const queue = this.device.queue;
    this.params[0] = this.count;
    queue.writeBuffer(this.paramsBuffer.handle, 0, this.params);
    queue.writeBuffer(this.objectsBuffer.handle, 0, this.drawObjects.buffer, 0, this.count * 4);
    queue.writeBuffer(this.argsBuffer.handle, 0, this.drawArgs.buffer, 0, this.count * INDIRECT_ARGS_BYTES);
    const pass = encoder.beginComputePass({ label: 'cull', timestampWrites });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, frameBindGroup);
    pass.setBindGroup(1, this.bindGroup!);
    pass.dispatchWorkgroups(Math.ceil(this.count / 64));
    pass.end();
  }

  dispose(): void {
    this.paramsBuffer.dispose();
    this.objectsBuffer.dispose();
    this.argsBuffer.dispose();
  }

  private ensureCapacity(count: number): void {
    if (count <= this.capacity) return;
    let capacity = Math.max(1, this.capacity);
    while (capacity < count) capacity *= 2;
    const objects = new Uint32Array(capacity);
    objects.set(this.drawObjects);
    const args = new Uint32Array(capacity * INDIRECT_ARGS_U32);
    args.set(this.drawArgs);
    this.drawObjects = objects;
    this.drawArgs = args;
    this.objectsBuffer.dispose();
    this.argsBuffer.dispose();
    this.objectsBuffer = new Buffer(this.device, { label: 'cull-objects', size: capacity * 4, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.argsBuffer = new Buffer(this.device, { label: 'cull-args', size: capacity * INDIRECT_ARGS_BYTES, usage: BufferUsage.STORAGE | BufferUsage.INDIRECT | BufferUsage.COPY_DST | BufferUsage.COPY_SRC });
    this.capacity = capacity;
    this.bindGroup = this.device.createBindGroup({
      label: 'cull',
      layout: this.groupLayout,
      entries: [
        { binding: 0, resource: { buffer: this.paramsBuffer.handle } },
        { binding: 1, resource: { buffer: this.objectsBuffer.handle } },
        { binding: 2, resource: { buffer: this.argsBuffer.handle } },
      ],
    });
  }
}
