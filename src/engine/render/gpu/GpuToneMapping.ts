import { Texture, TextureUsage, ShaderStage, ViewHistory, type TwoViews, type PostEffect, type PostEffectTarget } from "@gpu";
import toneMappingSource from "@engine/render/gpu/shaders/odysseyToneMapping.wgsl";

export enum ToneMappingMode {
  None = 0,
  Neutral = 1,
  Filmic = 2,
}

/**
 * The average (linear) scene luminance auto exposure aims for: a well-lit
 * interior of the original game measures around 0.07-0.1.
 */
export const EXPOSURE_KEY = 0.07;
/** How far toward the key it adapts (exposure = (key / average) ^ strength). */
export const EXPOSURE_STRENGTH = 0.5;
/** Auto exposure stays within this range, so authored darkness stays dark. */
export const EXPOSURE_MIN = 0.7;
export const EXPOSURE_MAX = 1.5;
/** Adaptation rates (per second): eyes open to the dark slower than they close to the light. */
export const EXPOSURE_BRIGHTEN_SPEED = 1.2;
export const EXPOSURE_DARKEN_SPEED = 2.5;

/**
 * Tone mapping and auto exposure (Enhanced Graphics), a scene post effect
 * after bloom and lens flares: auto exposure measures the scene and eases
 * an exposure toward it on the GPU, then the scene is exposed and tone
 * mapped in place.
 */
export class GpuToneMapping implements PostEffect, TwoViews {
  readonly stage = 'scene' as const;
  enabled = false;
  mode = ToneMappingMode.None;
  autoExposure = false;
  /** Seconds since the last frame, for adaptation. */
  delta = 0;

  private readonly groupLayout: GPUBindGroupLayout;
  private readonly layout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  /** The exposure eased to so far. */
  private state: GPUBuffer;
  private readonly uniforms: GPUBuffer;
  private readonly data = new Float32Array(12);
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  private exposurePipeline: GPUComputePipeline | null = null;
  private copy: Texture | null = null;
  private group: GPUBindGroup | null = null;
  private resetPending = true;
  readonly views: ViewHistory;

  constructor(private readonly device: GPUDevice) {
    this.groupLayout = device.createBindGroupLayout({
      label: 'tone-mapping',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT | ShaderStage.COMPUTE, texture: { sampleType: 'unfilterable-float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT | ShaderStage.COMPUTE, buffer: { type: 'storage' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT | ShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      ],
    });
    this.layout = device.createPipelineLayout({ label: 'tone-mapping', bindGroupLayouts: [this.groupLayout] });
    this.module = device.createShaderModule({ label: 'odyssey-tone-mapping', code: toneMappingSource });
    const exposure = () => device.createBuffer({ label: 'exposure-state', size: 16, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    this.state = exposure();
    this.views = new ViewHistory(this, () => ({ copy: null, group: null, state: exposure(), resetPending: true }));
    this.uniforms = device.createBuffer({ label: 'tone-mapping', size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  }

  /** On while either part is. */
  apply(mode: ToneMappingMode, autoExposure: boolean): void {
    if (autoExposure && !this.autoExposure) this.resetPending = true;
    this.mode = mode;
    this.autoExposure = autoExposure;
    this.enabled = mode !== ToneMappingMode.None || autoExposure;
  }

  /** Measure afresh, without easing from the last exposure (new area, cut). */
  reset(): void {
    this.resetPending = true;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const { width, height } = target.color;
    if (!this.copy || this.copy.width !== width || this.copy.height !== height || this.copy.handle.format !== target.format) {
      this.copy?.dispose();
      this.copy = new Texture(this.device, { label: 'tone-mapping-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
      this.group = this.device.createBindGroup({
        label: 'tone-mapping',
        layout: this.groupLayout,
        entries: [
          { binding: 0, resource: this.copy.createView() },
          { binding: 1, resource: { buffer: this.state } },
          { binding: 2, resource: { buffer: this.uniforms } },
        ],
      });
    }
    if (this.resetPending) {
      this.device.queue.writeBuffer(this.state, 0, new Float32Array([-1, 0, 0, 0]));
      this.resetPending = false;
    }
    const d = this.data;
    d[0] = this.mode; d[1] = this.autoExposure ? 1 : 0; d[2] = Math.min(this.delta, 0.25); d[3] = EXPOSURE_KEY;
    d[4] = EXPOSURE_MIN; d[5] = EXPOSURE_MAX; d[6] = EXPOSURE_BRIGHTEN_SPEED; d[7] = EXPOSURE_DARKEN_SPEED;
    d[8] = EXPOSURE_STRENGTH;
    this.device.queue.writeBuffer(this.uniforms, 0, d);

    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: this.copy.handle }, [width, height]);
    if (this.autoExposure) {
      const compute = encoder.beginComputePass({ label: 'auto-exposure' });
      compute.setPipeline(this.exposurePipeline ??= this.device.createComputePipeline({
        label: 'auto-exposure',
        layout: this.layout,
        compute: { module: this.module, entryPoint: 'cs_exposure' },
      }));
      compute.setBindGroup(0, this.group!);
      compute.dispatchWorkgroups(1);
      compute.end();
    }
    const pass = encoder.beginRenderPass({
      label: 'tone-mapping',
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }

  dispose(): void {
    this.copy?.dispose();
    this.views.release();
    this.state.destroy();
    this.uniforms.destroy();
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'tone-mapping',
        layout: this.layout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_tonemap', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
