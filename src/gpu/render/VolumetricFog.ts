import { Matrix4 } from '@math';
import { Buffer } from '../core/Buffer';
import { BufferUsage, ShaderStage, TextureUsage } from '../core/constants';
import type { GPULogger } from '../core/logger';
import { Shader } from '../core/Shader';
import { Texture } from '../core/Texture';
import type { ShaderComposer } from '../shaders/ShaderComposer';
import { shaderSources } from '../shaders';
import type { GPUCamera } from './GPUCamera';
import { LIGHT_FLOATS, type LightBuffer } from './LightBuffer';

/** Froxel grid size: screen tiles across, down, and depth slices. */
export const VOLUMETRIC_GRID = { width: 160, height: 90, slices: 64 } as const;

/** Nearest slice edge, in world units from the eye. */
export const VOLUMETRIC_NEAR = 0.5;

/** How the volumetric fog looks (RenderEnvironment.volumetricFog). */
export interface VolumetricFogSettings {
  /** Off by default: the scene uses the linear fog. */
  enabled: boolean;
  /** Henyey-Greenstein anisotropy of sun scattering (0 even, toward 1 forward). */
  anisotropy: number;
  /** Strength of sun forward-scatter and point-light glow. */
  lightScale: number;
  /** How much the density drifts with noise (0 uniform .. 1). */
  noise: number;
  /** How much darker the fog is inside the sun's shadow (0 .. 1). */
  shadowDarkness: number;
}

export function createVolumetricFogSettings(): VolumetricFogSettings {
  return { enabled: false, anisotropy: 0.4, lightScale: 1, noise: 0.35, shadowDarkness: 0.45 };
}

/** Slice spacing for a fog far distance: [near, far, log(far / near)]. */
export function volumetricRange(fogFar: number): [number, number, number] {
  const far = Math.max(fogFar * 1.25, VOLUMETRIC_NEAR * 2);
  return [VOLUMETRIC_NEAR, far, Math.log(far / VOLUMETRIC_NEAR)];
}

/** Lights glow in the fog only within their reach: those not down to 1/26 by this distance (area-wide fill and sun lights) are left out. */
export const GLOW_REACH = 60;
const GLOW_MIN_QUADRATIC = 25 / (GLOW_REACH * GLOW_REACH);
/** Groups of four lights the fog has room for (as in volumetricFog.wgsl). */
export const GLOW_LIGHT_GROUPS = 512;
/** Floats per group: x, y, z, quadratic attenuation, r, g and b of four lights. */
export const GLOW_GROUP_FLOATS = 28;

/**
 * Gather the lights that glow in the fog into groups of four, component by
 * component, for the shader to take four at a time. Returns the number of
 * groups; the last is filled up with black lights.
 */
export function packGlowLights(lights: Pick<LightBuffer, 'count' | 'records'>, out: Float32Array): number {
  const { count, records } = lights;
  const room = Math.floor(out.length / GLOW_GROUP_FLOATS) * 4;
  let packed = 0;
  for (let i = 0; i < count && packed < room; i++) {
    const from = i * LIGHT_FLOATS;
    // Ambient-only lights do not glow either.
    if (records[from + 7] > 0.5 || records[from + 3] < GLOW_MIN_QUADRATIC) continue;
    const to = (packed >> 2) * GLOW_GROUP_FLOATS + (packed & 3);
    if ((packed & 3) === 0) out.fill(0, to, to + GLOW_GROUP_FLOATS);
    for (let c = 0; c < 7; c++) out[to + c * 4] = records[from + c];
    packed++;
  }
  return Math.ceil(packed / 4);
}

/** Frame resources the inject pass reads; `key` changes when any is replaced. */
export interface VolumetricFrameResources {
  key: string;
  frame: GPUBuffer;
  shadowData: GPUBuffer;
  shadowMaps: GPUTextureView;
  shadowSampler: GPUSampler;
}

const PARAMS_BYTES = 96;

/**
 * Volumetric fog: injects scattered light and extinction into a froxel grid
 * each frame (sun shadowed through the frame's shadow maps) and integrates it
 * from the eye. Surfaces sample the integrated volume (frame bindings 8-9).
 */
export class VolumetricFog {
  private readonly injectPipeline: GPUComputePipeline;
  private readonly integratePipeline: GPUComputePipeline;
  private readonly frameLayout: GPUBindGroupLayout;
  private readonly injectLayout: GPUBindGroupLayout;
  private readonly integrateLayout: GPUBindGroupLayout;
  private readonly params: Buffer;
  private readonly paramsData = new Float32Array(PARAMS_BYTES / 4);
  private readonly glow: Buffer;
  private readonly glowData = new Float32Array(GLOW_LIGHT_GROUPS * GLOW_GROUP_FLOATS);
  private readonly inverse = new Matrix4();
  private scatter: Texture | null = null;
  private integrated: Texture | null = null;
  private readonly placeholder: Texture;
  private frameGroup: GPUBindGroup | null = null;
  private frameGroupKey = '';
  private injectGroup: GPUBindGroup | null = null;
  private integrateGroup: GPUBindGroup | null = null;
  /** Bumps when the integrated volume is allocated, so the frame bind group rebuilds. */
  generation = 0;

  constructor(readonly device: GPUDevice, composer: ShaderComposer, logger: GPULogger) {
    const shader = new Shader(device, composer.compose(shaderSources.volumetricFog), 'volumetric-fog');
    void shader.check(logger);
    const compute = ShaderStage.COMPUTE;
    this.frameLayout = device.createBindGroupLayout({
      label: 'volumetric-frame',
      entries: [
        { binding: 0, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 4, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 5, visibility: compute, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
        { binding: 6, visibility: compute, sampler: { type: 'comparison' } },
      ],
    });
    this.injectLayout = device.createBindGroupLayout({
      label: 'volumetric-inject',
      entries: [
        { binding: 0, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 1, visibility: compute, storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '3d' } },
        { binding: 4, visibility: compute, buffer: { type: 'uniform' } },
      ],
    });
    this.integrateLayout = device.createBindGroupLayout({
      label: 'volumetric-integrate',
      entries: [
        { binding: 0, visibility: compute, buffer: { type: 'uniform' } },
        { binding: 2, visibility: compute, texture: { sampleType: 'unfilterable-float', viewDimension: '3d' } },
        { binding: 3, visibility: compute, storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '3d' } },
      ],
    });
    this.injectPipeline = device.createComputePipeline({
      label: 'volumetric-inject',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.injectLayout] }),
      compute: { module: shader.module, entryPoint: 'cs_inject' },
    });
    this.integratePipeline = device.createComputePipeline({
      label: 'volumetric-integrate',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.integrateLayout] }),
      compute: { module: shader.module, entryPoint: 'cs_integrate' },
    });
    this.params = new Buffer(device, { label: 'volumetric-params', size: PARAMS_BYTES, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.glow = new Buffer(device, { label: 'volumetric-glow', size: this.glowData.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    // Bound until the fog first runs: clear air (nothing gathered, full transmittance).
    this.placeholder = new Texture(device, {
      label: 'volumetric-off', size: [1, 1, 1], dimension: '3d', format: 'rgba16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST,
    });
    device.queue.writeTexture({ texture: this.placeholder.handle }, new Uint16Array([0, 0, 0, 0x3c00]), { bytesPerRow: 8 }, [1, 1, 1]);
  }

  /** The integrated volume for surfaces to sample. */
  view(): GPUTextureView {
    return (this.integrated ?? this.placeholder).createView({ dimension: '3d' });
  }

  private ensureVolumes(): void {
    if (this.scatter) return;
    const { width, height, slices } = VOLUMETRIC_GRID;
    const make = (label: string) => new Texture(this.device, {
      label, size: [width, height, slices], dimension: '3d', format: 'rgba16float',
      usage: TextureUsage.TEXTURE_BINDING | TextureUsage.STORAGE_BINDING,
    });
    const scatter = this.scatter = make('volumetric-scatter');
    const integrated = this.integrated = make('volumetric-integrated');
    this.injectGroup = this.device.createBindGroup({
      label: 'volumetric-inject', layout: this.injectLayout,
      entries: [
        { binding: 0, resource: { buffer: this.params.handle } },
        { binding: 1, resource: scatter.createView({ dimension: '3d' }) },
        { binding: 4, resource: { buffer: this.glow.handle } },
      ],
    });
    this.integrateGroup = this.device.createBindGroup({
      label: 'volumetric-integrate', layout: this.integrateLayout,
      entries: [
        { binding: 0, resource: { buffer: this.params.handle } },
        { binding: 2, resource: scatter.createView({ dimension: '3d' }) },
        { binding: 3, resource: integrated.createView({ dimension: '3d' }) },
      ],
    });
    this.generation++;
  }

  /**
   * Allocate the volumes (once) so the frame bind group can take the real
   * volume before this frame's draws are recorded.
   */
  prepare(): void {
    this.ensureVolumes();
  }

  /** Record this frame's inject and integrate dispatches. */
  encode(encoder: GPUCommandEncoder, camera: GPUCamera, settings: VolumetricFogSettings, lights: LightBuffer, resources: VolumetricFrameResources): void {
    this.ensureVolumes();
    if (!this.frameGroup || this.frameGroupKey !== resources.key) {
      this.frameGroupKey = resources.key;
      this.frameGroup = this.device.createBindGroup({
        label: 'volumetric-frame', layout: this.frameLayout,
        entries: [
          { binding: 0, resource: { buffer: resources.frame } },
          { binding: 4, resource: { buffer: resources.shadowData } },
          { binding: 5, resource: resources.shadowMaps },
          { binding: 6, resource: resources.shadowSampler },
        ],
      });
    }
    const groups = packGlowLights(lights, this.glowData);
    if (groups) this.device.queue.writeBuffer(this.glow.handle, 0, this.glowData, 0, groups * GLOW_GROUP_FLOATS);
    const { width, height, slices } = VOLUMETRIC_GRID;
    const d = this.paramsData;
    d.set(this.inverse.copy(camera.viewProjectionMatrix).invert().elements, 0);
    d[16] = width; d[17] = height; d[18] = slices; d[19] = groups;
    d[20] = settings.anisotropy; d[21] = settings.lightScale; d[22] = settings.noise; d[23] = settings.shadowDarkness;
    this.device.queue.writeBuffer(this.params.handle, 0, d);

    const pass = encoder.beginComputePass({ label: 'volumetric-fog' });
    pass.setBindGroup(0, this.frameGroup);
    pass.setPipeline(this.injectPipeline);
    pass.setBindGroup(1, this.injectGroup!);
    pass.dispatchWorkgroups(Math.ceil(width / 4), Math.ceil(height / 4), Math.ceil(slices / 4));
    pass.setPipeline(this.integratePipeline);
    pass.setBindGroup(1, this.integrateGroup!);
    pass.dispatchWorkgroups(Math.ceil(width / 8), Math.ceil(height / 8), 1);
    pass.end();
  }

  dispose(): void {
    this.scatter?.dispose();
    this.integrated?.dispose();
    this.placeholder.dispose();
    this.params.dispose();
    this.glow.dispose();
  }
}
