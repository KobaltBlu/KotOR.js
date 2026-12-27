import { BufferUsage, ShaderStage, overlayingPass, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import { ODYSSEY_BLOOM_FILTER_MULTIPLIER, ODYSSEY_BLOOM_KERNEL_5X5 } from "@engine/render/shaders/pass/FrameBufferEffectGates";
import bloomSource from "@engine/render/gpu/shaders/odysseyBloom.wgsl";
import bloomCompositeSource from "@engine/render/gpu/shaders/odysseyBloomComposite.wgsl";

/** Bright-extract target size (the 512² pbuffer). */
export const BLOOM_EXTRACT_SIZE = 512;
/** The bright parts are halved down to the last of these before they spread. */
export const BLOOM_SHRINK_SIZES = [256, 128, 64] as const;
/** Size of the spread result; the kernel steps in texels of the smallest copy. */
export const BLOOM_SIZE = 256;

/** The bloom compute source with the 5×5 kernel written in. */
export function bloomShaderSource(kernel: readonly number[] = ODYSSEY_BLOOM_KERNEL_5X5): string {
  if (kernel.length !== 25) throw new Error(`bloom kernel needs 25 weights, got ${kernel.length}`);
  return bloomSource.replace('BLOOM_KERNEL', kernel.map((w) => w.toFixed(6)).join(', '));
}

/**
 * Odyssey convolution bloom as a scene-stage post effect: compute passes
 * bright-extract the scene into 512², shrink it to 64² in three steps and
 * spread that with the 5×5 bloom kernel, so the glow reaches two 64ths of the
 * screen from a bright spot; a full-screen draw adds it back over the scene at
 * the bloom filter multiplier (0.35). Runs before force distortion.
 */
export class GpuBloom implements PostEffect {
  readonly stage = 'scene' as const;
  enabled = true;
  private readonly extractTexture: Texture;
  private readonly shrunkTextures: Texture[];
  private readonly bloomTexture: Texture;
  private readonly sampler: GPUSampler;
  /** Shared by the compute steps: source texture, linear sampler, storage destination. */
  private readonly computeLayout: GPUBindGroupLayout;
  private readonly extractPipeline: GPUComputePipeline;
  private readonly downsamplePipeline: GPUComputePipeline;
  private readonly spreadPipeline: GPUComputePipeline;
  private readonly compositeModule: GPUShaderModule;
  private readonly viewport: GPUBuffer;
  private readonly drawInto = overlayingPass('bloom-composite');
  private readonly downsampleGroups: GPUBindGroup[];
  private readonly spreadGroup: GPUBindGroup;
  private compositePipeline: GPURenderPipeline | null = null;
  private compositeFormat: GPUTextureFormat | null = null;
  private compositeGroup: GPUBindGroup | null = null;
  /** By the texture the scene is in. */
  private readonly extractGroups = new WeakMap<Texture, GPUBindGroup>();
  private generation = -1;

  constructor(private readonly device: GPUDevice) {
    const storage = TextureUsage.STORAGE_BINDING | TextureUsage.TEXTURE_BINDING;
    const target = (label: string, size: number) => new Texture(device, { label, size: [size, size], format: 'rgba8unorm', usage: storage });
    this.extractTexture = target('bloom-extract', BLOOM_EXTRACT_SIZE);
    this.shrunkTextures = BLOOM_SHRINK_SIZES.map((size) => target(`bloom-${size}`, size));
    this.bloomTexture = target('bloom', BLOOM_SIZE);
    this.sampler = device.createSampler({ label: 'bloom', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.computeLayout = device.createBindGroupLayout({
      label: 'bloom',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, texture: { sampleType: 'float' } },
        { binding: 1, visibility: ShaderStage.COMPUTE, sampler: { type: 'filtering' } },
        { binding: 2, visibility: ShaderStage.COMPUTE, storageTexture: { access: 'write-only', format: 'rgba8unorm' } },
      ],
    });
    const layout = device.createPipelineLayout({ label: 'bloom', bindGroupLayouts: [this.computeLayout] });
    const module = device.createShaderModule({ label: 'odyssey-bloom', code: bloomShaderSource() });
    const compute = (entryPoint: string) => device.createComputePipeline({ label: `bloom-${entryPoint}`, layout, compute: { module, entryPoint } });
    this.extractPipeline = compute('extract');
    this.downsamplePipeline = compute('downsample');
    this.spreadPipeline = compute('spread');
    this.compositeModule = device.createShaderModule({ label: 'odyssey-bloom-composite', code: bloomCompositeSource });
    this.viewport = device.createBuffer({ label: 'bloom-viewport', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.downsampleGroups = this.shrunkTextures.map((texture, i) => this.computeGroup(i ? this.shrunkTextures[i - 1] : this.extractTexture, texture));
    this.spreadGroup = this.computeGroup(this.shrunkTextures[this.shrunkTextures.length - 1], this.bloomTexture);
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const pipeline = this.ensureComposite(target.format);
    let extractGroup = this.extractGroups.get(target.color);
    if (!extractGroup) this.extractGroups.set(target.color, extractGroup = this.computeGroup(target.color, this.extractTexture));
    if (this.generation !== target.generation) {
      this.generation = target.generation;
      this.device.queue.writeBuffer(this.viewport, 0, new Float32Array([target.color.width, target.color.height, 0, 0]));
    }

    const pass = encoder.beginComputePass({ label: 'bloom' });
    const dispatch = (pipeline: GPUComputePipeline, group: GPUBindGroup, size: number) => {
      pass.setPipeline(pipeline);
      pass.setBindGroup(0, group);
      pass.dispatchWorkgroups(Math.ceil(size / 8), Math.ceil(size / 8));
    };
    dispatch(this.extractPipeline, extractGroup, BLOOM_EXTRACT_SIZE);
    this.downsampleGroups.forEach((group, i) => dispatch(this.downsamplePipeline, group, BLOOM_SHRINK_SIZES[i]));
    dispatch(this.spreadPipeline, this.spreadGroup, BLOOM_SIZE);
    pass.end();

    const composite = encoder.beginRenderPass(this.drawInto.into(target.color.createView()));
    composite.setPipeline(pipeline);
    composite.setBindGroup(0, this.compositeGroup!);
    composite.draw(3);
    composite.end();
  }

  dispose(): void {
    this.extractTexture.dispose();
    for (const texture of this.shrunkTextures) texture.dispose();
    this.bloomTexture.dispose();
    this.viewport.destroy();
  }

  private computeGroup(src: Texture, dst: Texture): GPUBindGroup {
    return this.device.createBindGroup({
      label: 'bloom',
      layout: this.computeLayout,
      entries: [
        { binding: 0, resource: src.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: dst.createView() },
      ],
    });
  }

  private ensureComposite(format: GPUTextureFormat): GPURenderPipeline {
    if (this.compositePipeline && this.compositeFormat === format) return this.compositePipeline;
    this.compositeFormat = format;
    this.compositePipeline = this.device.createRenderPipeline({
      label: 'bloom-composite',
      layout: 'auto',
      vertex: { module: this.compositeModule, entryPoint: 'vs_main' },
      fragment: {
        module: this.compositeModule,
        entryPoint: 'fs_main',
        constants: { STRENGTH: ODYSSEY_BLOOM_FILTER_MULTIPLIER },
        targets: [{
          format,
          blend: {
            color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
            alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
          },
        }],
      },
      primitive: { topology: 'triangle-list' },
    });
    this.compositeGroup = this.device.createBindGroup({
      label: 'bloom-composite',
      layout: this.compositePipeline.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: this.bloomTexture.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: { buffer: this.viewport } },
      ],
    });
    return this.compositePipeline;
  }
}
