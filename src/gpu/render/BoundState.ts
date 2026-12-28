type Encoder = GPURenderPassEncoder | GPURenderBundleEncoder;

interface State {
  pipeline: GPURenderPipeline | null;
  groups: (GPUBindGroup | null)[];
  vertexBuffers: (GPUBuffer | null)[];
  vertexOffsets: number[];
  index: GPUBuffer | null;
  indexFormat: GPUIndexFormat | null;
}

/**
 * Skips encoder calls that would rebind what is already bound: draws are
 * sorted by pipeline, so most of them reuse the last one's pipeline and buffers.
 *
 * State is kept per encoder. Only state set through this cache is tracked:
 * code that sets a pipeline, bind group or buffer on the same encoder some
 * other way, between draws, must call `forget(encoder)` afterwards.
 * `executeBundles` resets a pass's state, so call `forget` after it too
 * when draws follow on the same pass.
 */
export class BoundState {
  private readonly states = new WeakMap<Encoder, State>();

  /** The encoder used last and its state: draws come in runs on one encoder. */
  private lastEncoder: Encoder | null = null;
  private lastState: State | null = null;

  private state(encoder: Encoder): State {
    if (encoder === this.lastEncoder) return this.lastState!;
    let state = this.states.get(encoder);
    if (!state) {
      state = { pipeline: null, groups: [], vertexBuffers: [], vertexOffsets: [], index: null, indexFormat: null };
      this.states.set(encoder, state);
    }
    this.lastEncoder = encoder;
    this.lastState = state;
    return state;
  }

  forget(encoder: Encoder): void {
    this.states.delete(encoder);
    if (encoder === this.lastEncoder) this.lastEncoder = this.lastState = null;
  }

  setPipeline(encoder: Encoder, pipeline: GPURenderPipeline): void {
    const state = this.state(encoder);
    if (state.pipeline === pipeline) return;
    state.pipeline = pipeline;
    encoder.setPipeline(pipeline);
  }

  setBindGroup(encoder: Encoder, index: number, group: GPUBindGroup): void {
    const state = this.state(encoder);
    if (state.groups[index] === group) return;
    state.groups[index] = group;
    encoder.setBindGroup(index, group);
  }

  setVertexBuffer(encoder: Encoder, slot: number, buffer: GPUBuffer, offset = 0): void {
    const state = this.state(encoder);
    if (state.vertexBuffers[slot] === buffer && state.vertexOffsets[slot] === offset) return;
    state.vertexBuffers[slot] = buffer;
    state.vertexOffsets[slot] = offset;
    encoder.setVertexBuffer(slot, buffer, offset);
  }

  setIndexBuffer(encoder: Encoder, buffer: GPUBuffer, format: GPUIndexFormat): void {
    const state = this.state(encoder);
    if (state.index === buffer && state.indexFormat === format) return;
    state.index = buffer;
    state.indexFormat = format;
    encoder.setIndexBuffer(buffer, format);
  }
}
