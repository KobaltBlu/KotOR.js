import { Matrix4, Vector3 } from "@math";
import { ViewHistory, type TwoViews,
  GLOW_LAYER_FORMAT,
  Texture,
  TextureUsage,
  type OpaqueCompositeTarget,
  type OpaqueEffect,
  type OpaqueEffectInputs,
} from "@gpu";
import screenSpaceSource from "@engine/render/gpu/shaders/odysseyScreenSpace.wgsl";
import { isCameraCut } from "@engine/render/gpu/GpuTemporalAA";

/** Settings the game view sets each frame from the Enhanced Graphics options. */
export interface ScreenSpaceSettings {
  ambientOcclusion: boolean;
  contactShadows: boolean;
  reflections: boolean;
  /**
   * Whether temporal anti-aliasing accumulates the frames. Only then may the
   * sampling noise change each frame (it averages out); without it the
   * pattern stays put, or every noisy pixel would flicker.
   */
  temporalNoise?: boolean;
}

/** The noise frame the effects sample with: cycling under TAA, fixed without it. */
export function screenSpaceNoiseFrame(frame: number, temporal: boolean): number {
  return temporal ? frame % 64 : 0;
}

/** World units (metres) the occlusion hemisphere reaches. */
export const OCCLUSION_RADIUS = 0.5;
/** Exponent on the occlusion term: higher darkens creases more. */
export const OCCLUSION_STRENGTH = 1.0;
/**
 * On-screen size (pixels) of the occlusion radius below which occlusion
 * fades out, and above which it is at full strength. Farther away the
 * hemisphere covers less than a pixel: its taps land on whatever depth is
 * next door, and the noise that turns them each frame makes far scenery
 * (skies, distant cityscapes) shimmer instead of darkening its creases.
 */
export const OCCLUSION_FADE_PIXELS = { start: 1, end: 4 };

/**
 * How much occlusion a surface at view depth `viewZ` (negative, in front of
 * the camera) takes, from how many pixels the radius covers there.
 * `projectionYY` is the projection's [1][1] term, `height` the target height.
 */
export function occlusionDistanceFade(radius: number, projectionYY: number, height: number, viewZ: number): number {
  const distance = Math.max(-viewZ, 1e-4);
  const pixels = radius * projectionYY * 0.5 * height / distance;
  const { start, end } = OCCLUSION_FADE_PIXELS;
  const t = Math.min(Math.max((pixels - start) / (end - start), 0), 1);
  return t * t * (3 - 2 * t);
}
/** How far contact shadows march toward the light, and how thick an occluder is assumed. */
export const CONTACT_LENGTH = 0.35;
export const CONTACT_THICKNESS = 0.25;
/** How far reflection rays travel. */
export const REFLECTION_DISTANCE = 18;
/**
 * How thick a surface a reflection ray hits is taken to be, beyond the depth
 * a march step covers: REFLECTION_THICKNESS_PIXELS screen pixels' worth where
 * the ray is, and at least REFLECTION_THICKNESS metres. Thin, or hits smear
 * behind things; a fixed depth was too thick close up and too thin far away.
 * Hits fade out from one to two thicknesses.
 */
export const REFLECTION_THICKNESS = 0.03;
export const REFLECTION_THICKNESS_PIXELS = 8;
/** Screen pixels a reflection ray starts off its surface, so it cannot hit itself. */
export const REFLECTION_OFFSET_PIXELS = 2;

/** How deep a surface a ray is taken to hit, `footprint` metres a pixel away. */
export function reflectionThickness(footprint: number): number {
  return Math.max(footprint * REFLECTION_THICKNESS_PIXELS, REFLECTION_THICKNESS);
}

/** How sure a hit `gap` metres behind the surface in front is, for a surface `thickness` deep (plus the depth the step covered). */
export function reflectionHitFade(gap: number, thickness: number): number {
  if (gap <= 0 || gap >= 2 * thickness) return 0;
  const t = Math.min(Math.max((gap - thickness) / thickness, 0), 1);
  return 1 - t * t * (3 - 2 * t);
}
/**
 * How many screen pixels across one reflection pixel covers. Under temporal
 * AA the reflections trace at half size, their noise averaged over frames;
 * without it they trace every pixel and are smoothed across neighbours
 * instead, or they come out blocky and grainy.
 */
export function reflectionScale(temporal: boolean): number {
  return temporal ? 2 : 1;
}

/** The share of a fully reflective, fully confident pixel the reflection replaces. */
export const REFLECTION_STRENGTH = 0.85;

/**
 * The share of each new frame in the occlusion history while temporal AA
 * runs (it settles over about as many frames as the AA does). Without it
 * there is no offset or moving noise to average, so each frame stands alone.
 */
export const OCCLUSION_HISTORY_SHARE = 0.1;

/** This frame's share in the occlusion history. */
export function occlusionHistoryShare(temporal: boolean): number {
  return temporal ? OCCLUSION_HISTORY_SHARE : 1;
}

/**
 * This frame's share of the settled reflection under temporal AA. The march
 * noise changes every frame, so the history averages it out; without TAA the
 * noise stays put and the reflection is drawn as it is.
 */
export const REFLECTION_HISTORY_SHARE = 0.15;

/**
 * Half-width of a reflected cone per metre the ray travelled. The stock
 * envmaps are soft, so a reflection standing in for one blurs with
 * distance: a hit is read from the colour pyramid level as wide as the cone.
 */
export const REFLECTION_CONE = 0.05;
/** Half-size levels in the colour pyramid reflections are read from. */
export const REFLECTION_PYRAMID_LEVELS = 4;
/**
 * Envmap mip the surface shader reads the brightness screen-space
 * reflections are held to from (soft: the envmap's light, not its texels).
 */
export const ENV_LIGHT_LEVEL = 4;

/** Pyramid level (0 full size) whose texels are as wide as the cone at a hit `footprint` metres per pixel away. */
export function reflectionBlurLevel(travelled: number, footprint: number): number {
  const width = 2 * REFLECTION_CONE * travelled;
  return Math.min(Math.max(Math.log2(Math.max(width / footprint, 1)), 0), REFLECTION_PYRAMID_LEVELS);
}

/** A hit's colour held to the envmap brightness (luminance) it stands in for. */
export function heldToEnvmap(color: [number, number, number], envLight: number): [number, number, number] {
  const light = color[0] * 0.2126 + color[1] * 0.7152 + color[2] * 0.0722;
  const scale = Math.min(1, envLight / Math.max(light, 1e-4));
  return [color[0] * scale, color[1] * scale, color[2] * scale];
}

export function reflectionHistoryShare(temporal: boolean): number {
  return temporal ? REFLECTION_HISTORY_SHARE : 1;
}

/** Uniform floats: 3 matrices + 6 vec4, then 2 matrices + 2 vec4. */
const UNIFORM_FLOATS = 16 * 3 + 4 * 6 + 16 * 2 + 4 * 2;

/** Screen pixels the glow bounds are widened by (temporal AA offsets, rounding). */
export const GLOW_BOUNDS_MARGIN_PIXELS = 2;

/**
 * Ambient occlusion, contact shadows and screen-space reflections on the
 * opaque scene (Enhanced Graphics), as one opaque effect: occlusion and
 * reflections render into their own targets once the opaque draws are done,
 * then a composite darkens and reflects the scene inside the forward pass,
 * before the transparent draws.
 */
export class GpuScreenSpace implements OpaqueEffect, TwoViews {
  enabled = false;
  /** Reflections march through the glow layer (lightsaber blades). */
  readsGlow = false;
  readonly settings: ScreenSpaceSettings = { ambientOcclusion: false, contactShadows: false, reflections: false };
  /** World direction toward the light contact shadows march to (the sun, or straight up). */
  readonly lightDirection = new Vector3(0, 0, 1);

  private readonly module: GPUShaderModule;
  private readonly uniforms: GPUBuffer;
  private readonly data = new Float32Array(UNIFORM_FLOATS);
  private readonly sampler: GPUSampler;
  private occlusion: Texture | null = null;
  /** The settled occlusion (r) and view distance (g), and last frame's copy of it. */
  private resolved: Texture | null = null;
  private history: Texture | null = null;
  private hasHistory = false;
  private resolvePipeline: GPURenderPipeline | null = null;
  private previousViewProjection = new Matrix4();
  private previousCamera = new Matrix4();
  private readonly _inverseProjection = new Matrix4();
  private readonly _inverseViewProjection = new Matrix4();
  private reflection: Texture | null = null;
  /** How far each reflection ray travelled to its hit, for reprojection. */
  private reflectionHit: Texture | null = null;
  /** The settled reflection and its guide (view distance, normal), and last frame's copies. */
  private reflectionResolved: Texture | null = null;
  private reflectionHistory: Texture | null = null;
  private guide: Texture | null = null;
  private guideHistory: Texture | null = null;
  private hasReflectionHistory = false;
  private reflectionResolvePipeline: GPURenderPipeline | null = null;
  /** The opaque colour at half size and below, for soft reflections. */
  private pyramid: Texture | null = null;
  private downsamplePipeline: GPURenderPipeline | null = null;
  private occlusionPipeline: GPURenderPipeline | null = null;
  private reflectionPipeline: GPURenderPipeline | null = null;
  private readonly compositePipelines = new Map<string, GPURenderPipeline>();
  private glowFallback: Texture | null = null;
  private groups: { key: string; occlusion: GPUBindGroup; resolve: GPUBindGroup; reflection: GPUBindGroup; reflectionResolve: GPUBindGroup; downsample: GPUBindGroup[]; composite: Map<GPURenderPipeline, GPUBindGroup> } | null = null;
  private inputs: OpaqueEffectInputs | null = null;
  private frame = 0;
  private readonly _view = new Vector3();
  private readonly _matrix = new Matrix4();
  readonly views = new ViewHistory(this, () => ({
    occlusion: null, resolved: null, history: null, hasHistory: false, previousViewProjection: new Matrix4(), previousCamera: new Matrix4(),
    reflection: null, reflectionHit: null, reflectionResolved: null, reflectionHistory: null, guide: null, guideHistory: null, hasReflectionHistory: false,
    pyramid: null, groups: null, groupsGlow: null, reflectionScale: 2, frame: 0,
  }), ['groupsGlow']);

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'odyssey-screen-space', code: screenSpaceSource });
    this.uniforms = device.createBuffer({ label: 'screen-space', size: UNIFORM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({ label: 'screen-space', magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  /** On while any of its effects is. */
  apply(settings: ScreenSpaceSettings): void {
    Object.assign(this.settings, settings);
    this.enabled = settings.ambientOcclusion || settings.contactShadows || settings.reflections;
    this.readsGlow = settings.reflections;
  }

  encode(encoder: GPUCommandEncoder, inputs: OpaqueEffectInputs): void {
    this.inputs = inputs;
    const { width, height } = inputs;
    const occlusionOn = this.settings.ambientOcclusion || this.settings.contactShadows;
    const reflectionOn = this.settings.reflections;
    this.ensureTargets(width, height, reflectionScale(!!this.settings.temporalNoise));
    this.writeUniforms(inputs);
    this.ensureGroups(inputs);
    if (occlusionOn) {
      const pass = encoder.beginRenderPass({
        label: 'screen-space-occlusion',
        colorAttachments: [{ view: this.occlusion!.createView(), loadOp: 'clear', clearValue: { r: 1, g: 1, b: 1, a: 1 }, storeOp: 'store' }],
      });
      pass.setPipeline(this.occlusionPipeline!);
      pass.setBindGroup(0, this.groups!.occlusion);
      pass.draw(3);
      pass.end();
      const resolve = encoder.beginRenderPass({
        label: 'screen-space-occlusion-resolve',
        colorAttachments: [{ view: this.resolved!.createView(), loadOp: 'clear', clearValue: { r: 1, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
      });
      resolve.setPipeline(this.resolvePipeline!);
      resolve.setBindGroup(0, this.groups!.resolve);
      resolve.draw(3);
      resolve.end();
      encoder.copyTextureToTexture({ texture: this.resolved!.handle }, { texture: this.history!.handle }, [width, height]);
      this.hasHistory = true;
    } else {
      this.hasHistory = false;
    }
    this.previousViewProjection.copy(inputs.camera.viewProjectionMatrix);
    if (reflectionOn) {
      for (let level = 0; level < this.pyramid!.handle.mipLevelCount; level++) {
        const down = encoder.beginRenderPass({
          label: 'screen-space-reflection-pyramid',
          colorAttachments: [{ view: this.pyramid!.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }],
        });
        down.setPipeline(this.downsamplePipeline!);
        down.setBindGroup(0, this.groups!.downsample[level]);
        down.draw(3);
        down.end();
      }
      const pass = encoder.beginRenderPass({
        label: 'screen-space-reflection',
        colorAttachments: [
          { view: this.reflection!.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' },
          { view: this.reflectionHit!.createView(), loadOp: 'clear', clearValue: { r: -1, g: -1, b: -1, a: -1 }, storeOp: 'store' },
        ],
      });
      pass.setPipeline(this.reflectionPipeline!);
      pass.setBindGroup(0, this.groups!.reflection);
      pass.draw(3);
      pass.end();
      const resolve = encoder.beginRenderPass({
        label: 'screen-space-reflection-resolve',
        colorAttachments: [
          { view: this.reflectionResolved!.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' },
          { view: this.guide!.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' },
        ],
      });
      resolve.setPipeline(this.reflectionResolvePipeline!);
      resolve.setBindGroup(0, this.groups!.reflectionResolve);
      resolve.draw(3);
      resolve.end();
      const size = [this.reflection!.width, this.reflection!.height];
      encoder.copyTextureToTexture({ texture: this.reflectionResolved!.handle }, { texture: this.reflectionHistory!.handle }, size);
      encoder.copyTextureToTexture({ texture: this.guide!.handle }, { texture: this.guideHistory!.handle }, size);
      this.hasReflectionHistory = true;
    } else {
      this.hasReflectionHistory = false;
    }
  }

  composite(pass: GPURenderPassEncoder, target: OpaqueCompositeTarget): void {
    if (!this.inputs || !this.groups) return;
    const pipeline = this.compositePipeline(target);
    let group = this.groups.composite.get(pipeline);
    if (!group) {
      group = this.device.createBindGroup({
        label: 'screen-space-composite',
        layout: pipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: this.inputs.depth.createView() },
          { binding: 4, resource: this.resolved!.createView() },
          { binding: 5, resource: this.reflectionResolved!.createView() },
          { binding: 6, resource: this.sampler },
          { binding: 12, resource: this.guide!.createView() },
        ],
      });
      this.groups.composite.set(pipeline, group);
    }
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
  }

  dispose(): void {
    this.occlusion?.dispose();
    this.resolved?.dispose();
    this.history?.dispose();
    this.disposeReflectionTargets();
    this.views.release();
    this.glowFallback?.dispose();
    this.uniforms.destroy();
  }

  private groupsGlow: Texture | null = null;

  /** A 1x1 glow layer with no light in it, for frames the renderer drew none. */
  private emptyGlow(): Texture {
    if (!this.glowFallback) {
      this.glowFallback = new Texture(this.device, {
        label: 'screen-space-glow-empty', size: [1, 1], format: GLOW_LAYER_FORMAT,
        usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
      });
      this.device.queue.writeTexture({ texture: this.glowFallback.handle }, new Uint16Array(4), { bytesPerRow: 8 }, [1, 1]);
    }
    return this.glowFallback;
  }

  private reflectionScale = 2;

  private ensureTargets(width: number, height: number, scale: number): void {
    if (this.occlusion && this.occlusion.width === width && this.occlusion.height === height && this.reflectionScale === scale) return;
    this.reflectionScale = scale;
    this.occlusion?.dispose();
    this.resolved?.dispose();
    this.history?.dispose();
    this.disposeReflectionTargets();
    this.occlusion = new Texture(this.device, {
      label: 'screen-space-occlusion', size: [width, height], format: 'r8unorm',
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
    this.resolved = new Texture(this.device, {
      label: 'screen-space-occlusion-resolved', size: [width, height], format: 'rg16float',
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_SRC,
    });
    this.history = new Texture(this.device, {
      label: 'screen-space-occlusion-history', size: [width, height], format: 'rg16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.hasHistory = false;
    // Reflections at half size under temporal AA: the march is the costly part.
    const reflectionSize: [number, number] = [Math.max(1, Math.floor(width / scale)), Math.max(1, Math.floor(height / scale))];
    const target = (label: string, format: GPUTextureFormat, copySource: boolean) => new Texture(this.device, {
      label, size: reflectionSize, format,
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | (copySource ? TextureUsage.COPY_SRC : 0),
    });
    const copy = (label: string) => new Texture(this.device, {
      label, size: reflectionSize, format: 'rgba16float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    this.reflection = target('screen-space-reflection', 'rgba16float', false);
    this.reflectionHit = target('screen-space-reflection-hit', 'r16float', false);
    this.reflectionResolved = target('screen-space-reflection-resolved', 'rgba16float', true);
    this.guide = target('screen-space-reflection-guide', 'rgba16float', true);
    this.reflectionHistory = copy('screen-space-reflection-history');
    this.guideHistory = copy('screen-space-reflection-guide-history');
    this.hasReflectionHistory = false;
    this.pyramid = new Texture(this.device, {
      label: 'screen-space-reflection-pyramid',
      size: [Math.max(1, width >> 1), Math.max(1, height >> 1)],
      mipLevelCount: Math.min(REFLECTION_PYRAMID_LEVELS, Math.floor(Math.log2(Math.max(1, Math.min(width, height) >> 1))) + 1),
      format: 'rgba16float',
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
    this.groups = null;
    this.occlusionPipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-occlusion',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_occlusion', targets: [{ format: 'r8unorm' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.resolvePipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-occlusion-resolve',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_occlusion_resolve', targets: [{ format: 'rg16float' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.reflectionPipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-reflection',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_reflection', targets: [{ format: 'rgba16float' }, { format: 'r16float' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.downsamplePipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-reflection-pyramid',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_downsample', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
    this.reflectionResolvePipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-reflection-resolve',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_reflection_resolve', targets: [{ format: 'rgba16float' }, { format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
  }

  private disposeReflectionTargets(): void {
    this.reflection?.dispose();
    this.reflectionHit?.dispose();
    this.reflectionResolved?.dispose();
    this.reflectionHistory?.dispose();
    this.guide?.dispose();
    this.guideHistory?.dispose();
    this.pyramid?.dispose();
  }

  private ensureGroups(inputs: OpaqueEffectInputs): void {
    const glow = inputs.glow ?? this.emptyGlow();
    const key = `${inputs.generation}|${inputs.depth.width}x${inputs.depth.height}`;
    if (this.groups?.key === key && this.groupsGlow === glow) return;
    this.groupsGlow = glow;
    const depth = inputs.depth.createView();
    const normals = inputs.normals.createView();
    this.groups = {
      key,
      occlusion: this.device.createBindGroup({
        label: 'screen-space-occlusion',
        layout: this.occlusionPipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: depth },
          { binding: 2, resource: normals },
        ],
      }),
      resolve: this.device.createBindGroup({
        label: 'screen-space-occlusion-resolve',
        layout: this.resolvePipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: depth },
          { binding: 4, resource: this.occlusion!.createView() },
          { binding: 6, resource: this.sampler },
          { binding: 7, resource: this.history!.createView() },
        ],
      }),
      reflection: this.device.createBindGroup({
        label: 'screen-space-reflection',
        layout: this.reflectionPipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: depth },
          { binding: 2, resource: normals },
          { binding: 3, resource: inputs.color.createView() },
          { binding: 8, resource: glow.createView() },
          { binding: 6, resource: this.sampler },
          { binding: 13, resource: this.pyramid!.createView() },
        ],
      }),
      downsample: Array.from({ length: this.pyramid!.handle.mipLevelCount }, (_, level) => this.device.createBindGroup({
        label: 'screen-space-reflection-pyramid',
        layout: this.downsamplePipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 6, resource: this.sampler },
          { binding: 14, resource: level === 0 ? inputs.color.createView() : this.pyramid!.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) },
        ],
      })),
      reflectionResolve: this.device.createBindGroup({
        label: 'screen-space-reflection-resolve',
        layout: this.reflectionResolvePipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: depth },
          { binding: 5, resource: this.reflection!.createView() },
          { binding: 6, resource: this.sampler },
          { binding: 9, resource: this.reflectionHit!.createView() },
          { binding: 10, resource: this.reflectionHistory!.createView() },
          { binding: 11, resource: this.guideHistory!.createView() },
        ],
      }),
      composite: new Map(),
    };
  }

  private compositePipeline(target: OpaqueCompositeTarget): GPURenderPipeline {
    const key = `${target.colorFormat}|${target.normalsFormat}|${target.depthFormat}|${target.sampleCount}`;
    let pipeline = this.compositePipelines.get(key);
    if (!pipeline) {
      pipeline = this.device.createRenderPipeline({
        label: 'screen-space-composite',
        layout: 'auto',
        vertex: { module: this.module, entryPoint: 'vs_main' },
        fragment: {
          module: this.module,
          entryPoint: 'fs_composite',
          targets: [
            {
              format: target.colorFormat,
              // src * 1 + dst * src.a: add the reflection, scale what is there.
              blend: {
                color: { srcFactor: 'one', dstFactor: 'src-alpha', operation: 'add' },
                alpha: { srcFactor: 'zero', dstFactor: 'one', operation: 'add' },
              },
            },
            { format: target.normalsFormat, writeMask: 0 },
          ],
        },
        primitive: { topology: 'triangle-list' },
        depthStencil: { format: target.depthFormat, depthWriteEnabled: false, depthCompare: 'always' },
        multisample: { count: target.sampleCount },
      });
      this.compositePipelines.set(key, pipeline);
    }
    return pipeline;
  }

  private writeUniforms(inputs: OpaqueEffectInputs): void {
    const camera = inputs.camera;
    const data = this.data;
    // The projection as drawn this frame (temporal AA shifts it), and its own
    // inverse: positions rebuilt from the depth must project back to the
    // pixel they came from, or the effects change with the shift.
    data.set(camera.projectionMatrix.elements, 0);
    data.set(this._inverseProjection.copy(camera.projectionMatrix).invert().elements, 16);
    data.set(camera.viewMatrix.elements, 32);
    let o = 48;
    data.set([inputs.width, inputs.height, 1 / inputs.width, 1 / inputs.height], o); o += 4;
    data.set([OCCLUSION_RADIUS, OCCLUSION_STRENGTH, this.settings.ambientOcclusion ? 1 : 0, screenSpaceNoiseFrame(this.frame++, !!this.settings.temporalNoise)], o); o += 4;
    data.set([CONTACT_LENGTH, CONTACT_THICKNESS, this.settings.contactShadows ? 1 : 0, 0], o); o += 4;
    const light = this._view.copy(this.lightDirection).normalize().transformDirection(this._matrix.copy(camera.viewMatrix));
    data.set([light.x, light.y, light.z, 0], o); o += 4;
    data.set([this.settings.reflections ? 1 : 0, REFLECTION_STRENGTH, REFLECTION_DISTANCE, REFLECTION_THICKNESS], o); o += 4;
    const scale = reflectionScale(!!this.settings.temporalNoise);
    data.set([camera.depthClearValue, inputs.glow ? 1 : 0, scale, this.settings.temporalNoise ? 0 : 1], o); o += 4;
    const temporal = !!this.settings.temporalNoise;
    const cut = isCameraCut(this.previousCamera, camera.matrixWorld);
    this.previousCamera.copy(camera.matrixWorld);
    const fresh = !this.hasHistory || cut;
    const freshReflection = !this.hasReflectionHistory || cut || !temporal;
    data.set(this._inverseViewProjection.copy(camera.viewProjectionMatrix).invert().elements, o); o += 16;
    // Each effect ignores it when its own history is not usable (the flags).
    data.set(this.previousViewProjection.elements, o); o += 16;
    data.set([occlusionHistoryShare(temporal), fresh ? 1 : 0, reflectionHistoryShare(temporal), freshReflection ? 1 : 0], o); o += 4;
    // Where reflection rays look for glow; empty (min > max) when nothing glows.
    const bounds = inputs.glowBounds;
    if (inputs.glow && bounds && bounds[0] <= bounds[2] && bounds[1] <= bounds[3]) {
      const mx = GLOW_BOUNDS_MARGIN_PIXELS / inputs.width, my = GLOW_BOUNDS_MARGIN_PIXELS / inputs.height;
      data.set([bounds[0] - mx, bounds[1] - my, bounds[2] + mx, bounds[3] + my], o);
    } else {
      data.set([1, 1, 0, 0], o);
    }
    this.device.queue.writeBuffer(this.uniforms, 0, data);
  }
}
