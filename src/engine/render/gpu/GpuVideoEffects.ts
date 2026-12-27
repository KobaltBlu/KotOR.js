import { BufferUsage, ShaderStage, Texture, TextureUsage, type PostEffect, type PostEffectTarget } from "@gpu";
import videoEffectsSource from "@engine/render/gpu/shaders/odysseyVideoEffects.wgsl";

/** Film noise tile: filmnoisetex repeats 7.5 times down the screen, and is one value wide across it. */
export const FILM_NOISE_SCALE = 7.5;
/** How far the rings bend the picture under an overlay, in screen UV. */
export const OVERLAY_DISTORTION_SCALE = 0.15625;
/** Added to an overlay's alpha before the 0.5 test, so the scene shows wherever there is any overlay. */
export const OVERLAY_ALPHA_BIAS = 0.5;
/** Side of the small copy the bent picture is read from, which leaves it soft. */
export const OVERLAY_SCENE_SIZE = 128;
/** The overlay is laid this many pixels past every edge of the screen. */
export const OVERLAY_MARGIN = 25;
/** The pattern visions and Force Sight lay over the screen. */
export const CLAIRVOYANCE_TEXTURE = 'fx_clair01';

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

/** An effect in its two parts: what lies under the lens flares, and the saturation and tint over them. */
export function splitVideoEffect(effect: VideoEffectState | null | undefined): { picture: VideoEffectState | null; grade: VideoEffectState | null } {
  if (!effect) return { picture: null, grade: null };
  const { saturation, modulation, enableSaturation } = effect;
  return { picture: { ...effect, enableSaturation: false }, grade: enableSaturation ? { enableSaturation, saturation, modulation } : null };
}

/** Which of the three stages a video effect runs. */
export interface VideoEffectStages {
  film: boolean;
  noise: boolean;
  grade: boolean;
  dream: boolean;
  fury: boolean;
}

/**
 * The stages an effect runs, given which textures have loaded (noise and the
 * two overlays need theirs). Clairvoyance and full clairvoyance look the same.
 */
export function videoEffectStages(effect: VideoEffectState | null | undefined, has: { noise: boolean; dream: boolean; fury: boolean }): VideoEffectStages {
  const noise = !!effect?.enableScanNoise && has.noise;
  const grade = !!effect?.enableSaturation;
  return {
    film: noise || grade,
    noise,
    grade,
    dream: (!!effect?.enableClairVoyance || !!effect?.enableClairVoyanceFull) && has.dream,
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
 * Grain), the saturation grade (Color Tint), clairvoyance (Vision Warp) and fury (Fury Overlay). The effect itself when nothing is dropped.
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

/**
 * Which picture of a cycle sheet (fx_clair01, fx_fury0N) an overlay shows:
 * the next one once 1/fps seconds have gone by, counting again from zero.
 */
export class OverlayCycle {
  index = 0;
  private time = 0;

  advance(delta: number, fps: number, frames: number): void {
    if (!(delta > 0) || frames < 2) return;
    this.time += delta;
    if (this.time <= 1 / fps) return;
    this.time = 0;
    this.index = (this.index + 1) % frames;
  }

  restart(): void {
    this.index = 0;
    this.time = 0;
  }
}

type Stage = 'film' | 'shrink' | 'overlay';

/**
 * Odyssey video effects as a final-stage post effect (after force
 * distortion): the film noise and saturation grade, then the clairvoyance and
 * the fury overlay, each drawn over a copy of the scene. An overlay is its
 * own pattern over a small, bent copy of the picture, blended by the
 * pattern's alpha. Set `effect` and the textures every frame; nothing runs without
 * an active stage.
 */
export class GpuVideoEffects implements PostEffect {
  readonly stage = 'final' as const;
  enabled = false;
  effect: VideoEffectState | null = null;
  /** How much of the effect shows: 1 as the game draws it, less only for a machinima filter. */
  amount = 1;
  noiseTexture: Texture | null = null;
  dreamTexture: Texture | null = null;
  furyTexture: Texture | null = null;
  distortionTexture: Texture | null = null;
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
  private small: Texture | null = null;
  private readonly groups = new Map<string, GPUBindGroup>();
  private groupsKey = '';

  constructor(private readonly device: GPUDevice) {
    const texture = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } });
    this.layout = device.createBindGroupLayout({
      label: 'video-effects',
      entries: [
        texture(0), texture(1), texture(2), texture(3),
        { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 5, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
        { binding: 6, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
        texture(7),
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

  private stages(): VideoEffectStages {
    return videoEffectStages(this.effect, { noise: !!this.noiseTexture, dream: !!this.dreamTexture, fury: !!this.furyTexture });
  }

  /** The stages this frame runs (also sets `enabled`). */
  update(): VideoEffectStages {
    const stages = this.stages();
    this.enabled = stages.film || stages.dream || stages.fury;
    return stages;
  }

  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void {
    const stages = this.stages();
    const effect = this.effect;
    const d = this.paramData;
    const modulation = effect?.modulation;
    const { width, height } = target.color;
    d[0] = effect?.saturation ?? 1; d[1] = FILM_NOISE_SCALE; d[2] = 0; d[3] = (stages.noise ? 1 : 0) | (stages.grade ? 2 : 0);
    d[4] = modulation?.red ?? 1; d[5] = modulation?.green ?? 1; d[6] = modulation?.blue ?? 1; d[7] = this.amount;
    d[8] = this.distortionTexture ? OVERLAY_DISTORTION_SCALE : 0; d[9] = OVERLAY_ALPHA_BIAS; d[10] = OVERLAY_MARGIN; d[11] = 0;
    d[12] = width; d[13] = height; d[14] = 0; d[15] = 0;
    this.device.queue.writeBuffer(this.params, 0, d);

    const copy = this.ensureCopy(target);
    const take = (): void => encoder.copyTextureToTexture({ texture: target.color.handle }, { texture: copy.handle }, [copy.width, copy.height]);
    const run = (stage: Stage, onto: Texture, group: GPUBindGroup): void => {
      const pass = encoder.beginRenderPass({
        label: `video-effect-${stage}`,
        colorAttachments: [{ view: onto.createView(), loadOp: 'load', storeOp: 'store' }],
      });
      pass.setPipeline(this.pipeline(stage, target.format));
      pass.setBindGroup(0, group);
      pass.draw(3);
      pass.end();
    };
    if (stages.film) {
      take();
      run('film', target.color, this.group('film', copy, target.generation, this.blank, this.blank));
    }
    const overlay = (name: string, pattern: Texture): void => {
      const small = this.ensureSmall(target.format);
      take();
      run('shrink', small, this.group('shrink', copy, target.generation, this.blank, this.blank));
      run('overlay', target.color, this.group(name, copy, target.generation, pattern, small));
    };
    if (stages.dream) overlay('dream', this.dreamTexture!);
    if (stages.fury) overlay('fury', this.furyTexture!);
  }

  dispose(): void {
    this.copy?.dispose();
    this.small?.dispose();
    this.blank.dispose();
    this.params.destroy();
  }

  private ensureCopy(target: PostEffectTarget): Texture {
    const { width, height } = target.color;
    if (this.copy && this.copy.width === width && this.copy.height === height && this.copy.handle.format === target.format) return this.copy;
    this.copy?.dispose();
    this.copy = new Texture(this.device, { label: 'video-effects-scene', size: [width, height], format: target.format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    return this.copy;
  }

  private ensureSmall(format: GPUTextureFormat): Texture {
    if (this.small?.handle.format === format) return this.small;
    this.small?.dispose();
    this.small = new Texture(this.device, { label: 'video-effects-small', size: [OVERLAY_SCENE_SIZE, OVERLAY_SCENE_SIZE], format, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT });
    return this.small;
  }

  /** The bind group of a stage, kept until one of the textures behind any of them changes. */
  private group(name: string, copy: Texture, generation: number, pattern: Texture, small: Texture): GPUBindGroup {
    const noise = this.noiseTexture ?? this.blank;
    const distortion = this.distortionTexture ?? this.blank;
    const shared = `${generation}|${textureId(copy)}|${textureId(noise)}|${textureId(distortion)}`;
    if (this.groupsKey !== shared) {
      this.groups.clear();
      this.groupsKey = shared;
    }
    const key = `${name === 'dream' || name === 'fury' ? 'overlay' : name}|${textureId(pattern)}|${textureId(small)}`;
    let group = this.groups.get(key);
    if (!group) {
      group = this.device.createBindGroup({
        label: `video-effects-${name}`,
        layout: this.layout,
        entries: [
          { binding: 0, resource: copy.createView() },
          { binding: 1, resource: noise.createView({ dimension: '2d' }) },
          { binding: 2, resource: distortion.createView({ dimension: '2d' }) },
          { binding: 3, resource: pattern.createView({ dimension: '2d' }) },
          { binding: 4, resource: this.repeatSampler },
          { binding: 5, resource: this.clampSampler },
          { binding: 6, resource: { buffer: this.params } },
          { binding: 7, resource: small.createView() },
        ],
      });
      this.groups.set(key, group);
    }
    return group;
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
