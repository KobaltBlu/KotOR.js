import { BufferUsage, ShaderStage, coveringPass, type Texture, type PostEffect, type PostEffectTarget } from "@gpu";
import chromaticAberrationSource from "@engine/render/gpu/shaders/odysseyChromaticAberration.wgsl";

/** How far the colours part in the corners at an amount of 1, as a share of the way there from the middle. */
export const ABERRATION_REACH = 0.015;
/** The Chromatic Aberration option at a strength of 1. */
export const ABERRATION_LOOK = 0.3;

/** The uniform block (see odysseyChromaticAberration.wgsl). Without a split, `before` shows nowhere. */
export function writeAberrationParams(out: Float32Array, shown: number, before: number, split: number | null): void {
  out.set([Math.max(0, shown) * ABERRATION_REACH, Math.max(0, before) * ABERRATION_REACH, split ?? 0, 0]);
}

/**
 * The colour fringes of a lens, growing toward the corners, for the Chromatic
 * Aberration option and the machinima filters' colour fringe. Set the amounts
 * every frame; nothing runs while they are zero.
 *
 * @file GpuChromaticAberration.ts
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GpuChromaticAberration implements PostEffect {
  readonly stage = 'scene' as const;
  private shown = 0;
  private before = 0;
  private split: number | null = null;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(4);
  private readonly drawInto = coveringPass('chromatic-aberration');
  private readonly pipelines = new Map<GPUTextureFormat, GPURenderPipeline>();
  /** By the texture the scene is read from. */
  private readonly groups = new WeakMap<Texture, GPUBindGroup>();

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'chromatic-aberration',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'chromatic-aberration', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-chromatic-aberration', code: chromaticAberrationSource });
    this.sampler = device.createSampler({ label: 'chromatic-aberration', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.params = device.createBuffer({ label: 'chromatic-aberration', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get enabled(): boolean {
    return Math.max(this.shown, this.before) > 1e-3;
  }

  /** How much to show, and `before` left of `split` (0 to 1 across the picture), to compare the two. */
  set(shown: number, before = 0, split: number | null = null): void {
    this.shown = shown;
    this.before = split === null ? 0 : before;
    this.split = split;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    writeAberrationParams(this.data, this.shown, this.before, this.split);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const group = this.group(target.replace());
    const pass = encoder.beginRenderPass(this.drawInto.into(target.color.createView()));
    pass.setPipeline(this.pipeline(target.format));
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
  }

  dispose(): void {
    this.params.destroy();
  }

  private group(scene: Texture): GPUBindGroup {
    let group = this.groups.get(scene);
    if (group) return group;
    group = this.device.createBindGroup({
      label: 'chromatic-aberration',
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: this.params } },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: scene.createView() },
      ],
    });
    this.groups.set(scene, group);
    return group;
  }

  private pipeline(format: GPUTextureFormat): GPURenderPipeline {
    let pipeline = this.pipelines.get(format);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'chromatic-aberration',
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(format, pipeline);
    }
    return pipeline;
  }
}
