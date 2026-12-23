import { BufferUsage, ShaderStage, Texture, TextureUsage, ViewHistory, type TwoViews, type PostEffect, type PostEffectTarget } from "@gpu";
import speedBlurSource from "@engine/render/gpu/shaders/odysseySpeedBlur.wgsl";

/** History buffer size (the 128² pbuffer); upsampling it is what smears. */
export const SPEED_BLUR_HISTORY_SIZE = 128;
/** Default accumulation ratio (AurSetSpeedBlurRatio). */
export const SPEED_BLUR_DEFAULT_RATIO = 0.75;

/**
 * Odyssey speed blur (Force Speed, swoop races) as the first scene-stage
 * post effect: each frame mixes with the soft 128² history by `ratio`, then
 * is copied back down into it. The first frame after enabling only seeds the
 * history; disabling drops it.
 */
export class GpuSpeedBlur implements PostEffect, TwoViews {
  readonly stage = 'scene' as const;
  ratio = SPEED_BLUR_DEFAULT_RATIO;
  private active = false;
  private hasHistory = false;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly paramData = new Float32Array(4);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private history: Texture | null = null;
  private copy: Texture | null = null;
  private mixGroup: GPUBindGroup | null = null;
  private historyGroup: GPUBindGroup | null = null;
  private generation = -1;
  readonly views = new ViewHistory(this, () => ({ history: null, copy: null, mixGroup: null, historyGroup: null, generation: -1, hasHistory: false }));

  constructor(private readonly device: GPUDevice) {
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
    this.layout = device.createBindGroupLayout({
      label: 'speed-blur',
      entries: [
        texture(0), texture(1),
        { binding: 2, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 3, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'speed-blur', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-speed-blur', code: speedBlurSource });
    this.sampler = device.createSampler({ label: 'speed-blur', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.params = device.createBuffer({ label: 'speed-blur', size: this.paramData.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get enabled(): boolean {
    return this.active;
  }

  /** Turn the blur on or off; turning it off forgets the history. */
  set enabled(value: boolean) {
    if (!value) this.hasHistory = false;
    this.active = value;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    this.ensureTargets(target);
    if (this.hasHistory) {
      this.paramData[0] = this.ratio;
      this.device.queue.writeBuffer(this.params, 0, this.paramData);
      encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.copy!.handle }, [target.color.width, target.color.height]);
      this.draw(encoder, target.color, target.format, 'mix_frames', this.mixGroup!);
    }
    this.draw(encoder, this.history!, target.format, 'copy_frame', this.historyGroup!);
    this.hasHistory = true;
  }

  dispose(): void {
    this.history?.dispose();
    this.copy?.dispose();
    this.views.release();
    this.params.destroy();
  }

  private draw(encoder: GPUCommandEncoder, dst: Texture, format: GPUTextureFormat, entryPoint: string, group: GPUBindGroup): void {
    const pass = encoder.beginRenderPass({
      label: `speed-blur-${entryPoint}`,
      colorAttachments: [{ view: dst.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(entryPoint, format));
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
  }

  /** History and scene copy in the scene's format; bind groups follow the scene target. */
  private ensureTargets(target: PostEffectTarget): void {
    const { width, height } = target.color;
    if (!this.history || this.history.handle.format !== target.format) {
      this.history?.dispose();
      this.history = new Texture(this.device, {
        label: 'speed-blur-history',
        size: [SPEED_BLUR_HISTORY_SIZE, SPEED_BLUR_HISTORY_SIZE],
        format: target.format,
        usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
      });
      this.hasHistory = false;
      this.generation = -1;
    }
    if (!this.copy || this.copy.width !== width || this.copy.height !== height || this.copy.handle.format !== target.format) {
      this.copy?.dispose();
      this.copy = new Texture(this.device, { label: 'speed-blur-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
      this.generation = -1;
    }
    if (this.generation === target.generation) return;
    this.generation = target.generation;
    const group = (current: Texture, previous: Texture) => this.device.createBindGroup({
      label: 'speed-blur',
      layout: this.layout,
      entries: [
        { binding: 0, resource: current.createView() },
        { binding: 1, resource: previous.createView() },
        { binding: 2, resource: this.sampler },
        { binding: 3, resource: { buffer: this.params } },
      ],
    });
    this.mixGroup = group(this.copy, this.history);
    // The history pass samples only binding 0; binding 1 just has to be something other than the history.
    this.historyGroup = group(target.color, this.copy);
  }

  private pipeline(entryPoint: string, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${entryPoint}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `speed-blur-${entryPoint}`,
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint, targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
