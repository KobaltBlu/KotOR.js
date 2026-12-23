import { BufferUsage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import depthOfFieldSource from "@engine/render/gpu/shaders/odysseyDepthOfField.wgsl";

/** What the lens does this frame. */
export interface DepthOfFieldState {
  /** Distance in focus, in metres straight ahead of the camera. */
  distance: number;
  /** Metres of depth that stay sharp around it. */
  range: number;
  /** How strong the blur is, 0 to 1. */
  amount: number;
}

/** Blur radius at full strength, as a share of the picture's height. */
export const DEPTH_OF_FIELD_RADIUS = 0.03;

/**
 * The uniform block (see odysseyDepthOfField.wgsl). `projection` is the
 * camera's matrix, column by column: its depth terms turn a depth back into a
 * distance, whichever way round the depth runs.
 */
export function writeDepthOfFieldParams(out: Float32Array, state: DepthOfFieldState, projection: ArrayLike<number>, height: number): void {
  out.set([
    projection[10], projection[14], Math.max(0.01, state.distance), Math.max(0, state.range) / 2,
    Math.max(0, Math.min(1, state.amount)) * DEPTH_OF_FIELD_RADIUS * height, 0, 0, 0,
  ]);
}

const LAYER_FORMAT: GPUTextureFormat = 'rgba16float';

/**
 * Depth of field over the lit scene, before the speed blur, bloom and tone
 * mapping, as light through a lens would be. Set `state` every frame; nothing
 * runs without one. It needs the opaque scene depth, so whatever is
 * see-through (glass, particles) blurs with what is behind it.
 */
export class GpuDepthOfField implements PostEffect {
  readonly stage = 'scene' as const;
  enabled = false;
  private current: DepthOfFieldState | null = null;
  private projection: ArrayLike<number> = [];
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(8);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private copy: Texture | null = null;
  private half: Texture | null = null;
  /** Far and near, as gathered and then as filled. */
  private layers: Texture[] = [];

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'odyssey-depth-of-field', code: depthOfFieldSource });
    this.sampler = device.createSampler({ label: 'depth-of-field', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.params = device.createBuffer({ label: 'depth-of-field', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get state(): DepthOfFieldState | null { return this.current; }

  /** What this frame's lens does (null for none), and the matrix of the camera it is on. */
  set(state: DepthOfFieldState | null, projection: ArrayLike<number> = this.projection): void {
    this.current = state;
    this.projection = projection;
    this.enabled = !!state && state.amount > 1e-3;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    if (!this.current || !target.depth) return;
    const { width, height } = target.color;
    this.ensureTargets(width, height, target.format);
    writeDepthOfFieldParams(this.data, this.current, this.projection, height);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.copy!.handle }, [width, height]);

    const params: GPUBindGroupEntry = { binding: 0, resource: { buffer: this.params } };
    const sampler: GPUBindGroupEntry = { binding: 1, resource: this.sampler };
    const view = (binding: number, texture: Texture): GPUBindGroupEntry => ({ binding, resource: texture.createView() });
    const [far, near, farFilled, nearFilled] = this.layers;
    const layers = [LAYER_FORMAT, LAYER_FORMAT];
    this.draw(encoder, 'prepare', [LAYER_FORMAT], [this.half!], [params, view(2, target.depth), view(3, this.copy!)]);
    this.draw(encoder, 'gather', layers, [far, near], [params, sampler, view(3, this.half!)]);
    this.draw(encoder, 'fill', layers, [farFilled, nearFilled], [params, sampler, view(4, far), view(5, near)]);
    this.draw(encoder, 'composite', [target.format], [target.color], [params, sampler, view(2, target.depth), view(3, this.copy!), view(4, farFilled), view(5, nearFilled)]);
  }

  dispose(): void {
    this.disposeTargets();
    this.params.destroy();
  }

  private draw(encoder: GPUCommandEncoder, stage: string, formats: GPUTextureFormat[], targets: Texture[], entries: GPUBindGroupEntry[]): void {
    const pipeline = this.pipeline(stage, formats);
    const pass = encoder.beginRenderPass({
      label: `depth-of-field-${stage}`,
      colorAttachments: targets.map((t) => ({ view: t.createView(), loadOp: 'clear' as const, clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' as const })),
    });
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.device.createBindGroup({ label: `depth-of-field-${stage}`, layout: pipeline.getBindGroupLayout(0), entries }));
    pass.draw(3);
    pass.end();
  }

  private ensureTargets(width: number, height: number, format: GPUTextureFormat): void {
    if (this.copy && this.copy.width === width && this.copy.height === height && this.copy.handle.format === format) return;
    this.disposeTargets();
    this.copy = new Texture(this.device, { label: 'dof-scene', size: [width, height], format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    const half = (label: string) => new Texture(this.device, {
      label, size: [Math.max(1, Math.ceil(width / 2)), Math.max(1, Math.ceil(height / 2))], format: LAYER_FORMAT, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT,
    });
    this.half = half('dof-half');
    this.layers = ['dof-far', 'dof-near', 'dof-far-filled', 'dof-near-filled'].map(half);
  }

  private disposeTargets(): void {
    for (const texture of [this.copy, this.half, ...this.layers]) texture?.dispose();
    this.copy = this.half = null;
    this.layers = [];
  }

  private pipeline(stage: string, formats: GPUTextureFormat[]): GPURenderPipeline {
    const key = `${stage}|${formats.join()}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `depth-of-field-${stage}`,
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: stage, targets: formats.map((format) => ({ format })) },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
