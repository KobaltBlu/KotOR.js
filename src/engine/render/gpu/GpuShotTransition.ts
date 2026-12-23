import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import transitionSource from "@engine/render/gpu/shaders/odysseyShotTransition.wgsl";

export type ShotTransitionKind = 'dissolve' | 'dip' | 'wipe' | 'push';

/** A transition as one frame shows it. */
export interface ShotTransitionState {
  kind: ShotTransitionKind;
  /** How far along it is, 0 to 1. A dip starts and ends with none of its colour. */
  progress: number;
  /** The way the new shot travels (wipe, push): one of x and y is 1 or -1. */
  travel: readonly [number, number];
  /** The colour of a dip, 0-1 RGB. */
  color: readonly [number, number, number];
}

/** How soft a wipe's edge is, as a part of the picture. */
export const WIPE_SOFTNESS = 0.02;

/** How much of its colour a dip shows: all of it half way. */
export function dipAmount(progress: number): number {
  return 1 - Math.abs(2 * Math.max(0, Math.min(1, progress)) - 1);
}

/** The uniform block (see odysseyShotTransition.wgsl). */
export function writeShotTransitionParams(out: Float32Array, state: ShotTransitionState): void {
  const progress = Math.max(0, Math.min(1, state.progress));
  out.set([progress, WIPE_SOFTNESS, 0, 0, state.travel[0], state.travel[1], 0, 0, ...state.color, dipAmount(progress)]);
}

/**
 * The transition between two machinima shots, as a final-stage post effect on
 * the finished scene. The frame draws the old shot first, with `keep` on,
 * which puts its picture aside; then the new shot, which this lays over it.
 * A dip needs one shot only: whichever is on screen fades through the colour.
 */
export class GpuShotTransition implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  /** This draw is the old shot: put it aside instead. */
  keep = false;
  private current: ShotTransitionState | null = null;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(12);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private before: Texture | null = null;
  private after: Texture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly device: GPUDevice) {
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } });
    this.layout = device.createBindGroupLayout({
      label: 'shot-transition',
      entries: [texture(0), texture(1), { binding: 2, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } }],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'shot-transition', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-shot-transition', code: transitionSource });
    this.params = device.createBuffer({ label: 'shot-transition', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get state(): ShotTransitionState | null { return this.current; }
  set state(state: ShotTransitionState | null) {
    this.current = state;
    this.enabled = !!state;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    if (!this.current) return;
    this.ensureTargets(target);
    const { width, height } = target.color;
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: (this.keep ? this.before! : this.after!).handle }, [width, height]);
    if (this.keep) return;
    writeShotTransitionParams(this.data, this.current);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const pass = encoder.beginRenderPass({
      label: `shot-transition-${this.current.kind}`,
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(this.current.kind, target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }

  /** Free the pictures it holds, until the next transition. */
  release(): void {
    this.before?.dispose();
    this.after?.dispose();
    this.before = this.after = null;
    this.group = null;
  }

  dispose(): void {
    this.release();
    this.params.destroy();
  }

  private ensureTargets(target: PostEffectTarget): void {
    const { width, height } = target.color;
    if (this.before && this.before.width === width && this.before.height === height && this.before.handle.format === target.format) return;
    this.release();
    const picture = (label: string) => new Texture(this.device, { label, size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    this.before = picture('shot-transition-before');
    this.after = picture('shot-transition-after');
    this.group = this.device.createBindGroup({
      label: 'shot-transition',
      layout: this.layout,
      entries: [
        { binding: 0, resource: this.before.createView() },
        { binding: 1, resource: this.after.createView() },
        { binding: 2, resource: { buffer: this.params } },
      ],
    });
  }

  private pipeline(kind: ShotTransitionKind, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${kind}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `shot-transition-${kind}`,
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: kind, targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
