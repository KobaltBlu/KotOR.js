import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import transitionSource from "@engine/render/gpu/shaders/odysseyShotTransition.wgsl";

export type ShotTransitionKind = 'dissolve' | 'dip' | 'wipe' | 'push' | 'clock' | 'iris' | 'blur';

/** A transition as one frame shows it. */
export interface ShotTransitionState {
  kind: ShotTransitionKind;
  /** How far along it is, 0 to 1. A dip starts and ends with none of its colour. */
  progress: number;
  /** The way the new shot travels (wipe, push): one of x and y is 1 or -1. */
  travel: readonly [number, number];
  /** The colour of a dip, 0-1 RGB. */
  color: readonly [number, number, number];
  /** A clock goes anticlockwise; an iris closes on the old shot. */
  reverse: boolean;
  /** How soft the edge of a wipe, clock or iris is, as a part of the way it goes. */
  softness: number;
  /** Only one shot is drawn, whichever is on screen. */
  alone: boolean;
}

/** Sigma of a blur transition half way, as a part of the picture's height. */
const BLUR_SIGMA = 0.045;
/** An edge is never harder than this, so it has no steps. */
const MIN_SOFTNESS = 0.001;

/** How much of its colour a dip shows: all of it half way. */
export function dipAmount(progress: number): number {
  return 1 - Math.abs(2 * Math.max(0, Math.min(1, progress)) - 1);
}

const smooth = (u: number): number => u * u * (3 - 2 * u);

/** The uniform block (see odysseyShotTransition.wgsl). */
export function writeShotTransitionParams(out: Float32Array, state: ShotTransitionState, height: number): void {
  let progress = Math.max(0, Math.min(1, state.progress));
  const sigma = smooth(dipAmount(progress)) * BLUR_SIGMA * height;
  // The shots of a blur change over around its middle, where neither can be made out.
  if (state.kind === 'blur') progress = state.alone ? 1 : smooth(Math.max(0, Math.min(1, (progress - 0.25) * 2)));
  out.set([progress, Math.max(MIN_SOFTNESS, state.softness), sigma, state.reverse ? 1 : 0, state.travel[0], state.travel[1], state.kind === 'dip' && !state.alone ? 1 : 0, 0, ...state.color, dipAmount(progress)]);
}

type Stage = Exclude<ShotTransitionKind, 'blur'> | 'blur_x' | 'blur_y';

/**
 * The transition between two machinima shots, as a final-stage post effect on
 * the finished scene. The frame draws the old shot first, with `keep` on,
 * which puts its picture aside; then the new shot, which this lays over it.
 * A dip shows one shot at a time through the colour: the old one while it is
 * drawn too, else whichever is on screen.
 * A blur does the same between two shots that cannot both be drawn.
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
  private readonly sampler: GPUSampler;
  private readonly data = new Float32Array(12);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private before: Texture | null = null;
  private after: Texture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly device: GPUDevice) {
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
    this.layout = device.createBindGroupLayout({
      label: 'shot-transition',
      entries: [texture(0), texture(1), { binding: 2, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } }, { binding: 3, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } }],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'shot-transition', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-shot-transition', code: transitionSource });
    this.sampler = device.createSampler({ label: 'shot-transition', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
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
    if (this.keep) {
      this.copy(encoder, target, this.before!);
      return;
    }
    writeShotTransitionParams(this.data, this.current, target.color.height);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const { kind, alone } = this.current;
    if (kind !== 'blur') { this.draw(encoder, target, kind); return; }
    if (!alone) this.draw(encoder, target, 'dissolve');
    this.draw(encoder, target, 'blur_x');
    this.draw(encoder, target, 'blur_y');
  }

  private copy(encoder: GPUCommandEncoder, target: PostEffectTarget, to: Texture): void {
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: to.handle }, [to.width, to.height]);
  }

  /** Lay one stage over the picture, which it reads as the new shot. */
  private draw(encoder: GPUCommandEncoder, target: PostEffectTarget, stage: Stage): void {
    this.copy(encoder, target, this.after!);
    const pass = encoder.beginRenderPass({
      label: `shot-transition-${stage}`,
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(stage, target.format));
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
        { binding: 3, resource: this.sampler },
      ],
    });
  }

  private pipeline(stage: Stage, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${stage}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `shot-transition-${stage}`,
        layout: this.pipelineLayout,
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: { module: this.module, entryPoint: stage, targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      });
      this.pipelines.set(key, pipeline);
    }
    return pipeline;
  }
}
