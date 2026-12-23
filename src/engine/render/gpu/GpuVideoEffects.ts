import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import videoEffectsSource from "@engine/render/gpu/shaders/odysseyVideoEffects.wgsl";

/** Film noise tile (filmnoisetex repeats ~7.5 times across the screen). */
export const FILM_NOISE_SCALE = 7.5;
/** Clairvoyance warp in screen UV; full clairvoyance warps ×1.35. */
export const DREAM_DISTORTION_SCALE = 0.15625;
/** Fury warp in screen UV. */
export const FURY_DISTORTION_SCALE = 0.15625;
/** Added to the fury overlay's alpha before the 0.5 test, so the scene shows wherever there is any overlay. */
export const FURY_ALPHA_BIAS = 0.5;

/** What a video effect (videoeffects.2da row) asks of the frame. */
export interface VideoEffectState {
  enableSaturation?: boolean;
  enableScanNoise?: boolean;
  enableClairVoyance?: boolean;
  enableClairVoyanceFull?: boolean;
  enableFury?: boolean;
  saturation?: number;
  modulation?: { red: number; green: number; blue: number };
}

/** Which of the three stages a video effect runs. */
export interface VideoEffectStages {
  film: boolean;
  noise: boolean;
  grade: boolean;
  dream: boolean;
  dreamFull: boolean;
  fury: boolean;
}

/**
 * The stages an effect runs, given which textures have loaded (noise and fury
 * need theirs). The dream warp is skipped while the scene draws desaturated
 * (Force Sight).
 */
export function videoEffectStages(effect: VideoEffectState | null | undefined, has: { noise: boolean; fury: boolean; distortion: boolean; desaturated?: boolean }): VideoEffectStages {
  const noise = !!effect?.enableScanNoise && has.noise;
  const grade = !!effect?.enableSaturation;
  const dreamFull = !!effect?.enableClairVoyanceFull;
  return {
    film: noise || grade,
    noise,
    grade,
    dream: (!!effect?.enableClairVoyance || dreamFull) && has.distortion && !has.desaturated,
    dreamFull,
    fury: !!effect?.enableFury && has.fury,
  };
}

/** The video effect stages the player allows (the Effects tab of the graphics options). */
export interface VideoEffectSwitches {
  filmGrain: boolean;
  colorTint: boolean;
  visionWarp: boolean;
  furyOverlay: boolean;
}

/**
 * `effect` without the stages the player has switched off: scan noise (Film
 * Grain), the saturation grade (Color Tint), the clairvoyance warp (Vision
 * Warp) and fury (Fury Overlay). The effect itself when nothing is dropped.
 */
export function allowedVideoEffect<T extends VideoEffectState>(effect: T, allow: VideoEffectSwitches): T {
  const drop = (!allow.filmGrain && effect.enableScanNoise)
    || (!allow.colorTint && effect.enableSaturation)
    || (!allow.visionWarp && (effect.enableClairVoyance || effect.enableClairVoyanceFull))
    || (!allow.furyOverlay && effect.enableFury);
  if (!drop) return effect;
  return {
    ...effect,
    enableScanNoise: !!effect.enableScanNoise && allow.filmGrain,
    enableSaturation: !!effect.enableSaturation && allow.colorTint,
    enableClairVoyance: !!effect.enableClairVoyance && allow.visionWarp,
    enableClairVoyanceFull: !!effect.enableClairVoyanceFull && allow.visionWarp,
    enableFury: !!effect.enableFury && allow.furyOverlay,
  };
}

type Stage = 'film' | 'dream' | 'fury';

/**
 * Odyssey video effects as a final-stage post effect (after force
 * distortion): the film noise / saturation grade, the clairvoyance dream
 * warp and the fury overlay, in that order, each drawn over a copy of the
 * scene. Set `effect` and the textures every frame; nothing runs without
 * an active stage.
 */
export class GpuVideoEffects implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  effect: VideoEffectState | null = null;
  /** How much of the effect shows: 1 as the game draws it, less only for a machinima filter. */
  amount = 1;
  /** The scene draws desaturated (Force Sight): no dream warp. */
  desaturated = false;
  noiseTexture: Texture | null = null;
  furyTexture: Texture | null = null;
  distortionTexture: Texture | null = null;
  /** Seconds the film noise has scrolled. */
  time = 0;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipelineLayout: GPUPipelineLayout;
  private readonly module: GPUShaderModule;
  private readonly repeatSampler: GPUSampler;
  private readonly clampSampler: GPUSampler;
  private readonly params: GPUBuffer;
  private readonly paramData = new Float32Array(16);
  private readonly blank: Texture;
  private readonly pipelines = new Map<string, GPURenderPipeline>();
  private copy: Texture | null = null;
  private group: GPUBindGroup | null = null;
  private groupKey = '';

  constructor(private readonly device: GPUDevice) {
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
    this.layout = device.createBindGroupLayout({
      label: 'video-effects',
      entries: [
        texture(0), texture(1), texture(2), texture(3),
        { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 5, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 6, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ],
    });
    this.pipelineLayout = device.createPipelineLayout({ label: 'video-effects', bindGroupLayouts: [this.layout] });
    this.module = device.createShaderModule({ label: 'odyssey-video-effects', code: videoEffectsSource });
    const sampler = (mode: GPUAddressMode) => device.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: mode, addressModeV: mode });
    this.repeatSampler = sampler('repeat');
    this.clampSampler = sampler('clamp-to-edge');
    this.params = device.createBuffer({ label: 'video-effects', size: this.paramData.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.blank = new Texture(device, { label: 'video-effects-blank', size: [1, 1], format: 'rgba8unorm', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.blank.handle }, new Uint8Array([0, 0, 0, 0]), { bytesPerRow: 4 }, [1, 1]);
  }

  /** The stages this frame runs (also sets `enabled`). */
  update(delta: number): VideoEffectStages {
    this.time += delta;
    const stages = videoEffectStages(this.effect, { noise: !!this.noiseTexture, fury: !!this.furyTexture, distortion: !!this.distortionTexture, desaturated: this.desaturated });
    this.enabled = stages.film || stages.dream || stages.fury;
    return stages;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const stages = videoEffectStages(this.effect, { noise: !!this.noiseTexture, fury: !!this.furyTexture, distortion: !!this.distortionTexture, desaturated: this.desaturated });
    const effect = this.effect;
    const d = this.paramData;
    const modulation = effect?.modulation;
    d[0] = effect?.saturation ?? 1; d[1] = FILM_NOISE_SCALE; d[2] = this.time; d[3] = (stages.noise ? 1 : 0) | (stages.grade ? 2 : 0);
    d[4] = modulation?.red ?? 1; d[5] = modulation?.green ?? 1; d[6] = modulation?.blue ?? 1; d[7] = this.amount;
    d[8] = DREAM_DISTORTION_SCALE * (stages.dreamFull ? 1.35 : 1) * this.amount; d[9] = this.distortionTexture ? FURY_DISTORTION_SCALE : 0; d[10] = FURY_ALPHA_BIAS; d[11] = 0;
    d[12] = target.color.width; d[13] = target.color.height; d[14] = 0; d[15] = 0;
    this.device.queue.writeBuffer(this.params, 0, d);

    const copy = this.ensureCopy(target);
    const group = this.ensureGroup(copy, target.generation);
    const run = (stage: Stage): void => {
      encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: copy.handle }, [copy.width, copy.height]);
      const pass = encoder.beginRenderPass({
        label: `video-effect-${stage}`,
        colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
      });
      pass.setPipeline(this.pipeline(stage, target.format));
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    };
    if (stages.film) run('film');
    if (stages.dream) run('dream');
    if (stages.fury) run('fury');
  }

  dispose(): void {
    this.copy?.dispose();
    this.blank.dispose();
    this.params.destroy();
  }

  private ensureCopy(target: PostEffectTarget): Texture {
    const { width, height } = target.color;
    if (this.copy && this.copy.width === width && this.copy.height === height && this.copy.handle.format === target.format) return this.copy;
    this.copy?.dispose();
    this.copy = new Texture(this.device, { label: 'video-effects-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    this.group = null;
    return this.copy;
  }

  private ensureGroup(copy: Texture, generation: number): GPUBindGroup {
    const noise = this.noiseTexture ?? this.blank;
    const distortion = this.distortionTexture ?? this.blank;
    const fury = this.furyTexture ?? this.blank;
    const key = `${generation}|${textureId(noise)}|${textureId(distortion)}|${textureId(fury)}`;
    if (this.group && this.groupKey === key) return this.group;
    this.groupKey = key;
    this.group = this.device.createBindGroup({
      label: 'video-effects',
      layout: this.layout,
      entries: [
        { binding: 0, resource: copy.createView() },
        { binding: 1, resource: noise.createView({ dimension: '2d' }) },
        { binding: 2, resource: distortion.createView({ dimension: '2d' }) },
        { binding: 3, resource: fury.createView({ dimension: '2d' }) },
        { binding: 4, resource: this.repeatSampler },
        { binding: 5, resource: this.clampSampler },
        { binding: 6, resource: { buffer: this.params } },
      ],
    });
    return this.group;
  }

  private pipeline(stage: Stage, format: GPUTextureFormat): GPURenderPipeline {
    const key = `${stage}|${format}`;
    let pipeline = this.pipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: `video-effect-${stage}`,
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

const textureIds = new WeakMap<Texture, number>();
let nextTextureId = 1;
function textureId(texture: Texture): number {
  let id = textureIds.get(texture);
  if (id === undefined) textureIds.set(texture, id = nextTextureId++);
  return id;
}
