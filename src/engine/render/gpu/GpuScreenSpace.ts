import { Matrix4, Vector3 } from "@math";
import {
  Texture,
  TextureUsage,
  type OpaqueCompositeTarget,
  type OpaqueEffect,
  type OpaqueEffectInputs,
} from "@gpu";
import screenSpaceSource from "@engine/render/gpu/shaders/odysseyScreenSpace.wgsl";

/** Settings the game view sets each frame from the Enhanced Graphics options. */
export interface ScreenSpaceSettings {
  ambientOcclusion: boolean;
  contactShadows: boolean;
  reflections: boolean;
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
/** How far reflection rays travel, and how thick a surface they hit is assumed. */
export const REFLECTION_DISTANCE = 18;
export const REFLECTION_THICKNESS = 0.6;
/** The share of a fully reflective, fully confident pixel the reflection replaces. */
export const REFLECTION_STRENGTH = 0.85;

/** Uniform floats: 3 matrices + 6 vec4. */
const UNIFORM_FLOATS = 16 * 3 + 4 * 6;

/**
 * Ambient occlusion, contact shadows and screen-space reflections on the
 * opaque scene (Enhanced Graphics), as one opaque effect: occlusion and
 * reflections render into their own targets once the opaque draws are done,
 * then a composite darkens and reflects the scene inside the forward pass,
 * before the transparent draws.
 */
export class GpuScreenSpace implements OpaqueEffect {
  enabled = false;
  readonly settings: ScreenSpaceSettings = { ambientOcclusion: false, contactShadows: false, reflections: false };
  /** World direction toward the light contact shadows march to (the sun, or straight up). */
  readonly lightDirection = new Vector3(0, 0, 1);

  private readonly module: GPUShaderModule;
  private readonly uniforms: GPUBuffer;
  private readonly data = new Float32Array(UNIFORM_FLOATS);
  private readonly sampler: GPUSampler;
  private occlusion: Texture | null = null;
  private reflection: Texture | null = null;
  private occlusionPipeline: GPURenderPipeline | null = null;
  private reflectionPipeline: GPURenderPipeline | null = null;
  private readonly compositePipelines = new Map<string, GPURenderPipeline>();
  private groups: { key: string; occlusion: GPUBindGroup; reflection: GPUBindGroup; composite: Map<GPURenderPipeline, GPUBindGroup> } | null = null;
  private inputs: OpaqueEffectInputs | null = null;
  private frame = 0;
  private readonly _view = new Vector3();
  private readonly _matrix = new Matrix4();

  constructor(private readonly device: GPUDevice) {
    this.module = device.createShaderModule({ label: 'odyssey-screen-space', code: screenSpaceSource });
    this.uniforms = device.createBuffer({ label: 'screen-space', size: UNIFORM_FLOATS * 4, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = device.createSampler({ label: 'screen-space', magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
  }

  /** On while any of its effects is. */
  apply(settings: ScreenSpaceSettings): void {
    Object.assign(this.settings, settings);
    this.enabled = settings.ambientOcclusion || settings.contactShadows || settings.reflections;
  }

  encode(encoder: GPUCommandEncoder, inputs: OpaqueEffectInputs): void {
    this.inputs = inputs;
    const { width, height } = inputs;
    const occlusionOn = this.settings.ambientOcclusion || this.settings.contactShadows;
    const reflectionOn = this.settings.reflections;
    this.ensureTargets(width, height);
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
    }
    if (reflectionOn) {
      const pass = encoder.beginRenderPass({
        label: 'screen-space-reflection',
        colorAttachments: [{ view: this.reflection!.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }],
      });
      pass.setPipeline(this.reflectionPipeline!);
      pass.setBindGroup(0, this.groups!.reflection);
      pass.draw(3);
      pass.end();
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
          { binding: 4, resource: this.occlusion!.createView() },
          { binding: 5, resource: this.reflection!.createView() },
          { binding: 6, resource: this.sampler },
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
    this.reflection?.dispose();
    this.uniforms.destroy();
  }

  private ensureTargets(width: number, height: number): void {
    if (this.occlusion && this.occlusion.width === width && this.occlusion.height === height) return;
    this.occlusion?.dispose();
    this.reflection?.dispose();
    this.occlusion = new Texture(this.device, {
      label: 'screen-space-occlusion', size: [width, height], format: 'r8unorm',
      usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING,
    });
    // Reflections at half size: they are soft, and the march is the costly part.
    this.reflection = new Texture(this.device, {
      label: 'screen-space-reflection', size: [Math.max(1, width >> 1), Math.max(1, height >> 1)], format: 'rgba16float',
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
    this.reflectionPipeline ??= this.device.createRenderPipeline({
      label: 'screen-space-reflection',
      layout: 'auto',
      vertex: { module: this.module, entryPoint: 'vs_main' },
      fragment: { module: this.module, entryPoint: 'fs_reflection', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' },
    });
  }

  private ensureGroups(inputs: OpaqueEffectInputs): void {
    const key = `${inputs.generation}|${inputs.depth.width}x${inputs.depth.height}`;
    if (this.groups?.key === key) return;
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
      reflection: this.device.createBindGroup({
        label: 'screen-space-reflection',
        layout: this.reflectionPipeline!.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: { buffer: this.uniforms } },
          { binding: 1, resource: depth },
          { binding: 2, resource: normals },
          { binding: 3, resource: inputs.color.createView() },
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
    data.set(camera.projectionMatrix.elements, 0);
    data.set(camera.projectionMatrixInverse.elements, 16);
    data.set(camera.viewMatrix.elements, 32);
    let o = 48;
    data.set([inputs.width, inputs.height, 1 / inputs.width, 1 / inputs.height], o); o += 4;
    data.set([OCCLUSION_RADIUS, OCCLUSION_STRENGTH, this.settings.ambientOcclusion ? 1 : 0, this.frame++ % 64], o); o += 4;
    data.set([CONTACT_LENGTH, CONTACT_THICKNESS, this.settings.contactShadows ? 1 : 0, 0], o); o += 4;
    const light = this._view.copy(this.lightDirection).normalize().transformDirection(this._matrix.copy(camera.viewMatrix));
    data.set([light.x, light.y, light.z, 0], o); o += 4;
    data.set([this.settings.reflections ? 1 : 0, REFLECTION_STRENGTH, REFLECTION_DISTANCE, REFLECTION_THICKNESS], o); o += 4;
    data.set([camera.depthClearValue, 0, 0, 0], o);
    this.device.queue.writeBuffer(this.uniforms, 0, data);
  }
}
