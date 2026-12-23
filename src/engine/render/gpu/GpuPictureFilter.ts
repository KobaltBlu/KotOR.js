import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import { aspectMaskSafeHalf } from "@engine/render/gpu/GpuAspectMask";
import type { VideoEffectState } from "@engine/render/gpu/GpuVideoEffects";
import pictureFilterSource from "@engine/render/gpu/shaders/odysseyPictureFilter.wgsl";

/** The sliders of a picture filter as drawn. Zero leaves the picture alone. */
export interface PictureFilterValues {
  exposure: number; contrast: number; saturation: number; temperature: number; tint: number; colorize: number; fade: number;
  vignette: number; grain: number; blur: number; sharpen: number; scanlines: number; fringe: number;
}

/** What a machinima filter asks of a frame. */
export interface PictureFilterState {
  values: PictureFilterValues;
  color: readonly [number, number, number];
  /** Seconds on the track, for grain and flicker: the same take gives the same frames. */
  time: number;
  /** One of the game's video effects, in place of any the game runs. */
  videoEffect: (VideoEffectState & { enableForceSight?: boolean; furyLevel?: number }) | null;
  speedBlur: boolean;
  overbrighten: boolean;
  /** Strength of whichever game effect is on. */
  effectAmount: number;
}

/** Blur sigma at full strength, as a share of the picture's height. */
export const PICTURE_BLUR_SIGMA = 0.012;

export interface PictureFilterStages { blur: boolean; grade: boolean }

export function pictureFilterStages(state: PictureFilterState | null): PictureFilterStages {
  if (!state) return { blur: false, grade: false };
  const { blur, ...rest } = state.values;
  return { blur: blur > 1e-3, grade: Object.values(rest).some((v) => Math.abs(v) > 1e-4) };
}

/** The uniform block (see odysseyPictureFilter.wgsl) for a picture of this size. */
export function writePictureFilterParams(out: Float32Array, state: PictureFilterState, width: number, height: number, letterbox: number | null): void {
  const v = state.values;
  const safe = letterbox && letterbox > 0 ? aspectMaskSafeHalf(width, height, letterbox) : { x: 1, y: 1 };
  out.set([
    v.exposure, v.contrast, v.saturation, v.temperature,
    v.tint, v.fade, v.vignette, v.grain,
    state.color[0], state.color[1], state.color[2], v.colorize,
    v.sharpen, v.scanlines, v.fringe, state.time,
    width, height, safe.x, safe.y,
    v.blur * PICTURE_BLUR_SIGMA * height, 0, 0, 0,
  ]);
}

type Stage = 'blur_x' | 'blur_y' | 'grade';

/**
 * A machinima track's picture filter as a final-stage post effect: under the
 * letterbox, the screen fades and the HUD, so black stays black and menus
 * stay readable. Set `state` every frame; nothing runs without one.
 */
export class GpuPictureFilter implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  letterbox: number | null = null;
  private current: PictureFilterState | null = null;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly sampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly data = new Float32Array(24);
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private copy: Texture | null = null;
  private group: GPUBindGroup | null = null;

  constructor(private readonly device: GPUDevice) {
    this.layout = device.createBindGroupLayout({
      label: 'picture-filter',
      entries: [
        { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
        { binding: 1, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 2, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'picture-filter', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-picture-filter', code: pictureFilterSource });
    this.sampler = device.createSampler({ label: 'picture-filter', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.params = device.createBuffer({ label: 'picture-filter', size: this.data.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
  }

  get state(): PictureFilterState | null {
    return this.current;
  }

  set state(state: PictureFilterState | null) {
    this.current = state;
    const stages = pictureFilterStages(state);
    this.enabled = stages.blur || stages.grade;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    if (!this.current) return;
    const { width, height } = target.color;
    const stages = pictureFilterStages(this.current);
    writePictureFilterParams(this.data, this.current, width, height, this.letterbox);
    this.device.queue.writeBuffer(this.params, 0, this.data);
    const copy = this.ensureCopy(target);
    if (stages.blur) {
      this.draw(encoder, target, copy, 'blur_x');
      this.draw(encoder, target, copy, 'blur_y');
    }
    if (stages.grade) this.draw(encoder, target, copy, 'grade');
  }

  dispose(): void {
    this.copy?.dispose();
    this.params.destroy();
  }

  private draw(encoder: GPUCommandEncoder, target: PostEffectTarget, copy: Texture, stage: Stage): void {
    encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: copy.handle }, [copy.width, copy.height]);
    const pass = encoder.beginRenderPass({
      label: `picture-filter-${stage}`,
      colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
    });
    pass.setPipeline(this.pipeline(stage, target.format));
    pass.setBindGroup(0, this.group!);
    pass.draw(3);
    pass.end();
  }

  private ensureCopy(target: PostEffectTarget): Texture {
    const { width, height } = target.color;
    if (this.copy && this.copy.width === width && this.copy.height === height && this.copy.handle.format === target.format) return this.copy;
    this.copy?.dispose();
    this.copy = new Texture(this.device, { label: 'picture-filter-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    this.group = this.device.createBindGroup({
      label: 'picture-filter',
      layout: this.layout,
      entries: [
        { binding: 0, resource: this.copy.createView() },
        { binding: 1, resource: this.sampler },
        { binding: 2, resource: { buffer: this.params } },
      ],
    });
    return this.copy;
  }

  private pipeline(stage: Stage, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${stage}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `picture-filter-${stage}`,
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
