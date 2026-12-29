import { Color, Matrix4, Sphere, Vector3 } from '@math';
import { BindGroupLayoutCache } from '../core/BindGroupLayoutCache';
import { Buffer } from '../core/Buffer';
import { BufferUsage, DEPTH_FORMAT, ShaderStage, TextureUsage } from '../core/constants';
import type { GPUContext } from '../core/GPUContext';
import { PipelineCache } from '../core/PipelineCache';
import { OcclusionQueryPool, TimestampQueryPool } from '../core/QueryPool';
import { SamplerCache } from '../core/SamplerCache';
import { Shader } from '../core/Shader';
import type { Texture } from '../core/Texture';
import type { Geometry } from '../scene/Geometry';
import type { Material, MaterialBlending, MaterialTexture } from '../scene/Material';
import type { Mesh } from '../scene/Mesh';
import type { InstanceRange, Instances } from '../scene/Instances';
import { Node } from '../scene/Node';
import { shaderSources } from '../shaders';
import type { ShaderDefineValue } from '../shaders/ShaderComposer';
import { BoundState } from './BoundState';
import { RestingObjects, type PreviousModel } from './RestingObjects';
import { FrustumPlanes, clearScreenBounds, expandScreenBounds, fillScreenBounds, meshBoundingSphere, type ScreenBounds } from './Culling';
import { GeometryPool, type GeometryRecord, type PooledBuffer } from './GeometryPool';
import type { GPUCamera } from './GPUCamera';
import { GpuCuller, INDIRECT_ARGS_BYTES } from './GpuCuller';
import { MaterialRegistry } from './MaterialRegistry';
import { ObjectDataBuffer } from './ObjectDataBuffer';
import { PassCache } from './PassCache';
import { RenderGraph, type RenderPassNode } from './RenderGraph';
import { boundsSortDepth, compareOpaque, compareTransparent, hashString, sortTransparent, type DrawOrder } from './RenderList';
import { RenderTargets } from './RenderTargets';
import { SceneColor } from './SceneColor';
import { SceneCollector } from './SceneCollector';
import { ShaderLibrary } from './ShaderLibrary';
import { StaticBundles, type BundleRecorder } from './StaticBundles';
import { createFrameUniformsLayout } from './standardLayouts';
import { resolveVertexLayout, type VertexAttributeSource } from './VertexLayout';
import { GpuSkinner, SKINNED_VERTEX_STRIDE, isSkinnable, skinnedRecordOf } from './GpuSkinner';
import { ViewHistory } from './ViewHistory';
import { VOLUMETRIC_GRID, VolumetricFog, createVolumetricFogSettings, volumetricRange } from './VolumetricFog';
import { LightBuffer } from './LightBuffer';
import { OutlineEffect } from './OutlineEffect';
import { ShadowCasters } from './ShadowCasters';
import { MAX_SHADOW_MAPS, SHADOW_MAP_FORMAT, ShadowMaps } from './ShadowMaps';

/** Targets that exist only while MSAA is on. */
const MULTISAMPLED_TARGETS = ['sceneColorMS', 'depthMS', 'distortionMaskMS', 'sceneNormalsMS', 'motionMS'] as const;

/**
 * Scene normals target: world-space surface normal in rgb (zero where nothing
 * opaque wrote one) and how reflective the surface is in a.
 */
export const SCENE_NORMALS_FORMAT: GPUTextureFormat = 'rgba16float';

export interface RendererOptions {
  /** HDR scene colour format (default rgba16float). */
  sceneFormat?: GPUTextureFormat;
  /** Frustum-cull dynamic opaque draws in a compute pass (needs indirect-first-instance and indirectDraws). Default on when supported. */
  gpuCulling?: boolean;
  /**
   * Issue indirect draws. Default: the adapter's capabilities.indirectDraws
   * (off where the driver hangs on them). When off, dynamic draws are culled
   * on the CPU and GPU-counted instances draw directly (see Instances.indirect).
   */
  indirectDraws?: boolean;
  /** GPU pass timings through timestamp queries. Default on when supported. */
  timestamps?: boolean;
  /** Resize the canvas to its display size each frame (default true). */
  autoResize?: boolean;
  pixelRatio?: number;
  /** Call scene.updateMatrixWorld() at the start of render (default true). */
  autoUpdateMatrices?: boolean;
  /**
   * With autoUpdateMatrices, walk only visible subtrees (default false). For
   * scenes whose hidden content nobody reads world matrices from.
   */
  visibleMatricesOnly?: boolean;
  /** Shadow map resolution per layer (default 4096). */
  shadowMapSize?: number;
}

/**
 * A material's defines as the renderer compiles them: USE_SHADOWS is dropped
 * while shadow receivers are off, so no shadow-sampling code is built.
 */
export function drawDefines(defines: Readonly<Record<string, ShaderDefineValue>>, shadowReceivers: boolean): Record<string, ShaderDefineValue> {
  const out = { ...defines };
  if (!shadowReceivers) delete out.USE_SHADOWS;
  return out;
}

/** Scene-wide lighting, fog and clear settings, packed into frame uniforms. */
export class RenderEnvironment {
  readonly clearColor = new Color(0, 0, 0);
  clearAlpha = 1;
  readonly ambientColor = new Color(0.2, 0.2, 0.2);
  /** `bump`: the sun is also staged as the scene's bump light, which bumped surfaces shade with instead. */
  readonly sun = { enabled: false, bump: false, direction: new Vector3(0, 0, 1), color: new Color(1, 1, 1) };
  readonly fog = { enabled: false, color: new Color(0, 0, 0), near: 0, far: 1000 };
  /**
   * Volumetric fog in place of the linear fog while `fog` is on: the same
   * colour and range, with sun shafts through the shadow maps, light glow
   * and drifting density. Off by default.
   */
  readonly volumetricFog = createVolumetricFogSettings();
  /**
   * Scene-wide desaturation (frame fogParams zw): surfaces draw as their
   * luminance times `factor`, and glow-tinted materials pulse their glow
   * alpha by `pulse`. `factor` 0 is off.
   */
  readonly desaturate = { factor: 0, pulse: 1 };
  exposure = 1;
  /**
   * Screen warp behind distortion-mask materials: `texture` is a tiling
   * offset map (rg, 0.5 = none) laid over the screen; `scale` is the largest
   * offset in UV units. No texture, or not `enabled`, no warp.
   */
  /** `prepare` runs before the map is sampled, on frames that draw a distortion mask (for maps redrawn per frame). */
  readonly distortion: { texture: Texture | null; scale: number; enabled: boolean; prepare?: () => void } = { texture: null, scale: 0.1, enabled: true };
  /**
   * Scene-wide light sets (indices into the frame's LightBuffer, up to three
   * each) for surfaces that don't take their own lights: `global` for lit
   * static (room) surfaces, `lightmap` added over lightmapped surfaces, and
   * `bump` for height-bumped surfaces.
   */
  readonly sceneLights: { global: number[]; lightmap: number[]; bump: number[] } = { global: [], lightmap: [], bump: [] };
}

export interface RenderStats {
  frame: number;
  /** Draws issued directly or indirectly this frame (excludes bundle contents). */
  drawCalls: number;
  bundles: number;
  /** Draws inside the executed bundles. */
  bundleDraws: number;
  /** Draws dropped by CPU frustum culling. */
  culled: number;
  /** Draws submitted to GPU culling. */
  gpuCulled: number;
  /** Draws skipped because their pipeline is still compiling. */
  pendingDraws: number;
  pendingPipelines: number;
  objects: number;
  materials: number;
  /** GPU pass times in ms (a few frames old). */
  gpuTimes: ReadonlyMap<string, number>;
  /** CPU time of the last render() by stage, in ms. */
  cpuTimes: RenderCpuTimes;
}

/** Where render() spends CPU time, in ms, for one frame. */
export interface RenderCpuTimes {
  /** Walking the visible scene: world matrices brought up to date and draws collected. */
  walk: number;
  /** Light lists and per-object data (culling, draw state, object uniforms). */
  prepare: number;
  /** Frame uniforms, lights and shadows written to the GPU. */
  upload: number;
  /** Recording the render graph's passes into the command encoder. */
  encode: number;
  /** Finishing the command buffer and submitting it, with the queries' read-back. */
  submit: number;
}

/** What render-graph passes receive each frame. */
export interface FrameContext {
  readonly renderer: Renderer;
  readonly encoder: GPUCommandEncoder;
  readonly camera: GPUCamera;
  readonly width: number;
  readonly height: number;
  readonly output: GPUTextureView;
  readonly outputFormat: GPUTextureFormat;
}

interface DrawState {
  owner: Renderer;
  /** The compiled pipeline, once it is ready. */
  pipeline: GPURenderPipeline | null;
  /** The stream behind each slot in `streamsOf` (null: the skinned output). */
  streams: (PooledBuffer | null)[];
  streamsOf: GeometryRecord | null;
  /** Its material's textures, as bound under `textureGroupSamplers`. */
  textureGroup: GPUBindGroup | null;
  textureGroupSamplers: number;
  /** The material's textureVersion then. */
  textureGroupVersion: number;
  /** How its shadow and its motion vectors draw, once either has. */
  shadow: ShadowDrawState | null;
  motion: MotionDrawState | null;
  pipelineKey: string;
  pipelineId: number;
  descriptor: () => GPURenderPipelineDescriptor;
  slots: readonly string[];
  textured: boolean;
  material: Material;
  materialState: number;
  textureVersion: number;
  textureSlotsVersion: number;
  geometry: Geometry;
  geometryRevision: number;
  topology: Mesh['topology'];
  formats: string;
  /** Position/normal come from the skinning pass's output. */
  skinned: boolean;
  /** Group 1 holds the mesh's instance data. */
  instanced: boolean;
  /** The glow layer pipeline (materials with reflectedGlow), else null. */
  glowKey: string | null;
  glowDescriptor: (() => GPURenderPipelineDescriptor) | null;
  /** The solid depth pipeline (see {@link drawsSolidDepth}), else null. */
  solidKey: string | null;
  solidDescriptor: (() => GPURenderPipelineDescriptor) | null;
}

/**
 * The glow layer: additive light sources the screen-space reflections march
 * through. rgb sums their light, a keeps the nearest one's depth as the depth
 * buffer holds it (cleared to the camera's depth clear value where there is
 * none). Half floats hold reversed depth well: near depths are small.
 */
export const GLOW_LAYER_FORMAT: GPUTextureFormat = 'rgba16float';

/**
 * Motion vectors (see Renderer.motionVectors): rg uv now minus uv last frame
 * of the surface drawn there, both without the TAA offset, times b, which is
 * 1 where something moving drew. Cleared to 0: elsewhere reproject from depth
 * and the camera. An MSAA resolve averages both, so rg / b stays the motion
 * of what covers most of the pixel.
 */
export const MOTION_FORMAT: GPUTextureFormat = 'rgba16float';
/** Colour attachment index of the motion target in the opaque forward pass (after colour and normals). */
export const MOTION_ATTACHMENT = 2;
/** Floats in the motion uniforms: two matrices and the times. */
const MOTION_UNIFORM_FLOATS = 16 * 2 + 4;
/**
 * Moving meshes are drawn again for their motion with their own vertex
 * shader: pulled this far toward the camera (depth bias units and slope) so
 * float differences from the colour pass cannot hide them behind themselves.
 */
const MOTION_DEPTH_BIAS = 8;

/**
 * The forward pass's colour targets: colour, then normals and motion when
 * the pass has them (a gap at normals' slot when only motion is there).
 */
/**
 * How a reflection pass (renderStatic) draws what the reflecting camera sees
 * from behind: level meshes are made to be seen from one side, so seen from
 * below the water their missing undersides let the sky through.
 * - 'off': as on screen, back faces culled.
 * - 'fill': back faces of solid level geometry fill the gaps in a flat
 *   shadow colour, only where nothing nearer was drawn.
 * - 'two-sided': every level mesh drawn from both sides, back faces shaded
 *   like their fronts.
 */
export type ReflectionUndersides = 'off' | 'fill' | 'two-sided';

/** Bundle variant names for the reflection underside modes. */
export const UNDERSIDE_FILL_VARIANT = 'underside-fill';
export const TWO_SIDED_VARIANT = 'two-sided';

/** Whether a static mesh's back faces fill reflection gaps: solid, opaque, one-sided triangles only. */
export function fillsUndersides(mesh: Pick<Mesh, 'topology'> & { material: Pick<Material, 'side' | 'transparent' | 'alphaTest' | 'colorWrite' | 'depthWrite' | 'distortionMask' | 'defines'> }): boolean {
  const material = mesh.material;
  if (material.side !== 'front' || material.transparent || material.alphaTest > 0) return false;
  if (!material.colorWrite || !material.depthWrite || material.distortionMask) return false;
  if (material.defines.USE_WATER) return false;
  return mesh.topology === 'triangle-list' || mesh.topology === 'triangle-strip';
}

export function forwardTargets<T>(color: T, normals: T | null, motion: T | null): (T | null)[] {
  const targets: (T | null)[] = [color];
  if (normals || motion) targets.push(normals);
  if (motion) targets.push(motion);
  return targets;
}

/** Depth state for motion draws: visible surfaces only, read only, nudged toward the camera. */
export function motionDepthState(depthCompare: GPUCompareFunction): GPUDepthStencilState {
  const nearer = depthCompare === 'greater' || depthCompare === 'greater-equal';
  return {
    format: DEPTH_FORMAT,
    depthWriteEnabled: false,
    depthCompare: nearer ? 'greater-equal' : 'less-equal',
    depthBias: nearer ? MOTION_DEPTH_BIAS : -MOTION_DEPTH_BIAS,
    depthBiasSlopeScale: nearer ? 1 : -1,
  };
}

/** Sum the light; keep the nearer depth (the larger one under reversed depth). */
export function glowBlend(depthCompare: GPUCompareFunction): GPUBlendState {
  const nearer = depthCompare === 'greater' || depthCompare === 'greater-equal';
  return {
    color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' },
    alpha: { srcFactor: 'one', dstFactor: 'one', operation: nearer ? 'max' : 'min' },
  };
}

/** What the opaque effects read: the opaque scene, resolved and single-sampled. */
export interface OpaqueEffectInputs {
  /** Scene colour holding only the opaque draws. */
  color: Texture;
  /** Opaque depth (camera.depthCompare decides which way is near). */
  depth: Texture;
  /** World normals and reflectivity (SCENE_NORMALS_FORMAT). */
  normals: Texture;
  camera: GPUCamera;
  width: number;
  height: number;
  /** Changes when the targets are reallocated (resize): rebuild bind groups. */
  generation: number;
  /** The glow layer (GLOW_LAYER_FORMAT), when an effect asked for it and anything glows this frame. */
  glow: Texture | null;
  /**
   * Where on screen the glow layer can hold light: uv [minX, minY, maxX, maxY]
   * (top-left origin), conservative. Only meaningful while `glow` is set.
   */
  glowBounds: ScreenBounds;
}

/** The forward pass an opaque effect's composite draws into. */
export interface OpaqueCompositeTarget {
  colorFormat: GPUTextureFormat;
  normalsFormat: GPUTextureFormat;
  depthFormat: GPUTextureFormat;
  sampleCount: number;
}

/**
 * Screen-space work on the opaque scene (ambient occlusion, reflections),
 * while Renderer.sceneNormals is on: `encode` runs once the opaque draws are
 * done, reading them; `composite` then draws into the forward pass, at its
 * sample count, before the transparent draws, so these never touch water,
 * glass or particles. A composite pipeline must declare both colour targets
 * (normals with writeMask 0) and the depth format, with depth writes off.
 */
export interface OpaqueEffect {
  enabled: boolean;
  /** Wants the glow layer drawn (see OpaqueEffectInputs.glow). */
  readsGlow?: boolean;
  encode(encoder: GPUCommandEncoder, inputs: OpaqueEffectInputs): void;
  composite?(pass: GPURenderPassEncoder, target: OpaqueCompositeTarget): void;
}

/** Compute work the renderer encodes once per frame (see Renderer.computeJobs). */
export interface ComputeJob {
  /** `timestampWrites` reserves a GPU timing for a pass under a label (undefined without timestamp queries). */
  encode(encoder: GPUCommandEncoder, timestampWrites?: (label: string) => GPUComputePassTimestampWrites | undefined): void;
}

/** Where post effects work: the scene colour (rgba16float by default), drawn into in place or redrawn whole. */
export interface PostEffectTarget {
  /** Where the scene is. It moves with `replace`, so ask again each frame and key bind groups by it. */
  readonly color: Texture;
  /**
   * For an effect that redraws every pixel from the scene: returns the texture
   * to read it from, and makes `color` another one, which must be drawn over
   * in full (what it held is undefined).
   */
  replace(): Texture;
  format: GPUTextureFormat;
  /** The opaque scene depth, when it was copied out this frame (see Renderer.keepSceneDepth). */
  depth?: Texture;
  /** That depth with the solid parts of blended surfaces added (see Renderer.keepSolidDepth). */
  solidDepth?: Texture;
  /** Motion vectors (MOTION_FORMAT), when they were drawn this frame (see Renderer.motionVectors). */
  motion?: Texture;
  /** Changes when the targets are reallocated (resize): rebuild bind groups. */
  generation: number;
}

/**
 * Full-screen work on the scene colour after the forward pass (see
 * Renderer.postEffects): 'scene' effects run before force distortion,
 * 'final' ones after it, each in list order.
 */
export interface PostEffect {
  stage: 'scene' | 'final';
  /** Skip this frame. */
  enabled: boolean;
  encode(encoder: GPUCommandEncoder, target: PostEffectTarget): void;
}

/** GPU side of an Instances: storage data plus the object-index uniform, bound at group 1. */
interface InstanceResources {
  /** Our upload of `data`; null when the Instances brings its own GPU buffer. */
  storage: Buffer | null;
  /** The GPU buffer the group binds, and the part of it (null: all). */
  bound: GPUBuffer;
  range: InstanceRange | null;
  /** Bound at binding 2: the GPU-written draw arguments, or the no-limit fallback. */
  countSource: GPUBuffer;
  uniform: Buffer;
  group: GPUBindGroup;
  capacityBytes: number;
  version: number;
  objectIndex: number;
  count: number;
}

/** Depth-only pipeline for a shadow caster. */
interface ShadowDrawState {
  pipelineKey: string;
  /** Its pipeline's place in the order shadows are drawn in. */
  group: number;
  descriptor: () => GPURenderPipelineDescriptor;
  pipeline: GPURenderPipeline | null;
  slots: readonly string[];
  streams: (PooledBuffer | null)[];
  streamsOf: GeometryRecord | null;
}

interface MotionDrawState {
  pipeline: GPURenderPipeline;
  slots: readonly string[];
}

const SHADOW_SAMPLER: GPUSamplerDescriptor = {
  compare: 'less-equal',
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'clamp-to-edge',
  addressModeV: 'clamp-to-edge',
};

/** Word offsets of the frame uniforms' fields. */
function frameUniformOffsets(layout: ReturnType<typeof createFrameUniformsLayout>) {
  const at = (name: string) => layout.get(name).offset / 4;
  return {
    viewProjection: at('viewProjection'), view: at('view'), projection: at('projection'),
    cameraPosition: at('cameraPosition'), time: at('time'), sunDirection: at('sunDirection'), sunColor: at('sunColor'), ambientColor: at('ambientColor'),
    fogColor: at('fogColor'), fogParams: at('fogParams'), viewport: at('viewport'), sceneLights: at('sceneLights'), bumpLights: at('bumpLights'),
    frustumPlanes: at('frustumPlanes'), volumetric: at('volumetric'),
  };
}

function put4(out: Float32Array | Uint32Array, o: number, a: number, b: number, c: number, d: number): void {
  out[o] = a; out[o + 1] = b; out[o + 2] = c; out[o + 3] = d;
}

/** Let go of the scene a pooled item last drew. */
function releaseItem(item: DrawItem): void {
  item.mesh = item.record = item.state = item.pipeline = null as never;
  item.order = item.shadow = null;
}

/** Opaque overlay first, then transparent back to front. */
function compareOverlay(a: DrawItem, b: DrawItem): number {
  const at = a.mesh.material.transparent ? 1 : 0, bt = b.mesh.material.transparent ? 1 : 0;
  return at !== bt ? at - bt : at ? compareTransparent(a, b) : compareOpaque(a, b);
}

/** Bring the stream behind each slot up to date with where the geometry lives now. */
function resolveStreams(state: { slots: readonly string[]; streams: (PooledBuffer | null)[]; streamsOf: GeometryRecord | null }, record: GeometryRecord, skinned: boolean): (PooledBuffer | null)[] {
  if (state.streamsOf !== record) {
    state.streamsOf = record;
    state.streams = state.slots.map((name) => skinned && name in SKINNED_ATTRIBUTES ? null : record.attributeBuffers.get(name)!);
  }
  return state.streams;
}

const isMeshNode = (node: Node): boolean => (node as Mesh).isMesh === true;

/** A dynamic object as its staged data was last written: the mesh, its world matrix's version and its local bounds. */
interface PlacedObject {
  mesh: Mesh | null;
  worldVersion: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  /** Those bounds in world space. */
  world: Sphere;
  /** The world version whose matrix stands staged as last frame's at this place too (-1: none). */
  settled: number;
  /** The mesh's entry in `motionOf`, the map of the camera it was looked up for. */
  motion: PreviousModel | null;
  motionOf: WeakMap<Mesh, PreviousModel> | null;
  /** Its object data is staged as it stands; false while it moves about undrawn. */
  staged: boolean;
  /** The frustum plane it was last found outside of. */
  outside: number;
  /** This frame's findings: the camera may see it, and it moved since the last. */
  inView: boolean;
  moved: boolean;
  /**
   * Its mesh had no instances to draw but a pipeline ready for them, for the
   * material's stateVersion and textureSlotsVersion here and the target
   * formats of `idleRound` (-1: none).
   */
  idle: number;
  idleSlots: number;
  idleRound: number;
}

interface DrawItem {
  mesh: Mesh;
  state: DrawState;
  pipeline: GPURenderPipeline;
  record: GeometryRecord;
  objectIndex: number;
  renderOrder: number;
  order: DrawOrder | null;
  /** How it draws into the shadow maps; null for one that casts none. */
  shadow: ShadowDrawState | null;
  pipelineId: number;
  materialId: number;
  /** The material's textureVersion when the pipeline was chosen. */
  textureVersion: number;
  depth: number;
  /** Index in the GPU culler's draw list, or -1 for a direct draw. */
  indirect: number;
  /** First vertex in the skinned output, or -1 when not skinned. */
  skinBase: number;
  /** The model matrix changed since the last frame (only while motionVectors is on). */
  moved: boolean;
  /**
   * The frame's camera may see it. Opaque objects out of view stay listed for
   * shadows and mirrored views, but the frame's own passes skip them.
   */
  inView: boolean;
  /** Where its mesh's skinned shape lay when last drawn (only while motionVectors is on). */
  history: SkinHistory | null;
}

/** Where a mesh's skinned shape lay in the skinned output of `frame`. */
interface SkinHistory {
  frame: number;
  base: number;
  count: number;
}

const SKINNED_ATTRIBUTES: Record<string, VertexAttributeSource> = {
  position: { itemSize: 3, format: 'float32x3', stride: SKINNED_VERTEX_STRIDE, offset: 0 },
  normal: { itemSize: 3, format: 'float32x3', stride: SKINNED_VERTEX_STRIDE, offset: 12 },
  bumpX: { itemSize: 3, format: 'float32x3', stride: SKINNED_VERTEX_STRIDE, offset: 0 },
  bumpY: { itemSize: 3, format: 'float32x3', stride: SKINNED_VERTEX_STRIDE, offset: 12 },
  bumpZ: { itemSize: 3, format: 'float32x3', stride: SKINNED_VERTEX_STRIDE, offset: 0 },
};

/** A skinned mesh's motion draw: this frame's and last frame's skinned positions. */
const SKINNED_MOTION_ATTRIBUTES: ReadonlyMap<string, VertexAttributeSource> = new Map([
  ['position', SKINNED_ATTRIBUTES.position],
  ['previousPosition', SKINNED_ATTRIBUTES.position],
]);

/**
 * A material's texture bind groups: the current one, and those of textures it
 * had before (an animation comes back to each of its frames).
 */
interface TextureGroups {
  version: number;
  slotsVersion: number;
  samplerRevision: number;
  group: GPUBindGroup;
  slots: readonly string[];
  made: { bound: readonly Pick<MaterialTexture, 'texture' | 'sampler'>[]; group: GPUBindGroup }[];
}
/** Bind groups kept per material; an animation with more frames makes its oldest again. */
const TEXTURE_GROUPS_KEPT = 64;

/** A shader that writes an ID per draw (picking, outline masks), drawn like the scene. */
interface IdDrawVariant { shader: string; layouts: readonly string[]; format: GPUTextureFormat }
const PICK_VARIANT: IdDrawVariant = { shader: 'gpu:pick', layouts: ['frame'], format: 'r32uint' };
const OUTLINE_MASK_VARIANT: IdDrawVariant = { shader: 'gpu:outline-mask', layouts: ['frame', 'outline-group'], format: 'rg32uint' };

const FAILED = Object.freeze({}) as DrawState;
const _sphere = new Sphere();

/**
 * WebGPU forward renderer.
 *
 * - Per-object data (matrices, bounds, material index) lives in one storage
 *   buffer indexed by `instance_index`; materials in another. Bind group 0 is
 *   shared by every draw, group 1 is per pass, group 2 holds a material's
 *   textures.
 * - Static opaque meshes are recorded into render bundles per bundle group.
 * - Dynamic opaque draws are frustum-culled on the GPU (indirect draws) when
 *   supported, else on the CPU. Transparent draws are CPU-culled and sorted.
 * - Pipelines compile asynchronously; a draw whose pipeline isn't ready is
 *   skipped for that frame.
 * - The scene renders into an HDR target; a present pass copies it to the
 *   canvas (or a given texture).
 */
export class Renderer {
  readonly device: GPUDevice;
  readonly environment = new RenderEnvironment();
  readonly graph = new RenderGraph<FrameContext>();
  readonly shaders: ShaderLibrary;
  readonly pipelines: PipelineCache;
  readonly layouts: BindGroupLayoutCache;
  readonly samplers: SamplerCache;
  readonly geometries: GeometryPool;
  readonly materials: MaterialRegistry;
  readonly objects: ObjectDataBuffer;
  /** The frame's point lights; refill each frame (begin / push) and point meshes at them. */
  readonly lights: LightBuffer;
  /** The frame's shadow-casting lights; refill each frame (begin / add). */
  readonly shadows: ShadowMaps;
  readonly targets: RenderTargets;
  /** The picture being drawn, wherever the effects have moved it. */
  private readonly sceneColor: SceneColor;
  readonly bundles = new StaticBundles();
  readonly culler: GpuCuller | null;
  /** Indirect draws are issued (RendererOptions.indirectDraws). */
  readonly indirectDraws: boolean;
  readonly skinner: GpuSkinner;
  readonly volumetric: VolumetricFog;
  readonly timestamps: TimestampQueryPool | null;
  /** Whether transparent meshes with queryOcclusion drew, read back a few frames late (null without query sets). */
  readonly occlusion: OcclusionQueryPool | null;
  readonly sceneFormat: GPUTextureFormat;
  readonly stats: RenderStats;
  /** MSAA samples for the scene colour and depth: 1 (off) or 4. */
  private _sampleCount: 1 | 4 = 1;
  /**
   * Whether materials asking for USE_SHADOWS get the shadow-receiving shader.
   * Off while no shadows are wanted, so those variants are neither built nor
   * drawn; changing it rebuilds the affected pipelines and room bundles.
   */
  shadowReceivers = true;
  /**
   * Whether the forward pass also writes the scene normals target, and runs
   * the opaque effects between the opaque and transparent draws. Opaque
   * surfaces whose shader is in {@link normalShaders} write their normal;
   * the rest leave it clear. Changing it rebuilds pipelines and room bundles.
   */
  sceneNormals = false;
  /** sceneNormals when the static bundles were last recorded. */
  private bundleNormals = false;
  /**
   * Sub-pixel offset (in pixels) the next frame's projection is shifted by,
   * for temporal anti-aliasing; null for none. Culling uses the unshifted
   * frustum, and the camera is left unshifted after the frame.
   */
  jitter: readonly [number, number] | null = null;
  /**
   * Copy the opaque scene depth out every frame (splitting the forward pass)
   * and hand it to the post effects as PostEffectTarget.depth.
   */
  keepSceneDepth = false;
  private sceneDepthWritten = false;
  /**
   * Also hand the post effects PostEffectTarget.solidDepth: the opaque depth
   * plus the blended surfaces whose shader is in {@link solidDepthShaders},
   * wherever they are more solid than see-through. Clothes and hair cut out by
   * a blended texture are in it; glass and smoke are not. Splits the forward
   * pass like keepSceneDepth.
   */
  keepSolidDepth = false;
  /** Shaders with a SOLID_DEPTH variant. */
  readonly solidDepthShaders = new Set<string>();
  private solidDepthWritten = false;
  /**
   * Write motion vectors for what moved on its own and hand them to the post
   * effects as PostEffectTarget.motion. Opaque draws whose shader is in
   * {@link motionShaders} write theirs in the forward pass (the motion target
   * is a third colour attachment there; the rest leave it clear); animated,
   * skinned and dangly meshes are drawn again after the opaque pass, tested
   * against the opaque depth copy. Static bundles never move: the camera
   * reprojection covers them. Splits the forward pass like keepSceneDepth;
   * changing it rebuilds pipelines and room bundles.
   */
  motionVectors = false;
  /**
   * Shaders that write their own motion (MOTION_VECTORS: @location(2), with
   * the motion chunk in group 3), for what moves in its vertex shader
   * (grass sways there).
   */
  readonly motionShaders = new Set<string>();
  /** forwardMotion when the static bundles were last recorded. */
  private bundleMotion = false;

  /** The opaque forward pass has the motion target: motion vectors are on and some shader writes its own. */
  private get forwardMotion(): boolean {
    return this.motionVectors && this.motionShaders.size > 0;
  }
  private motionWritten = false;
  /** Each dynamic mesh's model matrix at the frame it was last prepared. */
  private previousModels = new WeakMap<Mesh, PreviousModel>();
  /** Where each skinned mesh's shape sat in the skinned output, by frame. */
  private skinHistory = new WeakMap<Mesh, SkinHistory>();
  /** This frame's motion draws and skinned opaques, refilled by encodeMotion. */
  private readonly motionItems: DrawItem[] = [];
  private readonly skinnedItems: DrawItem[] = [];
  /** The motion pass, over what the forward pass left and alone. */
  private readonly motionPasses = [true, false].map((forward) => new PassCache((view, depth) => ({
    label: 'motion',
    colorAttachments: [{ view, loadOp: forward ? 'load' : 'clear', storeOp: 'store' }],
    depthStencilAttachment: { view: depth!, depthReadOnly: true },
  })));
  private readonly depthResolvePass = new PassCache((view) => ({
    label: 'depth-resolve',
    colorAttachments: [],
    depthStencilAttachment: { view, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
  }));
  private readonly shadowPass = new PassCache((view) => ({
    label: 'shadow',
    colorAttachments: [],
    depthStencilAttachment: { view, depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
  }));
  private motionModels: Buffer | null = null;
  private motionModelData = new Float32Array(0);
  /** The staged matrices written since the last upload, by object index; `motionWhole` when the buffer is new. */
  private motionFirst = Infinity;
  private motionLast = -1;
  private motionWhole = true;
  private motionUniforms: Buffer | null = null;
  private readonly motionData = new Float32Array(MOTION_UNIFORM_FLOATS);
  private motionGroup: GPUBindGroup | null = null;
  /** The camera's unshifted view-projection the frame before, and that frame's index and shader time. */
  private previousViewProjection = new Matrix4();
  private previousFrame = -1;
  private previousElapsed = 0;
  /** Counts the frames of the camera the motion is kept for. */
  private motionFrame = 0;
  private readonly motionViews = new ViewHistory(this, () => ({
    previousModels: new WeakMap(), skinHistory: new WeakMap(), previousViewProjection: new Matrix4(), previousFrame: -2, previousElapsed: 0, motionFrame: 0,
  }));
  /**
   * What the last frames of a second camera left for its next: a frame that
   * draws two calls `swap` between them, so motion is measured within each.
   */
  readonly views: Pick<ViewHistory, 'swap' | 'release'> = {
    swap: () => { this.motionViews.swap(); this.skinner.views.swap(); },
    release: () => { this.motionViews.release(); this.skinner.views.release(); },
  };
  /**
   * End the draw after this post effect, showing nothing: for the first of two
   * cameras drawn in one frame, whose picture the effect keeps.
   */
  stopAfter: PostEffect | null = null;
  private stopped = false;
  /** The next draw shows the moment the last one did: shader time stands still for it. */
  sameMoment = false;
  /** Shaders that write the scene normals (WRITE_NORMALS) when asked. */
  readonly normalShaders = new Set<string>();
  /** Effects on the opaque scene, in order (see OpaqueEffect). */
  readonly opaqueEffects: OpaqueEffect[] = [];
  /** Only these bundle groups are drawn when set (e.g. VIS-visible rooms). */
  visibleBundleGroups: ReadonlySet<string | number> | undefined;
  autoResize: boolean;
  pixelRatio: number;
  autoUpdateMatrices: boolean;
  visibleMatricesOnly: boolean;

  private readonly frameLayout = createFrameUniformsLayout();
  private readonly frameOffsets = frameUniformOffsets(this.frameLayout);
  private readonly frameFloats: Float32Array;
  private readonly frameWords: Uint32Array;
  private readonly frameData: ArrayBuffer;
  private readonly frameBuffer: Buffer;
  private frameBindGroup: GPUBindGroup | null = null;
  /** This frame's scene light sets as [offset, count] light lists: global, lightmap, bump. */
  private readonly sceneLightLists = [0, 0, 0, 0, 0, 0];
  /** The generations the frame bind group was made for. */
  private readonly frameBindGroupKey: number[] = [];
  private readonly emptyGroup: GPUBindGroup;
  /**
   * Instance binding 2 when no GPU count applies: every word ~0, so a
   * shader's `instance < count` test always passes.
   */
  private readonly noInstanceLimit: Buffer;
  private readonly drawStates = new WeakMap<Mesh, DrawState>();
  /** This frame's dynamic meshes' geometry records, by place in `dynamic`. */
  private readonly dynamicRecords: GeometryRecord[] = [];
  /** What each dynamic object's staged data was written from, by position in `dynamic`. */
  private readonly placed: PlacedObject[] = [];
  /** The frame camera's view volume. */
  private readonly planes = new FrustumPlanes();
  private readonly resting = new RestingObjects();
  /** The places prepared for drawing this frame. */
  private readonly drawnPlaces: number[] = [];
  private readonly instanceParams = new Uint32Array(4);
  /** The object index `placed` starts at. */
  private placedBase = -1;
  /** drawState's target-format keys, by overlay * 2 + normals, and the settings they were built from. */
  private formatKeys: string[] = [];
  private formatKeysFor: [number, GPUCompareFunction | '', boolean] = [0, '', false];
  private readonly textureGroups = new WeakMap<Material, TextureGroups>();
  /** What each pass or bundle encoder has bound, so draws skip rebinding it. */
  private readonly bound = new BoundState();
  /** Whether each material's textures live on this renderer's device, by texture version. */
  private _anisotropy = 1;
  /** Bumped when material sampling changes, so texture groups and bundles rebuild. */
  private samplerRevision = 0;
  private readonly instanceResources = new WeakMap<Instances, InstanceResources>();
  /** Scratch for an instanced mesh's indirect arguments (baseVertex is read as i32; it is never negative here). */
  private readonly instanceArgs = new Uint32Array(5);
  /**
   * Compute work encoded every frame before culling, shadows and the forward
   * pass (particle simulation): add a job once, remove it when done.
   */
  readonly computeJobs = new Set<ComputeJob>();
  /** Full-screen effects on the scene colour (bloom, film effects), in order. */
  readonly postEffects: PostEffect[] = [];
  /**
   * Draws the overlay meshes (Mesh.overlay) over the scene colour with a
   * cleared depth of their own; place it in postEffects where they belong.
   * Enabled while any overlay mesh is drawn.
   */
  readonly overlay: PostEffect;
  /**
   * Screen-space outlines around groups of meshes (editor selection); set
   * them with outline.set(). In postEffects from the start, so it draws
   * before overlays added later.
   */
  readonly outline: OutlineEffect;
  /** This frame's visible meshes, and its lists of static (by bundle group) and dynamic ones. */
  private readonly collector: SceneCollector;
  private readonly staticLists: ReadonlyMap<string | number, readonly Mesh[]>;
  private readonly dynamic: readonly Mesh[];
  /** Casters that only draw into the shadow maps. */
  private readonly shadowOnly: Mesh[];
  private readonly opaque: DrawItem[] = [];
  private readonly transparent: DrawItem[] = [];
  /** What this frame's transparents ask of the forward pass. */
  private transparentReadsColor = false;
  private transparentReadsDepth = false;
  private transparentQueries = false;
  private readonly distortionMasks: DrawItem[] = [];
  private readonly glowItems: DrawItem[] = [];
  /** Screen bounds of this frame's glowItems (see OpaqueEffectInputs.glowBounds). */
  private readonly glowBounds: ScreenBounds = new Float32Array(4);
  private readonly casters = new ShadowCasters<DrawItem>();
  /** The number each shadow pipeline goes by (ShadowDrawState.group). */
  private readonly shadowGroups = new Map<string, number>();
  private readonly overlayItems: DrawItem[] = [];
  /** Frame the overlay depth was last drawn (distortion clears it otherwise). */
  private overlayFrame = -1;
  private readonly shadowLayerGroups: GPUBindGroup[] = [];
  private shadowFrameGroup: GPUBindGroup | null = null;
  private shadowFrameKey = -1;
  private readonly itemPool: DrawItem[] = [];
  /** Where the shadow-only casters stood when last staged, from object index `shadowOnlyFirst` on. */
  private readonly shadowOnlyPlaces: { mesh: Mesh | null; worldVersion: number; geometry: Geometry | null; revision: number; world: Sphere }[] = [];
  private shadowOnlyFirst = -1;
  private readonly shadowOnlyStates = new WeakMap<Mesh, { geometry: Geometry; revision: number; topology: string; shadow: ShadowDrawState | null }>();
  /** Items the last render filled. */
  private itemsInUse = 0;
  private presentGroup: GPUBindGroup | null = null;
  /** The present pass's parameters: x the display gamma. */
  private presentParams: Buffer | null = null;
  private presentGamma = Number.NaN;
  private presentedAlpha = false;
  /**
   * Display gamma, applied to the whole frame as it reaches the screen
   * (output = input ^ gamma, after exposure). 1 leaves it as drawn; below 1
   * brightens, above 1 darkens.
   */
  displayGamma = 1;
  /** Keep the scene's alpha in the output (premultiplied, with a clear clearAlpha), for a view laid over other art. */
  presentAlpha = false;
  private distortionGroup: GPUBindGroup | null = null;
  private distortionGroupKey = '';
  /** The scene texture the group was made for. */
  private presentGroupColor: Texture | null = null;
  private camera: GPUCamera | null = null;
  private frame = 0;
  private lastTime = performance.now();
  /** Shader time in seconds: advances by wall time (or {@link fixedDelta}) × {@link timeScale}. */
  private elapsed = 0;
  /**
   * When set, each render advances shader time by this many seconds instead of
   * the wall time since the last (frame-by-frame recording, where a frame can
   * take far longer than it shows for).
   */
  fixedDelta: number | null = null;
  /** Scales how fast shader time runs (0 freezes grass sway, holograms and the like). */
  timeScale = 1;
  /** Water ripple rings the water shader reads (frame group binding 11). */
  private readonly waterRipples: Buffer;

  /** The shore map Shoreline Foam reads (frame group binding 12); 1x1 when there is none. */
  private waterShore: GPUTexture;
  private waterShoreGeneration = 0;

  /** Shader time in seconds as of the last frame (frame.time.x). */
  get shaderTime(): number { return this.elapsed; }

  /**
   * The water ripple rings: a header vec4 (x = ring count), then per ring a
   * vec4 (centre xyz on the water, shader time it started) and a vec4
   * (x strength); at most {@link WATER_RIPPLE_BYTES} bytes.
   */
  setWaterRipples(data: Float32Array): void {
    const bytes = Math.min(data.byteLength, WATER_RIPPLE_BYTES);
    this.device.queue.writeBuffer(this.waterRipples.handle, 0, data.buffer, data.byteOffset, bytes);
  }

  /**
   * The shore map: four floats a cell (distance to the shore, open water
   * around it, bed depth, spare), `width` by `height`, or null for none.
   * Where it lies goes in the water ripple header.
   */
  setWaterShore(map: { width: number; height: number; data: Float32Array } | null): void {
    const width = map?.width ?? 1, height = map?.height ?? 1;
    // The old map is left to the garbage collector: command buffers already
    // encoded with it (the static view's among them) may still be submitted.
    this.waterShore = this.device.createTexture({ label: 'water-shore', size: [width, height], format: 'rgba32float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    // No map: one blank texel (the shader skips the map when the header says so).
    const data = map?.data ?? new Float32Array(4);
    this.device.queue.writeTexture({ texture: this.waterShore }, data.buffer, { offset: data.byteOffset, bytesPerRow: width * 16, rowsPerImage: height }, [width, height]);
    this.waterShoreGeneration++;
  }
  private readonly loggedErrors = new Set<string>();

  /**
   * Multisampling of the forward pass (1 or 4; WebGPU allows no other
   * counts). The scene colour is resolved before the post effects; overlay
   * meshes draw over the resolved colour and stay single-sampled.
   */
  get sampleCount(): 1 | 4 { return this._sampleCount; }
  set sampleCount(value: number) {
    const count: 1 | 4 = value > 1 ? 4 : 1;
    if (count === this._sampleCount) return;
    this._sampleCount = count;
    if (count === 1) for (const name of MULTISAMPLED_TARGETS) this.targets.release(name);
    else this.targets.release('depth');
  }

  constructor(readonly gpu: GPUContext, options: RendererOptions = {}) {
    const device = this.device = gpu.device;
    this.sceneFormat = options.sceneFormat ?? 'rgba16float';
    this.autoResize = options.autoResize ?? true;
    this.pixelRatio = options.pixelRatio ?? (globalThis.devicePixelRatio ?? 1);
    this.autoUpdateMatrices = options.autoUpdateMatrices ?? true;
    this.visibleMatricesOnly = options.visibleMatricesOnly ?? false;
    this.shaders = new ShaderLibrary(device, gpu.logger);
    this.pipelines = new PipelineCache(device, gpu.logger);
    this.layouts = new BindGroupLayoutCache(device);
    this.samplers = new SamplerCache(device);
    this.geometries = new GeometryPool(device);
    this.collector = new SceneCollector(device);
    this.staticLists = this.collector.staticLists;
    this.dynamic = this.collector.dynamic;
    this.shadowOnly = this.collector.shadowOnly;
    this.materials = new MaterialRegistry(device);
    this.objects = new ObjectDataBuffer(device);
    this.lights = new LightBuffer(device);
    this.shadows = new ShadowMaps(device, options.shadowMapSize);
    this.targets = new RenderTargets(device);
    this.sceneColor = new SceneColor(this.targets, this.sceneFormat);

    this.frameData = this.frameLayout.createArrayBuffer();
    this.frameFloats = new Float32Array(this.frameData);
    this.frameWords = new Uint32Array(this.frameData);
    this.frameBuffer = new Buffer(device, { label: 'frame-uniforms', size: this.frameLayout.bufferSize, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.waterRipples = new Buffer(device, { label: 'water-ripples', size: WATER_RIPPLE_BYTES, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.waterShore = device.createTexture({ label: 'water-shore', size: [1, 1], format: 'rgba32float', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
    const visible = ShaderStage.VERTEX | ShaderStage.FRAGMENT | ShaderStage.COMPUTE;
    this.layouts.get('frame', [
      { binding: 0, visibility: visible, buffer: { type: 'uniform' } },
      { binding: 1, visibility: visible, buffer: { type: 'read-only-storage' } },
      { binding: 2, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 5, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth', viewDimension: '2d-array' } },
      { binding: 6, visibility: ShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      // Opaque scene depth, for transparents that read it (soft particles).
      { binding: 7, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
      // Integrated volumetric fog (fog chunk) and its sampler.
      { binding: 8, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, texture: { sampleType: 'float', viewDimension: '3d' } },
      { binding: 9, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      // Opaque scene colour, for transparents that read it (refracting water).
      { binding: 10, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      // Water ripple rings (enhanced water), see setWaterRipples.
      { binding: 11, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      // The shore map for Shoreline Foam, see setWaterShore.
      { binding: 12, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
    ]);
    // The shadow pass cannot bind the shadow texture it renders into, so it has its own group 0.
    this.layouts.get('shadow-frame', [
      { binding: 1, visibility: ShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: ShaderStage.VERTEX, buffer: { type: 'uniform' } },
    ]);
    const layerLayout = this.layouts.get('shadow-layer', [{ binding: 0, visibility: ShaderStage.VERTEX, buffer: { type: 'uniform' } }]);
    for (let layer = 0; layer < MAX_SHADOW_MAPS; layer++) {
      const buffer = new Buffer(device, { label: `shadow-layer ${layer}`, size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
      device.queue.writeBuffer(buffer.handle, 0, new Uint32Array([layer, 0, 0, 0]));
      this.shadowLayerGroups.push(device.createBindGroup({ label: `shadow-layer ${layer}`, layout: layerLayout, entries: [{ binding: 0, resource: { buffer: buffer.handle } }] }));
    }
    this.shaders.register('gpu:shadow', shaderSources.shadow);
    this.shaders.register('gpu:pick', shaderSources.pick);
    this.shaders.register('gpu:reflection-fill', shaderSources.reflectionFill);
    this.emptyGroup = device.createBindGroup({ label: 'empty', layout: this.layouts.get('empty', []), entries: [] });
    this.layouts.get('instances', [
      { binding: 0, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: ShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      // The draw's GPU-written arguments (u32 1 = instance count) while
      // indirect draws are off; shaders that read it stop past the count.
      { binding: 2, visibility: ShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ]);
    this.noInstanceLimit = new Buffer(device, { label: 'no-instance-limit', size: 32, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.shaders.register('gpu:motion', shaderSources.motion);
    this.layouts.get('motion', [
      { binding: 0, visibility: ShaderStage.VERTEX | ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: ShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ]);
    device.queue.writeBuffer(this.noInstanceLimit.handle, 0, new Uint32Array(8).fill(0xffffffff));
    this.layouts.get('present', [
      { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 1, visibility: ShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    ]);
    this.layouts.get('depth-resolve', [{ binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth', multisampled: true } }]);
    this.layouts.get('distortion', [
      { binding: 0, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 1, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'unfilterable-float' } },
      { binding: 2, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 4, visibility: ShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 5, visibility: ShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
    ]);

    const caps = gpu.capabilities;
    this.indirectDraws = options.indirectDraws ?? caps.indirectDraws;
    this.culler = (options.gpuCulling ?? true) && caps.indirectFirstInstance && this.indirectDraws
      ? new GpuCuller(device, this.shaders.composer, this.layouts.get('frame', []), gpu.logger)
      : null;
    this.skinner = new GpuSkinner(device, this.shaders.composer, gpu.logger);
    this.volumetric = new VolumetricFog(device, this.shaders.composer, gpu.logger);
    this.timestamps = (options.timestamps ?? true) && caps.timestampQuery ? new TimestampQueryPool(device, 16) : null;
    this.occlusion = typeof device.createQuerySet === 'function' ? new OcclusionQueryPool(device) : null;

    this.stats = {
      frame: 0, drawCalls: 0, bundles: 0, bundleDraws: 0, culled: 0, gpuCulled: 0,
      pendingDraws: 0, pendingPipelines: 0, objects: 0, materials: 0,
      gpuTimes: this.timestamps?.durations ?? new Map(),
      cpuTimes: { walk: 0, prepare: 0, upload: 0, encode: 0, submit: 0 },
    };

    this.overlay = this.createOverlayEffect();
    this.shaders.register('gpu:outline-mask', shaderSources.outlineMask);
    this.outline = new OutlineEffect(device, this.shaders.composer, this.layouts, this.pipelines, this.targets, {
      camera: () => this.camera,
      drawMasks: (pass, depthCompare, groupOf, bind) => {
        if (!this.frameBindGroup) return;
        pass.setBindGroup(0, this.frameBindGroup);
        for (const list of [this.opaque, this.transparent]) {
          for (const item of list) {
            const group = groupOf(item.mesh);
            if (group < 0 || item.mesh.instances || !item.mesh.topology.startsWith('triangle')) continue;
            bind(group);
            this.drawPickItem(pass, item, depthCompare, OUTLINE_MASK_VARIANT);
          }
        }
      },
    }, gpu.logger);
    this.postEffects.push(this.outline);

    this.graph
      .addPass(this.createSkinPass())
      .addPass(this.createComputePass())
      .addPass(this.createCullPass())
      .addPass(this.createShadowPass())
      .addPass(this.createVolumetricPass())
      .addPass(this.createForwardPass())
      .addPass(this.createPostPass('scene'))
      .addPass(this.createDistortionPass())
      .addPass(this.createPostPass('final'))
      .addPass(this.createPresentPass());
  }

  /**
   * Render a frame. Synchronous: records and submits one command buffer.
   * `roots` are more subtrees drawn with the scene (nodes that live in
   * another scene graph, such as the game's object containers).
   */
  render(scene: Node, camera: GPUCamera, target?: Texture, roots?: readonly Node[]): void {
    const gpu = this.gpu;
    let width: number, height: number, output: GPUTextureView, outputFormat: GPUTextureFormat;
    if (target) {
      width = target.width; height = target.height;
      output = target.createView(); outputFormat = target.format;
    } else {
      if (!gpu.canvasContext || !gpu.canvas) throw new Error('Renderer.render needs a target texture on a headless context');
      if (this.autoResize) gpu.resizeToDisplaySize(this.pixelRatio);
      width = gpu.canvas.width; height = gpu.canvas.height;
      output = gpu.getCurrentTexture().createView(); outputFormat = gpu.format;
    }
    if (this.targets.resize(width, height)) this.graph.resize(width, height);

    const now = performance.now();
    const cpu = this.stats.cpuTimes;
    const delta = this.sameMoment ? 0 : (this.fixedDelta ?? (now - this.lastTime) / 1000) * this.timeScale;
    this.lastTime = now;
    this.elapsed += delta;
    this.camera = camera;
    if (this.autoUpdateMatrices && this.visibleMatricesOnly) {
      // Both walks cover the same visible nodes: make one.
      const collector = this.collector;
      collector.begin();
      // The scene's children (rooms) replay their last walk while unchanged.
      Node.changeEpoch++;
      scene.updateVisibleMatrixWorldAndVisitChildrenCached(collector.visit, collector.replay, collector.visitRun);
      if (roots) for (const root of roots) root.updateVisibleMatrixWorldAndVisitSettled(collector.visit, isMeshNode, false, collector.visitRun);
      collector.end();
    } else {
      if (this.autoUpdateMatrices) {
        scene.updateMatrixWorld();
        if (roots) for (const root of roots) root.updateMatrixWorld();
      }
      this.collect(scene, roots);
    }
    let mark = performance.now();
    cpu.walk = mark - now;
    // Light lists follow the staged lights: the scene sets first, then each object's.
    const lights = this.lights;
    lights.beginLists();
    const sets = this.environment.sceneLights;
    const sceneLists = this.sceneLightLists;
    [sceneLists[0], sceneLists[1]] = lights.pushList(sets.global);
    [sceneLists[2], sceneLists[3]] = lights.pushList(sets.lightmap);
    [sceneLists[4], sceneLists[5]] = lights.pushList(sets.bump);
    this.prepareObjects(camera);
    if (this.motionVectors) this.writeMotionUniforms(camera);
    const jitter = this.jitter;
    const projection = camera.projectionMatrix.elements;
    const unjittered = jitter ? [projection[8], projection[9]] : null;
    if (jitter) {
      // A projection's third column shifts clip x / y by (offset * -w): one pixel is 2 / size in NDC.
      projection[8] -= (2 * jitter[0]) / width;
      projection[9] += (2 * jitter[1]) / height;
      camera.viewProjectionMatrix.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    }
    let next = performance.now();
    cpu.prepare = next - mark;
    mark = next;
    this.writeFrameUniforms(camera, width, height, this.elapsed, delta);
    this.lights.upload();
    this.shadows.upload();
    next = performance.now();
    cpu.upload = next - mark;
    mark = next;

    this.sceneDepthWritten = false;
    this.solidDepthWritten = false;
    this.motionWritten = false;
    this.stopped = false;
    const encoder = this.device.createCommandEncoder({ label: `frame ${this.frame}` });
    this.graph.execute({ renderer: this, encoder, camera, width, height, output, outputFormat });
    if (unjittered) {
      projection[8] = unjittered[0];
      projection[9] = unjittered[1];
      camera.viewProjectionMatrix.multiplyMatrices(camera.projectionMatrix, camera.viewMatrix);
    }
    this.previousViewProjection.copy(camera.viewProjectionMatrix);
    this.previousFrame = this.motionFrame++;
    this.previousElapsed = this.elapsed;
    this.timestamps?.resolve(encoder);
    if (!this.stopAfter) this.occlusion?.resolve(encoder);
    next = performance.now();
    cpu.encode = next - mark;
    mark = next;
    gpu.submit(encoder.finish());
    this.timestamps?.readBack();
    if (!this.stopAfter) this.occlusion?.readBack();
    cpu.submit = performance.now() - mark;

    const stats = this.stats;
    stats.frame = this.frame++;
    stats.pendingPipelines = this.pipelines.pendingCount;
    stats.objects = this.bundles.staticCount + this.dynamic.length + this.shadowOnly.length;
    stats.materials = this.materials.size;
  }

  /**
   * Draw the static bundles of `groups` that `camera` sees into `target`
   * (a single-sample texture in the scene format with RENDER_ATTACHMENT),
   * lit, shadowed and fogged as the last frame was. Transparents are left
   * out, and so are dynamic objects unless `dynamic` (then the last frame's
   * opaque objects draw too, wherever that frame's culling kept them). For
   * captures such as reflection probes and planar reflections; call it
   * between frames. The frame uniforms are put back for the frame's camera
   * afterwards.
   *
   * The volumetric fog volume is built for the frame's camera and looked up
   * by screen position, so it only fogs a capture that lines up with that
   * view on screen (a mirror of it). `volumetricFog` false fogs with the
   * linear fog instead, for views that look elsewhere (probes).
   */
  renderStatic(camera: GPUCamera, target: Texture, groups: ReadonlySet<string | number>, dynamic = false, volumetricFog = true, undersides: ReflectionUndersides = 'off'): void {
    if (!this.frameBindGroup || !this.camera) return;
    const width = target.width, height = target.height;
    const samples = this._sampleCount;
    const scratch = this.staticScratch(width, height);
    this.writeFrameUniforms(camera, width, height, this.elapsed, 0, volumetricFog && this.volumetricActive);
    // The pass matches the bundles as last recorded: sceneNormals may have
    // changed since (an option toggled before this frame's render).
    const sceneNormals = this.sceneNormals;
    this.sceneNormals = this.bundleNormals;
    const encoder = this.device.createCommandEncoder({ label: 'static-view' });
    // Attachments as the bundles were recorded with (motion is discarded).
    // Into the top level only: a target may carry mips (filled afterwards).
    const top: GPUTextureViewDescriptor = { baseMipLevel: 0, mipLevelCount: 1 };
    const colors = forwardTargets<GPURenderPassColorAttachment>({
      view: samples > 1 ? scratch.color!.createView() : target.createView(top),
      resolveTarget: samples > 1 ? target.createView(top) : undefined,
      clearValue: { r: this.environment.clearColor.r, g: this.environment.clearColor.g, b: this.environment.clearColor.b, a: 1 },
      loadOp: 'clear',
      storeOp: samples > 1 ? 'discard' : 'store',
    },
    this.sceneNormals ? { view: scratch.normals.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'discard' } : null,
    this.bundleMotion ? { view: scratch.motion.createView(), clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'discard' } : null);
    const pass = encoder.beginRenderPass({
      label: 'static-view',
      colorAttachments: colors,
      depthStencilAttachment: { view: scratch.depth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (undersides === 'two-sided') {
      this.bundles.recordVariant(TWO_SIDED_VARIANT, this.recorder, this.bundleDependencies(), groups);
      const bundles = this.bundles.visibleVariant(TWO_SIDED_VARIANT, camera.frustum, groups);
      if (bundles.length) pass.executeBundles(bundles);
    } else {
      const bundles = this.bundles.visible(camera.frustum, groups);
      if (bundles.length) pass.executeBundles(bundles);
      if (undersides === 'fill') {
        // After the front faces, so back faces only fill where nothing nearer was drawn.
        this.bundles.recordVariant(UNDERSIDE_FILL_VARIANT, this.recorder, this.bundleDependencies(), groups);
        const fills = this.bundles.visibleVariant(UNDERSIDE_FILL_VARIANT, camera.frustum, groups);
        if (fills.length) pass.executeBundles(fills);
      }
    }
    if (dynamic) {
      pass.setBindGroup(0, this.frameBindGroup);
      const motionGroup = this.bundleMotion ? this.ensureMotionGroup() : null;
      if (motionGroup) pass.setBindGroup(3, motionGroup);
      for (const item of this.opaque) {
        // Hidden since the last frame, and its buffers may be gone with it
        // (a room's grass, when it is grown again).
        if (!item.mesh.visible) continue;
        // Items are as the last frame prepared them: one whose textures have
        // changed since may need another pipeline, so it waits for the next.
        if (item.mesh.material.textureVersion !== item.textureVersion) continue;
        if (!item.mesh.instances && !camera.frustum.intersectsSphere(this.worldSphere(item))) continue;
        this.drawItem(pass, item, undefined);
      }
    }
    pass.end();
    this.sceneNormals = sceneNormals;
    this.device.queue.submit([encoder.finish()]);
    this.writeFrameUniforms(this.camera, this.targets.width, this.targets.height, this.elapsed, 0);
  }

  private staticScratchTargets: { key: string; color: GPUTexture | null; normals: GPUTexture; motion: GPUTexture; depth: GPUTexture } | null = null;

  private staticScratch(width: number, height: number): { color: GPUTexture | null; normals: GPUTexture; motion: GPUTexture; depth: GPUTexture } {
    const samples = this._sampleCount;
    const key = `${width}x${height}x${samples}|${this.sceneFormat}`;
    if (this.staticScratchTargets?.key === key) return this.staticScratchTargets;
    const old = this.staticScratchTargets;
    old?.color?.destroy(); old?.normals.destroy(); old?.motion.destroy(); old?.depth.destroy();
    const device = this.device;
    const size = [width, height];
    this.staticScratchTargets = {
      key,
      color: samples > 1 ? device.createTexture({ label: 'static-view-color', size, format: this.sceneFormat, sampleCount: samples, usage: TextureUsage.RENDER_ATTACHMENT }) : null,
      normals: device.createTexture({ label: 'static-view-normals', size, format: SCENE_NORMALS_FORMAT, sampleCount: samples, usage: TextureUsage.RENDER_ATTACHMENT }),
      motion: device.createTexture({ label: 'static-view-motion', size, format: MOTION_FORMAT, sampleCount: samples, usage: TextureUsage.RENDER_ATTACHMENT }),
      depth: device.createTexture({ label: 'static-view-depth', size, format: DEPTH_FORMAT, sampleCount: samples, usage: TextureUsage.RENDER_ATTACHMENT }),
    };
    return this.staticScratchTargets;
  }

  /**
   * The mesh drawn at pixel (x, y) of the last frame (top-left origin, in
   * render pixels), or null. Redraws that frame's opaque and transparent
   * meshes into an object-ID target scissored to the pixel and reads it back;
   * call it after render() and before the next one. Static bundles,
   * instanced meshes, overlays and lines are not pickable.
   */
  async pick(x: number, y: number): Promise<Mesh | null> {
    const camera = this.camera;
    const width = this.targets.width, height = this.targets.height;
    x = Math.floor(x); y = Math.floor(y);
    if (!camera || !this.frameBindGroup || x < 0 || y < 0 || x >= width || y >= height) return null;
    const items = [...this.opaque, ...this.transparent].filter((item) => item.mesh.pickable && !item.mesh.instances && item.mesh.topology.startsWith('triangle'));
    const meshes = new Map<number, Mesh>();
    for (const item of items) meshes.set(item.objectIndex, item.mesh);

    const device = this.device;
    const ids = device.createTexture({ label: 'pick-ids', size: [width, height], format: 'r32uint', usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.COPY_SRC });
    const depth = device.createTexture({ label: 'pick-depth', size: [width, height], format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT });
    const readback = device.createBuffer({ label: 'pick-readback', size: 256, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const encoder = device.createCommandEncoder({ label: 'pick' });
    const pass = encoder.beginRenderPass({
      label: 'pick',
      colorAttachments: [{ view: ids.createView(), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 0 }, storeOp: 'store' }],
      depthStencilAttachment: { view: depth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    pass.setScissorRect(x, y, 1, 1);
    pass.setBindGroup(0, this.frameBindGroup);
    // Meshes drawn over everything (editor bones) win over what they cover, as on screen.
    for (const item of items) this.drawPickItem(pass, item, item.mesh.material.depthTest ? camera.depthCompare : 'always');
    pass.end();
    encoder.copyTextureToBuffer({ texture: ids, origin: [x, y, 0] }, { buffer: readback, bytesPerRow: 256 }, [1, 1, 1]);
    device.queue.submit([encoder.finish()]);
    try {
      await readback.mapAsync(GPUMapMode.READ);
      const id = new Uint32Array(readback.getMappedRange(0, 4))[0];
      readback.unmap();
      return id ? meshes.get(id - 1) ?? null : null;
    } finally {
      readback.destroy();
      ids.destroy();
      depth.destroy();
    }
  }

  private drawPickItem(pass: GPURenderPassEncoder, item: DrawItem, depthCompare: GPUCompareFunction, variant: IdDrawVariant = PICK_VARIANT): void {
    const mesh = item.mesh, geometry = mesh.geometry;
    const count = mesh.drawCount;
    if (count === 0 || !geometry.hasAttribute('position')) return;
    const skinned = item.skinBase >= 0;
    const program = this.shaders.get(variant.shader, {});
    const attributes = skinned ? new Map<string, VertexAttributeSource>([['position', SKINNED_ATTRIBUTES.position]]) : geometry.attributes;
    const vertex = resolveVertexLayout(program.vertexInputs, attributes);
    const strip = mesh.topology === 'triangle-strip';
    const indexFormat: GPUIndexFormat = geometry.index instanceof Uint32Array ? 'uint32' : 'uint16';
    // Cull as the colour pass does, so a back face hidden on screen cannot win the pick.
    const side = mesh.material.side;
    const cullMode: GPUCullMode = side === 'double' ? 'none' : side === 'back' ? 'front' : 'back';
    const key = `${variant.shader}|${vertex.key}|${mesh.topology}|${geometry.index ? indexFormat : '-'}|${depthCompare}|${cullMode}`;
    const pipeline = this.pipelines.getRenderSync(key, () => ({
      label: key,
      layout: this.layouts.pipeline(variant.layouts),
      vertex: { module: program.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers },
      fragment: { module: program.shader.module, entryPoint: 'fs_main', targets: [{ format: variant.format }] },
      primitive: { topology: mesh.topology, cullMode, stripIndexFormat: strip && geometry.index ? indexFormat : undefined },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare },
    }));
    const record = item.record;
    pass.setPipeline(pipeline);
    for (let slot = 0; slot < vertex.slots.length; slot++) {
      const name = vertex.slots[slot];
      if (skinned && name === 'position') pass.setVertexBuffer(slot, this.skinner.output.handle, item.skinBase * SKINNED_VERTEX_STRIDE);
      else if (skinned) {
        const pooled = record.attributeBuffers.get(name)!;
        pass.setVertexBuffer(slot, pooled.buffer.handle, record.baseVertex * pooled.stride!);
      } else pass.setVertexBuffer(slot, record.attributeBuffers.get(name)!.buffer.handle);
    }
    const baseVertex = skinned ? 0 : record.baseVertex;
    if (record.index) {
      pass.setIndexBuffer(record.index.buffer.handle, record.indexFormat!);
      pass.drawIndexed(count, 1, record.firstIndex + mesh.drawStart, baseVertex, item.objectIndex);
    } else {
      pass.draw(count, 1, baseVertex + mesh.drawStart, item.objectIndex);
    }
  }

  /** Resolves when every pipeline requested so far has compiled. */
  whenPipelinesReady(): Promise<void> {
    return this.pipelines.whenIdle();
  }

  /**
   * Max anisotropic filtering (1-16) for material textures sampled with
   * linear min, mag and mip filters; others keep their own sampler.
   */
  get anisotropy(): number {
    return this._anisotropy;
  }

  set anisotropy(value: number) {
    const level = Math.min(16, Math.max(1, Math.floor(Number(value) || 1)));
    if (level === this._anisotropy) return;
    this._anisotropy = level;
    this.samplerRevision++;
  }

  /** A material texture's sampler with the renderer's anisotropy where it can filter anisotropically. */
  private materialSampler(descriptor: GPUSamplerDescriptor): GPUSampler {
    const anisotropic = this._anisotropy > 1 && descriptor.magFilter === 'linear' && descriptor.minFilter === 'linear' && descriptor.mipmapFilter === 'linear';
    return this.samplers.get(anisotropic ? { ...descriptor, maxAnisotropy: this._anisotropy } : descriptor);
  }

  /** Free a material's storage slot (call when it will not be drawn again). */
  releaseMaterial(material: Material): void {
    this.materials.release(material);
    this.textureGroups.delete(material);
  }

  dispose(): void {
    this.graph.dispose();
    this.presentParams?.dispose();
    this.culler?.dispose();
    this.noInstanceLimit.dispose();
    this.skinner.dispose();
    this.volumetric.dispose();
    this.timestamps?.dispose();
    this.occlusion?.dispose();
    this.motionModels?.dispose();
    this.motionUniforms?.dispose();
    this.frameBuffer.dispose();
    this.waterRipples.dispose();
    this.waterShore.destroy();
    this.objects.dispose();
    this.lights.dispose();
    this.shadows.dispose();
    this.materials.dispose();
    this.geometries.dispose();
    this.targets.dispose();
    this.outline.dispose();
    const scratch = this.staticScratchTargets;
    scratch?.color?.destroy(); scratch?.normals.destroy(); scratch?.motion.destroy(); scratch?.depth.destroy();
    this.staticScratchTargets = null;
    this.pipelines.clear();
  }

  // --- frame preparation ---------------------------------------------------

  private collect(scene: Node, roots?: readonly Node[]): void {
    const collector = this.collector;
    collector.begin();
    scene.traverseVisible(collector.visit);
    if (roots) for (const root of roots) root.traverseVisible(collector.visit);
    collector.end();
  }

  /**
   * Casters no colour pass draws: `first` is their first object index, `pooled`
   * the first free draw item. `kept`: the staged objects are where they were
   * last frame, so one that stands still needs no staging.
   */
  private prepareShadowOnly(first: number, pooled: number, kept: boolean): void {
    const meshes = this.shadowOnly, places = this.shadowOnlyPlaces, objects = this.objects, casters = this.casters;
    if (!casters.wanted) {
      places.length = 0;
      return;
    }
    if (places.length > meshes.length) places.length = meshes.length;
    if (!kept || this.shadowOnlyFirst !== first) places.length = 0;
    this.shadowOnlyFirst = first;
    let firstChanged = meshes.length, lastChanged = -1;
    for (let i = 0; i < meshes.length; i++) {
      const mesh = meshes[i], index = first + i;
      const place = places[i] ??= { mesh: null, worldVersion: -1, geometry: null, revision: -1, world: new Sphere() };
      if (place.mesh !== mesh || place.worldVersion !== mesh.worldVersion || place.geometry !== mesh.geometry || place.revision !== mesh.geometry.revision || !mesh.matrixWorldAutoUpdate) {
        place.mesh = mesh; place.worldVersion = mesh.worldVersion;
        place.geometry = mesh.geometry; place.revision = mesh.geometry.revision;
        meshBoundingSphere(mesh, this.localSphere(mesh), place.world);
        objects.write(index, mesh.matrixWorld, place.world, 0);
        if (i < firstChanged) firstChanged = i;
        lastChanged = i;
      }
      const item = this.itemPool[pooled + i] ??= {} as DrawItem;
      item.mesh = mesh;
      item.record = this.geometries.get(mesh.geometry);
      item.objectIndex = index;
      item.indirect = -1;
      item.skinBase = -1;
      item.moved = false;
      if (mesh.shadowDrawCount === 0) continue;
      const shadow = item.shadow = this.shadowOnlyState(mesh);
      if (!shadow) continue;
      shadow.pipeline ??= this.pipelines.requestRender(shadow.pipelineKey, shadow.descriptor) ?? null;
      casters.add(item, shadow.group, place.world);
    }
    objects.upload(first + firstChanged, lastChanged - firstChanged + 1);
  }

  /** How a shadow-only mesh draws, made anew when its geometry, the layout of it or its topology changes. */
  private shadowOnlyState(mesh: Mesh): ShadowDrawState | null {
    const { geometry, topology } = mesh;
    let held = this.shadowOnlyStates.get(mesh);
    if (!held || held.geometry !== geometry || held.revision !== geometry.revision || held.topology !== topology) {
      this.shadowOnlyStates.set(mesh, held = { geometry, revision: geometry.revision, topology, shadow: this.createShadowState(mesh, false) });
    }
    return held.shadow;
  }

  private prepareObjects(camera: GPUCamera): void {
    const stats = this.stats;
    stats.drawCalls = 0;
    stats.culled = 0;
    stats.gpuCulled = 0;
    stats.pendingDraws = 0;

    // Static prefix first: it may reassign indices and grow the buffer.
    let staticTotal = 0;
    for (const list of this.staticLists.values()) staticTotal += list.length;
    const objects = this.objects;
    const dynamicCount = this.dynamic.length + this.shadowOnly.length;
    const grewForStatic = objects.ensureCapacity(staticTotal + dynamicCount);
    const reassigned = this.bundles.sync(this.staticLists, this.recorder, this.collector.staticChanges);
    // Allocate every static geometry now: growing the pool later in the frame
    // (while recording bundles) would leave earlier bundles and skin jobs
    // pointing at the retired buffers. The sync did it when nothing changed.
    if (reassigned) for (const list of this.staticLists.values()) for (const mesh of list) this.geometries.get(mesh.geometry);
    const dynamic = this.dynamic;
    if (reassigned || grewForStatic) objects.upload(0, this.bundles.staticCount);

    // Dynamic objects follow the prefix.
    const base = this.bundles.staticCount;
    const grew = objects.ensureCapacity(base + dynamicCount);
    if (grew) objects.upload(0, base);
    const objectsReplaced = grew || grewForStatic;
    this.opaque.length = 0;
    this.transparent.length = 0;
    this.transparentReadsColor = this.transparentReadsDepth = this.transparentQueries = false;
    this.distortionMasks.length = 0;
    this.glowItems.length = 0;
    clearScreenBounds(this.glowBounds);
    const casters = this.casters;
    casters.begin(this.shadows);
    this.overlayItems.length = 0;
    this.culler?.reset();
    this.skinner.reset();
    const planes = this.planes;
    planes.set(camera.frustum);
    const motion = this.motionVectors;
    if (motion) this.ensureMotionModels(objects.capacity);
    let pooled = 0;
    // Meshes of one model come in a run and share its light list.
    let lastLights: readonly number[] | null = null, lastList = 0;
    const placed = this.placed;
    if (placed.length > dynamic.length) placed.length = dynamic.length;
    // Objects staged at other indices, or in a buffer since replaced, go up whole.
    const kept = this.placedBase === base;
    this.placedBase = base;
    let firstChanged = kept && !objectsReplaced ? dynamic.length : 0, lastChanged = kept && !objectsReplaced ? -1 : dynamic.length - 1;
    const idleRound = this.idleFormats();
    // First what the frame draws, so that the rest costs no more than a look.
    const resting = this.resting, drawn = this.drawnPlaces;
    let drawnCount = 0;
    resting.begin(dynamic.length, motion ? this.previousModels : null, this.motionFrame, kept);
    for (let i = 0; i < dynamic.length; i++) {
      const mesh = dynamic[i];
      if (resting.rests(i, mesh, planes)) { stats.culled++; continue; }
      const material = mesh.material, instances = mesh.instances;
      if (instances !== null && instances.count <= 0 && !instances.indirect && kept && i < placed.length) {
        // An emitter between bursts, looked at before.
        const last = placed[i];
        if (last.mesh === mesh && last.idle === material.stateVersion && last.idleSlots === material.textureSlotsVersion && last.idleRound === idleRound) continue;
      }
      const local = this.localSphere(mesh);
      const place = placed[i] ??= { mesh: null, worldVersion: -1, x: 0, y: 0, z: 0, radius: 0, world: new Sphere(), settled: -1, motion: null, motionOf: null, staged: false, outside: 0, inView: false, moved: false, idle: -1, idleSlots: -1, idleRound: -1 };
      const world = place.world;
      const center = local.center;
      const still = kept && place.mesh === mesh && place.worldVersion === mesh.worldVersion && mesh.matrixWorldAutoUpdate === true;
      if (!still || place.x !== center.x || place.y !== center.y || place.z !== center.z || place.radius !== local.radius) {
        if (!still) { place.settled = -1; place.motionOf = null; }
        if (place.mesh !== mesh) place.idle = -1;
        place.mesh = mesh; place.worldVersion = mesh.worldVersion;
        place.x = center.x; place.y = center.y; place.z = center.z; place.radius = local.radius;
        place.staged = false;
        meshBoundingSphere(mesh, local, world);
      }
      const transparent = material.transparent;
      // Instances (particles, grass) draw no motion from their model matrix.
      place.moved = motion && instances === null && this.notePreviousModel(mesh, base + i, place);
      if (world.radius < 0) continue;
      const outside = planes.outside(world, place.outside);
      place.inView = outside < 0;
      if (outside >= 0) {
        place.outside = outside;
        stats.culled++;
        if (transparent || mesh.overlay || this.culler === null || instances) {
          if (!motion || place.settled === mesh.worldVersion) resting.rest(i, mesh, world, outside, motion ? place.motion : null);
          continue;
        }
      }
      drawn[drawnCount++] = i;
    }
    // Every geometry drawn is allocated before any is used: growing the pool replaces its buffers.
    const records = this.dynamicRecords;
    for (let n = 0; n < drawnCount; n++) records[n] = this.geometries.get(dynamic[drawn[n]].geometry);
    if (records.length > drawnCount) records.length = drawnCount;
    if (casters.wanted) for (const mesh of this.shadowOnly) this.geometries.get(mesh.geometry);
    for (let n = 0; n < drawnCount; n++) {
      const i = drawn[n], index = base + i;
      const mesh = dynamic[i], place = placed[i], world = place.world;
      const material = mesh.material, transparent = material.transparent, instances = mesh.instances;
      const state = this.drawState(mesh);
      if (state === FAILED) continue;
      const pipeline = state.pipeline ??= this.pipelines.requestRender(state.pipelineKey, state.descriptor) ?? null;
      if (!pipeline) { stats.pendingDraws++; continue; }
      // Nothing to draw (an emitter between bursts), though its pipeline is kept ready.
      if (instances && instances.count <= 0 && !instances.indirect) {
        place.idle = material.stateVersion; place.idleSlots = material.textureSlotsVersion; place.idleRound = idleRound;
        continue;
      }
      // It draws: its object data must be what it is now.
      const materialIndex = this.materials.acquire(material);
      const lights = mesh.lights;
      const lightCount = lights ? lights.length : 0;
      let lightList = 0;
      if (lightCount) {
        if (lights !== lastLights) { lastLights = lights; lastList = this.lights.listOffset(lights!); }
        lightList = lastList;
      }
      let changed = true;
      if (place.staged) changed = objects.writeDraw(index, materialIndex, lightList, lightCount);
      else {
        objects.write(index, mesh.matrixWorld, world, materialIndex, 0, lightList, lightCount);
        place.staged = true;
      }
      if (changed) {
        if (i < firstChanged) firstChanged = i;
        if (i > lastChanged) lastChanged = i;
      }
      const record = records[n];
      const item = this.itemPool[pooled] ??= {} as DrawItem;
      pooled++;
      item.mesh = mesh;
      item.state = state;
      item.pipeline = pipeline;
      item.record = record;
      item.objectIndex = index;
      item.renderOrder = mesh.renderOrder;
      item.order = mesh.order;
      item.pipelineId = state.pipelineId;
      item.materialId = material.id;
      item.textureVersion = material.textureVersion;
      item.depth = mesh.sortCenter
        ? mesh.sortCenter.distanceTo(camera.position)
        : boundsSortDepth(world.center.distanceTo(camera.position), world.radius);
      item.depth -= mesh.sortBias;
      item.indirect = -1;
      item.moved = place.moved;
      item.inView = place.inView;
      item.skinBase = !state.skinned ? -1 : mesh.dangly ? this.skinner.addDangly(mesh.dangly) : this.skinner.add(mesh.geometry, record, mesh.skin!);
      if (material.distortionMask) {
        this.distortionMasks.push(item);
        if (instances) this.syncInstances(instances, index, item);
        continue;
      }
      if (mesh.overlay) {
        this.overlayItems.push(item);
        if (instances) this.syncInstances(instances, index, item);
        continue;
      }
      if (transparent) {
        this.transparent.push(item);
        if (material.readsSceneColor) this.transparentReadsColor = true;
        if (material.readsSceneDepth) this.transparentReadsDepth = true;
        if (mesh.queryOcclusion) this.transparentQueries = true;
      } else this.opaque.push(item);
      if (transparent && state.glowKey) {
        this.glowItems.push(item);
        // An instanced mesh's sphere does not hold its instances.
        if (instances) fillScreenBounds(this.glowBounds);
        else expandScreenBounds(this.glowBounds, world, camera.viewProjectionMatrix);
      }
      if (instances) this.syncInstances(instances, index, item);
      else if (casters.wanted && mesh.castShadow && mesh.shadowDrawCount !== 0) {
        const shadow = item.shadow = this.shadowState(item);
        if (shadow) {
          // Asked for even when it lands in no map yet: ready by the time it does.
          shadow.pipeline ??= this.pipelines.requestRender(shadow.pipelineKey, shadow.descriptor) ?? null;
          // A deformed shape can reach past its bounds (sure ones cost more than the draw), and one that places itself is not where they are.
          casters.add(item, shadow.group, state.skinned || mesh.placesItself ? null : world);
        }
      }
    }
    this.prepareShadowOnly(base + dynamic.length, pooled, kept && !objectsReplaced);
    // Items left over from a busier frame would keep that scene's models alive.
    const itemsUsed = pooled + (casters.wanted ? this.shadowOnly.length : 0);
    for (let i = itemsUsed; i < this.itemsInUse; i++) releaseItem(this.itemPool[i]);
    this.itemsInUse = itemsUsed;
    objects.upload(base + firstChanged, lastChanged - firstChanged + 1);
    if (motion && dynamic.length) {
      const first = this.motionWhole ? base : this.motionFirst, last = this.motionWhole ? base + dynamic.length - 1 : this.motionLast;
      if (last >= first) this.device.queue.writeBuffer(this.motionModels!.handle, first * 64, this.motionModelData.buffer, first * 64, (last - first + 1) * 64);
      this.motionWhole = false;
      this.motionFirst = Infinity;
      this.motionLast = -1;
    }
    this.materials.flush();

    this.opaque.sort(compareOpaque);
    sortTransparent(this.transparent);
    this.overlayItems.sort(compareOverlay);
    this.overlay.enabled = this.overlayItems.length > 0;
    if (this.culler) {
      let culled = 0;
      for (const item of this.opaque) {
        if (item.mesh.instances || !item.inView) continue;
        culled++;
        const indexed = item.record.index !== null;
        const baseVertex = item.skinBase >= 0 ? 0 : item.record.baseVertex;
        const first = (indexed ? item.record.firstIndex : baseVertex) + item.mesh.drawStart;
        item.indirect = this.culler.add(item.objectIndex, indexed, item.mesh.drawCount, first, baseVertex);
      }
      stats.gpuCulled = culled;
    }

    this.ensureFrameBindGroup();
    this.bundles.record(this.recorder, this.bundleDependencies());
    this.bundleNormals = this.sceneNormals;
    this.bundleMotion = this.forwardMotion;
    stats.pendingDraws += this.bundles.pendingDraws;
  }

  /** Size the last-frame model matrices to the object buffer. */
  /** Shared resources a recorded bundle depends on: a change re-records it. */
  private bundleDependencies(): unknown[] {
    const deps = this.bundleDeps;
    deps[0] = this.frameBindGroup; deps[1] = this.sceneFormat; deps[2] = this._sampleCount; deps[3] = this.shadowReceivers;
    deps[4] = this.sceneNormals; deps[5] = this.forwardMotion; deps[6] = this.geometries.generation; deps[7] = this.samplerRevision;
    return deps;
  }
  private readonly bundleDeps: unknown[] = [];

  private ensureMotionModels(capacity: number): void {
    if (this.motionModels && this.motionModelData.length >= capacity * 16) return;
    const data = new Float32Array(capacity * 16);
    data.set(this.motionModelData.subarray(0, Math.min(this.motionModelData.length, data.length)));
    this.motionModelData = data;
    this.motionWhole = true;
    this.motionModels?.dispose();
    this.motionModels = new Buffer(this.device, { label: 'motion-previous-models', size: data.byteLength, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
    this.motionGroup = null;
  }

  /**
   * Stage the mesh's model matrix as of the last frame at `index` (its
   * current one when it was not drawn then) and remember the current one.
   * True when it moved since.
   */
  private notePreviousModel(mesh: Mesh, index: number, place: PlacedObject): boolean {
    const models = this.previousModels, version = mesh.matrixWorldAutoUpdate === true ? mesh.worldVersion : -1;
    let entry = place.motionOf === models ? place.motion : null;
    // Standing where it stood, with that already staged here.
    if (entry !== null && version >= 0 && entry.version === version && place.settled === version && entry.frame === this.motionFrame - 1) {
      entry.frame = this.motionFrame;
      return false;
    }
    const current = mesh.matrixWorld.elements;
    if (entry === null) {
      entry = models.get(mesh) ?? null;
      if (entry === null) models.set(mesh, entry = { frame: -2, version: -1, matrix: new Float32Array(16), resting: -1 });
      // It rested at another place until now.
      else if (entry.resting >= 0) this.resting.wake(entry.resting);
      place.motion = entry;
      place.motionOf = models;
    }
    const previous = entry.matrix, staged = this.motionModelData, o = index * 16;
    let moved = false;
    if (entry.frame === this.motionFrame - 1) {
      for (let i = 0; i < 16; i++) {
        const was = previous[i];
        staged[o + i] = was;
        previous[i] = current[i];
        if (was !== previous[i]) moved = true;
      }
    } else {
      for (let i = 0; i < 16; i++) staged[o + i] = previous[i] = current[i];
    }
    entry.frame = this.motionFrame;
    entry.version = version;
    place.settled = moved ? -1 : version;
    if (index < this.motionFirst) this.motionFirst = index;
    if (index > this.motionLast) this.motionLast = index;
    return moved;
  }

  /** The motion bind group (group 3), once the uniforms and matrices exist. */
  private ensureMotionGroup(): GPUBindGroup | null {
    if (!this.motionUniforms || !this.motionModels) return null;
    return this.motionGroup ??= this.device.createBindGroup({
      label: 'motion',
      layout: this.layouts.get('motion', []),
      entries: [
        { binding: 0, resource: { buffer: this.motionUniforms.handle } },
        { binding: 1, resource: { buffer: this.motionModels.handle } },
      ],
    });
  }

  /** The motion pass's cameras and times; before the frame's projection is shifted. */
  private writeMotionUniforms(camera: GPUCamera): void {
    const d = this.motionData;
    const continuous = this.previousFrame === this.motionFrame - 1;
    d.set(camera.viewProjectionMatrix.elements, 0);
    d.set((continuous ? this.previousViewProjection : camera.viewProjectionMatrix).elements, 16);
    d[32] = this.elapsed;
    d[33] = continuous ? this.previousElapsed : this.elapsed;
    d[34] = 0;
    d[35] = 0;
    this.motionUniforms ??= new Buffer(this.device, { label: 'motion-uniforms', size: d.byteLength, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
    this.device.queue.writeBuffer(this.motionUniforms.handle, 0, d.buffer, 0, d.byteLength);
  }

  private motionTarget(): Texture {
    return this.targets.get('motion', { format: MOTION_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_SRC });
  }

  /**
   * Draw this frame's motion vectors against the opaque depth copy, then keep
   * the skinned output as next frame's previous shapes.
   */
  private encodeMotion(encoder: GPUCommandEncoder, sceneDepth: Texture, camera: GPUCamera): void {
    const group = this.ensureMotionGroup();
    if (!group || !this.frameBindGroup) return;
    const items = this.motionItems, skinnedItems = this.skinnedItems;
    items.length = skinnedItems.length = 0;
    for (const item of this.opaque) {
      if (item.skinBase >= 0) {
        item.history = this.skinHistory.get(item.mesh) ?? null;
        skinnedItems.push(item);
      }
      if ((item.moved || item.skinBase >= 0) && item.inView && !item.mesh.instances && (item.mesh.topology === 'triangle-list' || item.mesh.topology === 'triangle-strip')) items.push(item);
    }
    const forward = this.forwardMotion;
    // Over what the forward pass's own motion writers left (resolved when multisampled), else cleared here.
    if (items.length || !forward) {
      const pass = encoder.beginRenderPass(this.motionPasses[forward ? 0 : 1].into(this.motionTarget().createView(), sceneDepth.createView()));
      const bound = this.bound;
      bound.setBindGroup(pass, 0, this.frameBindGroup);
      bound.setBindGroup(pass, 1, this.emptyGroup);
      bound.setBindGroup(pass, 2, this.emptyGroup);
      bound.setBindGroup(pass, 3, group);
      for (const item of items) this.drawMotionItem(pass, item, camera.depthCompare);
      pass.end();
    }
    this.skinner.keepPrevious(encoder);
    for (const item of skinnedItems) {
      const count = item.mesh.geometry.vertexCount;
      const entry = item.history;
      if (entry) { entry.frame = this.motionFrame; entry.base = item.skinBase; entry.count = count; }
      else this.skinHistory.set(item.mesh, { frame: this.motionFrame, base: item.skinBase, count });
    }
    this.motionWritten = true;
  }

  /** One mesh's motion: from its model matrices, and for skinned meshes from last frame's shape too. */
  private drawMotionItem(pass: GPURenderPassEncoder, item: DrawItem, depthCompare: GPUCompareFunction): void {
    const mesh = item.mesh, geometry = mesh.geometry;
    const count = mesh.drawCount;
    if (count === 0 || !geometry.hasAttribute('position')) return;
    const skinned = item.skinBase >= 0;
    // The draw state is made anew when the geometry, material state or depth compare changes.
    const { pipeline, slots } = item.state.motion ??= this.createMotionState(mesh, skinned, depthCompare);
    const bound = this.bound;
    bound.setPipeline(pass, pipeline);
    const record = item.record;
    let baseVertex = record.baseVertex;
    if (skinned) {
      const output = this.skinner.output.handle, base = item.skinBase;
      // Last frame's shape, when this mesh was skinned then too with the same vertices.
      const history = item.history, previous = this.skinner.previous;
      const kept = previous !== null && history !== null && history.frame === this.motionFrame - 1 && history.count === geometry.vertexCount;
      // Both shapes are found by one first vertex; only what lies between them is bound, mostly nothing.
      const previousBase = kept ? history.base : base;
      baseVertex = Math.min(base, previousBase);
      for (let slot = 0; slot < slots.length; slot++) {
        if (slots[slot] === 'previousPosition') bound.setVertexBuffer(pass, slot, kept ? previous.handle : output, (previousBase - baseVertex) * SKINNED_VERTEX_STRIDE);
        else bound.setVertexBuffer(pass, slot, output, (base - baseVertex) * SKINNED_VERTEX_STRIDE);
      }
    } else for (let slot = 0; slot < slots.length; slot++) bound.setVertexBuffer(pass, slot, record.attributeBuffers.get(slots[slot])!.buffer.handle);
    if (record.index) {
      bound.setIndexBuffer(pass, record.index.buffer.handle, record.indexFormat!);
      pass.drawIndexed(count, 1, record.firstIndex + mesh.drawStart, baseVertex, item.objectIndex);
    } else {
      pass.draw(count, 1, baseVertex + mesh.drawStart, item.objectIndex);
    }
  }

  private createMotionState(mesh: Mesh, skinned: boolean, depthCompare: GPUCompareFunction): MotionDrawState {
    const geometry = mesh.geometry;
    const program = this.shaders.get('gpu:motion', skinned ? { PREVIOUS_POSITION: true } : {});
    const vertex = resolveVertexLayout(program.vertexInputs, skinned ? SKINNED_MOTION_ATTRIBUTES : geometry.attributes);
    const strip = mesh.topology === 'triangle-strip';
    const indexFormat: GPUIndexFormat = geometry.index instanceof Uint32Array ? 'uint32' : 'uint16';
    const side = mesh.material.side;
    const cullMode: GPUCullMode = side === 'double' ? 'none' : side === 'back' ? 'front' : 'back';
    const key = `gpu:motion|${skinned ? 'skinned' : '-'}|${vertex.key}|${mesh.topology}|${geometry.index ? indexFormat : '-'}|${depthCompare}|${cullMode}`;
    const pipeline = this.pipelines.getRenderSync(key, () => ({
      label: key,
      layout: this.layouts.pipeline(['frame', 'empty', 'empty', 'motion']),
      vertex: { module: program.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers },
      fragment: { module: program.shader.module, entryPoint: 'fs_main', targets: [{ format: MOTION_FORMAT }] },
      primitive: { topology: mesh.topology, cullMode, stripIndexFormat: strip && geometry.index ? indexFormat : undefined },
      depthStencil: motionDepthState(depthCompare),
    }));
    return { pipeline, slots: vertex.slots };
  }

  private ensureFrameBindGroup(): void {
    const sceneDepth = this.sceneDepthTarget();
    if (this.volumetricActive) this.volumetric.prepare();
    const key = this.frameBindGroupKey;
    const objects = this.objects.generation, materials = this.materials.generation, lights = this.lights.generation, shadows = this.shadows.generation;
    const targets = this.targets.generation, volumetric = this.volumetric.generation, shore = this.waterShoreGeneration;
    if (this.frameBindGroup && key[0] === objects && key[1] === materials && key[2] === lights && key[3] === shadows
      && key[4] === targets && key[5] === volumetric && key[6] === shore) return;
    key[0] = objects; key[1] = materials; key[2] = lights; key[3] = shadows; key[4] = targets; key[5] = volumetric; key[6] = shore;
    this.frameBindGroup = this.device.createBindGroup({
      label: 'frame',
      layout: this.layouts.get('frame', []),
      entries: [
        { binding: 0, resource: { buffer: this.frameBuffer.handle } },
        { binding: 1, resource: { buffer: this.objects.buffer.handle } },
        { binding: 2, resource: { buffer: this.materials.buffer.handle } },
        { binding: 3, resource: { buffer: this.lights.buffer.handle } },
        { binding: 4, resource: { buffer: this.shadows.uniforms.handle } },
        { binding: 5, resource: this.shadows.arrayView() },
        { binding: 6, resource: this.samplers.get(SHADOW_SAMPLER) },
        { binding: 7, resource: sceneDepth.createView() },
        { binding: 8, resource: this.volumetric.view() },
        { binding: 9, resource: this.samplers.get(CLAMP_SAMPLER_3D) },
        { binding: 10, resource: this.sceneOpaqueColorTarget().createView() },
        { binding: 11, resource: { buffer: this.waterRipples.handle } },
        { binding: 12, resource: this.waterShore.createView() },
      ],
    });
  }

  private writeFrameUniforms(camera: GPUCamera, width: number, height: number, time: number, delta: number, volumetric = this.volumetricActive): void {
    const at = this.frameOffsets;
    const f = this.frameFloats;
    const env = this.environment;
    f.set(camera.viewProjectionMatrix.elements, at.viewProjection);
    f.set(camera.viewMatrix.elements, at.view);
    f.set(camera.projectionMatrix.elements, at.projection);
    const p = camera.position;
    put4(f, at.cameraPosition, p.x, p.y, p.z, 1);
    put4(f, at.time, time, delta, this.frame, 0);
    const sun = env.sun;
    const d = sun.direction;
    put4(f, at.sunDirection, d.x, d.y, d.z, sun.enabled ? 1 : 0);
    put4(f, at.sunColor, sun.color.r, sun.color.g, sun.color.b, sun.bump ? 2 : 1);
    put4(f, at.ambientColor, env.ambientColor.r, env.ambientColor.g, env.ambientColor.b, 1);
    const fog = env.fog;
    put4(f, at.fogColor, fog.color.r, fog.color.g, fog.color.b, fog.enabled ? 1 : 0);
    put4(f, at.fogParams, fog.near, fog.far, env.desaturate.factor, env.desaturate.pulse);
    put4(f, at.viewport, width, height, 1 / width, 1 / height);
    const lists = this.sceneLightLists;
    put4(this.frameWords, at.sceneLights, lists[0], lists[1], lists[2], lists[3]);
    put4(this.frameWords, at.bumpLights, lists[4], lists[5], 0, 0);
    const planes = camera.frustum.planes;
    for (let i = 0; i < 6; i++) {
      const plane = planes[i];
      put4(f, at.frustumPlanes + i * 4, plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
    }
    const [near, , logRange] = volumetricRange(fog.far);
    put4(f, at.volumetric, volumetric ? 1 : 0, near, VOLUMETRIC_SLICES, logRange);
    this.device.queue.writeBuffer(this.frameBuffer.handle, 0, this.frameData);
  }

  // --- per-mesh state ------------------------------------------------------

  /** An item's bounds where its mesh stands now: as it was prepared, unless it moved since. */
  private worldSphere(item: DrawItem): Sphere {
    const mesh = item.mesh, local = this.localSphere(mesh), center = local.center;
    const place = this.placed[item.objectIndex - this.placedBase];
    if (place !== undefined && place.mesh === mesh && place.worldVersion === mesh.worldVersion && mesh.matrixWorldAutoUpdate === true
      && place.x === center.x && place.y === center.y && place.z === center.z && place.radius === local.radius) return place.world;
    return meshBoundingSphere(mesh, local, _sphere);
  }

  private localSphere(mesh: Mesh): Sphere {
    if (mesh.instances?.boundingSphere) return mesh.instances.boundingSphere;
    if (mesh.skin?.boundingSphere) return mesh.skin.boundingSphere;
    if (mesh.dangly?.boundingSphere) return mesh.dangly.boundingSphere;
    return mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere();
  }

  /** Pipeline description for a mesh, cached until its material, geometry layout or topology changes. */
  private drawState(mesh: Mesh): DrawState {
    const material = mesh.material;
    const geometry = mesh.geometry;
    // Overlay meshes draw over the resolved scene colour, single-sampled.
    const samples = mesh.overlay ? 1 : this._sampleCount;
    const normals = this.sceneNormals && !mesh.overlay && !material.distortionMask;
    // Opaque draws share the forward pass with the motion target; transparents draw after the split, without it.
    const motion = this.forwardMotion && !mesh.overlay && !material.distortionMask && !material.transparent;
    // The same string object every call while the settings hold, so the cache check compares by identity.
    const formats = this.formatKey(mesh.overlay, normals, motion);
    let cached = mesh.drawState as DrawState | null | undefined;
    if (!cached || cached.owner !== this) cached = this.drawStates.get(mesh);
    // Skinned and dangly meshes both draw position/normal from the deformed output.
    const skinned = !mesh.static && ((mesh.skin !== null && isSkinnable(geometry)) || (mesh.dangly !== null && mesh.dangly.vertexCount === geometry.vertexCount));
    if (cached !== undefined && cached !== FAILED
      && cached.skinned === skinned && cached.instanced === !!mesh.instances && cached.material === material && cached.materialState === material.stateVersion
      // A bundle holds its texture groups, and knows by a new state that it must be recorded again.
      && (cached.textureVersion === material.textureVersion || (!material.bundled && cached.textureSlotsVersion === material.textureSlotsVersion))
      && cached.geometry === geometry && cached.geometryRevision === geometry.revision && cached.topology === mesh.topology && cached.formats === formats) {
      return cached;
    }
    return this.rebuildDrawState(mesh, formats, skinned, samples, normals, motion);
  }

  /** A number that stands while the formats draw states are made for do. */
  private idleFormats(): number {
    this.formatKey(false, false, false);
    const last = this.idleFor;
    if (last.keys !== this.formatKeys || last.normals !== this.sceneNormals || last.motion !== this.forwardMotion) {
      last.keys = this.formatKeys; last.normals = this.sceneNormals; last.motion = this.forwardMotion;
      last.round++;
    }
    return last.round;
  }
  private readonly idleFor = { keys: null as string[] | null, normals: false, motion: false, round: 0 };

  /** The target-format part of a draw state key. */
  private formatKey(overlay: boolean, normals: boolean, motion: boolean): string {
    const depthCompare = this.camera?.depthCompare ?? 'greater';
    const built = this.formatKeysFor;
    if (built[0] !== this._sampleCount || built[1] !== depthCompare || built[2] !== this.shadowReceivers || this.formatKeys.length === 0) this.buildFormatKeys(depthCompare);
    return this.formatKeys[(overlay ? 4 : 0) + (normals ? 2 : 0) + (motion ? 1 : 0)];
  }

  private buildFormatKeys(depthCompare: GPUCompareFunction): void {
    const built = this.formatKeysFor;
    built[0] = this._sampleCount; built[1] = depthCompare; built[2] = this.shadowReceivers;
    const keys: string[] = [];
    for (const over of [false, true]) {
      for (const withNormals of [false, true]) {
        for (const withMotion of [false, true]) {
          keys.push(`${this.sceneFormat}|${DEPTH_FORMAT}|${depthCompare}|${over ? 1 : this._sampleCount}|${this.shadowReceivers ? 'shadows' : 'noshadows'}|${withNormals ? 'normals' : '-'}|${withMotion ? 'motion' : '-'}`);
        }
      }
    }
    this.formatKeys = keys;
  }

  /** Kept out of drawState so its try/catch does not slow the cache hit path. */
  private rebuildDrawState(mesh: Mesh, formats: string, skinned: boolean, samples: number, normals: boolean, motion: boolean): DrawState {
    const material = mesh.material;
    let state: DrawState;
    try {
      state = this.createDrawState(mesh, formats, skinned, samples, normals, motion);
    } catch (error) {
      const message = `${material.shader}: ${(error as Error).message}`;
      if (!this.loggedErrors.has(message)) {
        this.loggedErrors.add(message);
        this.gpu.logger.error(`cannot draw mesh '${mesh.name}'`, error);
      }
      state = FAILED;
    }
    this.drawStates.set(mesh, state);
    // A failed state is shared, so it is only known by the map.
    mesh.drawState = state === FAILED ? null : state;
    return state;
  }

  private createDrawState(mesh: Mesh, formats: string, skinned: boolean, samples: number, normals: boolean, motion: boolean): DrawState {
    const material = mesh.material;
    const geometry = mesh.geometry;
    const defines = drawDefines(material.defines, this.shadowReceivers);
    const mask = material.distortionMask;
    if (mask) defines.DISTORTION_MASK = true;
    const writesNormals = normals && writesSceneNormals(material, this.normalShaders);
    if (writesNormals) defines.WRITE_NORMALS = true;
    const writesMotion = motion && this.motionShaders.has(material.shader);
    if (writesMotion) defines.MOTION_VECTORS = true;
    if (geometry.hasAttribute('normal')) defines.USE_NORMAL ??= true;
    if (geometry.hasAttribute('uv')) defines.USE_UV ??= true;
    if (geometry.hasAttribute('color')) defines.USE_COLOR ??= true;
    if (material.textures.has('map')) defines.USE_MAP ??= true;
    // Texture slot i (sorted by name) binds at 2i / 2i + 1: tell the shader as <SLOT>_BINDING.
    const slots = [...material.textures.keys()].sort();
    slots.forEach((slot, i) => { defines[`${slot.toUpperCase()}_BINDING`] ??= i * 2; });
    const program = this.shaders.get(material.shader, defines);
    let attributes: ReadonlyMap<string, VertexAttributeSource> = geometry.attributes;
    if (skinned) {
      const overridden = new Map<string, VertexAttributeSource>(geometry.attributes);
      for (const name of Object.keys(SKINNED_ATTRIBUTES)) if (overridden.has(name)) overridden.set(name, SKINNED_ATTRIBUTES[name]);
      attributes = overridden;
    }
    const vertex = resolveVertexLayout(program.vertexInputs, attributes);
    const textured = slots.length > 0;
    const textureLayoutKey = textured ? this.textureLayout(material, slots) : null;
    const instanced = !!mesh.instances;
    const group1 = instanced ? 'instances' : 'empty';
    const layoutKeys = textureLayoutKey ? ['frame', group1, textureLayoutKey] : instanced ? ['frame', group1] : ['frame'];
    if (writesMotion) {
      while (layoutKeys.length < 3) layoutKeys.push('empty');
      layoutKeys.push('motion');
    }
    const depthCompare = (this.camera?.depthCompare ?? 'greater') as GPUCompareFunction;
    const pipelineKey = `${program.key}|${vertex.key}|${material.pipelineStateKey()}|${mesh.topology}|${geometry.index ? (geometry.index instanceof Uint32Array ? 'u32' : 'u16') : '-'}|${formats}`;
    const indexFormat: GPUIndexFormat | undefined = geometry.index instanceof Uint32Array ? 'uint32' : 'uint16';
    const strip = mesh.topology === 'triangle-strip' || mesh.topology === 'line-strip';
    const constants = Object.keys(material.constants).length ? (material.constants as Record<string, number>) : undefined;
    const descriptor = (): GPURenderPipelineDescriptor => ({
      label: pipelineKey,
      layout: this.layouts.pipeline(layoutKeys),
      vertex: { module: program.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers, constants },
      fragment: {
        module: program.shader.module,
        entryPoint: 'fs_main',
        constants,
        targets: mask
          ? [{ format: DISTORTION_MASK_FORMAT }]
          : forwardTargets(
            { format: this.sceneFormat, blend: blendState(material.blending, material.transparent), writeMask: material.colorWrite ? 0xf : 0 },
            normals ? { format: SCENE_NORMALS_FORMAT, writeMask: writesNormals ? 0xf : 0 } : null,
            motion ? { format: MOTION_FORMAT, writeMask: writesMotion ? 0xf : 0 } : null,
          ),
      },
      primitive: {
        topology: mesh.topology,
        cullMode: material.side === 'double' ? 'none' : material.side === 'back' ? 'front' : 'back',
        frontFace: 'ccw',
        stripIndexFormat: strip && geometry.index ? indexFormat : undefined,
      },
      depthStencil: {
        format: DEPTH_FORMAT,
        depthWriteEnabled: material.depthWrite && !mask,
        depthCompare: material.depthTest ? depthCompare : 'always',
      },
      multisample: { count: samples },
    });
    const glow = material.reflectedGlow && material.transparent && !mask && !mesh.overlay;
    const glowKey = glow ? `${pipelineKey}|glow` : null;
    const glowDescriptor = glow ? (): GPURenderPipelineDescriptor => {
      const glowDefines: Record<string, ShaderDefineValue> = { ...defines, GLOW_LAYER: true };
      delete glowDefines.WRITE_NORMALS;
      const glowProgram = this.shaders.get(material.shader, glowDefines);
      return {
        label: glowKey!,
        layout: this.layouts.pipeline(layoutKeys),
        vertex: { module: glowProgram.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers, constants },
        fragment: { module: glowProgram.shader.module, entryPoint: 'fs_main', constants, targets: [{ format: GLOW_LAYER_FORMAT, blend: glowBlend(depthCompare) }] },
        primitive: {
          topology: mesh.topology,
          cullMode: material.side === 'double' ? 'none' : material.side === 'back' ? 'front' : 'back',
          frontFace: 'ccw',
          stripIndexFormat: strip && geometry.index ? indexFormat : undefined,
        },
        // Tested against the resolved opaque depth, single-sampled.
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: material.depthTest ? depthCompare : 'always' },
        multisample: { count: 1 },
      };
    } : null;
    const solidKey = drawsSolidDepth(mesh, this.solidDepthShaders) ? `${pipelineKey}|solid` : null;
    const solidDescriptor = solidKey ? (): GPURenderPipelineDescriptor => {
      const solidDefines: Record<string, ShaderDefineValue> = { ...defines, SOLID_DEPTH: true };
      delete solidDefines.WRITE_NORMALS;
      const solidProgram = this.shaders.get(material.shader, solidDefines);
      return {
        label: solidKey,
        layout: this.layouts.pipeline(layoutKeys),
        vertex: { module: solidProgram.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers, constants },
        fragment: { module: solidProgram.shader.module, entryPoint: 'fs_main', constants, targets: [] },
        primitive: {
          topology: mesh.topology,
          cullMode: material.side === 'double' ? 'none' : material.side === 'back' ? 'front' : 'back',
          frontFace: 'ccw',
          stripIndexFormat: strip && geometry.index ? indexFormat : undefined,
        },
        // Over a copy of the resolved opaque depth, single-sampled.
        depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare },
        multisample: { count: 1 },
      };
    } : null;
    return {
      owner: this,
      pipeline: null,
      streams: [],
      streamsOf: null,
      textureGroup: null,
      textureGroupSamplers: -1,
      textureGroupVersion: -1,
      shadow: null,
      motion: null,
      pipelineKey,
      pipelineId: hashString(pipelineKey),
      descriptor,
      glowKey,
      glowDescriptor,
      solidKey,
      solidDescriptor,
      slots: vertex.slots,
      textured,
      material,
      materialState: material.stateVersion,
      textureVersion: material.textureVersion,
      textureSlotsVersion: material.textureSlotsVersion,
      geometry,
      geometryRevision: geometry.revision,
      topology: mesh.topology,
      formats,
      skinned,
      instanced,
    };
  }

  /** Upload an instanced mesh's data when it changed and point its uniform at this frame's object index. */
  private syncInstances(instances: Instances, objectIndex: number, item: DrawItem): void {
    if (instances.indirect) this.resetInstanceArgs(instances.indirect, item);
    const external = instances.buffer;
    const bytes = Math.max(16, instances.data.byteLength);
    const countSource = this.instanceCountSource(instances);
    let resources = this.instanceResources.get(instances);
    const stale = !resources || resources.countSource !== countSource
      || (external ? resources.bound !== external || resources.range !== instances.range : !resources.storage || resources.capacityBytes < bytes);
    if (stale) {
      resources?.storage?.dispose();
      const storage = external ? null : new Buffer(this.device, { label: 'instances', size: bytes, usage: BufferUsage.STORAGE | BufferUsage.COPY_DST });
      const bound = external ?? storage!.handle;
      const uniform = resources?.uniform ?? new Buffer(this.device, { label: 'instance-params', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
      const group = this.device.createBindGroup({
        label: 'instances',
        layout: this.layouts.get('instances', []),
        entries: [
          { binding: 0, resource: { buffer: uniform.handle } },
          { binding: 1, resource: { buffer: bound, offset: instances.range?.offset, size: instances.range?.size } },
          { binding: 2, resource: { buffer: countSource } },
        ],
      });
      resources = { storage, bound, range: instances.range, countSource, uniform, group, capacityBytes: bytes, version: -1, objectIndex: -1, count: -1 };
      this.instanceResources.set(instances, resources);
    }
    resources = resources!;
    if (resources.storage && resources.version !== instances.version) {
      resources.version = instances.version;
      this.device.queue.writeBuffer(resources.storage.handle, 0, instances.data);
    }
    if (resources.objectIndex !== objectIndex || resources.count !== instances.count) {
      resources.objectIndex = objectIndex;
      resources.count = instances.count;
      const params = this.instanceParams;
      params[0] = objectIndex; params[1] = instances.count;
      this.device.queue.writeBuffer(resources.uniform.handle, 0, params);
    }
  }

  /**
   * What an instanced mesh binds at binding 2: its GPU-written arguments when
   * it draws directly in their place (indirect draws off), else the no-limit
   * buffer. Arguments without STORAGE usage cannot be read by the shader.
   */
  private instanceCountSource(instances: Instances): GPUBuffer {
    const args = instances.indirect;
    if (!args || this.indirectDraws || !(args.usage & BufferUsage.STORAGE)) return this.noInstanceLimit.handle;
    return args;
  }

  /**
   * Point an instanced mesh's indirect arguments at its geometry with an
   * instance count of 0, for this frame's compute jobs to count into.
   */
  private resetInstanceArgs(buffer: GPUBuffer, item: DrawItem): void {
    const args = this.instanceArgs;
    const start = item.mesh.drawStart;
    if (item.record.index) {
      args[0] = item.mesh.drawCount; args[1] = 0; args[2] = item.record.firstIndex + start; args[3] = item.record.baseVertex; args[4] = 0;
      this.device.queue.writeBuffer(buffer, 0, args, 0, 5);
    } else {
      args[0] = item.mesh.drawCount; args[1] = 0; args[2] = item.record.baseVertex + start; args[3] = 0;
      this.device.queue.writeBuffer(buffer, 0, args, 0, 4);
    }
  }

  /** Bind group layout for a material's texture slots: slot i uses bindings 2i (texture) and 2i+1 (sampler). */
  private textureLayout(material: Material, slots: readonly string[]): string {
    const dims = slots.map((slot) => material.textures.get(slot)!.dimension ?? '2d');
    const key = `textures:${dims.join(',')}`;
    this.layouts.get(key, dims.flatMap((viewDimension, i): GPUBindGroupLayoutEntry[] => [
      { binding: i * 2, visibility: ShaderStage.FRAGMENT | ShaderStage.VERTEX, texture: { sampleType: 'float', viewDimension } },
      { binding: i * 2 + 1, visibility: ShaderStage.FRAGMENT | ShaderStage.VERTEX, sampler: { type: 'filtering' } },
    ]));
    return key;
  }

  private textureGroup(material: Material): GPUBindGroup {
    let cached = this.textureGroups.get(material);
    if (cached && cached.samplerRevision === this.samplerRevision && cached.slotsVersion === material.textureSlotsVersion) {
      if (cached.version === material.textureVersion) return cached.group;
      const { slots, made } = cached;
      for (const { bound, group } of made) {
        let same = true;
        for (let i = 0; i < slots.length && same; i++) {
          const now = material.textures.get(slots[i])!;
          same = now.texture === bound[i].texture && now.sampler === bound[i].sampler;
        }
        if (!same) continue;
        cached.version = material.textureVersion;
        return cached.group = group;
      }
    } else cached = undefined;
    const slots = cached?.slots ?? [...material.textures.keys()].sort();
    const layoutKey = this.textureLayout(material, slots);
    const entries: GPUBindGroupEntry[] = [];
    slots.forEach((slot, i) => {
      const t = material.textures.get(slot)!;
      entries.push({ binding: i * 2, resource: t.texture.createView(t.dimension ? { dimension: t.dimension } : {}) });
      entries.push({ binding: i * 2 + 1, resource: this.materialSampler(t.sampler ?? DEFAULT_SAMPLER) });
    });
    const group = this.device.createBindGroup({ label: `textures:${material.name || material.id}`, layout: this.layouts.get(layoutKey, []), entries });
    const made = cached?.made ?? [];
    if (made.length >= TEXTURE_GROUPS_KEPT) made.shift();
    made.push({ bound: slots.map((slot) => ({ ...material.textures.get(slot)! })), group });
    this.textureGroups.set(material, { version: material.textureVersion, slotsVersion: material.textureSlotsVersion, samplerRevision: this.samplerRevision, group, slots, made });
    return group;
  }

  /** Shared draw recording for passes and bundles. */
  private bindDraw(encoder: GPURenderPassEncoder | GPURenderBundleEncoder, mesh: Mesh, state: DrawState, pipeline: GPURenderPipeline, record: GeometryRecord, skinBase = -1): void {
    const bound = this.bound;
    bound.setPipeline(encoder, pipeline);
    if (state.instanced) bound.setBindGroup(encoder, 1, this.instanceResources.get(mesh.instances!)!.group);
    else if (state.textured) bound.setBindGroup(encoder, 1, this.emptyGroup);
    if (state.textured) {
      const { material } = mesh;
      if (state.textureGroup === null || state.textureGroupVersion !== material.textureVersion || state.textureGroupSamplers !== this.samplerRevision) {
        state.textureGroup = this.textureGroup(material);
        state.textureGroupVersion = material.textureVersion;
        state.textureGroupSamplers = this.samplerRevision;
      }
      bound.setBindGroup(encoder, 2, state.textureGroup);
    }
    if (skinBase >= 0) {
      // Skinned draws use baseVertex 0: every stream is bound at this mesh's first vertex.
      const output = this.skinner.output.handle;
      const streams = resolveStreams(state, record, true), slots = state.slots;
      for (let slot = 0; slot < streams.length; slot++) {
        const pooled = streams[slot];
        if (pooled === null) bound.setVertexBuffer(encoder, slot, output, (skinBase + skinnedRecordOf(slots[slot]) * record.vertexCount) * SKINNED_VERTEX_STRIDE);
        else bound.setVertexBuffer(encoder, slot, pooled.buffer.handle, record.baseVertex * pooled.stride!);
      }
    } else {
      const streams = resolveStreams(state, record, false);
      for (let slot = 0; slot < streams.length; slot++) bound.setVertexBuffer(encoder, slot, streams[slot]!.buffer.handle);
    }
    if (record.index) bound.setIndexBuffer(encoder, record.index.buffer.handle, record.indexFormat!);
  }

  private readonly recorder: BundleRecorder = {
    drawFormat: () => this.formatKey(false, this.sceneNormals, this.forwardMotion),
    drawToken: (mesh) => {
      const state = this.drawState(mesh);
      return state === FAILED ? null : state;
    },
    materialIndex: (mesh) => this.materials.acquire(mesh.material),
    touchGeometry: (mesh) => { this.geometries.get(mesh.geometry); },
    localSphere: (mesh) => this.localSphere(mesh),
    writeObject: (index, mesh, world, materialIndex) => this.objects.write(index, mesh.matrixWorld, world, materialIndex),
    sortKey: (mesh) => {
      const state = this.drawState(mesh);
      return state === FAILED ? 0 : state.pipelineId;
    },
    createEncoder: (label) => {
      const colorFormats = forwardTargets<GPUTextureFormat>(this.sceneFormat, this.sceneNormals ? SCENE_NORMALS_FORMAT : null, this.forwardMotion ? MOTION_FORMAT : null);
      const encoder = this.device.createRenderBundleEncoder({ label, colorFormats, depthStencilFormat: DEPTH_FORMAT, sampleCount: this._sampleCount });
      encoder.setBindGroup(0, this.frameBindGroup!);
      return encoder;
    },
    recordDraw: (encoder, mesh, objectIndex, variant) => {
      const state = this.drawState(mesh);
      if (state === FAILED) return 'skipped';
      if (variant === UNDERSIDE_FILL_VARIANT) return this.recordUndersideFill(encoder, mesh, state, objectIndex);
      const twoSided = variant === TWO_SIDED_VARIANT && mesh.material.side !== 'double';
      const key = twoSided ? `${state.pipelineKey}|two-sided` : state.pipelineKey;
      const descriptor = twoSided ? (): GPURenderPipelineDescriptor => {
        const base = state.descriptor();
        return { ...base, label: key, primitive: { ...base.primitive, cullMode: 'none' } };
      } : state.descriptor;
      const pipeline = this.pipelines.requestRender(key, descriptor);
      if (!pipeline) return this.pipelines.status(key) === 'pending' ? 'pending' : 'skipped';
      const geometry = mesh.geometry;
      const count = mesh.drawCount;
      if (count === 0) return 'skipped';
      const record = this.geometries.get(geometry);
      this.bindDraw(encoder, mesh, state, pipeline, record);
      if (record.index) encoder.drawIndexed(count, 1, record.firstIndex + mesh.drawStart, record.baseVertex, objectIndex);
      else encoder.draw(count, 1, record.baseVertex + mesh.drawStart, objectIndex);
      return 'drawn';
    },
  };

  /** Record a static mesh's back faces in the flat underside colour (reflection 'fill'). */
  private recordUndersideFill(encoder: GPURenderBundleEncoder, mesh: Mesh, state: DrawState, objectIndex: number): 'drawn' | 'pending' | 'skipped' {
    const geometry = mesh.geometry;
    const count = mesh.drawCount;
    if (count === 0 || state.instanced || !geometry.hasAttribute('position') || !fillsUndersides(mesh)) return 'skipped';
    const program = this.shaders.get('gpu:reflection-fill', {});
    const vertex = resolveVertexLayout(program.vertexInputs, geometry.attributes);
    const strip = mesh.topology === 'triangle-strip';
    const indexFormat: GPUIndexFormat = geometry.index instanceof Uint32Array ? 'uint32' : 'uint16';
    const depthCompare = (this.camera?.depthCompare ?? 'greater') as GPUCompareFunction;
    const normals = this.sceneNormals, motion = this.forwardMotion;
    const key = `gpu:reflection-fill|${vertex.key}|${mesh.topology}|${geometry.index ? indexFormat : '-'}|${depthCompare}|${this.sceneFormat}|${this._sampleCount}|${normals ? 'n' : '-'}${motion ? 'm' : '-'}`;
    const pipeline = this.pipelines.requestRender(key, () => ({
      label: key,
      layout: this.layouts.pipeline(['frame']),
      vertex: { module: program.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers },
      fragment: {
        module: program.shader.module,
        entryPoint: 'fs_main',
        targets: forwardTargets<GPUColorTargetState>(
          { format: this.sceneFormat },
          normals ? { format: SCENE_NORMALS_FORMAT, writeMask: 0 } : null,
          motion ? { format: MOTION_FORMAT, writeMask: 0 } : null,
        ),
      },
      // Back faces only: the fronts were drawn by the normal bundles.
      primitive: { topology: mesh.topology, cullMode: 'front', frontFace: 'ccw', stripIndexFormat: strip && geometry.index ? indexFormat : undefined },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare },
      multisample: { count: this._sampleCount },
    }));
    if (!pipeline) return this.pipelines.status(key) === 'pending' ? 'pending' : 'skipped';
    const record = this.geometries.get(geometry);
    const bound = this.bound;
    bound.setPipeline(encoder, pipeline);
    for (let slot = 0; slot < vertex.slots.length; slot++) bound.setVertexBuffer(encoder, slot, record.attributeBuffers.get(vertex.slots[slot])!.buffer.handle);
    if (record.index) {
      bound.setIndexBuffer(encoder, record.index.buffer.handle, record.indexFormat!);
      encoder.drawIndexed(count, 1, record.firstIndex + mesh.drawStart, record.baseVertex, objectIndex);
    } else {
      encoder.draw(count, 1, record.baseVertex + mesh.drawStart, objectIndex);
    }
    return 'drawn';
  }

  // --- passes ----------------------------------------------------------------

  private createSkinPass(): RenderPassNode<FrameContext> {
    return {
      name: 'skin',
      enabled: true,
      writes: ['skinnedVertices'],
      execute: ({ encoder }) => {
        if (this.skinner.jobCount === 0) return;
        this.skinner.encode(encoder, this.timestamps?.timestampWrites('skin'));
      },
    };
  }

  /** Volumetric fog is drawn this frame: switched on, over a scene with fog. */
  get volumetricActive(): boolean {
    return this.environment.volumetricFog.enabled && this.environment.fog.enabled;
  }

  /** Fills and integrates the volumetric fog grid, after the shadow maps it reads. */
  private createVolumetricPass(): RenderPassNode<FrameContext> {
    return {
      name: 'volumetric',
      enabled: true,
      reads: ['shadowMaps'],
      writes: ['fogVolume'],
      execute: ({ encoder, camera }) => {
        if (!this.volumetricActive) return;
        const shadows = this.shadows;
        this.volumetric.encode(encoder, camera, this.environment.volumetricFog, this.lights, {
          key: `${shadows.generation}`,
          frame: this.frameBuffer.handle,
          shadowData: shadows.uniforms.handle,
          shadowMaps: shadows.arrayView(),
          shadowSampler: this.samplers.get(SHADOW_SAMPLER),
        });
      },
    };
  }

  private createComputePass(): RenderPassNode<FrameContext> {
    return {
      name: 'compute',
      enabled: true,
      writes: ['computed'],
      execute: ({ encoder }) => {
        const timestamps = this.timestamps;
        const timestampWrites = timestamps ? (label: string) => timestamps.timestampWrites(label) : undefined;
        for (const job of this.computeJobs) job.encode(encoder, timestampWrites);
      },
    };
  }

  private createCullPass(): RenderPassNode<FrameContext> {
    return {
      name: 'cull',
      enabled: true,
      writes: ['drawArgs'],
      execute: ({ encoder }) => {
        if (!this.culler || this.culler.count === 0) return;
        this.culler.encode(encoder, this.frameBindGroup!, this.timestamps?.timestampWrites('cull'));
      },
    };
  }

  /** Depth-only draws of every shadow caster into each shadow layer. */
  private createShadowPass(): RenderPassNode<FrameContext> {
    return {
      name: 'shadow',
      enabled: true,
      reads: ['skinnedVertices'],
      writes: ['shadowMaps'],
      execute: ({ encoder }) => {
        const shadows = this.shadows;
        if (shadows.count === 0) return;
        const group = this.ensureShadowFrameGroup();
        for (let layer = 0; layer < shadows.count; layer++) {
          const pass = encoder.beginRenderPass(this.shadowPass.into(shadows.layerView(layer)));
          pass.setBindGroup(0, group);
          pass.setBindGroup(1, this.shadowLayerGroups[layer]);
          for (const list of this.casters.groups(layer)) for (const item of list) this.drawShadowItem(pass, item);
          pass.end();
        }
      },
    };
  }

  private ensureShadowFrameGroup(): GPUBindGroup {
    if (this.shadowFrameGroup && this.shadowFrameKey === this.objects.generation) return this.shadowFrameGroup;
    this.shadowFrameKey = this.objects.generation;
    this.shadowFrameGroup = this.device.createBindGroup({
      label: 'shadow-frame',
      layout: this.layouts.get('shadow-frame', []),
      entries: [
        { binding: 1, resource: { buffer: this.objects.buffer.handle } },
        { binding: 4, resource: { buffer: this.shadows.uniforms.handle } },
      ],
    });
    return this.shadowFrameGroup;
  }

  private shadowState(item: DrawItem): ShadowDrawState | null {
    // The draw state is made anew when the geometry, its layout or skinning changes.
    return item.state.shadow ??= this.createShadowState(item.mesh, item.skinBase >= 0);
  }

  private createShadowState(mesh: Mesh, skinned: boolean): ShadowDrawState | null {
    const geometry = mesh.geometry;
    try {
      const program = this.shaders.get('gpu:shadow', {});
      let attributes: ReadonlyMap<string, VertexAttributeSource> = geometry.attributes;
      if (skinned) {
        const overridden = new Map<string, VertexAttributeSource>(geometry.attributes);
        for (const name of Object.keys(SKINNED_ATTRIBUTES)) if (overridden.has(name)) overridden.set(name, SKINNED_ATTRIBUTES[name]);
        attributes = overridden;
      }
      const vertex = resolveVertexLayout(program.vertexInputs, attributes);
      const strip = mesh.topology === 'triangle-strip' || mesh.topology === 'line-strip';
      const indexFormat: GPUIndexFormat = geometry.index instanceof Uint32Array ? 'uint32' : 'uint16';
      const pipelineKey = `shadow|${program.key}|${vertex.key}|${mesh.topology}|${geometry.index ? indexFormat : '-'}`;
      let group = this.shadowGroups.get(pipelineKey);
      if (group === undefined) this.shadowGroups.set(pipelineKey, group = this.shadowGroups.size);
      return {
        pipelineKey,
        group,
        pipeline: null,
        slots: vertex.slots,
        streams: [],
        streamsOf: null,
        descriptor: () => ({
          label: pipelineKey,
          layout: this.layouts.pipeline(['shadow-frame', 'shadow-layer']),
          vertex: { module: program.shader.module, entryPoint: 'vs_main', buffers: vertex.buffers },
          primitive: { topology: mesh.topology, cullMode: 'none', stripIndexFormat: strip && geometry.index ? indexFormat : undefined },
          depthStencil: { format: SHADOW_MAP_FORMAT, depthWriteEnabled: true, depthCompare: 'less', depthBiasSlopeScale: 1.5 },
        }),
      };
    } catch (error) {
      const message = `cannot draw shadow for '${mesh.name}'`;
      if (!this.loggedErrors.has(message)) {
        this.loggedErrors.add(message);
        this.gpu.logger.error(message, error);
      }
      return null;
    }
  }

  private drawShadowItem(pass: GPURenderPassEncoder, item: DrawItem): void {
    const count = item.mesh.shadowDrawCount;
    const state = item.shadow!;
    const pipeline = state.pipeline;
    if (!pipeline) return;
    const record = item.record;
    const bound = this.bound;
    bound.setPipeline(pass, pipeline);
    const skinned = item.skinBase >= 0;
    // A shadow draws from positions alone. The skinned ones share a buffer, so its first vertex tells them apart.
    if (skinned) bound.setVertexBuffer(pass, 0, this.skinner.output.handle);
    else {
      const streams = resolveStreams(state, record, false);
      for (let slot = 0; slot < streams.length; slot++) bound.setVertexBuffer(pass, slot, streams[slot]!.buffer.handle);
    }
    const baseVertex = skinned ? item.skinBase : record.baseVertex;
    if (record.index) {
      bound.setIndexBuffer(pass, record.index.buffer.handle, record.indexFormat!);
      pass.drawIndexed(count, 1, record.firstIndex + item.mesh.drawStart, baseVertex, item.objectIndex);
    } else {
      pass.draw(count, 1, baseVertex + item.mesh.drawStart, item.objectIndex);
    }
    this.stats.drawCalls++;
  }

  private createForwardPass(): RenderPassNode<FrameContext> {
    return {
      name: 'forward',
      enabled: true,
      reads: ['drawArgs', 'skinnedVertices'],
      writes: ['sceneColor', 'depth'],
      execute: ({ encoder, camera, width, height }) => {
        const color = this.sceneColor.start();
        const depth = this.sceneDepthAttachment();
        const multisampled = this._sampleCount > 1;
        const clear = this.environment.clearColor;
        const opaqueEffects = this.sceneNormals ? this.opaqueEffects.filter((effect) => effect.enabled) : [];
        // Transparents that read the opaque depth, and the opaque effects,
        // need the opaque scene copied out: the transparents then draw in a
        // second pass. Otherwise everything stays in one pass.
        const readsColor = this.transparentReadsColor;
        const split = readsColor || this.keepSceneDepth || this.keepSolidDepth || this.motionVectors || this.outline.enabled || opaqueEffects.length > 0 || this.transparentReadsDepth;
        const colorView = multisampled ? this.sceneColorMS().createView() : color.createView();
        const resolveView = multisampled ? color.createView() : undefined;
        const normals = this.sceneNormals ? this.sceneNormalsTarget() : null;
        const normalsView = normals ? (multisampled ? this.sceneNormalsMS() : normals).createView() : null;
        const normalsResolveView = normals && multisampled ? normals.createView() : undefined;
        const depthView = depth.createView();
        const motion = this.forwardMotion ? this.motionTarget() : null;
        const motionView = motion ? (multisampled ? this.motionMS() : motion).createView() : null;
        const motionResolveView = motion && multisampled ? motion.createView() : undefined;
        const queries = !this.stopAfter && this.occlusion?.available && this.transparentQueries ? this.occlusion : null;
        const colorAttachment = (load: boolean): GPURenderPassColorAttachment => ({
          view: colorView,
          resolveTarget: resolveView,
          clearValue: { r: clear.r, g: clear.g, b: clear.b, a: this.environment.clearAlpha },
          loadOp: load ? 'load' : 'clear',
          storeOp: 'store',
        });
        const begin = (label: string, load: boolean): GPURenderPassEncoder => encoder.beginRenderPass({
          label,
          // The motion target is the opaque pass's only: the transparent pass after the split goes without it.
          colorAttachments: forwardTargets<GPURenderPassColorAttachment>(
            colorAttachment(load),
            normalsView ? {
              view: normalsView,
              resolveTarget: normalsResolveView,
              clearValue: { r: 0, g: 0, b: 0, a: 0 },
              loadOp: load ? 'load' : 'clear',
              storeOp: 'store',
            } : null,
            motionView && !load ? { view: motionView, resolveTarget: motionResolveView, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'store' } : null,
          ),
          depthStencilAttachment: { view: depthView, depthClearValue: camera.depthClearValue, depthLoadOp: load ? 'load' : 'clear', depthStoreOp: 'store' },
          occlusionQuerySet: queries?.querySet,
          timestampWrites: load ? undefined : this.timestamps?.timestampWrites('forward'),
        });
        let pass = begin('forward', false);
        const stats = this.stats;
        const bundles = this.bundles.visible(camera.frustum, this.visibleBundleGroups);
        if (bundles.length) pass.executeBundles(bundles);
        stats.bundles = this.bundles.executedBundles;
        stats.bundleDraws = this.bundles.executedDraws;

        pass.setBindGroup(0, this.frameBindGroup!);
        if (motion) pass.setBindGroup(3, this.ensureMotionGroup()!);
        const args = this.culler?.argsBuffer.handle;
        for (const item of this.opaque) if (item.inView) this.drawItem(pass, item, args);
        if (split) {
          pass.end();
          const sceneDepth = this.sceneDepthTarget();
          if (multisampled) this.resolveSceneDepth(encoder, depth, sceneDepth);
          else encoder.copyTextureToTexture({ texture: depth.handle }, { texture: sceneDepth.handle }, [depth.width, depth.height]);
          this.sceneDepthWritten = true;
          if (this.motionVectors) this.encodeMotion(encoder, sceneDepth, camera);
          if (opaqueEffects.length && normals) {
            const glow = this.glowItems.length && opaqueEffects.some((effect) => effect.readsGlow) ? this.drawGlowLayer(encoder, sceneDepth, camera) : null;
            const inputs: OpaqueEffectInputs = { color, depth: sceneDepth, normals, camera, width, height, generation: this.targets.generation, glow, glowBounds: this.glowBounds };
            for (const effect of opaqueEffects) effect.encode(encoder, inputs);
          }
          if (readsColor) {
            const opaqueColor = this.sceneOpaqueColorTarget();
            encoder.copyTextureToTexture({ texture: color.handle }, { texture: opaqueColor.handle }, [color.width, color.height]);
          }
          pass = begin('forward-transparent', true);
          if (opaqueEffects.length) {
            const target: OpaqueCompositeTarget = { colorFormat: this.sceneFormat, normalsFormat: SCENE_NORMALS_FORMAT, depthFormat: DEPTH_FORMAT, sampleCount: this._sampleCount };
            for (const effect of opaqueEffects) effect.composite?.(pass, target);
          }
          pass.setBindGroup(0, this.frameBindGroup!);
        }
        for (const item of this.transparent) {
          const query = queries && item.mesh.queryOcclusion ? queries.index(item.mesh) : undefined;
          if (query !== undefined) pass.beginOcclusionQuery(query);
          this.drawItem(pass, item, args);
          if (query !== undefined) pass.endOcclusionQuery();
        }
        pass.end();
        if (this.keepSolidDepth) this.drawSolidDepth(encoder);
      },
    };
  }

  /** Copy the opaque depth and draw the solid parts of this frame's blended surfaces into the copy. */
  private drawSolidDepth(encoder: GPUCommandEncoder): void {
    const opaque = this.sceneDepthTarget(), solid = this.solidDepthTarget();
    encoder.copyTextureToTexture({ texture: opaque.handle }, { texture: solid.handle }, [opaque.width, opaque.height]);
    this.solidDepthWritten = true;
    const pass = encoder.beginRenderPass({
      label: 'solid-depth',
      colorAttachments: [],
      depthStencilAttachment: { view: solid.createView(), depthLoadOp: 'load', depthStoreOp: 'store' },
    });
    pass.setBindGroup(0, this.frameBindGroup!);
    const args = this.culler?.argsBuffer.handle;
    for (const item of this.transparent) {
      const { solidKey, solidDescriptor } = item.state;
      const pipeline = solidKey && solidDescriptor ? this.pipelines.requestRender(solidKey, solidDescriptor) : null;
      if (!pipeline) continue;
      const base = item.pipeline;
      item.pipeline = pipeline;
      this.drawItem(pass, item, args);
      item.pipeline = base;
    }
    pass.end();
  }

  /** Draw the glow layer: this frame's reflectedGlow transparents, tested against the opaque depth. */
  private drawGlowLayer(encoder: GPUCommandEncoder, sceneDepth: Texture, camera: GPUCamera): Texture {
    const glow = this.targets.get('glowLayer', { format: GLOW_LAYER_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING });
    const pass = encoder.beginRenderPass({
      label: 'glow-layer',
      colorAttachments: [{ view: glow.createView(), clearValue: { r: 0, g: 0, b: 0, a: camera.depthClearValue }, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: sceneDepth.createView(), depthReadOnly: true },
    });
    pass.setBindGroup(0, this.frameBindGroup!);
    const args = this.culler?.argsBuffer.handle;
    for (const item of this.glowItems) {
      const { glowKey, glowDescriptor } = item.state;
      const pipeline = glowKey && glowDescriptor ? this.pipelines.requestRender(glowKey, glowDescriptor) : null;
      if (!pipeline) continue;
      const base = item.pipeline;
      item.pipeline = pipeline;
      this.drawItem(pass, item, args);
      item.pipeline = base;
    }
    pass.end();
    return glow;
  }

  private drawItem(pass: GPURenderPassEncoder, item: DrawItem, args: GPUBuffer | undefined): void {
    const count = item.mesh.drawCount;
    if (count === 0) return;
    const instances = item.mesh.instances;
    if (instances && instances.count <= 0) return;
    this.bindDraw(pass, item.mesh, item.state, item.pipeline, item.record, item.skinBase);
    if (instances?.indirect && this.indirectDraws) {
      if (item.record.index) pass.drawIndexedIndirect(instances.indirect, 0);
      else pass.drawIndirect(instances.indirect, 0);
      this.stats.drawCalls++;
      return;
    }
    if (instances) {
      // Without indirect draws a GPU-counted mesh draws its `count` upper
      // bound; the shader drops instances past the count it reads at binding 2.
      const drawn = Math.min(instances.count, instances.capacity);
      if (item.record.index) pass.drawIndexed(count, drawn, item.record.firstIndex + item.mesh.drawStart, item.record.baseVertex, 0);
      else pass.draw(count, drawn, item.record.baseVertex + item.mesh.drawStart, 0);
      this.stats.drawCalls++;
      return;
    }
    const baseVertex = item.skinBase >= 0 ? 0 : item.record.baseVertex;
    if (item.indirect >= 0 && args) {
      if (item.record.index) pass.drawIndexedIndirect(args, item.indirect * INDIRECT_ARGS_BYTES);
      else pass.drawIndirect(args, item.indirect * INDIRECT_ARGS_BYTES);
    } else if (item.record.index) {
      pass.drawIndexed(count, 1, item.record.firstIndex + item.mesh.drawStart, baseVertex, item.objectIndex);
    } else {
      pass.draw(count, 1, baseVertex + item.mesh.drawStart, item.objectIndex);
    }
    this.stats.drawCalls++;
  }

  /**
   * Distortion masks draw into an r8 mask against the scene depth (read
   * only); then the scene colour is copied and warped back where the mask is
   * set. Skipped when nothing draws a mask or there is no distortion texture.
   */
  private createDistortionPass(): RenderPassNode<FrameContext> {
    const shader = new Shader(this.device, this.shaders.composer.compose(shaderSources.distortion), 'distortion');
    void shader.check(this.gpu.logger);
    return {
      name: 'distortion',
      enabled: true,
      reads: ['sceneColor', 'depth', 'drawArgs', 'skinnedVertices'],
      writes: ['sceneColor'],
      execute: ({ encoder, camera }) => {
        const map = this.environment.distortion.texture;
        if (!this.environment.distortion.enabled || !this.distortionMasks.length || !map) return;
        // A queue write lands before this frame's commands run, so the map is current for the pass.
        this.environment.distortion.prepare?.();
        const color = this.sceneColor.texture;
        const depth = this.sceneDepthAttachment();
        const mask = this.targets.get('distortionMask', { format: DISTORTION_MASK_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING });
        // The masks test against the multisampled depth, so they draw multisampled and resolve into the mask.
        const maskMS = this._sampleCount > 1
          ? this.targets.get('distortionMaskMS', { format: DISTORTION_MASK_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT, sampleCount: this._sampleCount })
          : null;
        const copy = this.targets.get('sceneColorCopy', { format: this.sceneFormat, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
        // Overlay (HUD) pixels are neither warped nor sampled; clear their depth when no overlay drew this frame.
        const overlayDepth = this.overlayDepthTarget();
        if (this.overlayFrame !== this.frame) {
          encoder.beginRenderPass({
            label: 'overlay-depth-clear',
            colorAttachments: [],
            depthStencilAttachment: { view: overlayDepth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'store' },
          }).end();
        }

        const maskPass = encoder.beginRenderPass({
          label: 'distortion-mask',
          colorAttachments: [{
            view: (maskMS ?? mask).createView(),
            resolveTarget: maskMS ? mask.createView() : undefined,
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: 'clear',
            storeOp: maskMS ? 'discard' : 'store',
          }],
          depthStencilAttachment: { view: depth.createView(), depthReadOnly: true },
        });
        maskPass.setBindGroup(0, this.frameBindGroup!);
        const args = this.culler?.argsBuffer.handle;
        for (const item of this.distortionMasks) this.drawItem(maskPass, item, args);
        maskPass.end();

        encoder.copyTextureToTexture({ texture: color.handle }, { texture: copy.handle }, [color.width, color.height]);

        const scale = this.environment.distortion.scale;
        const overlayClear = camera.depthClearValue;
        const pipeline = this.pipelines.getRenderSync(`distortion|${this.sceneFormat}|${scale}|${overlayClear}`, () => ({
          label: 'distortion',
          layout: this.layouts.pipeline(['distortion']),
          vertex: { module: shader.module, entryPoint: 'vs_main' },
          fragment: { module: shader.module, entryPoint: 'fs_main', targets: [{ format: this.sceneFormat }], constants: { SCALE: scale, OVERLAY_CLEAR: overlayClear } },
          primitive: { topology: 'triangle-list' },
        }));
        const key = `${this.targets.generation}|${distortionTextureId(map)}`;
        if (!this.distortionGroup || this.distortionGroupKey !== key) {
          this.distortionGroupKey = key;
          this.distortionGroup = this.device.createBindGroup({
            label: 'distortion',
            layout: this.layouts.get('distortion', []),
            entries: [
              { binding: 0, resource: copy.createView() },
              { binding: 1, resource: mask.createView() },
              { binding: 2, resource: map.createView({ dimension: '2d' }) },
              { binding: 3, resource: this.samplers.get(DEFAULT_SAMPLER) },
              { binding: 4, resource: this.samplers.get(CLAMP_SAMPLER) },
              { binding: 5, resource: overlayDepth.createView() },
            ],
          });
        }
        const warp = encoder.beginRenderPass({
          label: 'distortion',
          colorAttachments: [{ view: color.createView(), loadOp: 'load', storeOp: 'store' }],
        });
        warp.setPipeline(pipeline);
        warp.setBindGroup(0, this.distortionGroup);
        warp.draw(3);
        warp.end();
      },
    };
  }

  /** Depth the forward pass draws into: multisampled when MSAA is on. */
  private sceneDepthAttachment(): Texture {
    return this._sampleCount > 1
      ? this.targets.get('depthMS', { format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING, sampleCount: this._sampleCount })
      : this.targets.get('depth', { format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.COPY_SRC });
  }

  /** Single-sample scene normals (the resolve target while MSAA is on). */
  private sceneNormalsTarget(): Texture {
    return this.targets.get('sceneNormals', { format: SCENE_NORMALS_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING });
  }

  private sceneNormalsMS(): Texture {
    return this.targets.get('sceneNormalsMS', { format: SCENE_NORMALS_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT, sampleCount: this._sampleCount });
  }

  private motionMS(): Texture {
    return this.targets.get('motionMS', { format: MOTION_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT, sampleCount: this._sampleCount });
  }

  private sceneColorMS(): Texture {
    return this.targets.get('sceneColorMS', { format: this.sceneFormat, usage: TextureUsage.RENDER_ATTACHMENT, sampleCount: this._sampleCount });
  }

  /** Single-sample copy of the opaque depth that transparents read (frame bind group). */
  private sceneDepthTarget(): Texture {
    return this.targets.get('sceneDepth', { format: DEPTH_FORMAT, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.COPY_SRC | TextureUsage.RENDER_ATTACHMENT });
  }

  private solidDepthTarget(): Texture {
    return this.targets.get('solidDepth', { format: DEPTH_FORMAT, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST | TextureUsage.RENDER_ATTACHMENT });
  }

  /** The opaque scene colour, copied out for transparents that read it. */
  private sceneOpaqueColorTarget(): Texture {
    return this.targets.get('sceneOpaqueColor', { format: this.sceneFormat, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST });
  }


  private depthResolveShader: Shader | null = null;
  private depthResolveGroup: GPUBindGroup | null = null;
  private depthResolveGeneration = -1;

  /** Write sample 0 of the multisampled depth into the single-sample scene depth. */
  private resolveSceneDepth(encoder: GPUCommandEncoder, source: Texture, target: Texture): void {
    const shader = this.depthResolveShader ??= new Shader(this.device, this.shaders.composer.compose(shaderSources.depthResolve), 'depth-resolve');
    const pipeline = this.pipelines.getRenderSync(`depth-resolve|${DEPTH_FORMAT}`, () => ({
      label: 'depth-resolve',
      layout: this.layouts.pipeline(['depth-resolve']),
      vertex: { module: shader.module, entryPoint: 'vs_main' },
      fragment: { module: shader.module, entryPoint: 'fs_main', targets: [] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: DEPTH_FORMAT, depthWriteEnabled: true, depthCompare: 'always' },
    }));
    if (!this.depthResolveGroup || this.depthResolveGeneration !== this.targets.generation) {
      this.depthResolveGeneration = this.targets.generation;
      this.depthResolveGroup = this.device.createBindGroup({
        label: 'depth-resolve',
        layout: this.layouts.get('depth-resolve', []),
        entries: [{ binding: 0, resource: source.createView() }],
      });
    }
    const pass = encoder.beginRenderPass(this.depthResolvePass.into(target.createView()));
    pass.setPipeline(pipeline);
    pass.setBindGroup(0, this.depthResolveGroup);
    pass.draw(3);
    pass.end();
  }

  /** Run the enabled post effects of one stage on the scene colour. */
  private overlayDepthTarget(): Texture {
    return this.targets.get('overlayDepth', { format: DEPTH_FORMAT, usage: TextureUsage.RENDER_ATTACHMENT | TextureUsage.TEXTURE_BINDING });
  }

  private createOverlayEffect(): PostEffect {
    const effect: PostEffect = {
      stage: 'scene',
      enabled: false,
      encode: (encoder, target) => {
        const camera = this.camera;
        if (!camera || !this.overlayItems.length) return;
        const depth = this.overlayDepthTarget();
        const pass = encoder.beginRenderPass({
          label: 'overlay',
          colorAttachments: [{ view: target.color.createView(), loadOp: 'load', storeOp: 'store' }],
          // Kept for the distortion pass, which leaves overlay pixels alone.
          depthStencilAttachment: { view: depth.createView(), depthClearValue: camera.depthClearValue, depthLoadOp: 'clear', depthStoreOp: 'store' },
        });
        this.overlayFrame = this.frame;
        pass.setBindGroup(0, this.frameBindGroup!);
        for (const item of this.overlayItems) this.drawItem(pass, item, undefined);
        pass.end();
      },
    };
    return effect;
  }

  private createPostPass(stage: PostEffect['stage']): RenderPassNode<FrameContext> {
    return {
      name: `post-${stage}`,
      enabled: true,
      reads: ['sceneColor'],
      writes: ['sceneColor'],
      execute: ({ encoder }) => {
        let target: (PostEffectTarget & { color: Texture }) | null = null;
        for (const effect of this.postEffects) {
          if (this.stopped) return;
          if (effect.stage !== stage || !effect.enabled) continue;
          target ??= {
            color: this.sceneColor.texture,
            replace: () => {
              const from = this.sceneColor.replace();
              target!.color = this.sceneColor.texture;
              return from;
            },
            format: this.sceneFormat,
            generation: this.targets.generation,
            depth: this.sceneDepthWritten ? this.sceneDepthTarget() : undefined,
            solidDepth: this.solidDepthWritten ? this.solidDepthTarget() : undefined,
            motion: this.motionWritten ? this.motionTarget() : undefined,
          };
          effect.encode(encoder, target);
          if (effect === this.stopAfter) this.stopped = true;
        }
      },
    };
  }

  private createPresentPass(): RenderPassNode<FrameContext> {
    const shader = new Shader(this.device, this.shaders.composer.compose(shaderSources.present), 'present');
    void shader.check(this.gpu.logger);
    return {
      name: 'present',
      enabled: true,
      reads: ['sceneColor'],
      writes: ['output'],
      execute: ({ encoder, output, outputFormat }) => {
        if (this.stopped) return;
        const exposure = this.environment.exposure;
        const pipeline = this.pipelines.getRenderSync(`present|${outputFormat}|${exposure}`, () => ({
          label: 'present',
          layout: this.layouts.pipeline(['present']),
          vertex: { module: shader.module, entryPoint: 'vs_main' },
          fragment: { module: shader.module, entryPoint: 'fs_main', targets: [{ format: outputFormat }], constants: { EXPOSURE: exposure } },
          primitive: { topology: 'triangle-list' },
        }));
        const color = this.sceneColor.texture;
        const params = this.presentParams ??= new Buffer(this.device, { label: 'present-params', size: 16, usage: BufferUsage.UNIFORM | BufferUsage.COPY_DST });
        const gamma = Number.isFinite(this.displayGamma) && this.displayGamma > 0 ? this.displayGamma : 1;
        if (gamma !== this.presentGamma || this.presentAlpha !== this.presentedAlpha) {
          this.presentGamma = gamma;
          this.presentedAlpha = this.presentAlpha;
          params.write(new Float32Array([gamma, this.presentAlpha ? 1 : 0, 0, 0]));
        }
        if (!this.presentGroup || this.presentGroupColor !== color) {
          this.presentGroupColor = color;
          this.presentGroup = this.device.createBindGroup({
            label: 'present',
            layout: this.layouts.get('present', []),
            entries: [
              { binding: 0, resource: color.createView() },
              { binding: 1, resource: { buffer: params.handle } },
            ],
          });
        }
        const pass = encoder.beginRenderPass({
          label: 'present',
          colorAttachments: [{ view: output, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'store' }],
          timestampWrites: this.timestamps?.timestampWrites('present'),
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, this.presentGroup);
        pass.draw(3);
        pass.end();
      },
    };
  }
}

/** The water ripple buffer: a header vec4 and 32 rings of two vec4s. */
export const WATER_RIPPLE_BYTES = (1 + 32 * 2) * 16;
const DISTORTION_MASK_FORMAT: GPUTextureFormat = 'r8unorm';

const distortionTextureIds = new WeakMap<Texture, number>();
let nextDistortionTextureId = 0;
function distortionTextureId(texture: Texture): number {
  let id = distortionTextureIds.get(texture);
  if (id === undefined) distortionTextureIds.set(texture, id = nextDistortionTextureId++);
  return id;
}

const VOLUMETRIC_SLICES = VOLUMETRIC_GRID.slices;

const CLAMP_SAMPLER_3D: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'clamp-to-edge',
  addressModeV: 'clamp-to-edge',
  addressModeW: 'clamp-to-edge',
};

const CLAMP_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  addressModeU: 'clamp-to-edge',
  addressModeV: 'clamp-to-edge',
};

const DEFAULT_SAMPLER: GPUSamplerDescriptor = {
  magFilter: 'linear',
  minFilter: 'linear',
  mipmapFilter: 'linear',
  addressModeU: 'repeat',
  addressModeV: 'repeat',
};

/**
 * Whether a material writes the scene normals: an opaque, depth-writing,
 * colour-writing surface drawn by a shader that supports it, and not a
 * backdrop (skybox).
 */
export function writesSceneNormals(material: Pick<Material, 'shader' | 'transparent' | 'depthWrite' | 'colorWrite' | 'distortionMask' | 'backdrop'>, normalShaders: ReadonlySet<string>): boolean {
  return normalShaders.has(material.shader) && !material.transparent && material.depthWrite && material.colorWrite && !material.distortionMask && !material.backdrop;
}

/** Whether a mesh's solid parts go into the solid depth: blended surfaces that hide what is behind them. */
export function drawsSolidDepth(mesh: Pick<Mesh, 'overlay'> & { material: Pick<Material, 'shader' | 'transparent' | 'blending' | 'depthWrite' | 'depthTest' | 'colorWrite' | 'distortionMask' | 'backdrop'> }, solidDepthShaders: ReadonlySet<string>): boolean {
  const material = mesh.material;
  return solidDepthShaders.has(material.shader) && material.transparent && material.blending === 'normal' && material.depthWrite && material.depthTest
    && material.colorWrite && !material.distortionMask && !material.backdrop && !mesh.overlay;
}

function blendState(blending: MaterialBlending, transparent: boolean): GPUBlendState | undefined {
  switch (blending) {
    case 'none':
      return undefined;
    case 'normal':
      return transparent
        ? { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } }
        : undefined;
    case 'additive':
      return { color: { srcFactor: 'src-alpha', dstFactor: 'one' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
    case 'premultiplied':
      return { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' } };
    case 'multiply':
      return { color: { srcFactor: 'dst', dstFactor: 'zero' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } };
  }
}
