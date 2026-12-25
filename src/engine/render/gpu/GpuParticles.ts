import { Sphere, Vector3, type Matrix4 } from "@math";
import { BufferUsage, Geometry, Instances, Material, Mesh, ShaderStage, type ComputeJob, type MaterialTexture, type ShaderComposer, type ShaderLibrary } from "@gpu";
import {
  OdysseyParticleEmitter, PARTICLE_FLOATS, type EmitterEnvironment,
} from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import type { GpuTextureCache, GpuTextureEntry } from "@engine/render/gpu/GpuTextureCache";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import odysseyParticleSource from "@engine/render/gpu/shaders/odysseyParticle.wgsl";
import odysseyParticleSimSource from "@engine/render/gpu/shaders/odysseyParticleSim.wgsl";
import odysseyRibbonSource from "@engine/render/gpu/shaders/odysseyRibbon.wgsl";
import odysseyChunkSource from "@engine/render/gpu/shaders/odysseyChunk.wgsl";
import { GpuPointWind, type PointWindSource } from "@engine/render/gpu/GpuPointWind";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";
import { OdysseyRibbonEmitter, RIBBON_SAMPLE_FLOATS } from "@engine/odyssey/emitter/OdysseyRibbonEmitter";
import { GpuWalkmeshCollision } from "@engine/render/gpu/GpuWalkmeshCollision";

export const ODYSSEY_PARTICLE_SHADER = 'odyssey-particle';
export const ODYSSEY_RIBBON_SHADER = 'odyssey-ribbon';
export const ODYSSEY_CHUNK_SHADER = 'odyssey-chunk';

/** Floats in the emitter header at the front of each particle buffer (EmitterParams). */
export const EMITTER_HEADER_FLOATS = 48;
const HEADER_BYTES = EMITTER_HEADER_FLOATS * 4;
/** A header float that is always 0 (see packEmitterHeader). */
export const EMITTER_HEADER_SPARE = 43;
const PARTICLE_BYTES = PARTICLE_FLOATS * 4;
const SIM_FLOATS = 36;
/** Emitter steps a system's buffer starts with room for. */
const INITIAL_STEPS = 32;
const WORKGROUP = 64;

/** World units a soft (scene depth) emitter fades over near geometry. */
export const SOFT_PARTICLE_DISTANCE = 0.5;

export function registerParticleShader(shaders: ShaderLibrary): void {
  if (!shaders.composer.has('odyssey_soft_particles')) shaders.composer.register('odyssey_soft_particles', softParticlesSource);
  if (!shaders.has(ODYSSEY_PARTICLE_SHADER)) shaders.register(ODYSSEY_PARTICLE_SHADER, odysseyParticleSource);
  if (!shaders.has(ODYSSEY_RIBBON_SHADER)) shaders.register(ODYSSEY_RIBBON_SHADER, odysseyRibbonSource);
  if (!shaders.has(ODYSSEY_CHUNK_SHADER)) shaders.register(ODYSSEY_CHUNK_SHADER, odysseyChunkSource);
}

/** A chunk emitter's model: the mesh every particle draws and its texture. */
export interface ParticleChunk {
  geometry: Geometry;
  texture: MaterialTexture;
}

/** Loads a chunk model by resref (null when missing or meshless). */
export type ParticleChunkLoader = (resref: string) => Promise<ParticleChunk | null>;

/** The chunk model resref of an emitter node, or '' for quad particles. */
export function chunkResRef(node: OdysseyModelNodeEmitter): string {
  const name = (node.chunkResRef ?? '').toLowerCase().trim();
  return name && name !== 'null' ? name : '';
}

/** An emitter the GPU path draws: particles or a ribbon. */
export interface GpuEmitterHandle {
  readonly control: OdysseyParticleEmitter;
  readonly mesh: Mesh;
  /**
   * Tick at the node's world matrix; `target` is the reference node's world
   * matrix (lightning and point-to-point end). A `delta` of 0 (the game
   * paused) holds every particle as it is once the emitter has ticked.
   */
  update(delta: number, matrixWorld: Matrix4, rootZ?: number, target?: Matrix4 | null, objectAlpha?: number): void;
  dispose(): void;
}

/** Emitters the GPU path draws. */
export function supportsGpuEmitter(node: OdysseyModelNodeEmitter): boolean {
  return OdysseyRibbonEmitter.supportsRibbon(node) || OdysseyParticleEmitter.supports(node);
}

/** The GPU emitter for an MDL emitter node, or null when it is not supported yet. */
export function createGpuEmitter(system: GpuParticleSystem, node: OdysseyModelNodeEmitter, textures: GpuTextureCache, pending: Promise<void>[], options: EmitterDrawOptions = {}): GpuEmitterHandle | null {
  if (OdysseyRibbonEmitter.supportsRibbon(node)) return new GpuRibbonEmitter(system, node, textures, pending, options);
  if (OdysseyParticleEmitter.supports(node)) return new GpuEmitter(system, node, textures, pending, options);
  return null;
}

/** Opaque, lit chunk material; visible once the chunk model loads. */
function createChunkMaterial(node: OdysseyModelNodeEmitter): Material {
  const material = new Material();
  material.name = `${node.name ?? 'emitter'}_chunk`;
  material.shader = ODYSSEY_CHUNK_SHADER;
  material.side = 'double';
  material.visible = false;
  return material;
}

/**
 * How an emitter's particles reach the screen, from its MDL blend name (any
 * case): 'Normal' blends by alpha, 'PunchThrough' / 'Punch-Through' draws
 * unblended behind an alpha test, and every other name ('Lighten' included)
 * adds.
 */
export type EmitterBlend = 'normal' | 'punch' | 'additive';

export function emitterBlend(blendMode: string | undefined): EmitterBlend {
  const name = (blendMode ?? '').toLowerCase();
  if (name === 'normal') return 'normal';
  if (name === 'punchthrough' || name === 'punch-through') return 'punch';
  return 'additive';
}

/**
 * Alpha a punch-through particle must exceed to draw: 0.35 when its texture's
 * TXI asks for punch-through blending, otherwise anything above 0.
 */
export const PUNCH_TEXTURE_ALPHA_REF = 0.35;

export function punchAlphaRef(txiBlending: TXIBlending | undefined): number {
  return txiBlending === TXIBlending.PUNCHTHROUGH ? PUNCH_TEXTURE_ALPHA_REF : 0;
}

/** Draw-only options for an emitter's materials. */
export interface EmitterDrawOptions {
  /** The model takes area fog (its MDL header's fogged flag). Default true. */
  fogged?: boolean;
}

/**
 * Frame-blended emitters draw their sheet frame at half weight, then four
 * more passes of the neighbouring frames (next, previous, two ahead, two
 * back), added without fog.
 */
export const FRAME_BLEND_PASSES = 4;

/**
 * An emitter's draw state: depth writes off, the blend from emitterBlend,
 * and area fog for blended and punch-through particles of fogged models
 * (added particles and frame-blend passes skip fog). `framePass` is 0 for
 * the main draw, 1-4 for the frame-blend passes.
 */
export function configureEmitterMaterial(material: Material, node: OdysseyModelNodeEmitter, framePass = 0, options: EmitterDrawOptions = {}): Material {
  const blend = emitterBlend(node.blendMode);
  material.transparent = true;
  material.depthWrite = false;
  material.blending = blend === 'normal' && framePass === 0 ? 'normal' : blend === 'punch' ? 'none' : 'additive';
  if (blend === 'punch') material.defines.PARTICLE_ALPHA_TEST = true;
  else delete material.defines.PARTICLE_ALPHA_TEST;
  if (blend !== 'additive' && framePass === 0 && options.fogged !== false) material.defines.PARTICLE_FOG = true;
  else delete material.defines.PARTICLE_FOG;
  if (node.frameBlending) material.defines.FRAME_BLEND = true;
  else delete material.defines.FRAME_BLEND;
  if (node.frameBlending && framePass > 0) material.defines.FRAME_PASS = framePass;
  else delete material.defines.FRAME_PASS;
  return material;
}

/** Unlit emitter material; visible once its texture loads. */
function createEmitterMaterial(node: OdysseyModelNodeEmitter, shader: string, doubleSided: boolean, framePass: number, options: EmitterDrawOptions): Material {
  const material = new Material();
  material.name = framePass ? `${node.name ?? 'emitter'}_frame${framePass}` : node.name ?? 'emitter';
  material.shader = shader;
  configureEmitterMaterial(material, node, framePass, options);
  material.side = doubleSided ? 'double' : 'front';
  material.readsSceneDepth = !!node.flags?.isDepthTexture;
  material.visible = false;
  return material;
}

/** Load the emitter texture into every material; `onTexture` sees the loaded entry first. */
function loadEmitterTexture(node: OdysseyModelNodeEmitter, materials: readonly Material[], textures: GpuTextureCache, pending: Promise<void>[], onTexture?: (texture: GpuTextureEntry) => void): void {
  const name = (node.textureResRef ?? '').toLowerCase().trim();
  pending.push((name && name !== 'null' ? textures.load(name) : Promise.resolve(null)).then((texture) => {
    if (!texture) return;
    onTexture?.(texture);
    for (const material of materials) {
      material.setTexture('map', { texture: texture.uploaded.texture, dimension: '2d' });
      material.visible = true;
      material.markStateChanged();
    }
  }));
}

/** odysseyParticle.wgsl render mode for an MDL render mode. */
export function particleRenderMode(renderMode: string): number {
  switch (renderMode) {
    case 'Normal': return 1;
    case 'Billboard_to_World_Z': return 2;
    case 'Aligned_to_World_Z': return 3;
    case 'Billboard_to_Local_Z': return 4;
    case 'Aligned_to_Particle_Dir': return 5;
    case 'Motion_Blur': return 6;
    default: return 0;
  }
}

const NO_AXES = new Float64Array(9);
/** What an emitter's tick is told; read during the call only. */
const _tickEnvironment: EmitterEnvironment = {};
const _ribbonEnvironment: EmitterEnvironment = {};

/** Per-frame draw values packed with an emitter's header. */
export interface EmitterHeaderDraw {
  /** The owning model's alpha (fades), multiplied into every particle. Default 1. */
  objectAlpha?: number;
  /** Punch-through alpha reference (punchAlphaRef). Default 0. */
  alphaRef?: number;
  /** Leave the emitter's axes out unless its render mode places quads along them (chunk models always read them). */
  quads?: boolean;
}

function sameFloats(a: Float32Array, b: Float32Array): boolean {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function put(out: Float32Array, at: number, x: number, y: number, z: number, w: number): void {
  out[at] = x; out[at + 1] = y; out[at + 2] = z; out[at + 3] = w;
}

/** Pack an emitter's draw parameters into the EmitterParams header. */
export function packEmitterHeader(emitter: OdysseyParticleEmitter, out: Float32Array, draw: EmitterHeaderDraw = {}): Float32Array {
  const node = emitter.node;
  const step = emitter.step;
  const { colorStart: cs, colorMid: cm, colorEnd: ce } = emitter;
  const objectAlpha = draw.objectAlpha ?? 1;
  put(out, 0, cs.r, cs.g, cs.b, step.alpha * Math.min(Math.max(objectAlpha, 0), 1));
  put(out, 4, cm.r, cm.g, cm.b, node.deadSpace || 0);
  put(out, 8, ce.r, ce.g, ce.b, draw.alphaRef ?? 0);
  put(out, 12, emitter.opacity[0], emitter.opacity[1], emitter.opacity[2], emitter.angle);
  const sizesY = emitter.sizesY;
  put(out, 16, emitter.sizes[0], emitter.sizes[1], emitter.sizes[2], sizesY[0] > 0 || sizesY[1] > 0 || sizesY[2] > 0 ? 1 : 0);
  put(out, 20, sizesY[0], sizesY[1], sizesY[2], emitter.fps > 0 ? emitter.fps : 0);
  put(out, 24, emitter.percentStart, emitter.percentMid, emitter.percentEnd, node.loop ?? 1);
  put(out, 28, emitter.gridX, emitter.gridY, emitter.frameStart, emitter.frameEnd);
  const mode = particleRenderMode(node.renderMode);
  // A camera-facing emitter that turns (a bird in a flock) then has nothing new to upload.
  const axes = draw.quads && mode !== 4 && mode !== 5 ? NO_AXES : emitter.axes();
  put(out, 32, axes[0], axes[1], axes[2], node.flags?.isRandom ? 1 : 0);
  put(out, 36, axes[3], axes[4], axes[5], mode);
  put(out, 40, axes[6], axes[7], axes[8], 0);
  // Particle colour is the colour curve alone: neither game lights or tints
  // billboards by the area ambient, whatever the emitter's tinted flag says.
  put(out, 44, 0, 0, 0, node.flags?.isDepthTexture ? SOFT_PARTICLE_DISTANCE : 0);
  return out;
}

/** Pack a tick's step into SimParams, `at` floats into `out`. */
export function packSimParams(emitter: OdysseyParticleEmitter, out: Float32Array, at = 0): Float32Array {
  const s = emitter.step;
  out[at] = s.delta; out[at + 1] = emitter.mass * 9.81; out[at + 2] = s.flags; out[at + 3] = emitter.highWater;
  out[at + 4] = s.position.x; out[at + 5] = s.position.y; out[at + 6] = s.position.z; out[at + 7] = s.blur;
  out[at + 8] = s.previousPosition.x; out[at + 9] = s.previousPosition.y; out[at + 10] = s.previousPosition.z; out[at + 11] = Math.abs(1 - s.delta);
  out[at + 12] = s.deltaRotation.x; out[at + 13] = s.deltaRotation.y; out[at + 14] = s.deltaRotation.z; out[at + 15] = s.deltaRotation.w;
  out[at + 16] = s.wind.x; out[at + 17] = s.wind.y; out[at + 18] = s.wind.z; out[at + 19] = s.p2pTransit;
  out[at + 20] = s.p2pTarget.x; out[at + 21] = s.p2pTarget.y; out[at + 22] = s.p2pTarget.z; out[at + 23] = s.p2pThresholdSq;
  out[at + 24] = s.p2pControl1.x; out[at + 25] = s.p2pControl1.y; out[at + 26] = s.p2pControl1.z; out[at + 27] = emitter.drag;
  out[at + 28] = s.p2pControl2.x; out[at + 29] = s.p2pControl2.y; out[at + 30] = s.p2pControl2.z; out[at + 31] = emitter.gravity;
  out[at + 32] = emitter.bounceCo; out[at + 33] = emitter.node.flags?.canSplat ? emitter.sizes[0] : 0; out[at + 34] = s.weatherCenter.x; out[at + 35] = s.weatherCenter.y;
  return out;
}

/** What emitters read from the scene each frame. */
export interface ParticleEnvironment extends EmitterEnvironment {
  /** Receives an explosion's gust (centre, radius, seconds) when an emitter detonates. */
  onBlast?: (position: Vector3, radius: number, length: number) => void;
}

/**
 * Simulates every live emitter's particles in one compute pass per frame
 * (a renderer compute job). Emitters register themselves while they draw.
 */
export class GpuParticleSystem implements ComputeJob {
  readonly emitters = new Set<GpuEmitter>();
  readonly ribbons = new Set<GpuRibbonEmitter>();
  /** Loads chunk-emitter models; chunk emitters stay hidden without one. */
  chunkLoader: ParticleChunkLoader | null = null;
  readonly environment: ParticleEnvironment = { cameraPosition: new Vector3(), windLevel: 0 };
  /** Area walkmesh that bouncing particles collide with. */
  readonly collision: GpuWalkmeshCollision;
  /** Point-source gusts wind-affected particles drift away from. */
  readonly pointWind: GpuPointWind;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipeline: GPUComputePipeline;
  readonly quad: Geometry;
  /** This frame's SimParams, one aligned slot per stepped emitter: uploaded with one write. */
  private steps: GPUBuffer | null = null;
  private stepData = new Float32Array(0);
  private readonly stepStride: number;
  private readonly stepping: GpuEmitter[] = [];
  private readonly stepCounts: number[] = [];

  constructor(readonly device: GPUDevice, composer: ShaderComposer) {
    const module = device.createShaderModule({ label: 'odyssey-particle-sim', code: composer.compose(odysseyParticleSimSource, {}) });
    this.layout = device.createBindGroupLayout({
      label: 'odyssey-particle-sim',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'uniform', hasDynamicOffset: true, minBindingSize: SIM_FLOATS * 4 } },
        { binding: 1, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.collision = new GpuWalkmeshCollision(device);
    this.pointWind = new GpuPointWind(device);
    this.pipeline = device.createComputePipeline({
      label: 'odyssey-particle-sim',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout, this.collision.layout, this.pointWind.layout] }),
      compute: { module, entryPoint: 'cs_main' },
    });
    this.quad = createParticleQuad();
    const align = device.limits.minUniformBufferOffsetAlignment;
    this.stepStride = Math.ceil((SIM_FLOATS * 4) / align) * align;
  }

  /** One emitter's particles with a step buffer: bound at the emitter's slot in it. */
  createBindGroup(steps: GPUBuffer, particles: GPUBuffer): GPUBindGroup {
    return this.device.createBindGroup({
      label: 'odyssey-particle-sim',
      layout: this.layout,
      entries: [{ binding: 0, resource: { buffer: steps, size: SIM_FLOATS * 4 } }, { binding: 1, resource: { buffer: particles } }],
    });
  }

  /** This frame's gusts; call before ticking emitters. */
  setPointWinds(sources: readonly PointWindSource[]): void {
    this.pointWind.update(sources);
    this.environment.pointWind = this.pointWind.count > 0;
  }

  /** Dispose every emitter and ribbon (area switch). */
  disposeAll(): void {
    for (const emitter of [...this.emitters]) emitter.dispose();
    for (const ribbon of [...this.ribbons]) ribbon.dispose();
    this.steps?.destroy();
    this.steps = null;
  }

  encode(encoder: GPUCommandEncoder, timestampWrites?: (label: string) => GPUComputePassTimestampWrites | undefined): void {
    const { stepping, stepCounts, stepStride } = this;
    stepping.length = stepCounts.length = 0;
    for (const emitter of this.emitters) {
      const count = emitter.takeStep();
      if (count <= 0) continue;
      stepping.push(emitter);
      stepCounts.push(count);
    }
    if (stepping.length === 0) return;
    const steps = this.stepBuffer(stepping.length);
    const floats = stepStride / 4;
    for (let i = 0; i < stepping.length; i++) packSimParams(stepping[i].control, this.stepData, i * floats);
    this.device.queue.writeBuffer(steps, 0, this.stepData, 0, (stepping.length - 1) * floats + SIM_FLOATS);
    // The last frame drew these buffers. Written to here, they are all ready for
    // the steps at once; else each step would wait for the one before it to end.
    for (let i = 0; i < stepping.length; i++) stepping[i].touch(encoder);
    const pass = encoder.beginComputePass({ label: 'odyssey-particles', timestampWrites: timestampWrites?.('particles') });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(1, this.collision.group);
    pass.setBindGroup(2, this.pointWind.group);
    for (let i = 0; i < stepping.length; i++) {
      pass.setBindGroup(0, stepping[i].simGroup(steps), [i * stepStride]);
      pass.dispatchWorkgroups(Math.ceil(stepCounts[i] / WORKGROUP));
    }
    pass.end();
    // Hold no emitter past its disposal.
    stepping.length = 0;
  }

  /** The step buffer, with room for `count` emitters. */
  private stepBuffer(count: number): GPUBuffer {
    const bytes = count * this.stepStride;
    if (this.steps && this.steps.size >= bytes) return this.steps;
    let size = INITIAL_STEPS * this.stepStride;
    while (size < bytes) size *= 2;
    this.steps?.destroy();
    this.steps = this.device.createBuffer({ label: 'emitter-steps', size, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.stepData = new Float32Array(size / 4);
    return this.steps;
  }
}

/** Unit quad (corners in [-0.5, 0.5], v up) every particle instance draws. */
export function createParticleQuad(): Geometry {
  const geometry = new Geometry();
  geometry.name = 'particle-quad';
  geometry.setAttribute('position', new Float32Array([-0.5, 0.5, 0, 0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 0]), 3);
  geometry.setAttribute('uv', new Float32Array([0, 1, 1, 1, 0, 0, 1, 0]), 2);
  geometry.setIndex(new Uint16Array([0, 2, 1, 2, 3, 1]));
  return geometry;
}

/**
 * An MDL emitter on the GPU: its OdysseyParticleEmitter decides births and
 * lifetimes; the particle records live in a storage buffer (EmitterParams
 * header first) that the system's compute pass moves and the mesh draws,
 * one instance per slot.
 */
export class GpuEmitter implements GpuEmitterHandle {
  readonly control: OdysseyParticleEmitter;
  readonly mesh: Mesh;
  readonly material: Material;
  /** Frame-blend passes (FRAME_BLEND_PASSES meshes, children of `mesh`), or none. */
  readonly framePasses: Mesh[] = [];
  /** Punch-through alpha reference, set once the texture loads. */
  private alphaRef = 0;
  private buffer: GPUBuffer;
  /** Its particles bound with the system's step buffer, for the pair it was made for. */
  private group: { steps: GPUBuffer; particles: GPUBuffer; bound: GPUBindGroup } | null = null;
  private capacity: number;
  private readonly header = new Float32Array(EMITTER_HEADER_FLOATS);
  private readonly headerDraw: EmitterHeaderDraw;
  private pendingCount = 0;
  private ticked = false;
  private objectAlpha = 1;

  constructor(private readonly system: GpuParticleSystem, node: OdysseyModelNodeEmitter, textures: GpuTextureCache, pending: Promise<void>[], options: EmitterDrawOptions = {}) {
    this.control = new OdysseyParticleEmitter(node);
    this.capacity = this.control.capacity;
    this.buffer = this.createBuffer(this.capacity);

    const chunk = chunkResRef(node);
    this.headerDraw = { quads: !chunk };
    const doubleSided = !!node.twoSidedTex || node.renderMode === 'Billboard_to_Local_Z' || node.renderMode === 'Motion_Blur';
    this.material = chunk ? createChunkMaterial(node) : createEmitterMaterial(node, ODYSSEY_PARTICLE_SHADER, doubleSided, 0, options);
    this.mesh = this.createMesh(this.material, `${node.name ?? 'emitter'}_particles`);
    if (!chunk) {
      const materials = [this.material];
      if (node.frameBlending) {
        for (let pass = 1; pass <= FRAME_BLEND_PASSES; pass++) {
          const material = createEmitterMaterial(node, ODYSSEY_PARTICLE_SHADER, doubleSided, pass, options);
          const passMesh = this.createMesh(material, `${node.name ?? 'emitter'}_frame${pass}`);
          // Each pass draws just after the one before it.
          passMesh.sortBias = pass * 1e-4;
          this.mesh.add(passMesh);
          this.framePasses.push(passMesh);
          materials.push(material);
        }
      }
      loadEmitterTexture(node, materials, textures, pending, (texture) => { this.alphaRef = punchAlphaRef(texture.txi?.blending); });
    }
    system.emitters.add(this);
    if (chunk) pending.push(this.loadChunk(chunk));
  }

  private createMesh(material: Material, name: string): Mesh {
    const mesh = new Mesh(this.system.quad, material);
    mesh.name = name;
    mesh.renderOrder = this.control.node.renderOrder || 0;
    const instances = Instances.fromBuffer(this.buffer, this.capacity, PARTICLE_FLOATS);
    instances.count = 0;
    // Particles live in world space: never cull the emitter by its node's bounds.
    instances.boundingSphere = new Sphere(new Vector3(), 1e9);
    mesh.instances = instances;
    return mesh;
  }

  /** Chunk emitters draw the chunk model's mesh per particle instead of a quad. */
  private async loadChunk(resref: string): Promise<void> {
    const loaded = await this.system.chunkLoader?.(resref).catch((): null => null);
    if (!loaded) return;
    this.mesh.geometry = loaded.geometry;
    this.material.setTexture('map', loaded.texture);
    this.material.visible = true;
    this.material.markStateChanged();
  }

  /** Tick the emitter at its node's world matrix and queue its records and step. */
  update(delta: number, matrixWorld: Matrix4, rootZ?: number, target?: Matrix4 | null, objectAlpha = 1): void {
    const sortCenter = (this.mesh.sortCenter ??= new Vector3()).setFromMatrixPosition(matrixWorld);
    for (const pass of this.framePasses) {
      pass.sortCenter = sortCenter;
      const material = pass.material;
      if (material.distortionMask !== this.material.distortionMask) {
        material.distortionMask = this.material.distortionMask;
        material.markStateChanged();
      }
    }
    if (objectAlpha !== this.objectAlpha) {
      this.objectAlpha = objectAlpha;
      // A fade changes only the header, which a paused emitter still rewrites.
      if (this.ticked) {
        this.system.device.queue.writeBuffer(this.buffer, 0, this.packHeader());
        this.headerBuffer = null;
      }
    }
    // Paused: no births, no ageing and no simulation step; the records stand.
    if (delta <= 0 && this.ticked) return;
    this.ticked = true;
    const control = this.control;
    control.target = target ?? null;
    const env = this.system.environment;
    const told = _tickEnvironment;
    told.cameraPosition = env.cameraPosition;
    told.windLevel = env.windLevel;
    told.pointWind = env.pointWind;
    told.rootZ = rootZ;
    told.collision = this.system.collision.loaded;
    control.tick(delta, matrixWorld, told);
    const blast = control.takeBlast();
    if (blast) env.onBlast?.(control.step.position, blast.radius, blast.length);
    if (control.capacity > this.capacity) this.grow(control.capacity);
    this.pendingCount = control.highWater;
    const count = control.drawable ? control.highWater : 0;
    this.mesh.instances!.count = count;
    for (const pass of this.framePasses) pass.instances!.count = count;
    // Between bursts nothing steps or draws: the header is packed when something next does.
    if (control.highWater <= 0) return;
    const queue = this.system.device.queue;
    this.writeRecords(queue);
    this.packHeader();
    if (!sameFloats(this.header, this.headerSent) || this.headerBuffer !== this.buffer) {
      this.headerSent.set(this.header);
      this.headerBuffer = this.buffer;
      queue.writeBuffer(this.buffer, 0, this.header);
    }
  }

  /** Its particles bound with the step buffer `steps`. */
  simGroup(steps: GPUBuffer): GPUBindGroup {
    if (this.group === null || this.group.steps !== steps || this.group.particles !== this.buffer) {
      this.group = { steps, particles: this.buffer, bound: this.system.createBindGroup(steps, this.buffer) };
    }
    return this.group.bound;
  }

  /** The header as last uploaded, and the buffer it went to: most emitters' stands still. */
  private readonly headerSent = new Float32Array(this.header.length);
  private headerBuffer: GPUBuffer | null = null;

  private packHeader(): Float32Array {
    this.headerDraw.objectAlpha = this.objectAlpha;
    this.headerDraw.alphaRef = this.alphaRef;
    return packEmitterHeader(this.control, this.header, this.headerDraw);
  }

  /** Write its buffer on the GPU, changing nothing: a 0 where the header has one. */
  touch(encoder: GPUCommandEncoder): void {
    encoder.clearBuffer(this.buffer, EMITTER_HEADER_SPARE * 4, 4);
  }

  /** Slots to simulate this frame (0 once taken, until the next update). */
  takeStep(): number {
    const count = this.pendingCount;
    this.pendingCount = 0;
    return count;
  }

  dispose(): void {
    this.system.emitters.delete(this);
    this.buffer.destroy();
  }

  /** Write runs of consecutive born slots with one call each. */
  private writeRecords(queue: GPUQueue): void {
    const slots = this.control.writeSlots;
    const data = this.control.writeData;
    let i = 0;
    while (i < slots.length) {
      let j = i + 1;
      while (j < slots.length && slots[j] === slots[j - 1] + 1) j++;
      queue.writeBuffer(this.buffer, HEADER_BYTES + slots[i] * PARTICLE_BYTES, data, i * PARTICLE_FLOATS, (j - i) * PARTICLE_FLOATS);
      i = j;
    }
  }

  private createBuffer(capacity: number): GPUBuffer {
    return this.system.device.createBuffer({
      label: `emitter:${this.control.node.name}`,
      size: HEADER_BYTES + Math.max(1, capacity) * PARTICLE_BYTES,
      usage: BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC,
    });
  }

  /** Move the live records into a larger buffer. */
  private grow(capacity: number): void {
    const device = this.system.device;
    const next = this.createBuffer(capacity);
    const encoder = device.createCommandEncoder({ label: 'emitter-grow' });
    encoder.copyBufferToBuffer(this.buffer, 0, next, 0, HEADER_BYTES + this.capacity * PARTICLE_BYTES);
    device.queue.submit([encoder.finish()]);
    this.buffer.destroy();
    this.buffer = next;
    this.capacity = capacity;
    this.mesh.instances!.setBuffer(next, capacity);
    for (const pass of this.framePasses) pass.instances!.setBuffer(next, capacity);
  }
}

/**
 * A linked-trail or lightning emitter on the GPU: its OdysseyRibbonEmitter
 * lays out the samples each tick; they are uploaded behind the
 * EmitterParams header and drawn as one camera-facing quad per segment.
 */
export class GpuRibbonEmitter implements GpuEmitterHandle {
  readonly control: OdysseyRibbonEmitter;
  readonly mesh: Mesh;
  readonly material: Material;
  private buffer: GPUBuffer;
  private capacity: number;
  private readonly header = new Float32Array(EMITTER_HEADER_FLOATS);
  /** The header as last uploaded, and the buffer it went to. */
  private readonly headerSent = new Float32Array(EMITTER_HEADER_FLOATS);
  private headerBuffer: GPUBuffer | null = null;
  private readonly headerDraw: EmitterHeaderDraw = {};
  private ticked = false;
  /** Punch-through alpha reference, set once the texture loads. */
  private alphaRef = 0;

  constructor(private readonly system: GpuParticleSystem, node: OdysseyModelNodeEmitter, textures: GpuTextureCache, pending: Promise<void>[], options: EmitterDrawOptions = {}) {
    this.control = new OdysseyRibbonEmitter(node);
    this.capacity = this.control.sampleCapacity;
    this.buffer = this.createBuffer(this.capacity);
    this.material = createEmitterMaterial(node, ODYSSEY_RIBBON_SHADER, true, 0, options);
    // Trails draw in one pass: no frame blending.
    delete this.material.defines.FRAME_BLEND;
    loadEmitterTexture(node, [this.material], textures, pending, (texture) => { this.alphaRef = punchAlphaRef(texture.txi?.blending); });
    const mesh = new Mesh(system.quad, this.material);
    mesh.name = `${node.name ?? 'emitter'}_ribbon`;
    mesh.renderOrder = node.renderOrder || 0;
    const instances = Instances.fromBuffer(this.buffer, this.capacity, RIBBON_SAMPLE_FLOATS);
    instances.count = 0;
    // Samples are world space: never cull by the node's bounds.
    instances.boundingSphere = new Sphere(new Vector3(), 1e9);
    mesh.instances = instances;
    this.mesh = mesh;
    system.ribbons.add(this);
  }

  update(delta: number, matrixWorld: Matrix4, rootZ?: number, target?: Matrix4 | null): void {
    (this.mesh.sortCenter ??= new Vector3()).setFromMatrixPosition(matrixWorld);
    // Paused: the trail or bolt holds its shape (lightning re-randomises every tick).
    if (delta <= 0 && this.ticked) return;
    this.ticked = true;
    const control = this.control;
    control.lightningTarget = target ? (control.lightningTarget ?? new Vector3()).setFromMatrixPosition(target) : null;
    _ribbonEnvironment.rootZ = rootZ;
    control.tick(delta, matrixWorld, _ribbonEnvironment);
    const count = control.sampleCount;
    if (count > this.capacity) this.grow(count);
    const queue = this.system.device.queue;
    this.headerDraw.alphaRef = this.alphaRef;
    packEmitterHeader(control, this.header, this.headerDraw);
    if (this.headerBuffer !== this.buffer || !sameFloats(this.header, this.headerSent)) {
      this.headerSent.set(this.header);
      this.headerBuffer = this.buffer;
      queue.writeBuffer(this.buffer, 0, this.header);
    }
    if (count >= 2) queue.writeBuffer(this.buffer, HEADER_BYTES, control.samples, 0, count * RIBBON_SAMPLE_FLOATS);
    this.mesh.instances!.count = count >= 2 ? count - 1 : 0;
  }

  dispose(): void {
    this.system.ribbons.delete(this);
    this.buffer.destroy();
  }

  private createBuffer(capacity: number): GPUBuffer {
    return this.system.device.createBuffer({
      label: `ribbon:${this.control.node.name}`,
      size: HEADER_BYTES + Math.max(2, capacity) * RIBBON_SAMPLE_FLOATS * 4,
      usage: BufferUsage.STORAGE | BufferUsage.COPY_DST,
    });
  }

  /** Samples are rewritten every tick, so a larger buffer needs no copy. */
  private grow(capacity: number): void {
    this.buffer.destroy();
    this.buffer = this.createBuffer(capacity);
    this.capacity = capacity;
    this.mesh.instances!.setBuffer(this.buffer, capacity);
  }
}
