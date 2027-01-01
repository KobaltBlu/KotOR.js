import { Matrix4, Quaternion, Sphere, Vector3 } from "@math";
import { DrawLayer, Geometry, Instances, Material, Mesh, Node, ShaderStage, WordBuffer, type ComputeJob, type DrawOrder, type ShaderComposer, type ShaderLibrary } from "@gpu";
import {
  OdysseyParticleEmitter, PARTICLE_FLOATS, PARTICLE_POSITION, PARTICLE_RESTING, PARTICLE_ROTATION, PARTICLE_SERIAL, PARTICLE_SPIN, PARTICLE_STATE,
  type EmitterEnvironment,
} from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";
import type { GpuTextureCache, GpuTextureEntry } from "@engine/render/gpu/GpuTextureCache";
import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { TXIBlending } from "@core/enums/graphics/txi/TXIBlending";
import odysseyParticleSource from "@engine/render/gpu/shaders/odysseyParticle.wgsl";
import odysseyParticleSimSource from "@engine/render/gpu/shaders/odysseyParticleSim.wgsl";
import { GpuAreaWind } from "@engine/render/gpu/GpuAreaWind";
import particleRecordsSource from "@engine/render/gpu/shaders/particleRecords.wgsl";
import softParticlesSource from "@engine/render/gpu/shaders/softParticles.wgsl";
import { OdysseyLightningEmitter } from "@engine/odyssey/emitter/OdysseyLightningEmitter";
import { GpuWalkmeshCollision } from "@engine/render/gpu/GpuWalkmeshCollision";
import { ParticleStore, type ParticleRange } from "@engine/render/gpu/ParticleStore";

export const ODYSSEY_PARTICLE_SHADER = 'odyssey-particle';

/** Floats in the emitter header at the front of each particle buffer (EmitterParams). */
export const EMITTER_HEADER_FLOATS = 48;
const HEADER_BYTES = EMITTER_HEADER_FLOATS * 4;
const PARTICLE_BYTES = PARTICLE_FLOATS * 4;
const SIM_FLOATS = 36;
/** Words of one workgroup's task: its step, first slot in the store, slot count and first slot in the emitter. */
const TASK_WORDS = 4;
/** Emitter steps a system's buffer starts with room for. */
const INITIAL_STEPS = 32;
const WORKGROUP = 64;

/** World units a soft (scene depth) emitter fades over near geometry. */
export const SOFT_PARTICLE_DISTANCE = 0.5;

/** The structs and curves every emitter shader includes. */
export function registerParticleRecords(composer: ShaderComposer): void {
  if (!composer.has('odyssey_particle_records')) composer.register('odyssey_particle_records', particleRecordsSource);
}

export function registerParticleShader(shaders: ShaderLibrary): void {
  registerParticleRecords(shaders.composer);
  if (!shaders.composer.has('odyssey_soft_particles')) shaders.composer.register('odyssey_soft_particles', softParticlesSource);
  if (!shaders.has(ODYSSEY_PARTICLE_SHADER)) shaders.register(ODYSSEY_PARTICLE_SHADER, odysseyParticleSource);
}

/** A model one particle of a chunk emitter carries. */
export interface ParticleChunkModel extends Node {
  update(delta: number): void;
  prepareFrame(delta: number): void;
  playAnimation(name: string): unknown;
  setLights(indices: number[] | null): void;
  dispose(): void;
}

/** Makes one copy of a chunk model by resref (null when it is missing). */
export type ParticleChunkLoader = (resref: string) => Promise<ParticleChunkModel | null>;

/** The chunk model resref of an emitter node, or '' for quad particles. */
export function chunkResRef(node: OdysseyModelNodeEmitter): string {
  const name = (node.chunkResRef ?? '').toLowerCase().trim();
  return name && name !== 'null' ? name : '';
}

/** An emitter the GPU path draws: particles or a lightning bolt. */
export interface GpuEmitterHandle {
  readonly control: OdysseyParticleEmitter;
  readonly mesh: Mesh;
  /** Its place among the scene's see-through draws; `group` is the object it belongs to, null in a room. */
  readonly order: DrawOrder;
  /**
   * Tick at the node's world matrix; `target` is the reference node's world
   * matrix (lightning and point-to-point end). A `delta` of 0 (the game
   * paused) holds every particle as it is once the emitter has ticked.
   * `object` is the world matrix of the model the emitter belongs to.
   */
  update(delta: number, matrixWorld: Matrix4, target?: Matrix4 | null, objectAlpha?: number, object?: Matrix4): void;
  /** Have the first update start with the emitter already running (its scene is about to be drawn for the first time). */
  warm(): void;
  /** The renderer lights that reach the models its particles carry. */
  setLights(indices: number[] | null): void;
  dispose(): void;
}

/** Emitters the GPU path draws. */
export function supportsGpuEmitter(node: OdysseyModelNodeEmitter): boolean {
  return OdysseyLightningEmitter.supports(node) || OdysseyParticleEmitter.supports(node);
}

/** The GPU emitter for an MDL emitter node, or null when it is not supported yet. */
export function createGpuEmitter(system: GpuParticleSystem, node: OdysseyModelNodeEmitter, textures: GpuTextureCache, pending: Promise<void>[], options: EmitterDrawOptions = {}): GpuEmitterHandle | null {
  return supportsGpuEmitter(node) ? new GpuEmitter(system, node, textures, pending, options) : null;
}

/** What stands in for a chunk emitter's own particles, which draw nothing themselves. */
function createChunkMaterial(node: OdysseyModelNodeEmitter): Material {
  const material = new Material();
  material.name = `${node.name ?? 'emitter'}_chunk`;
  material.shader = ODYSSEY_PARTICLE_SHADER;
  material.visible = false;
  return material;
}

const _chunkInverse = new Matrix4();
const _chunkMatrix = new Matrix4();
const _chunkPosition = new Vector3();
const _chunkScale = new Vector3();
const _chunkAxis = new Vector3();
const _chunkTurn = new Quaternion();

/** The model one particle carries, once it has loaded. */
interface ChunkCarrier {
  model: ParticleChunkModel | null;
  /** How the model is turned, held once it comes to rest. */
  turn: Quaternion;
  gone: boolean;
}

/**
 * The models a chunk emitter's particles carry: one each, at its object's
 * scale and drawn as any other model, playing its 'impact' clip once. The
 * emitter's size and colour curves do not touch them. They stand upright
 * unless the emitter spins its particles, which turns them about the way they
 * set off, and keep their last turn once they come to rest.
 */
class GpuChunks {
  private readonly carriers = new Map<number, ChunkCarrier>();
  private lights: number[] | null = null;

  constructor(private readonly parent: Mesh, private readonly resref: string, private readonly loader: () => ParticleChunkLoader | null, private readonly loading: Set<Promise<void>>) {}

  /** Have the model's files and textures ready before the first particle is born. */
  async preload(): Promise<void> {
    const model = await this.loader()?.(this.resref).catch((): null => null);
    model?.dispose();
  }

  update(control: OdysseyParticleEmitter, delta: number, scale: number): void {
    const { carriers, parent } = this;
    if (!carriers.size && !control.liveCount) return;
    const data = control.writeData;
    _chunkInverse.copy(parent.matrixWorld).invert();
    const live = new Set<number>();
    for (let i = 0; i < control.liveCount; i++) {
      const o = i * PARTICLE_FLOATS;
      const serial = data[o + PARTICLE_SERIAL];
      live.add(serial);
      const carrier = carriers.get(serial) ?? this.spawn(serial);
      if (control.angle !== 0 && data[o + PARTICLE_STATE] !== PARTICLE_RESTING) {
        const r = o + PARTICLE_ROTATION;
        _chunkAxis.set(0, 0, 1).applyQuaternion(_chunkTurn.set(data[r], data[r + 1], data[r + 2], data[r + 3]));
        carrier.turn.setFromAxisAngle(_chunkAxis, data[o + PARTICLE_SPIN]);
      }
      const model = carrier.model;
      if (!model) continue;
      const p = o + PARTICLE_POSITION;
      _chunkMatrix.compose(_chunkPosition.set(data[p], data[p + 1], data[p + 2]), carrier.turn, _chunkScale.set(scale, scale, scale)).premultiply(_chunkInverse);
      _chunkMatrix.decompose(model.position, model.quaternion, model.scale);
      model.update(delta);
    }
    for (const [serial, carrier] of carriers) if (!live.has(serial)) this.release(serial, carrier);
  }

  prepareFrame(delta: number): void {
    for (const { model } of this.carriers.values()) model?.prepareFrame(delta);
  }

  setLights(indices: number[] | null): void {
    this.lights = indices;
    for (const { model } of this.carriers.values()) model?.setLights(indices);
  }

  dispose(): void {
    for (const [serial, carrier] of [...this.carriers]) this.release(serial, carrier);
  }

  private spawn(serial: number): ChunkCarrier {
    const carrier: ChunkCarrier = { model: null, turn: new Quaternion(), gone: false };
    this.carriers.set(serial, carrier);
    const loading = this.loader()?.(this.resref).then((model) => {
      if (!model) return;
      if (carrier.gone) {
        model.dispose();
        return;
      }
      carrier.model = model;
      this.parent.add(model);
      model.setLights(this.lights);
      model.playAnimation('impact');
    }).catch((): void => undefined).finally(() => { this.loading.delete(loading!); });
    if (loading) this.loading.add(loading);
    return carrier;
  }

  private release(serial: number, carrier: ChunkCarrier): void {
    carrier.gone = true;
    carrier.model?.dispose();
    this.carriers.delete(serial);
  }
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
    case 'Linked': return 7;
    default: return 0;
  }
}

/**
 * Streaks and links draw from the oldest particle to the newest; quads the
 * other way, so older smoke lies over newer.
 */
function drawsOldestFirst(mode: number): boolean {
  return mode === particleRenderMode('Motion_Blur') || mode === particleRenderMode('Linked');
}

/** The mode whose quads lie along the emitter's own axes. */
const MODE_LOCAL_Z = particleRenderMode('Billboard_to_Local_Z');
const NO_AXES = new Float64Array(9);
/** What an emitter's tick is told; read during the call only. */
const _surroundings: EmitterEnvironment = {};

/** Per-frame draw values packed with an emitter's header. */
export interface EmitterHeaderDraw {
  /** The owning model's alpha (fades), multiplied into every particle. Default 1. */
  objectAlpha?: number;
  /** Punch-through alpha reference (punchAlphaRef). Default 0. */
  alphaRef?: number;
  /** Leave the emitter's axes out unless its render mode places quads along them. */
  quads?: boolean;
}

/** Whether the last packEmitterHeader changed a float of what was in its array. */
let _headerChanged = false;

function put(out: Float32Array, at: number, x: number, y: number, z: number, w: number): void {
  if (out[at] !== Math.fround(x) || out[at + 1] !== Math.fround(y) || out[at + 2] !== Math.fround(z) || out[at + 3] !== Math.fround(w)) _headerChanged = true;
  out[at] = x; out[at + 1] = y; out[at + 2] = z; out[at + 3] = w;
}

/** Pack an emitter's draw parameters into the EmitterParams header. */
export function packEmitterHeader(emitter: OdysseyParticleEmitter, out: Float32Array, draw: EmitterHeaderDraw = {}): Float32Array {
  _headerChanged = false;
  const node = emitter.node;
  const { colorStart: cs, colorMid: cm, colorEnd: ce } = emitter;
  const objectAlpha = draw.objectAlpha ?? 1;
  put(out, 0, cs.r, cs.g, cs.b, Math.min(Math.max(objectAlpha, 0), 1));
  put(out, 4, cm.r, cm.g, cm.b, node.deadSpace || 0);
  put(out, 8, ce.r, ce.g, ce.b, draw.alphaRef ?? 0);
  put(out, 12, emitter.opacity[0], emitter.opacity[1], emitter.opacity[2], emitter.angle);
  const sizesY = emitter.sizesY;
  const { sizes, objectScale: scale } = emitter;
  put(out, 16, sizes[0] * scale, sizes[1] * scale, sizes[2] * scale, 0);
  put(out, 20, sizesY[0] * scale, sizesY[1] * scale, sizesY[2] * scale, emitter.fps > 0 ? emitter.fps : 0);
  put(out, 24, emitter.percentStart, emitter.percentMid, emitter.percentEnd, node.loop ?? 1);
  put(out, 28, emitter.gridX, emitter.gridY, emitter.frameStart, emitter.frameEnd);
  const mode = particleRenderMode(node.renderMode);
  // Then one that turns while its quads don't (a bird in a flock) has nothing new to upload.
  const axes = draw.quads && mode !== MODE_LOCAL_Z ? NO_AXES : emitter.axes();
  put(out, 32, axes[0], axes[1], axes[2], node.flags?.canSplat ? 1 : 0);
  put(out, 36, axes[3], axes[4], axes[5], mode);
  put(out, 40, axes[6], axes[7], axes[8], emitter.lifeExp);
  // Particle colour is the colour curve alone: neither game lights or tints
  // billboards by the area ambient, whatever the emitter's tinted flag says.
  const oldestFirst = drawsOldestFirst(mode);
  const { first, liveCount, capacity } = emitter;
  put(out, 44, oldestFirst ? first : (first + Math.max(0, liveCount - 1)) % capacity, oldestFirst ? 1 : -1, capacity, node.flags?.isDepthTexture ? SOFT_PARTICLE_DISTANCE : 0);
  return out;
}

/** Pack a tick's step into SimParams, `at` floats into `out`. */
export function packSimParams(emitter: OdysseyParticleEmitter, out: Float32Array, at = 0): Float32Array {
  const s = emitter.step;
  const v = emitter.motionValues();
  out[at] = s.delta; out[at + 1] = v.mass * 9.81; out[at + 2] = s.flags; out[at + 3] = 0;
  out[at + 4] = s.position.x; out[at + 5] = s.position.y; out[at + 6] = s.position.z; out[at + 7] = s.blur;
  out[at + 8] = s.previousPosition.x; out[at + 9] = s.previousPosition.y; out[at + 10] = s.previousPosition.z; out[at + 11] = Math.abs(1 - s.delta);
  out[at + 12] = s.deltaRotation.x; out[at + 13] = s.deltaRotation.y; out[at + 14] = s.deltaRotation.z; out[at + 15] = s.deltaRotation.w;
  out[at + 16] = 0; out[at + 17] = 0; out[at + 18] = 0; out[at + 19] = v.life;
  out[at + 20] = s.objectDelta.x; out[at + 21] = s.objectDelta.y; out[at + 22] = s.objectDelta.z; out[at + 23] = v.spin;
  out[at + 24] = s.partDelta.x; out[at + 25] = s.partDelta.y; out[at + 26] = s.partDelta.z; out[at + 27] = 0;
  out[at + 28] = v.fps; out[at + 29] = v.frameStart; out[at + 30] = v.frameEnd; out[at + 31] = Math.random() * 1e6;
  out[at + 32] = v.bounceCo; out[at + 33] = v.restLift; out[at + 34] = s.weatherCenter.x; out[at + 35] = s.weatherCenter.y;
  return out;
}

/** What emitters read from the scene each frame. */
export interface ParticleEnvironment extends EmitterEnvironment {
  /** Receives an explosion's gust (centre, radius, seconds) when an emitter detonates. */
  onBlast?: (position: Vector3, radius: number, length: number) => void;
}

/**
 * Simulates every live emitter's particles in one dispatch per frame
 * (a renderer compute job). Emitters register themselves while they draw.
 */
export class GpuParticleSystem implements ComputeJob {
  readonly emitters = new Set<GpuEmitter>();
  /** Loads chunk-emitter models; chunk emitters stay hidden without one. */
  chunkLoader: ParticleChunkLoader | null = null;
  /** Chunk models that are on their way to the particles that carry them. */
  readonly loadingChunks = new Set<Promise<void>>();
  readonly environment: ParticleEnvironment = { cameraPosition: new Vector3(), wind: null };
  /** Area walkmesh that bouncing particles collide with. */
  readonly collision: GpuWalkmeshCollision;
  /** The area's wind and gusts that wind-affected particles drift with. */
  readonly wind: GpuAreaWind;
  private readonly layout: GPUBindGroupLayout;
  private readonly pipeline: GPUComputePipeline;
  readonly quad: Geometry;
  /** Every emitter's header and particles. */
  readonly store: ParticleStore;
  /** This frame's SimParams, one per stepped emitter. */
  private readonly steps: WordBuffer;
  /** This frame's workgroups; they rarely differ from the last frame's. */
  private readonly tasks: WordBuffer;
  private group: { steps: GPUBuffer; tasks: GPUBuffer; particles: GPUBuffer; bound: GPUBindGroup } | null = null;

  constructor(readonly device: GPUDevice, composer: ShaderComposer) {
    registerParticleRecords(composer);
    const module = device.createShaderModule({ label: 'odyssey-particle-sim', code: composer.compose(odysseyParticleSimSource, {}) });
    this.layout = device.createBindGroupLayout({
      label: 'odyssey-particle-sim',
      entries: [
        { binding: 0, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 1, visibility: ShaderStage.COMPUTE, buffer: { type: 'read-only-storage' } },
        { binding: 2, visibility: ShaderStage.COMPUTE, buffer: { type: 'storage' } },
      ],
    });
    this.collision = new GpuWalkmeshCollision(device);
    this.wind = new GpuAreaWind(device);
    this.pipeline = device.createComputePipeline({
      label: 'odyssey-particle-sim',
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.layout, this.collision.layout, this.wind.layout] }),
      compute: { module, entryPoint: 'cs_main' },
    });
    this.quad = createParticleQuad();
    this.store = new ParticleStore(device, () => { for (const emitter of this.emitters) emitter.bindInstances(); });
    this.steps = new WordBuffer(device, 'emitter-steps', INITIAL_STEPS * SIM_FLOATS);
    this.tasks = new WordBuffer(device, 'emitter-tasks', INITIAL_STEPS * TASK_WORDS);
  }

  /** Dispose every emitter (area switch). */
  disposeAll(): void {
    for (const emitter of [...this.emitters]) emitter.dispose();
    this.store.dispose();
    this.group = null;
  }

  encode(encoder: GPUCommandEncoder, timestampWrites?: (label: string) => GPUComputePassTimestampWrites | undefined): void {
    const { steps, tasks } = this;
    let stepped = 0, groups = 0;
    for (const emitter of this.emitters) {
      const count = emitter.takeStep();
      if (count <= 0) continue;
      steps.reserve((stepped + 1) * SIM_FLOATS);
      packSimParams(emitter.control, steps.floats, stepped * SIM_FLOATS);
      // Room for the live run to pass the last slot and carry on at the first.
      tasks.reserve((groups + Math.ceil(count / WORKGROUP) + 1) * TASK_WORDS);
      const { first, capacity } = emitter.control;
      for (let done = 0; done < count;) {
        const slot = (first + done) % capacity;
        const run = Math.min(WORKGROUP, count - done, capacity - slot);
        const at = groups++ * TASK_WORDS;
        tasks.put(at, stepped);
        tasks.put(at + 1, emitter.firstRecord + slot);
        tasks.put(at + 2, run);
        tasks.put(at + 3, slot);
        done += run;
      }
      stepped++;
    }
    if (stepped === 0) return;
    steps.upload(stepped * SIM_FLOATS, true);
    tasks.upload(groups * TASK_WORDS);
    const pass = encoder.beginComputePass({ label: 'odyssey-particles', timestampWrites: timestampWrites?.('particles') });
    pass.setPipeline(this.pipeline);
    pass.setBindGroup(0, this.simGroup());
    pass.setBindGroup(1, this.collision.group);
    pass.setBindGroup(2, this.wind.group);
    pass.dispatchWorkgroups(groups);
    pass.end();
  }

  /** Every emitter's particles with the step and task buffers, made anew when one of the three was replaced. */
  private simGroup(): GPUBindGroup {
    const steps = this.steps.buffer.handle, tasks = this.tasks.buffer.handle, particles = this.store.buffer;
    const held = this.group;
    if (held !== null && held.steps === steps && held.tasks === tasks && held.particles === particles) return held.bound;
    const bound = this.device.createBindGroup({
      label: 'odyssey-particle-sim',
      layout: this.layout,
      entries: [
        { binding: 0, resource: { buffer: steps } },
        { binding: 1, resource: { buffer: tasks } },
        { binding: 2, resource: { buffer: particles } },
      ],
    });
    this.group = { steps, tasks, particles, bound };
    return bound;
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
 * lifetimes; the particle records live in its range of the system's store
 * (EmitterParams header first) that the compute pass moves and the mesh draws,
 * one instance per live particle. Point-to-point, linked and lightning emitters
 * place their particles themselves, their records uploaded each tick; a
 * linked one draws an instance per pair of neighbours.
 */
export class GpuEmitter implements GpuEmitterHandle {
  readonly control: OdysseyParticleEmitter;
  readonly mesh: Mesh;
  readonly material: Material;
  /** Frame-blend passes (FRAME_BLEND_PASSES meshes, children of `mesh`), or none. */
  readonly framePasses: Mesh[] = [];
  /** Punch-through alpha reference, set once the texture loads. */
  private alphaRef = 0;
  private range: ParticleRange;
  private readonly header = new Float32Array(EMITTER_HEADER_FLOATS);
  /** Its range holds `header` as it is: most emitters' stands still. */
  private headerSent = false;
  private readonly headerDraw: EmitterHeaderDraw = { quads: true };
  private pendingCount = 0;
  private ticked = false;
  private warmFirst = false;
  private disposed = false;
  private objectAlpha = 1;
  /** All particles draw after the scene; those that only add light come last. */
  readonly order: DrawOrder;
  /** The models a chunk emitter's particles carry. */
  private readonly chunks: GpuChunks | null = null;

  constructor(private readonly system: GpuParticleSystem, node: OdysseyModelNodeEmitter, textures: GpuTextureCache, pending: Promise<void>[], options: EmitterDrawOptions = {}) {
    this.control = OdysseyLightningEmitter.supports(node) ? new OdysseyLightningEmitter(node) : new OdysseyParticleEmitter(node);
    this.range = system.store.allocate(this.control.capacity);

    this.order = { layer: DrawLayer.PARTICLES, fade: 1, late: emitterBlend(node.blendMode) === 'additive', group: null, rank: node.renderOrder || 0 };
    const chunk = chunkResRef(node);
    const strip = node.renderMode === 'Motion_Blur' || node.renderMode === 'Linked';
    const doubleSided = !!node.twoSidedTex || strip;
    this.material = chunk ? createChunkMaterial(node) : createEmitterMaterial(node, ODYSSEY_PARTICLE_SHADER, doubleSided, 0, options);
    this.mesh = this.createMesh(this.material, `${node.name ?? 'emitter'}_particles`);
    // Streaks and links draw their frame whole.
    if (strip) delete this.material.defines.FRAME_BLEND;
    if (!chunk) {
      const materials = [this.material];
      if (node.frameBlending && !strip) {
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
    if (chunk) {
      this.chunks = new GpuChunks(this.mesh, chunk, () => system.chunkLoader, system.loadingChunks);
      pending.push(this.chunks.preload());
    }
  }

  private createMesh(material: Material, name: string): Mesh {
    const mesh = new Mesh(this.system.quad, material);
    mesh.name = name;
    mesh.order = this.order;
    // Chunk models hang from its mesh; other particles are placed by their records alone.
    mesh.placesItself = !chunkResRef(this.control.node);
    const instances = Instances.fromBuffer(this.system.store.buffer, this.range.capacity, PARTICLE_FLOATS, this.range);
    instances.count = 0;
    // Particles live in world space: never cull the emitter by its node's bounds.
    instances.boundingSphere = new Sphere(new Vector3(), 1e9);
    mesh.instances = instances;
    return mesh;
  }

  /** Tick the emitter at its node's world matrix and queue its records and step. */
  update(delta: number, matrixWorld: Matrix4, target?: Matrix4 | null, objectAlpha = 1, object?: Matrix4): void {
    if (this.disposed) return;
    // An object's emitters sort by where the object stands, a room's by their own place.
    const sortCenter = (this.mesh.sortCenter ??= new Vector3()).setFromMatrixPosition(this.order.group && object ? object : matrixWorld);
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
        this.packHeader();
        this.writeHeader();
        this.headerSent = false;
      }
    }
    // Paused: no births, no ageing and no simulation step; the records stand.
    if (delta <= 0 && this.ticked) {
      this.chunks?.prepareFrame(0);
      return;
    }
    this.ticked = true;
    const control = this.control;
    control.target = target ?? null;
    const env = this.system.environment;
    const { collision } = this.system;
    const surroundings = _surroundings;
    surroundings.cameraPosition = env.cameraPosition;
    surroundings.wind = env.wind;
    surroundings.object = object;
    surroundings.collision = collision.loaded;
    surroundings.trace = collision.trace;
    surroundings.sheetsLoop = GameState.GameKey === GameEngineType.TSL;
    if (this.warmFirst) {
      this.warmFirst = false;
      control.warmUp(matrixWorld, surroundings);
      this.fit();
      this.writeRecords();
    }
    control.tick(delta, matrixWorld, surroundings);
    const blast = control.takeBlast();
    if (blast) env.onBlast?.(control.step.position, blast.radius, blast.length);
    this.fit();
    if (!control.selfMoved) this.pendingCount = control.liveCount;
    const drawn = control.renderMode === 'Linked' ? Math.max(0, control.liveCount - 1) : control.liveCount;
    const count = control.drawable && !this.chunks ? drawn : 0;
    this.mesh.instances!.count = count;
    for (const pass of this.framePasses) pass.instances!.count = count;
    if (this.chunks) {
      this.mesh.updateWorldMatrix(true, false);
      this.chunks.update(control, delta, (object ?? matrixWorld).getMaxScaleOnAxis());
      this.chunks.prepareFrame(delta);
      return;
    }
    // Between bursts nothing steps or draws: the header is packed when something next does.
    if (control.liveCount <= 0) return;
    this.writeRecords();
    this.packHeader();
    if (_headerChanged || !this.headerSent) {
      this.headerSent = true;
      this.writeHeader();
    }
  }

  /** Its first slot in the store. */
  get firstRecord(): number {
    return this.range.first;
  }

  /** Draw from its range of the store's buffer as they are now. */
  bindInstances(): void {
    const { store } = this.system;
    this.mesh.instances!.setBuffer(store.buffer, this.range.capacity, this.range);
    for (const pass of this.framePasses) pass.instances!.setBuffer(store.buffer, this.range.capacity, this.range);
  }

  setLights(indices: number[] | null): void {
    this.chunks?.setLights(indices);
  }

  warm(): void {
    if (!this.ticked) this.warmFirst = true;
  }

  private packHeader(): void {
    this.headerDraw.objectAlpha = this.objectAlpha;
    this.headerDraw.alphaRef = this.alphaRef;
    packEmitterHeader(this.control, this.header, this.headerDraw);
  }

  private writeHeader(): void {
    const { device, store } = this.system;
    device.queue.writeBuffer(store.buffer, this.range.offset, this.header);
  }

  /** Slots to simulate this frame (0 once taken, until the next update). */
  takeStep(): number {
    const count = this.pendingCount;
    this.pendingCount = 0;
    return count;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.system.emitters.delete(this);
    this.chunks?.dispose();
    this.system.store.free(this.range);
    // Its range may soon be another emitter's: nothing of it draws or is written from here on.
    this.mesh.instances!.count = 0;
    for (const pass of this.framePasses) pass.instances!.count = 0;
  }

  /** Write runs of consecutive born slots with one call each. */
  private writeRecords(): void {
    const { store: { buffer }, device: { queue } } = this.system;
    const base = this.range.offset + HEADER_BYTES;
    const slots = this.control.writeSlots;
    const data = this.control.writeData;
    let i = 0;
    while (i < slots.length) {
      let j = i + 1;
      while (j < slots.length && slots[j] === slots[j - 1] + 1) j++;
      queue.writeBuffer(buffer, base + slots[i] * PARTICLE_BYTES, data, i * PARTICLE_FLOATS, (j - i) * PARTICLE_FLOATS);
      i = j;
    }
  }

  /** Move the live records into a larger range once the emitter needs one. */
  private fit(): void {
    const { control } = this;
    if (control.capacity <= this.range.capacity) return;
    this.range = this.system.store.enlarge(this.range, control.capacity, control.takeTurn());
    this.headerSent = false;
    this.bindInstances();
  }
}
