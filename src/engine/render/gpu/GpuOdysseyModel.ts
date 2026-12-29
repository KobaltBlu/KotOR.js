import type { IOdysseyModelFlare } from "@core/interface/odyssey/IOdysseyModelFlare";
import { NO_SCREEN_REFLECTIONS_FLAG } from "@engine/render/gpu/screenReflectivity";
import { Box3, Color, Matrix4, Quaternion, Sphere, Vector3 } from "@math";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import type { ModelNodeName, IModelHandle } from "@engine/interface/odyssey/IModelHandle";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { Dangly, DrawLayer, Geometry, Mesh, Node, type DrawOrder } from "@gpu";
import { SaberTrailRibbon } from "@engine/odyssey/SaberTrailRibbon";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import type { OdysseyModelNodeDangly } from "@engine/odyssey/OdysseyModelNodeDangly";
import type { OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { IAnimatedLight, IAnimatedMaterial, IAnimatedModel, IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { HeldPose } from "@engine/odyssey/HeldPose";
import { isLoopingRun } from "@engine/odyssey/AnimRun";
import { BoundControllerKind, isTransformKind } from "@engine/odyssey/BoundControllerKind";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { createAnimationSyncReference, synchronizeAnimationToModel, type AnimationSyncReference } from "@engine/odyssey/OdysseyNodeIdSync";
import { buildGatherBonesDfsOrder, resolveSkinBoneSlot } from "@engine/odyssey/OdysseySkinBones";
import { collectHeadhookAncestorNames, preferHeadBonesForNameCollisions } from "@engine/odyssey/OdysseyHeadBones";
import { applyHeadTrackingToHturn, stripHeadTrackingFromHturn } from "@engine/module/creature/applyHeadTrackingToHturn";
import { LipSyncPlayer, type LipSyncModelHost } from "@engine/audio/LipSyncPlayer";
import type { LIPObject } from "@core/resource/LIPObject";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import { BLENDED_ALPHA, type GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { buildDynamicMesh, buildForceShieldMesh, buildShadowMesh, buildSkinMesh, castsPartShadow, isModelFogged, isShadowCastingModel, type OdysseyMaterialOptions } from "@engine/render/gpu/GpuModelBuilder";
import { createGpuEmitter, supportsGpuEmitter, type GpuEmitterHandle, type GpuParticleSystem } from "@engine/render/gpu/GpuParticles";
import { buildAabbMesh, type AabbNodeFaces } from "@engine/render/gpu/GpuAabbMesh";
import { buildBoneMesh, buildHiddenMesh, placeBone, setBoneSelected } from "@engine/render/gpu/gpuEditorMeshes";
import type { OdysseyParticleEmitter } from "@engine/odyssey/emitter/OdysseyParticleEmitter";
import type { OdysseyModelNodeEmitter } from "@engine/odyssey/OdysseyModelNodeEmitter";

/** Remove every item matching `test` from `list`, in place. */
function removeWhere<T>(list: T[], test: (item: T) => boolean): void {
  for (let i = list.length - 1; i >= 0; i--) if (test(list[i])) list.splice(i, 1);
}

/** Lightsaber blades and their trails draw last of all, always at full strength. */
const BLADE_ORDER: DrawOrder = Object.freeze({ layer: DrawLayer.BLADES, fade: 1, late: false, group: null, rank: 0 });

const isBlade = (mesh: Mesh): boolean => mesh.order === BLADE_ORDER;

const _skinInverse = new Matrix4();
const _bone = new Matrix4();
const _deltaQuat = new Quaternion();
const _parentDelta = new Vector3();
const _localWind = new Vector3();

/** World-space wind at a point (scaled by dt), e.g. the area's wind manager. */
export type GpuWindSource = (position: Vector3, dt: number) => { x: number; y: number; z: number };

/** Per-vertex constraint weights of a dangly node (0 pinned .. 255 no travel). */
export function danglyWeights(node: OdysseyModelNodeDangly, vertexCount: number): Float32Array {
  const weights = new Float32Array(vertexCount).fill(255);
  const vec4 = node.danglyVec4;
  const constraints = node.constraints;
  for (let i = 0; i < vertexCount; i++) {
    if (vec4 && vec4.length >= (i + 1) * 4) weights[i] = vec4[i * 4 + 3];
    else if (constraints && i < constraints.length) weights[i] = constraints[i];
  }
  return weights;
}

type MeshMaterial = Mesh['material'];

/**
 * A mesh's drawn alpha is its own (MDL alpha / alpha controller) times the
 * fade of the whole model (destroy, death, stealth).
 */
interface MeshAlpha {
  own: number;
  fade: number;
  /** Set while the fade made an opaque mesh blend; the state to restore. */
  forced: { transparent: boolean; alphaTest: number } | null;
}

const meshAlphas = new WeakMap<MeshMaterial, MeshAlpha>();

function meshAlpha(material: MeshMaterial): MeshAlpha {
  let alpha = meshAlphas.get(material);
  if (!alpha) {
    alpha = { own: material.opacity, fade: 1, forced: null };
    meshAlphas.set(material, alpha);
  }
  return alpha;
}

function applyMeshAlpha(material: MeshMaterial, alpha: MeshAlpha): void {
  const value = alpha.own * alpha.fade;
  if (material.opacity !== value) {
    material.opacity = value;
    material.markDataChanged();
  }
  if (value < 1 && !material.transparent) {
    // An animated alpha keeps blending once it has dipped; a model fade lets go at 1.
    if (alpha.fade < 1) alpha.forced = { transparent: material.transparent, alphaTest: material.alphaTest };
    material.transparent = true;
    // It keeps its depth writes: a part already drawn hides what draws behind
    // it later (the inside of a fading head), except where it is fully clear.
    material.alphaTest ||= BLENDED_ALPHA;
    material.markStateChanged();
  } else if (value >= 1 && alpha.forced) {
    material.transparent = alpha.forced.transparent;
    material.alphaTest = alpha.forced.alphaTest;
    alpha.forced = null;
    material.markStateChanged();
  }
}

/** Where a mesh's self-illumination, and its diffuse to ambient colours, sit in its material's numbers. */
const SELF_ILLUM_AT = 3;
const DIFFUSE_AT = 31;
const HIGHLIGHT_END = 38;

/** Alpha / self-illum controller target for a node's mesh. */
export class GpuAnimatedMaterial implements IAnimatedMaterial {
  /** Animated self-illumination colour (shaded once materials support it). */
  readonly selfIllum = new Vector3();

  constructor(readonly mesh: Mesh) {}

  setOpacity(value: number): void {
    const material = this.mesh.material;
    const alpha = meshAlpha(material);
    if (alpha.own === value) return;
    alpha.own = value;
    applyMeshAlpha(material, alpha);
  }

  setSelfIllumColor(r: number, g: number, b: number): void {
    if (this.selfIllum.x === r && this.selfIllum.y === g && this.selfIllum.z === b) return;
    this.selfIllum.set(r, g, b);
    const params = this.mesh.material.params;
    params[3] = r; params[4] = g; params[5] = b;
    this.mesh.material.markDataChanged();
  }
}

/**
 * An MDL light on a model node: authored colour, radius and flags, animated
 * by colour / radius / multiplier controllers. Lights the model's
 * surroundings through the area's light list.
 */
export class GpuOdysseyLight implements IAnimatedLight {
  readonly type = 'OdysseyLight';
  readonly color = new Color(1, 1, 1);
  radius: number;
  multiplier: number;
  verticalDisplacement = 0;
  /** Shadow reach (MDL shadow radius, animated by its controller); 0 uses the radius. */
  shadowRadius = 0;
  priority: number;
  readonly isAmbient: boolean;
  /** MDL dynamic type (0 static, 1 / 2 dynamic). */
  readonly dynamicType: number;
  readonly affectDynamic: boolean;
  readonly isFading: boolean;
  /** Marked in the MDL to cast shadows. */
  readonly castsShadow: boolean;
  /** MDL lens flare (elements, radius), when the light has flare colour shifts. */
  readonly flare: IOdysseyModelFlare | null;
  /** Lens flare occlusion fade 0–1, stepped by the flare pass's line-of-sight check. */
  flareOcclusionFade = 0;

  constructor(readonly node: { getWorldPosition(out: Vector3): Vector3 }, source: OdysseyModelNodeLight) {
    if (source.color) this.color.setRGB(source.color.r, source.color.g, source.color.b);
    this.radius = source.radius || 0;
    this.multiplier = source.multiplier || 0;
    this.priority = source.lightPriority | 0;
    this.isAmbient = !!source.ambientFlag;
    this.dynamicType = source.dynamicFlag | 0;
    this.affectDynamic = !!source.affectDynamicFlag;
    this.isFading = !!source.fadingLightFlag;
    this.castsShadow = !!source.shadowFlag;
    this.flare = source.flare?.colorShifts?.length ? source.flare : null;
    // Constant controllers carry the authored values.
    const first = (type: number) => source.controllers?.get(type)?.data?.[0];
    const color = first(OdysseyModelControllerType.Color);
    if (color) this.color.setRGB(color.x, color.y, color.z);
    const radius = first(OdysseyModelControllerType.Radius);
    if (radius) this.radius = radius.value;
    const multiplier = first(OdysseyModelControllerType.Multiplier);
    if (multiplier) this.multiplier = multiplier.value;
  }

  get isDynamic(): boolean {
    return this.dynamicType !== 0;
  }

  /** Lights dynamic objects (nearest-light selection) when dynamic or flagged so, with a radius. */
  get affectsDynamicObjects(): boolean {
    return (this.isDynamic || this.affectDynamic) && this.radius > 0;
  }

  getWorldPosition(out: Vector3): Vector3 {
    return this.node.getWorldPosition(out);
  }
}

/** A model node on the WebGPU scene graph, posable by the animation manager. */
export class GpuOdysseyNode extends Node implements IAnimatedNode {
  odysseyModelNode?: OdysseyModelNode;
  /** The mesh built for this node, if any. */
  mesh?: Mesh;
  /** A part that is never seen, only its shadow. */
  shadowMesh?: Mesh;
  animatedMaterial?: GpuAnimatedMaterial;
  light?: GpuOdysseyLight;
  emitter?: OdysseyParticleEmitter;
  controllers?: Map<number, OdysseyController>;
  controllerHelpers: Record<string, any> = {};
  transitionState = { position: new Vector3(), quaternion: new Quaternion() };

  constructor(source?: OdysseyModelNode) {
    super();
    if (!source) return;
    this.odysseyModelNode = source;
    this.name = (source.name ?? '').toLowerCase();
    this.controllers = source.controllers;
    const helpers = this.controllerHelpers;
    const controllers = source.controllers;
    if (controllers?.has(OdysseyModelControllerType.Orientation)) {
      helpers.hasOrientation = true;
      helpers.orientation = controllers.get(OdysseyModelControllerType.Orientation);
    }
    if (controllers?.has(OdysseyModelControllerType.Position)) {
      helpers.hasPosition = true;
      helpers.position = controllers.get(OdysseyModelControllerType.Position);
    }
    if (controllers?.has(OdysseyModelControllerType.Scale)) {
      helpers.hasScale = true;
      helpers.scale = controllers.get(OdysseyModelControllerType.Scale);
    }
    this.position.set(source.position.x, source.position.y, source.position.z);
    this.quaternion.set(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
  }
}

/** Texture variation and lighting rules for the model's meshes; the particle system its emitters join. */
export type GpuOdysseyModelOptions = OdysseyMaterialOptions & {
  particles?: GpuParticleSystem;
  /** Draw walkmesh (AABB) nodes in their surface colours (editor views). */
  aabbMeshes?: boolean;
  /** Draw meshes the game leaves undrawn (render off: shadow proxies, markers) see-through (editor views). */
  hiddenMeshes?: boolean;
  /** Draw a bone from each joint without a drawn mesh to its children, over everything (editor views). */
  bones?: boolean;
  /** How many reference models deep this build is (guards self-referencing MDLs). */
  referenceDepth?: number;
};

/** A joint with more child joints than this is a container: a marker, not a bone to each. */
const MAX_BONE_CHILDREN = 3;

/** Reference models nest at most this deep. */
const MAX_REFERENCE_DEPTH = 4;

interface DanglyBinding {
  mesh: Mesh;
  dangly: Dangly;
  pose: HeldPose;
  lastPosition: Vector3;
  lastQuaternion: Quaternion;
  initialized: boolean;
  /** The world version `pose` was read at. */
  worldVersion: number;
  /** The last step was made standing still, so its turn and shift hold until the mesh moves. */
  still: boolean;
  /** Turns the world into the mesh's space (as of the last step). */
  inverse: Quaternion;
  /** The wind where the mesh stands still, for Dangly.stepAgain. */
  windHere: ((out: Vector3) => void) | null;
}

interface SkinBinding {
  mesh: Mesh;
  /** Node the skin mesh hangs under (its world matrix is the skin space). */
  owner: Node;
  bones: (Node | undefined)[];
  inverses: Matrix4[];
  restSphere: Sphere;
}

/**
 * An MDL model instance built natively on the @gpu scene graph: one
 * GpuOdysseyNode per MDL node, meshes for trimesh / dangly / skin nodes,
 * the model's and its supermodels' animations, and an animation manager
 * that poses the nodes directly. Skins are bound to their GatherBones slots
 * and get a fresh bone palette every update (skinned on the GPU).
 *
 * A head model attaches under the headhook (attachHead) and equipment under
 * hooks (attachToHook).
 *
 * Dangly meshes (cloth, hair) spring and sway on the GPU from the motion
 * and wind fed in each update.
 *
 * Emitters (fountain, explosion and single; not linked trails, lightning or
 * point-to-point) simulate on the GPU when built with a particle system;
 * animation controllers drive them and 'detonate' events fire explosions.
 */
const _poseScale = new Vector3();

type SyncedAnimationNodes = Pick<OdysseyModelAnimation, 'nodes' | 'rootNode'>;

/** Supermodel animations with node ids remapped onto a model, per source MDL and node layout. */
const superAnimSync = new WeakMap<OdysseyModel, Map<string, WeakMap<OdysseyModelAnimation, SyncedAnimationNodes>>>();

function superAnimSyncCache(model: OdysseyModel, nodes: Map<string, GpuOdysseyNode>, idCount: number): WeakMap<OdysseyModelAnimation, SyncedAnimationNodes> {
  let byLayout = superAnimSync.get(model);
  if (!byLayout) superAnimSync.set(model, byLayout = new Map());
  // Node names and id count pin the hierarchy, so an edited model resyncs.
  const layout = `${idCount}|${[...nodes.keys()].join('|')}`;
  let byAnimation = byLayout.get(layout);
  if (!byAnimation) byLayout.set(layout, byAnimation = new WeakMap());
  return byAnimation;
}

export class GpuOdysseyModel extends GpuOdysseyNode implements IAnimatedModel, IModelHandle {
  readonly nodes = new Map<string, GpuOdysseyNode>();
  nodesById: GpuOdysseyNode[] = [];
  names: string[] = [];
  readonly animations: OdysseyModelAnimation[] = [];
  readonly animationMap = new Map<string, OdysseyModelAnimation>();
  animLoops: OdysseyModelAnimation[] = [];
  /** Loose cloth on it keeps moving, slowly, while the game is paused (rooms). */
  swaysWhilePaused = false;
  bonesInitialized = false;
  /**
   * Update world matrices for visible subtrees only (room animators whose
   * out-of-view parts are hidden): nothing reads a hidden part's matrices,
   * and it catches up when shown.
   */
  worldVisibleOnly = false;
  animateFrame = true;
  wasOffscreen = false;
  rootdummy?: GpuOdysseyNode;
  playOutOfPlaceActive = false;
  posedThisFrame = false;
  Scale = 1;
  readonly animationManager: OdysseyModelAnimationManager;
  readonly skins: SkinBinding[] = [];
  readonly danglies: DanglyBinding[] = [];
  /** Lightsaber blades with their swing ribbons (drawn with the blade's material). */
  readonly saberTrails: { blade: Mesh; trail: Mesh; ribbon: SaberTrailRibbon }[] = [];
  /** MDL lights on this model's nodes (and its head's, once attached). */
  readonly lights: GpuOdysseyLight[] = [];
  /** Particle emitters on this model's nodes. */
  readonly emitters: { node: GpuOdysseyNode; emitter: GpuEmitterHandle; reference: GpuOdysseyNode | null }[] = [];
  /**
   * Draws this model as a screen-distortion mask: its meshes and emitters
   * warp the scene behind them instead of drawing (a stealthed creature with
   * frame buffer effects on). TILE-class models always distort their emitters.
   */
  distortion = false;
  /** Whether the meshes were last set to draw as distortion masks. */
  private meshDistortion = false;
  /** Retargets lightning and point-to-point emitters (a beam's victim); null uses each emitter's MDL reference node. */
  emitterTarget: { matrixWorld: Matrix4 } | null = null;
  /** Every mesh this model draws (body, head; not hook attachments). */
  readonly meshes: Mesh[] = [];
  /** The parts that cast shadows, seen or not. */
  private readonly shadowMeshes: Mesh[] = [];
  /** Models its Reference nodes hang (built and released with it). */
  private readonly references: GpuOdysseyModel[] = [];
  /** Wind for dangly meshes; none when unset. */
  wind?: GpuWindSource;
  /** Head-turn bone the look-at offsets apply to (the head's, once attached). */
  hturn?: GpuOdysseyNode;
  /** Lip-sync clip whose current time poses the talk nodes after animation (the game advances it). */
  lip: LIPObject | null = null;
  private lipHost?: LipSyncModelHost;
  /** Look-at yaw / pitch (radians) composed onto hturn after animation, or null for none. */
  private headLook: { yaw: number; pitch: number } | null = null;
  /** Models hung on this model's hooks (weapons, helmets); updated with it. */
  readonly attachments: GpuOdysseyModel[] = [];
  /**
   * Models riding on this one's nodes (effect impacts, cast visuals) that
   * their owner animates: drawn and prepared with this model, not updated by it.
   */
  readonly riders: GpuOdysseyModel[] = [];
  /** Saber trails missed a drawn frame and must start over. */
  private saberTrailsStale = false;
  /** The model this one rides on or is attached to, if any. */
  mountedOn: GpuOdysseyModel | null = null;
  /**
   * Its owner advances it (a flying bolt, a minigame part). A free-standing
   * model without one (a muzzle flash, a ground impact) is animated by the view.
   */
  animatedByOwner = false;
  /** PowerItem state (lightsabers): the wanted state and a powerup waiting to settle into 'powered'. */
  private powered = false;
  private pendingPowered = false;
  /** Texture cache the model was built with (force shield shells load from it). */
  private textures: GpuTextureCache | null = null;
  private buildOptions: GpuOdysseyModelOptions = {};
  private readonly shieldShells: Mesh[] = [];
  /** Nodes the clips leave as they were placed (a room's fixed parts). */
  private stillNodes: ReadonlySet<IAnimatedNode> | null = null;
  /** The last model of the supermodel chain, whose "default" stands in for a missing clip. */
  private chainEnd: OdysseyModel | null = null;
  private shieldTexture = '';
  /** The attached head model, if any. Its nodes now live in this model's tables. */
  head?: GpuOdysseyModel;
  /** The attached head's nodes. */
  private readonly headNodes = new Set<IAnimatedNode>();
  /** Names of the clips in this model's own file, as against those borrowed from its supermodels. */
  private readonly ownClips = new Set<string>();
  /** Nodes no clip on this model may move (a head's copies of the body's headhook ancestors). */
  pinnedNodes: Set<IAnimatedNode> | null = null;
  private skinsDirty = true;
  /** Editor bones: each a child of its joint, pointing at `child` (or a diamond when null). */
  private editorBones: { joint: GpuOdysseyNode; child: GpuOdysseyNode | null; mesh: Mesh }[] = [];
  private editorBonesDirty = true;
  /** The MDL node whose editor bones show as selected. */
  private selectedBoneSource: OdysseyModelNode | undefined;
  /** Posed by an update since the last prepareFrame (matrices and skins are behind). */
  private posedSinceFrame = true;
  /**
   * Pose once per drawn frame rather than every update: the game ticks
   * faster than it presents, so updates only advance clips (and fire their
   * events) and flushPoses() poses the models that asked, before the frame.
   * Models their owner animates (dialog cameras, minigame parts) still pose
   * on every update: their owners read the pose straight after.
   */
  static deferPoses = false;
  private static readonly owed = new Set<GpuOdysseyModel>();
  private poseOwed = false;
  /** Time the world loops have to catch up on at the owed pose. */
  private owedLoopDelta = 0;
  /**
   * Least seconds between deferred poses (0: every drawn frame). A distant
   * creature poses at a lower rate; its clips, events and sounds still
   * advance every update, only the drawn pose updates less often.
   * Attachments follow their parent's.
   */
  poseInterval = 0;
  /** Seconds of drawn frames since this model last posed while it waited on {@link poseInterval}. */
  private poseWait = 0;
  /** Frame time prepareFrame held back while the pose waited, for the danglies and trails to catch up on. */
  private heldPrepareDelta = 0;
  /** Force Sight is on this frame (the area view sets it before drawing). */
  static forceSightActive = false;
  /** Force Sight glow (creatures): colour, and whether it draws at all. */
  private forceGlow = false;
  private readonly forceGlowColor = new Float32Array(4);
  /** Force Sight draws this model blended at 0.75 alpha (creatures, when not glowing). */
  private nonForceBlending = false;
  /**
   * Whether screen-space reflections may replace this model's envmap.
   * Creatures turn it off: their small, curved, moving parts turn a
   * screen-space reflection into grain.
   */
  private screenReflections = true;
  /** Force Sight state the meshes were last written with (null = never). */
  private forceSightApplied: boolean | null = null;
  private forceSightDirty = false;
  /** Render state of meshes switched to the after-the-scene pass, to restore. */
  private readonly forceSightSaved = new Map<Mesh, { transparent: boolean; blending: Mesh['material']['blending']; depthWrite: boolean }>();

  // --- What game logic reads of an object's model ---------------------------
  /** Bounds the game caches here (computeWorldBounds fills it on request). */
  box = new Box3();
  sphere = new Sphere();
  /** Game context the model was loaded for (menus' 3D views, the module). */
  context: unknown = undefined;
  /** Whether game collision treats this model as solid. */
  hasCollision = false;
  /** Walkmesh the game attached (room / placeable / door). */
  wok?: OdysseyWalkMesh;
  /** Effect models riding on this one, advanced with it. */
  readonly effects: { update(delta: number): void }[] = [];
  /** Flips each update (fog LOD poses every other frame on it). */
  oddFrame = false;
  /** Fade the game asked for (destroy, death, stealth); meshes and emitters draw with it. */
  opacity = 1;
  /** Loader options the game built the model with. */
  options: Record<string, unknown> = {};
  /** Hook fields the game reassigned. */
  private hookOverrides?: Record<string, GpuOdysseyNode | undefined>;
  declare talkdummy?: GpuOdysseyNode;
  declare cutscenedummy?: GpuOdysseyNode;
  declare headhook?: GpuOdysseyNode;
  declare camerahook?: GpuOdysseyNode;
  declare camerahookm?: GpuOdysseyNode;
  declare camerahookf?: GpuOdysseyNode;
  declare freelookhook?: GpuOdysseyNode;
  declare lookathook?: GpuOdysseyNode;
  declare lightsaberhook?: GpuOdysseyNode;
  declare deflecthook?: GpuOdysseyNode;
  declare maskhook?: GpuOdysseyNode;
  declare gogglehook?: GpuOdysseyNode;
  declare rhand?: GpuOdysseyNode;
  declare lhand?: GpuOdysseyNode;
  declare impact?: GpuOdysseyNode;
  declare impact_bolt?: GpuOdysseyNode;
  declare headconjure?: GpuOdysseyNode;
  declare handconjure?: GpuOdysseyNode;
  declare trans?: GpuOdysseyNode;
  declare modelhook?: GpuOdysseyNode;
  declare bullethook0?: GpuOdysseyNode;
  declare bullethook1?: GpuOdysseyNode;
  declare bullethook2?: GpuOdysseyNode;
  declare bullethook3?: GpuOdysseyNode;
  declare gunhook0?: GpuOdysseyNode;
  declare gunhook1?: GpuOdysseyNode;
  declare gunhook2?: GpuOdysseyNode;
  declare gunhook3?: GpuOdysseyNode;

  private constructor(readonly sourceModel: OdysseyModel) {
    super();
    this.name = (sourceModel.geometryHeader?.modelName ?? '').toLowerCase().trim();
    this.names = sourceModel.names ?? [];
    this.animationManager = new OdysseyModelAnimationManager(this);
  }

  /**
   * Build a model from parsed MDL data. Textures stream in afterwards (meshes
   * stay hidden until theirs are bound); `ready` resolves when they have.
   */
  static async create(model: OdysseyModel, textures: GpuTextureCache, options: GpuOdysseyModelOptions = {}): Promise<GpuOdysseyModel> {
    const instance = new GpuOdysseyModel(model);
    options = { ...options, fogged: options.fogged ?? isModelFogged(model), shadowParts: !!options.castShadow && isShadowCastingModel(model) };
    instance.textures = textures;
    instance.buildOptions = options;
    const pending: Promise<void>[] = [];
    if (model.rootNode) instance.add(instance.buildNode(model.rootNode, textures, pending, options));
    instance.indexNodes();
    instance.addAnimations(model.animations ?? []);
    const superModel = (model.modelHeader?.superModelName ?? '').toLowerCase();
    if (superModel && superModel.indexOf('null') === -1) await instance.loadSuperModels(superModel);
    instance.bindSkins();
    await instance.createReferenceObjects(pending);
    instance.ready = Promise.all(pending).then((): void => undefined);
    return instance;
  }

  /**
   * Every Reference node hangs its own instance of the model it names (the
   * Star Forge battle map's fleets), looping 'default' at a slightly random
   * speed from a random start so copies don't play in step.
   */
  private async createReferenceObjects(pending: Promise<void>[]): Promise<void> {
    const depth = this.buildOptions.referenceDepth ?? 0;
    if (depth >= MAX_REFERENCE_DEPTH || !this.textures) return;
    const hooks: { node: GpuOdysseyNode; modelName: string }[] = [];
    this.traverse((node) => {
      const source = (node as GpuOdysseyNode).odysseyModelNode as (OdysseyModelNode & { modelName?: string }) | undefined;
      if (!source || !(source.nodeType & OdysseyModelNodeType.Reference)) return;
      const modelName = (source.modelName ?? '').trim();
      if (modelName && modelName.toLowerCase() !== 'null') hooks.push({ node: node as GpuOdysseyNode, modelName });
    });
    if (!hooks.length) return;
    const options: GpuOdysseyModelOptions = { ...this.buildOptions, referenceDepth: depth + 1 };
    await Promise.all(hooks.map(async ({ node, modelName }) => {
      const source: OdysseyModel | undefined = await MDLLoader.loader.load(modelName).catch((): undefined => undefined);
      if (!source) return;
      const child = await GpuOdysseyModel.create(source, this.textures!, options);
      node.add(child);
      this.attachments.push(child);
      this.references.push(child);
      child.mountedOn = this;
      child.setScreenReflections(this.screenReflections);
      pending.push(child.ready);
      const clip = child.playAnimation('default', true);
      const state = child.animationManager.currentAnimationState as { speed?: number; elapsed?: number; lastTime?: number } | undefined;
      if (clip && state) {
        state.speed = 1 + (Math.floor(Math.random() * 100) - 50) / 1000;
        const start = Math.floor(Math.random() * 100) / 100;
        state.elapsed = state.lastTime = clip.length > 0 ? start % clip.length : 0;
      }
    }));
  }

  /** A model with no nodes or animations (stands in when an MDL is missing). */
  static empty(): GpuOdysseyModel {
    return new GpuOdysseyModel({
      names: [], animations: [], geometryHeader: { modelName: '' }, modelHeader: { superModelName: 'NULL' },
    } as unknown as OdysseyModel);
  }

  /** Resolves when every mesh's textures are bound. */
  ready: Promise<void> = Promise.resolve();

  /**
   * Power a weapon on or off (lightsaber ignition): 'powerup' settling into a
   * looping 'powered', or 'powerdown' then 'off'.
   */
  setPowered(powered: boolean): void {
    if (powered === this.powered) return;
    this.powered = powered;
    const name = (this.getAnimationName() ?? 'off').toLowerCase();
    if (powered) {
      if (name === 'powered') return;
      this.pendingPowered = true;
      if (name !== 'powerup') this.playAnimation('powerup');
      return;
    }
    this.pendingPowered = false;
    if (name === 'powered' || name === 'powerup') this.playAnimation('powerdown');
    else if (name !== 'powerdown') this.playAnimation('off', true);
  }

  /**
   * Advance animation: clips and their events, the head's clips, lip sync,
   * head look and attachments. This is the game's tick; what a drawn frame
   * needs from the pose (world matrices, skin palettes, dangly sway, saber
   * trails, emitters) happens in prepareFrame.
   */
  update(delta: number): void {
    this.posedThisFrame = false;
    for (let i = 0; i < this.effects.length; i++) this.effects[i].update(delta);
    if (this.pendingPowered && (this.getAnimationName() ?? '').toLowerCase() !== 'powerup') {
      this.pendingPowered = false;
      if (this.powered) this.playAnimation('powered', true);
    }
    // Without animateFrame (hidden and not kept posing), clips advance but
    // nothing is posed until it shows.
    const posing = this.animateFrame;
    const defer = posing && GpuOdysseyModel.deferPoses && !this.animatedByOwner;
    if (defer) {
      // Advance only; the pose waits for the frame.
      this.animateFrame = false;
      this.owedLoopDelta += delta;
      if (!this.poseOwed) {
        this.poseOwed = true;
        GpuOdysseyModel.owed.add(this);
      }
    }
    const posingNow = posing && !defer;
    const hturn = posingNow && this.headLook ? this.hturn : undefined;
    // Animation must not blend from last frame's looked pose.
    if (hturn) stripHeadTrackingFromHturn(hturn);
    this.animationManager.update(delta);
    // The head keeps its own clips (facial overlays) on its own nodes.
    const head = this.head;
    if (head) {
      this.playHeadClip(head);
      head.posedThisFrame = false;
      head.animateFrame = posingNow;
      head.animationManager.update(delta);
      head.animateFrame = posing;
      if (head.posedThisFrame) this.skinsDirty = true;
    }
    if (defer) this.animateFrame = true;
    if (posingNow) this.poseLookAndLips(hturn);
    if (this.posedThisFrame) this.posedSinceFrame = true;
    for (const child of this.attachments) {
      child.wind ??= this.wind;
      child.poseInterval = this.poseInterval;
      child.animateFrame = posing;
      child.update(delta);
    }
    this.oddFrame = !this.oddFrame;
  }

  /** Lip sync and head look composed onto the pose just sampled. */
  private poseLookAndLips(hturn: GpuOdysseyNode | undefined): void {
    if (this.lip && LipSyncPlayer.pose(this.lip, this.lipSyncHost())) this.skinsDirty = true;
    if (hturn && applyHeadTrackingToHturn(hturn, this.headLook!.yaw, this.headLook!.pitch)) this.skinsDirty = true;
  }

  /** Pose now if an update deferred it (clips at their current time). */
  flushPose(): void {
    if (!this.poseOwed) return;
    this.poseOwed = false;
    GpuOdysseyModel.owed.delete(this);
    const loopDelta = this.owedLoopDelta;
    this.owedLoopDelta = 0;
    if (!this.bonesInitialized) return;
    const hturn = this.headLook ? this.hturn : undefined;
    if (hturn) stripHeadTrackingFromHturn(hturn);
    this.animationManager.pose(loopDelta);
    const head = this.head;
    if (head) {
      head.posedThisFrame = false;
      head.animationManager.pose(loopDelta);
      if (head.posedThisFrame) this.skinsDirty = true;
    }
    this.poseLookAndLips(hturn);
    if (this.posedThisFrame) this.posedSinceFrame = true;
  }

  /**
   * Force Sight glow for this model (a creature's body and head): drawn as
   * its luminance tinted by the colour, pulsing, blended over the scene.
   */
  setForceGlow(enabled: boolean, r: number, g: number, b: number, a: number): void {
    const c = this.forceGlowColor;
    if (this.forceGlow === enabled && c[0] === r && c[1] === g && c[2] === b && c[3] === a) return;
    this.forceGlow = enabled;
    c[0] = r; c[1] = g; c[2] = b; c[3] = a;
    this.forceSightDirty = true;
  }

  /** Force Sight draws this model blended at 0.75 alpha when it does not glow. */
  setNonForceBlending(enabled: boolean): void {
    if (this.nonForceBlending === enabled) return;
    this.nonForceBlending = enabled;
    this.forceSightDirty = true;
  }

  /** Mesh light settings a red highlight took the place of. */
  private readonly unlitByHighlight = new Map<Mesh, Float32Array>();

  /** Light the model in pure red, whatever light it stands in, or put its own lighting back. */
  setRedHighlight(enabled: boolean): void {
    for (const mesh of this.meshes) {
      const material = mesh.material;
      const saved = this.unlitByHighlight.get(mesh);
      if (enabled === !!saved) continue;
      if (enabled) {
        this.unlitByHighlight.set(mesh, material.params.slice(SELF_ILLUM_AT, HIGHLIGHT_END));
        material.params.fill(0, DIFFUSE_AT, HIGHLIGHT_END);
        material.params.set([1, 0, 0], SELF_ILLUM_AT);
      } else {
        this.unlitByHighlight.delete(mesh);
        material.params.set(saved!.subarray(0, 3), SELF_ILLUM_AT);
        material.params.set(saved!.subarray(DIFFUSE_AT - SELF_ILLUM_AT), DIFFUSE_AT);
      }
      material.markDataChanged();
    }
    for (const child of this.attachments) child.setRedHighlight(enabled);
  }

  /**
   * Let screen-space reflections replace this model's envmap or not; its
   * attachments (equipment, references) follow.
   */
  setScreenReflections(enabled: boolean): void {
    if (this.screenReflections !== enabled) {
      this.screenReflections = enabled;
      this.forceSightDirty = true;
    }
    for (const child of this.attachments) child.setScreenReflections(enabled);
  }

  /**
   * Write the Force Sight flags and glow into every mesh material, and while
   * it is on move glowing / blended meshes into the pass drawn after the
   * scene (premultiplied for the glow, normal blending otherwise).
   */
  private applyForceSight(): void {
    const active = GpuOdysseyModel.forceSightActive;
    this.forceSightApplied = active;
    this.forceSightDirty = false;
    const sight = (this.forceGlow ? 1 : 0) | (this.nonForceBlending ? 2 : 0);
    const after = active && sight !== 0;
    const flags = sight | (this.screenReflections ? 0 : NO_SCREEN_REFLECTIONS_FLAG);
    const blending = this.forceGlow ? 'premultiplied' : 'normal';
    const c = this.forceGlowColor;
    const draw = (mesh: Mesh, flags: number, after: boolean): void => {
      const material = mesh.material;
      const params = material.params;
      if (params[2] !== flags || params[15] !== c[0] || params[16] !== c[1] || params[17] !== c[2] || params[18] !== c[3]) {
        params[2] = flags;
        params[15] = c[0]; params[16] = c[1]; params[17] = c[2]; params[18] = c[3];
        material.markDataChanged();
      }
      const saved = this.forceSightSaved.get(mesh);
      // Holograms keep their own blending, whose shader knows Force Sight.
      if (after && !material.defines.USE_HOLOGRAM) {
        if (!saved) this.forceSightSaved.set(mesh, { transparent: material.transparent, blending: material.blending, depthWrite: material.depthWrite });
        if (!material.transparent || material.blending !== blending) {
          material.transparent = true;
          material.blending = blending;
          material.markStateChanged();
        }
      } else if (saved) {
        this.forceSightSaved.delete(mesh);
        // A fade begun while Force Sight was on keeps the mesh blended.
        const fading = material.opacity < 1;
        material.transparent = saved.transparent || fading;
        material.blending = saved.blending;
        material.depthWrite = fading ? false : saved.depthWrite;
        material.markStateChanged();
      }
    };
    for (const mesh of this.meshes) draw(mesh, flags, after);
    // The energy shell of a glowing creature glows with it; any other only turns grey.
    for (const shell of this.shieldShells) {
      // Its texture settles its blending as it loads.
      if (shell.material.visible) draw(shell, this.forceGlow ? 1 : 0, active && this.forceGlow);
      else this.forceSightDirty = true;
    }
  }

  /**
   * Pose every model whose updates deferred it, before a frame is drawn.
   * `elapsed` is the frame's time in seconds since the last: a model with a
   * {@link poseInterval} stays owed until that much has passed.
   */
  static flushPoses(elapsed = 0): void {
    for (const model of GpuOdysseyModel.owed) {
      if (model.poseInterval > 0) {
        model.poseWait += elapsed;
        // A little slack, so a 1/30 s interval poses every other 60 Hz frame.
        if (model.poseWait + 1e-3 < model.poseInterval) continue;
        model.poseWait = 0;
      }
      model.flushPose();
    }
  }

  /**
   * Bring a drawn frame up to date with the pose: world matrices, skin
   * palettes, dangly sway and saber trails (when posing, or posed since the
   * last frame), and emitters, for this model and its attachments.
   */
  prepareFrame(delta: number): void {
    if (this.forceSightDirty || this.forceSightApplied !== GpuOdysseyModel.forceSightActive) this.applyForceSight();
    if (this.buildOptions.bones) this.placeEditorBones();
    if (this.saberTrailsStale) this.resetSaberTrails();
    // A pose held back by poseInterval leaves the matrices, skins, sway and
    // trails as they were until it lands; the time is made up then.
    const held = this.poseOwed && !this.posedSinceFrame;
    if (held) {
      this.heldPrepareDelta += delta;
      // It may still have moved as a whole, carrying its lights and emitters.
      if (this.isWorldStale()) this.settleMatrixWorld();
    } else if (this.animateFrame || this.posedSinceFrame) {
      const step = delta + this.heldPrepareDelta;
      this.heldPrepareDelta = 0;
      this.posedSinceFrame = false;
      if (this.worldVisibleOnly) this.updateVisibleMatrixWorld();
      else this.settleMatrixWorld();
      if (this.skinsDirty) this.updateSkins();
      if (this.danglies.length) this.updateDanglies(step);
      if (this.saberTrails.length) this.updateSaberTrails(step);
    }
    this.syncMeshDistortion();
    if (this.emitters.length) {
      const distorting = this.isForceDistortionActive();
      for (const { node, emitter, reference } of this.emitters) {
        const material = emitter.mesh.material;
        if (material.distortionMask !== distorting) {
          material.distortionMask = distorting;
          material.markStateChanged();
        }
        const target = this.emitterTarget ?? reference;
        // One a hidden room keeps back waits as it is.
        if (!emitter.mesh.visible) continue;
        emitter.update(delta, node.matrixWorld, target ? target.matrixWorld : null, this.opacity, this.matrixWorld);
      }
    }
    for (const child of this.attachments) child.prepareFrame(delta);
    for (const rider of this.riders) rider.prepareFrame(delta);
  }

  /**
   * The view drew a frame without this model (out of view). Its saber trails
   * lost track of the blade, so they start over when it is drawn again rather
   * than joining an old pose to the new one.
   */
  skipFrame(): void {
    this.saberTrailsStale = this.saberTrails.length > 0;
    for (const child of this.attachments) child.skipFrame();
    for (const rider of this.riders) rider.skipFrame();
  }

  /**
   * Hang a model its owner animates on one of this model's nodes (the MDL
   * hook name, else the node name; the model root for '' or a missing node).
   * It draws and prepares with this model and leaves when disposed.
   */
  mount(node: string, child: GpuOdysseyModel): GpuOdysseyNode | GpuOdysseyModel {
    child.unmount();
    const parent = (node ? this.findNode(node) : undefined) ?? this;
    parent.add(child);
    this.riders.push(child);
    child.mountedOn = this;
    return parent;
  }

  /** Leave the model this one rides on or is attached to. */
  unmount(): void {
    const host = this.mountedOn;
    if (!host) return;
    this.mountedOn = null;
    const rider = host.riders.indexOf(this);
    if (rider >= 0) host.riders.splice(rider, 1);
    const attached = host.attachments.indexOf(this);
    if (attached >= 0) host.attachments.splice(attached, 1);
  }

  /**
   * Attach a head model under this body's headhook. The head's nodes join this
   * model's tables (the body's animations drive them); head meshes whose
   * parent bone also exists on the body hang from the body's bone; where both
   * MDLs carry the same bone names, the head's bones win (except the
   * headhook's own ancestors) and body-only attachments move onto them.
   * Head skins stay bound to the head's GatherBones order.
   */
  attachHead(head: GpuOdysseyModel): boolean {
    const headhook = this.nodes.get('headhook');
    const root = head.children[0] as GpuOdysseyNode | undefined;
    if (!headhook || !root || this.head) return false;

    // The head's own GatherBones order, taken before any of its meshes move.
    const headDfs = buildGatherBonesDfsOrder<GpuOdysseyNode>(root, head.names.map((n) => (n ?? '').toLowerCase())).dfsNodes;
    const moves: [GpuOdysseyNode, GpuOdysseyNode][] = [];
    root.traverse((object) => {
      if (object === root || !(object instanceof GpuOdysseyNode)) return;
      if (!this.nodes.has(object.name)) this.nodes.set(object.name, object);
      if (!object.mesh) return;
      const target = this.nodes.get(object.parent?.name ?? '');
      if (target && target !== object.parent) moves.push([object, target]);
    });
    root.traverse((object) => { this.headNodes.add(object as unknown as IAnimatedNode); });
    for (const [node, target] of moves) target.add(node);
    headhook.add(root);

    const ancestors = collectHeadhookAncestorNames(headhook);
    const replaced = preferHeadBonesForNameCollisions(
      { nodes: this.nodes, nodesById: this.nodesById, dfsNodes: [] as GpuOdysseyNode[] },
      headDfs,
      ancestors,
    );
    // The head's copies of the headhook's ancestors (rootdummy, torso_g...) sit
    // between the headhook and its neck: they stay at rest, or the head's own
    // full-body clips (overlays such as diveroll) would move the torso twice
    // and leave the head sunk into the collar once they end.
    const pinned = new Set<IAnimatedNode>();
    for (const name of ancestors) {
      const copy = head.nodes.get(name);
      if (copy && copy !== root && this.nodes.get(name) !== copy) pinned.add(copy);
    }
    head.pinnedNodes = pinned.size ? pinned : null;
    head.animationManager.invalidateBoundAnimations();
    // Body skins bound to a replaced bone follow the head's bone instead.
    for (const binding of this.skins) {
      for (let slot = 0; slot < binding.bones.length; slot++) {
        const swap = replaced.get(binding.bones[slot] as GpuOdysseyNode);
        if (swap) binding.bones[slot] = swap;
      }
    }
    for (const binding of head.skins) this.skins.push(binding);
    head.skins.length = 0;
    for (const binding of head.danglies) this.danglies.push(binding);
    head.danglies.length = 0;
    for (const light of head.lights) this.lights.push(light);
    head.lights.length = 0;
    for (const mesh of head.meshes) this.meshes.push(mesh);
    this.forceSightDirty = true;
    this.hturn = head.nodes.get('hturn_g') ?? this.hturn;
    this.head = head;
    this.ready = Promise.all([this.ready, head.ready]).then((): void => undefined);
    this.animationManager.invalidateBoundAnimations();
    this.skinsDirty = true;
    return true;
  }

  /**
   * Hang another model (weapon, helmet) on a hook node; it animates on its
   * own, updated with this model. `owner` picks whose hook (the attached
   * head's gogglehook rather than a body node of the same name).
   */
  attachToHook(hook: string, child: GpuOdysseyModel, owner: GpuOdysseyModel = this): boolean {
    const node = owner.findNode(hook);
    if (!node) return false;
    if (child.mountedOn && child.mountedOn !== this) child.unmount();
    node.add(child);
    if (!this.attachments.includes(child)) this.attachments.push(child);
    child.mountedOn = this;
    // A weapon drawn (or loaded) in stealth ripples like the hand holding it.
    child.setDistortion(this.distortion);
    child.setScreenReflections(this.screenReflections);
    return true;
  }

  detachFromHook(child: GpuOdysseyModel): void {
    const index = this.attachments.indexOf(child);
    if (index >= 0) this.attachments.splice(index, 1);
    if (child.mountedOn === this) child.mountedOn = null;
    child.setDistortion(false);
    child.removeFromParent();
  }

  /** An attached head speaks with its own 'talk' shapes on its own bones; the body's may be another face's. */
  private lipSyncHost(): LipSyncModelHost {
    const { nodes, animationMap } = this.head?.animationMap.has('talk') ? this.head : this;
    if (this.lipHost?.animationMap !== animationMap) this.lipHost = { nodes, animationMap };
    return this.lipHost;
  }

  /** Turn the head toward a look target (yaw / pitch relative to the body); null stops. */
  setHeadLook(yaw: number, pitch: number): void {
    if (!this.headLook) this.headLook = { yaw, pitch };
    else { this.headLook.yaw = yaw; this.headLook.pitch = pitch; }
  }

  clearHeadLook(): void {
    if (this.headLook && this.hturn) applyHeadTrackingToHturn(this.hturn, 0, 0);
    this.headLook = null;
  }

  /**
   * Start an animation by name or index; returns the clip, or undefined if the
   * model lacks it. At a negative speed it runs from its last frame to its first.
   */
  /** @param startAt how far through the clip to begin, from 0 to 1 (clips played forwards) */
  playAnimation(animation: OdysseyModelAnimation | string | number, loop = false, speed = 1, startAt = 0): OdysseyModelAnimation | undefined {
    const clip = this.resolveAnimation(animation);
    if (!clip) return undefined;
    const start = speed < 0 ? clip.length : clip.length * startAt;
    // Events before the start don't fire until the clip comes round to them.
    let lastEvent = -1;
    if (speed >= 0 && start > 0) while (clip.events?.[lastEvent + 1]?.length <= start) lastEvent++;
    const state = { loop, cFrame: 0, elapsed: start, lastTime: start, delta: 0, lastEvent, events: [] as unknown[], speed };
    this.animationManager.playAnimation(clip, loop ? AuroraAnimationFlag.LOOPING : AuroraAnimationFlag.FIRE_FORGET, state as never);
    // The game reads the clip's animations.2da row (flags, looping) off the state.
    const current = this.animationManager.currentAnimation;
    const rows = current ? TwoDAManager.datatables.get('animations')?.rows : undefined;
    if (rows) {
      for (let i = 0, len = rows.length; i < len; i++) {
        if (rows[i].name === current!.name) { this.animationManager.currentAnimationState.animation = rows[i]; break; }
      }
    }
    return clip;
  }

  stopAnimation(): void {
    this.animationManager.stopAnimation();
  }

  /**
   * A head with its own version of the body's current clip plays that on its
   * own nodes (a companion's blinking and jaw while standing idle). Without
   * one, the body's clip drives the head.
   */
  private playHeadClip(head: GpuOdysseyModel): void {
    const base = this.animationManager.getActiveBaseRun();
    const name = base?.animation?.name ?? '';
    const clip = head.ownClips.has(name) ? head.animationMap.get(name) : undefined;
    const playing = head.animationManager.getActiveBaseRun();
    if (!base || !clip) {
      if (playing) head.animationManager.clearBaseRuns(true);
      return;
    }
    if (playing?.animation !== clip) head.playAnimation(clip, isLoopingRun(base), base.state.speed ?? 1);
    else playing.state.speed = base.state.speed;
  }

  /** How far a clip moves a node: the attached head's own size on its nodes, else the body's. */
  positionScaleFor(animation: OdysseyModelAnimation, node: IAnimatedNode | undefined): number {
    if (this.head && node && this.headNodes.has(node)) return this.head.animationMap.get(animation.name)?.positionScale ?? 1;
    return animation.positionScale;
  }

  /** Name of the newest overlay clip on this model, if any. */
  getOverlayName(): string | undefined {
    return this.animationManager.overlayAnimation?.name;
  }

  /**
   * Play an overlay (gesture, talk) on this model and its head; each plays it
   * if it has the clip. Returns whether either did.
   */
  playOverlay(name: string, loop: boolean, flags = AuroraAnimationFlag.OVERLAY_SLOT): boolean {
    let played = false;
    for (const target of this.head ? [this, this.head] : [this]) {
      const clip = target.resolveAnimation(name);
      if (!clip) continue;
      let f = flags | AuroraAnimationFlag.OVERLAY_SLOT;
      f |= loop ? AuroraAnimationFlag.LOOPING : AuroraAnimationFlag.FIRE_FORGET;
      const state = { loop, cFrame: 0, elapsed: 0, lastTime: 0, delta: 0, lastEvent: -1, events: [] as unknown[], speed: 1 };
      target.animationManager.playOverlayAnimation(clip, f, state as never);
      played = true;
    }
    return played;
  }

  stopOverlay(stopFlag = AuroraAnimationFlag.OVERLAY_STOP): void {
    this.animationManager.stopOverlayAnimation(stopFlag);
    this.head?.animationManager.stopOverlayAnimation(stopFlag);
  }

  getAnimationName(): string | undefined {
    return this.animationManager.currentAnimation?.name;
  }

  /** 'detonate' fires every explosion emitter of the model; other events go to game logic as 'playEvent'. */
  playEvent(name: string): void {
    if (name !== 'detonate') {
      this.dispatchEvent({ type: 'playEvent', event: name } as never);
      return;
    }
    for (const { emitter } of this.emitters) {
      if (emitter.control.updateMode === 'Explosion') emitter.control.detonate();
    }
  }

  /** Turn distortion on or off for this model and the models hung on it (weapons). */
  setDistortion(on: boolean): void {
    this.distortion = on;
    for (const child of this.attachments) child.setDistortion(on);
  }

  /** Meshes (body and head) draw only into the distortion mask while the flag is set. */
  private syncMeshDistortion(): void {
    const on = this.distortion;
    if (!on && !this.meshDistortion) return;
    this.meshDistortion = on;
    for (const mesh of this.meshes) {
      const material = mesh.material;
      if (material.distortionMask === on) continue;
      material.distortionMask = on;
      material.markStateChanged();
    }
  }

  /** Emitters draw as distortion masks: the distortion flag, or a TILE-class model. */
  isForceDistortionActive(): boolean {
    if (this.distortion) return true;
    const classification = Number(this.sourceModel.modelHeader?.classification ?? 0);
    return (classification & OdysseyModelClass.TILE) !== 0;
  }

  /**
   * The model's scene is about to be drawn for the first time: its emitters
   * (and its attachments') that have not run yet start with their smoke and
   * flames already full.
   */
  warmEmitters(): void {
    for (const { emitter } of this.emitters) emitter.warm();
    for (const child of this.attachments) child.warmEmitters();
    for (const rider of this.riders) rider.warmEmitters();
    this.head?.warmEmitters();
  }

  /** Stop simulating this model's emitters (and its attachments'); call when it is removed. */
  disposeEmitters(): void {
    for (const { emitter } of this.emitters) emitter.dispose();
    this.emitters.length = 0;
    for (const child of this.attachments) child.disposeEmitters();
    for (const rider of this.riders) rider.disposeEmitters();
    this.head?.disposeEmitters();
  }

  /** Transforms everywhere; material controllers on meshes; light and emitter controllers where they exist. */
  appliesControllerKind(kind: BoundControllerKind, node: IAnimatedNode | undefined): boolean {
    if (node && this.stillNodes?.has(node)) return false;
    if (isTransformKind(kind)) return !(node && this.pinnedNodes?.has(node));
    if (kind === BoundControllerKind.Material) return !!node?.animatedMaterial;
    if (kind === BoundControllerKind.Light) return !!node?.light;
    if (kind === BoundControllerKind.Emitter) return !!node?.emitter;
    return false;
  }

  /** Let the clips move only the nodes `moves` picks; the rest stay as they were placed. */
  holdStill(moves: (source: OdysseyModelNode) => boolean): void {
    const still = new Set<IAnimatedNode>();
    this.traverse((object) => {
      const source = (object as GpuOdysseyNode).odysseyModelNode;
      if (object !== this && source && !moves(source)) still.add(object as GpuOdysseyNode);
    });
    this.stillNodes = still.size ? still : null;
    this.animationManager.invalidateBoundAnimations();
  }

  /** Rank this model's lights against the scene's others: the lowest number is kept first. */
  setLightPriority(priority: number): void {
    for (const light of this.lights) light.priority = priority;
  }

  /**
   * Show a bumped-out force shield shell with this texture over every skinned
   * mesh (head and attachments included), or remove it with ''.
   */
  setForceShield(texture: string): void {
    if (texture !== this.shieldTexture) {
      this.shieldTexture = texture;
      for (const shell of this.shieldShells) {
        shell.parent?.remove(shell);
        this.forceSightSaved.delete(shell);
      }
      this.shieldShells.length = 0;
      this.forceSightDirty = true;
      if (texture && this.textures) {
        for (const mesh of this.meshes) {
          const parent = mesh.parent;
          const source = mesh.userData.odysseyModelNode as OdysseyModelNode | undefined;
          if (!parent || ((source?.nodeType ?? 0) & OdysseyModelNodeType.Saber) === OdysseyModelNodeType.Saber) continue;
          const shell = buildForceShieldMesh(mesh, texture, this.textures);
          shell.lights = mesh.lights;
          shell.order = mesh.order;
          // Over the body it covers.
          shell.sortBias = 1e-3;
          parent.add(shell);
          this.shieldShells.push(shell);
        }
      }
    }
    for (const child of this.attachments) child.setForceShield(texture);
  }

  /**
   * setLights with a list the caller reuses: copied, and only when it differs
   * from the last one, so most frames hand the meshes the list they have.
   */
  setLightList(indices: readonly number[]): void {
    const own = this.lightList;
    let same = own.length === indices.length;
    for (let i = 0; same && i < own.length; i++) same = own[i] === indices[i];
    // A new array: the light buffer knows lists by their array.
    if (!same) this.lightList = indices.slice();
    this.setLights(indices.length ? this.lightList : null);
  }

  private lightList: number[] = [];

  /** Point every mesh of this model, its head and its attachments at these renderer light indices. */
  /** Whether the model, and what it carries, casts shadows this frame. */
  setShadowCasting(on: boolean): void {
    for (const mesh of this.shadowMeshes) mesh.castShadow = on;
    for (const child of this.attachments) child.setShadowCasting(on);
    for (const rider of this.riders) rider.setShadowCasting(on);
  }

  setLights(indices: number[] | null): void {
    const meshes = this.meshes;
    for (let i = 0; i < meshes.length; i++) if (meshes[i].lights !== indices) meshes[i].lights = indices;
    for (const { emitter } of this.emitters) emitter.setLights(indices);
    for (const child of this.attachments) child.setLights(indices);
    for (const rider of this.riders) rider.setLights(indices);
  }

  /** Whether the model, or one it carries, has lights or particles that show beyond its own meshes. */
  get shinesOffScreen(): boolean {
    return this.emitters.length > 0 || this.lights.some((light) => light.affectsDynamicObjects) || this.attachments.some((child) => child.shinesOffScreen);
  }

  onNodesPosed(): void {
    this.skinsDirty = true;
  }

  get modelHeader(): OdysseyModel['modelHeader'] { return this.sourceModel.modelHeader; }
  get geometryHeader(): OdysseyModel['geometryHeader'] { return this.sourceModel.geometryHeader; }
  /** The MDL header's fogged flag: false for models drawn without area fog (skyboxes). */
  get affectedByFog(): boolean { return isModelFogged(this.sourceModel); }
  /** The game's names for animations / animationMap. */
  get odysseyAnimations(): OdysseyModelAnimation[] { return this.animations; }
  get odysseyAnimationMap(): Map<string, OdysseyModelAnimation> { return this.animationMap; }
  get attachedHead(): GpuOdysseyModel | null { return this.head ?? null; }
  /** The head-turn bone (the attached head's once there is one). */
  get hturn_g(): GpuOdysseyNode | undefined { return this.hturn ?? this.nodes.get('hturn_g'); }
  set hturn_g(node: GpuOdysseyNode | undefined) { this.hturn = node; }

  /**
   * Fade every mesh (an attached head's too) and the emitters by `opacity`,
   * and with them the models hung on this one (weapons, effects). A lit
   * blade stays bright.
   */
  setOpacity(opacity: number): void {
    this.opacity = opacity;
    for (const child of this.attachments) child.setOpacity(opacity);
    for (const rider of this.riders) rider.setOpacity(opacity);
    for (const mesh of this.meshes) {
      if (isBlade(mesh)) continue;
      if (mesh.order) mesh.order.fade = opacity;
      const alpha = meshAlpha(mesh.material);
      if (alpha.fade === opacity) continue;
      alpha.fade = opacity;
      applyMeshAlpha(mesh.material, alpha);
    }
  }

  /** Node matrices recompose only when their transform changes, so freezing is a no-op. */
  disableMatrixUpdate(): void {}
  enableMatrixUpdate(): void {}
  /** Skins bind at load; kept for callers that rebind after reparenting. */
  buildSkeleton(): void {}
  ensureNodesById(): void {}

  /**
   * Resolve a node the way MDL hooks resolve: the engine hook field, then the
   * lowercased node name, then the name as given. A list tries each in order.
   */
  findNode(name: ModelNodeName): GpuOdysseyNode | undefined {
    if (typeof name !== 'string') {
      for (const each of name) {
        const node = this.findNode(each);
        if (node) return node;
      }
      return undefined;
    }
    if (!name) return undefined;
    const key = name.toLowerCase();
    if (key === 'hturn_g') return this.hturn_g;
    return this.hookOverrides?.[key] ?? this.nodes.get(key) ?? this.nodes.get(name);
  }

  hasNode(name: ModelNodeName): boolean {
    return !!this.findNode(name);
  }

  getNodeWorldPosition(name: ModelNodeName, out: Vector3): boolean {
    const node = this.findNode(name);
    if (!node) return false;
    node.updateWorldMatrix(true, false);
    out.setFromMatrixPosition(node.matrixWorld);
    return true;
  }

  getNodeWorldPose(name: ModelNodeName, outPosition: Vector3, outQuaternion: Quaternion): boolean {
    const node = this.findNode(name);
    if (!node) return false;
    node.updateWorldMatrix(true, false);
    node.matrixWorld.decompose(outPosition, outQuaternion, _poseScale);
    return true;
  }

  getNodeWorldMatrix(name: ModelNodeName, out: Matrix4): boolean {
    const node = this.findNode(name);
    if (!node) return false;
    node.updateWorldMatrix(true, false);
    out.copy(node.matrixWorld);
    return true;
  }

  /** World bounds of the model's meshes (skins at rest), written into `out`. */
  computeWorldBounds(out: Box3): Box3 {
    this.updateWorldMatrix(true, true);
    return out.setFromObject(this as never);
  }

  /** The MDL root node. */
  getRootOdysseyNode(): GpuOdysseyNode | undefined {
    for (const child of this.children) if ((child as GpuOdysseyNode).odysseyModelNode) return child as GpuOdysseyNode;
    return undefined;
  }

  /** traverse, skipping the subtree under the node named `ignoreName`. */
  traverseIgnore(ignoreName: string, callback: (node: Node) => void): void {
    const walk = (node: Node): void => {
      if (node.name === ignoreName) return;
      callback(node);
      for (const child of node.children) walk(child);
    };
    walk(this);
  }

  /**
   * Play an overlay clip carrying the game's animations.2da row (gestures,
   * talk) on this model only.
   */
  playOverlayAnimation(animation: OdysseyModelAnimation | string | number, data?: { looping?: unknown }, flags?: number): void {
    const clip = this.resolveAnimation(animation);
    if (!clip) return;
    const loop = !!data?.looping;
    const state = { loop, cFrame: 0, elapsed: 0, lastTime: 0, delta: 0, lastEvent: -1, events: [] as unknown[], animation: data };
    let f = typeof flags === 'number' ? flags : AuroraAnimationFlag.OVERLAY_SLOT;
    if (!(f & AuroraAnimationFlag.OVERLAY_SLOT) && !(f & AuroraAnimationFlag.ADDITIVE_GESTURE)) f |= AuroraAnimationFlag.OVERLAY_SLOT;
    if (loop) f |= AuroraAnimationFlag.LOOPING;
    else if (!(f & AuroraAnimationFlag.FIRE_FORGET) && !(f & AuroraAnimationFlag.ADDITIVE_GESTURE)) f |= AuroraAnimationFlag.FIRE_FORGET;
    this.animationManager.playOverlayAnimation(clip, f, state as never);
  }

  /** Stop drawing and simulating: emitters and texture animations stop and the model leaves its parent. */
  dispose(): void {
    this.poseOwed = false;
    GpuOdysseyModel.owed.delete(this);
    this.disposeEmitters();
    this.releaseMaterials();
    this.unmount();
    this.removeFromParent();
    delete this.userData.remount;
  }

  /** Stop the texture cache animating this model's materials (and its reference models'). */
  releaseMaterials(): void {
    if (this.textures) {
      for (const mesh of this.meshes) this.textures.release?.(mesh.material);
    }
    for (const child of this.references) child.releaseMaterials();
  }

  /**
   * playAnimation for a clip the model may lack: both games then play the
   * "default" clip of the last model in the supermodel chain, if it has one.
   */
  playAnimationOrDefault(name: string, loop = false, speed = 1): OdysseyModelAnimation | undefined {
    const played = this.playAnimation(name, loop, speed);
    if (played) return played;
    const end = this.chainEnd ?? this.sourceModel;
    const fallback = end.animations?.some((clip) => (clip.name ?? '').toLowerCase() === 'default');
    return fallback ? this.playAnimation('default', loop, speed) : undefined;
  }

  resolveAnimation(animation: OdysseyModelAnimation | string | number): OdysseyModelAnimation | undefined {
    if (typeof animation === 'number') return this.animations[animation];
    if (typeof animation === 'string') return this.animationMap.get(animation.toLowerCase().trim());
    return animation;
  }

  private buildNode(source: OdysseyModelNode, textures: GpuTextureCache, pending: Promise<void>[], options: GpuOdysseyModelOptions): GpuOdysseyNode {
    const node = new GpuOdysseyNode(source);
    const emitter = this.buildNodeContent(node, source, textures, pending, options);
    let reference: GpuOdysseyNode | null = null;
    for (const child of source.children ?? []) {
      const built = this.buildNode(child, textures, pending, options);
      if (!reference && (child.nodeType & OdysseyModelNodeType.Reference)) reference = built;
      node.add(built);
    }
    // An emitter's reference child (omenref) is where its lightning and point-to-point particles end.
    if (emitter) this.emitters.push({ node, emitter, reference });
    return node;
  }

  /** The node's own mesh, emitter and light (not its children); returns the emitter, if any. */
  private buildNodeContent(node: GpuOdysseyNode, source: OdysseyModelNode, textures: GpuTextureCache, pending: Promise<void>[], options: GpuOdysseyModelOptions): GpuEmitterHandle | null {
    const type = source.nodeType;
    const isMesh = (type & OdysseyModelNodeType.Mesh) !== 0
      && (type & OdysseyModelNodeType.AABB) === 0
      && (source as OdysseyModelNodeMesh).flagRender;
    if (isMesh) {
      const mesh = (type & OdysseyModelNodeType.Skin)
        ? buildSkinMesh(source as OdysseyModelNodeSkin, textures, pending, options)
        : (source as OdysseyModelNodeMesh).vertices?.length && (source as OdysseyModelNodeMesh).indices?.length
          ? buildDynamicMesh(source as OdysseyModelNodeMesh, textures, pending, options)
          : null;
      // A room's own parts are plain scenery.
      if (mesh && !options.roomObjects) mesh.order = (type & OdysseyModelNodeType.Saber) ? BLADE_ORDER : this.drawOrder();
      if (mesh && (type & OdysseyModelNodeType.Dangly)) this.addDangly(mesh, source as OdysseyModelNodeDangly);
      if (mesh && (type & OdysseyModelNodeType.Saber)) this.addSaberTrail(mesh, source as OdysseyModelNodeMesh);
      if (mesh) {
        this.meshes.push(mesh);
        mesh.userData.odysseyModelNode = source;
        node.add(mesh);
        node.mesh = mesh;
        node.animatedMaterial = new GpuAnimatedMaterial(mesh);
      }
    }
    if (!node.mesh && options.shadowParts && castsPartShadow(source)) {
      const mesh = buildShadowMesh(source as OdysseyModelNodeMesh);
      if (mesh) node.add(mesh);
      node.shadowMesh = mesh ?? undefined;
    }
    const caster = node.shadowMesh ?? (node.mesh?.castShadow ? node.mesh : undefined);
    if (caster) this.shadowMeshes.push(caster);
    if (!isMesh && options.hiddenMeshes && (type & OdysseyModelNodeType.Mesh)
      && !(type & (OdysseyModelNodeType.AABB | OdysseyModelNodeType.Skin))) {
      const mesh = buildHiddenMesh(source as OdysseyModelNodeMesh);
      if (mesh) {
        mesh.userData.odysseyModelNode = source;
        node.add(mesh);
        node.mesh = mesh;
      }
    }
    if ((type & OdysseyModelNodeType.AABB) && options.aabbMeshes) {
      const mesh = buildAabbMesh(source as unknown as AabbNodeFaces);
      if (mesh) {
        mesh.userData.odysseyModelNode = source;
        node.add(mesh);
        node.mesh = mesh;
      }
    }
    const emitter = (type & OdysseyModelNodeType.Emitter) && options.particles && supportsGpuEmitter(source as OdysseyModelNodeEmitter)
      ? createGpuEmitter(options.particles, source as OdysseyModelNodeEmitter, textures, pending, { fogged: options.fogged })
      : null;
    if (emitter) {
      emitter.order.group = options.roomObjects ? null : this;
      node.add(emitter.mesh);
      node.emitter = emitter.control;
    }
    if (type & OdysseyModelNodeType.Light) {
      node.light = new GpuOdysseyLight(node, source as OdysseyModelNodeLight);
      this.lights.push(node.light);
    }
    return emitter;
  }

  /** Take down what buildNodeContent made for `node`: its mesh (with its dangly, trail and skin bindings), emitter and light. */
  private clearNodeContent(node: GpuOdysseyNode): void {
    const mesh = node.mesh;
    removeWhere(this.shadowMeshes, (m) => m === mesh || m === node.shadowMesh);
    if (node.shadowMesh) node.remove(node.shadowMesh);
    node.shadowMesh = undefined;
    if (mesh) {
      removeWhere(this.meshes, (m) => m === mesh);
      removeWhere(this.danglies, (d) => d.mesh === mesh);
      removeWhere(this.saberTrails, (t) => t.blade === mesh);
      removeWhere(this.skins, (s) => s.mesh === mesh);
      node.remove(mesh);
      node.mesh = undefined;
      node.animatedMaterial = undefined;
    }
    const index = this.emitters.findIndex((e) => e.node === node);
    if (index >= 0) {
      const { emitter } = this.emitters[index];
      emitter.dispose();
      node.remove(emitter.mesh);
      this.emitters.splice(index, 1);
      node.emitter = undefined;
    }
    if (node.light) {
      const light = node.light;
      removeWhere(this.lights, (l) => l === light);
      node.light = undefined;
    }
  }

  /** The node built from the MDL node with `uuid`. */
  findNodeBySourceUUID(uuid: string | undefined): GpuOdysseyNode | undefined {
    if (!uuid) return undefined;
    let found: GpuOdysseyNode | undefined;
    this.traverse((object) => {
      if (!found && (object as GpuOdysseyNode).odysseyModelNode?.uuid === uuid) found = object as GpuOdysseyNode;
    });
    return found;
  }

  /** Put the node's local transform back to its (edited) MDL node's. */
  syncNodeTransform(node: GpuOdysseyNode): boolean {
    const source = node.odysseyModelNode;
    if (!source) return false;
    node.position.set(source.position.x, source.position.y, source.position.z);
    node.quaternion.set(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    this.animationManager.markNodeTransformDirty(node);
    node.updateMatrixWorld(true);
    this.posedThisFrame = true;
    this.skinsDirty = true;
    return true;
  }

  /**
   * Rebuild the node's mesh, emitter and light from its (edited) MDL node,
   * keeping its children. Skins rebind; `ready` covers the new textures.
   * With `keepSkinBones` (the MDL node is unchanged) a skin keeps the bones it
   * was bound to: an attached head's skins are bound in the head's own bone
   * order, which binding again from this body's skeleton would lose.
   */
  rebuildNode(node: GpuOdysseyNode, keepSkinBones = false, options: GpuOdysseyModelOptions = this.buildOptions): boolean {
    const source = node.odysseyModelNode;
    const textures = this.textures;
    if (!source || !textures) return false;
    const previous = this.skins.find((s) => s.mesh === node.mesh);
    const hadSkin = !!previous;
    this.clearNodeContent(node);
    node.controllers = source.controllers;
    node.position.set(source.position.x, source.position.y, source.position.z);
    node.quaternion.set(source.quaternion.x, source.quaternion.y, source.quaternion.z, source.quaternion.w);
    const pending: Promise<void>[] = [];
    const emitter = this.buildNodeContent(node, source, textures, pending, options);
    if (emitter) {
      const reference = node.children.find((child) => ((child as GpuOdysseyNode).odysseyModelNode?.nodeType ?? 0) & OdysseyModelNodeType.Reference);
      this.emitters.push({ node, emitter, reference: (reference as GpuOdysseyNode | undefined) ?? null });
    }
    const mesh = node.mesh;
    if (keepSkinBones && previous && mesh?.skin) {
      const restSphere = (mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere()).clone();
      this.skins.push({ ...previous, mesh, owner: mesh.parent!, restSphere });
      this.skinsDirty = true;
    } else if (hadSkin || mesh?.skin) {
      this.skins.length = 0;
      this.bindSkins();
    }
    node.updateMatrixWorld(true);
    this.editorBonesDirty = true;
    this.ready = Promise.all([this.ready, ...pending]).then((): void => undefined);
    return true;
  }

  /**
   * Joints an editor bone is drawn from: every node under the root without a
   * drawn mesh, light, emitter, reference or walkmesh of its own.
   */
  private isBoneJoint(node: GpuOdysseyNode): boolean {
    const source = node.odysseyModelNode;
    if (!source || source === this.sourceModel.rootNode) return false;
    const type = source.nodeType;
    if (type & (OdysseyModelNodeType.Light | OdysseyModelNodeType.Emitter | OdysseyModelNodeType.Reference | OdysseyModelNodeType.AABB)) return false;
    return !(type & OdysseyModelNodeType.Mesh) || !(source as OdysseyModelNodeMesh).flagRender;
  }

  /** This model's own nodes (not those of models hung on it). */
  private ownChildNodes(node: GpuOdysseyNode): GpuOdysseyNode[] {
    return node.children.filter((child): child is GpuOdysseyNode =>
      child instanceof GpuOdysseyNode && !(child instanceof GpuOdysseyModel) && !!child.odysseyModelNode);
  }

  /** Build the editor bones again for the current node tree. */
  private buildEditorBones(): void {
    for (const bone of this.editorBones) bone.mesh.removeFromParent();
    this.editorBones.length = 0;
    // Each joint's bone targets: a bone runs to each child joint; a node
    // holding many (a flat skeleton's container) or none shows as a marker.
    // A plain dummy with nothing under it is a hook (impact, talkdummy), not a bone.
    const plan: { node: GpuOdysseyNode; parentLength: number; joints: GpuOdysseyNode[] }[] = [];
    const visit = (node: GpuOdysseyNode, parentLength: number) => {
      const children = this.ownChildNodes(node);
      let ownLength = parentLength;
      if (this.isBoneJoint(node)) {
        const joints = children.filter((child) => this.isBoneJoint(child)
          && !(child.odysseyModelNode!.nodeType === OdysseyModelNodeType.Header && !this.ownChildNodes(child).length));
        plan.push({ node, parentLength, joints: joints.length <= MAX_BONE_CHILDREN ? joints : [] });
        ownLength = 0;
      }
      for (const child of children) visit(child, this.isBoneJoint(node) ? child.position.length() : ownLength);
    };
    for (const child of this.ownChildNodes(this)) visit(child, 0);

    // Sizes follow the skeleton's own bones, not the model's bounds: a
    // marker is a fraction of the bones meeting at it, and no bone grows
    // thicker than a typical one.
    const lengths = plan.flatMap((p) => p.joints.map((j) => j.position.length())).filter((l) => l > 1e-4).sort((a, b) => a - b);
    const typical = lengths.length ? lengths[Math.floor(lengths.length / 2)] : Math.max(0.05, (this.sourceModel.modelHeader?.radius || 1) * 0.1);
    for (const { node, parentLength, joints } of plan) {
      const near = [parentLength, ...joints.map((j) => j.position.length())].filter((l) => l > 1e-4);
      const local = near.length ? Math.min(...near) : typical;
      const markerSize = Math.min(typical, local) * 0.12;
      const targets: (GpuOdysseyNode | null)[] = joints.length ? joints : [null];
      for (const child of targets) {
        const mesh = buildBoneMesh(markerSize, !child, typical);
        mesh.userData.odysseyModelNode = node.odysseyModelNode;
        node.add(mesh);
        this.editorBones.push({ joint: node, child, mesh });
      }
    }
    this.editorBonesDirty = false;
  }

  /** Show the editor bones of `source` (an MDL node of this model) as selected, the rest not. */
  selectEditorBone(source: OdysseyModelNode | undefined): void {
    this.selectedBoneSource = source;
    for (const { joint, mesh } of this.editorBones) setBoneSelected(mesh, !!source && joint.odysseyModelNode === source);
  }

  /** Point each editor bone at its child where the pose has it now. */
  private placeEditorBones(): void {
    if (this.editorBonesDirty) {
      this.buildEditorBones();
      this.selectEditorBone(this.selectedBoneSource);
    }
    for (const { mesh, child } of this.editorBones) {
      placeBone(mesh, child);
      mesh.updateMatrixWorld(true);
    }
  }

  /**
   * Move this model (and the models hung on it) onto a new device's texture
   * cache and particle system after the old device was lost: every mesh and
   * emitter node is rebuilt in place, so owners keep the same model, nodes
   * and animation state.
   */
  /** Whether this model was built on (or already moved onto) `textures`. */
  usesTextures(textures: GpuTextureCache): boolean {
    return this.textures === textures;
  }

  rebindDevice(textures: GpuTextureCache, particles: GpuParticleSystem | undefined): void {
    this.textures = textures;
    this.buildOptions = { ...this.buildOptions, particles };
    const owned: GpuOdysseyNode[] = [];
    const visit = (node: Node): void => {
      for (const child of node.children) {
        // Hung models rebuild themselves below.
        if (child instanceof GpuOdysseyModel) continue;
        const gpuNode = child as GpuOdysseyNode;
        if (gpuNode.odysseyModelNode && (gpuNode.mesh || gpuNode.emitter)) owned.push(gpuNode);
        visit(child);
      }
    };
    visit(this);
    // The old particle system went with the device; drop its emitters without touching it.
    for (const entry of this.emitters) entry.node.remove(entry.emitter.mesh);
    this.emitters.length = 0;
    // An attached head's nodes live in this model but build with the head's own options (its texture).
    const head = this.head;
    const headSources = new Set<unknown>();
    if (head) {
      head.textures = textures;
      head.buildOptions = { ...head.buildOptions, particles };
      const collect = (source: { children?: unknown[] } | undefined): void => {
        if (!source) return;
        headSources.add(source);
        for (const child of source.children ?? []) collect(child as { children?: unknown[] });
      };
      collect(head.sourceModel?.rootNode as { children?: unknown[] } | undefined);
    }
    for (const node of owned) {
      node.emitter = undefined;
      const fromHead = !!head && headSources.has(node.odysseyModelNode);
      this.rebuildNode(node, true, fromHead ? head!.buildOptions : this.buildOptions);
    }
    const shield = this.shieldTexture;
    if (shield) { this.setForceShield(''); this.setForceShield(shield); }
    this.forceSightSaved.clear();
    this.forceSightDirty = true;
    this.skinsDirty = true;
    this.posedSinceFrame = true;
    this.animationManager.invalidateBoundAnimations();
    const hung = new Set<GpuOdysseyModel>([...this.attachments, ...this.riders]);
    this.traverse((node) => { if (node !== this && node instanceof GpuOdysseyModel) hung.add(node); });
    for (const model of hung) {
      if (model.textures !== textures) model.rebindDevice(textures, particles);
    }
  }

  /** A fresh build of the same MDL with the textures and options this one was built with. */
  async rebuild(): Promise<GpuOdysseyModel | null> {
    if (!this.textures) return null;
    const rebuilt = await GpuOdysseyModel.create(this.sourceModel, this.textures, this.buildOptions);
    rebuilt.context = this.context;
    rebuilt.animatedByOwner = this.animatedByOwner;
    rebuilt.options = { ...this.options };
    return rebuilt;
  }

  private addDangly(mesh: Mesh, source: OdysseyModelNodeDangly): void {
    const vertices = source.vertices as ArrayLike<number>;
    const count = Math.floor(vertices.length / 3);
    if (count !== mesh.geometry.vertexCount) return;
    const normals = source.normals?.length === vertices.length ? source.normals as ArrayLike<number> : null;
    const rest = mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere();
    mesh.dangly = new Dangly(vertices, normals, danglyWeights(source, count),
      source.danglyDisplacement ?? 0, source.danglyTightness ?? 0, source.danglyPeriod ?? 0, rest);
    this.danglies.push({ mesh, dangly: mesh.dangly, pose: new HeldPose(), lastPosition: new Vector3(), lastQuaternion: new Quaternion(), initialized: false, worldVersion: -1, still: false, inverse: new Quaternion(), windHere: null });
  }

  /**
   * Feed each dangly mesh this frame's motion in its local space: the
   * rotation and origin shift since last frame, and the wind. A mesh that
   * jumped more than 5 units (teleport) snaps back to rest.
   */
  private updateDanglies(delta: number): void {
    // Cloth and hair stop with the body in a pause; a room's drift on slowly.
    if (delta === 0 && !this.swaysWhilePaused) return;
    const dt = Math.max(0.0125, Math.min(delta, 0.035));
    for (const binding of this.danglies) {
      const mesh = binding.mesh, dangly = binding.dangly;
      const worldPos = binding.pose.position, worldQuat = binding.pose.rotation;
      // A matrix written by hand flags nothing, so it is read each time.
      let moved = false;
      if (binding.worldVersion !== mesh.worldVersion || mesh.matrixWorldAutoUpdate !== true) {
        moved = binding.pose.follow(mesh.matrixWorld);
        binding.worldVersion = mesh.worldVersion;
      }
      if (binding.still && !moved) {
        dangly.stepAgain(dt, binding.windHere!);
        continue;
      }
      binding.still = false;
      if (!binding.initialized || binding.lastPosition.distanceTo(worldPos) > 5) {
        binding.initialized = true;
        dangly.reset();
      } else {
        const inverse = binding.inverse.copy(worldQuat).invert();
        // A vertex keeps its place in the world as the mesh turns, so it turns the other way in the mesh's space.
        _deltaQuat.copy(inverse).multiply(binding.lastQuaternion);
        this.windOn(worldPos, dt, inverse, _localWind);
        _parentDelta.copy(binding.lastPosition).sub(worldPos).applyQuaternion(inverse);
        dangly.step(dt, _deltaQuat, _parentDelta, _localWind);
        // From where it already stood, so the next step from here is the same.
        binding.still = !moved;
        if (binding.still) binding.windHere = (out) => this.windOn(worldPos, dangly.dt, inverse, out);
      }
      binding.lastPosition.copy(worldPos);
      binding.lastQuaternion.copy(worldQuat);
    }
  }

  /** The wind at a place, in the space `inverse` turns the world into. */
  private windOn(position: Vector3, dt: number, inverse: Quaternion, out: Vector3): void {
    const wind = this.wind?.(position, dt);
    if (wind) out.set(wind.x, wind.y, wind.z).applyQuaternion(inverse).multiplyScalar(20);
    else out.set(0, 0, 0);
  }

  /** Name, node-number and root lookups the animation manager binds against. */
  private indexNodes(): void {
    this.traverse((object) => {
      const node = object as GpuOdysseyNode;
      const source = node.odysseyModelNode;
      if (!source || node === this) return;
      if (!this.nodes.has(node.name)) this.nodes.set(node.name, node);
      const id = source.nodeNumber;
      const nameIndex = source.nameIndex;
      if (typeof id !== 'number' || id < 0) return;
      if (typeof nameIndex === 'number' && nameIndex >= 0 && this.names[nameIndex] && this.names[nameIndex].toLowerCase() !== node.name) return;
      this.nodesById[id] ??= node;
    });
    this.rootdummy = this.nodes.get('rootdummy');
    this.hturn = this.nodes.get('hturn_g');
  }

  /**
   * Take on a model's clips, own ones first. `positionScale` is what a
   * borrowed clip's movements are multiplied by to suit this body.
   */
  private addAnimations(animations: readonly OdysseyModelAnimation[], fromSuperModel = false, positionScale = 1): void {
    // Both depend on this model alone, so work them out once for the whole list.
    const cache = fromSuperModel ? superAnimSyncCache(this.sourceModel, this.nodes, this.nodesById.length) : null;
    let reference: AnimationSyncReference | undefined;
    for (const source of animations) {
      const name = (source.name ?? '').toLowerCase();
      if (this.animationMap.has(name)) continue;
      const animation = OdysseyModelAnimation.From(source);
      animation.positionScale = positionScale;
      if (!fromSuperModel) this.ownClips.add(animation.name);
      if (cache) this.deferSync(animation, source, cache, reference ??= createAnimationSyncReference(this.nodes, this.nodesById));
      this.animations.push(animation);
      this.animationMap.set(animation.name, animation);
    }
  }

  /**
   * Supermodel node ids are remapped onto this model's id space, when the
   * animation's nodes are first read: a creature inherits hundreds of
   * animations and plays a few. The remapped nodes depend only on the MDL's
   * hierarchy, so every instance of it shares one read-only set (per-instance
   * lookups are keyed by uuid).
   */
  private deferSync(
    animation: OdysseyModelAnimation, source: OdysseyModelAnimation,
    cache: WeakMap<OdysseyModelAnimation, SyncedAnimationNodes>, reference: AnimationSyncReference,
  ): void {
    const settle = (nodes: OdysseyModelAnimation['nodes'], rootNode: OdysseyModelAnimation['rootNode']): void => {
      const data = { writable: true, enumerable: true, configurable: true };
      Object.defineProperties(animation, { nodes: { ...data, value: nodes }, rootNode: { ...data, value: rootNode } });
    };
    const sync = (): void => {
      let synced = cache.get(source);
      if (!synced) {
        const own: SyncedAnimationNodes = { nodes: source.nodes, rootNode: source.rootNode };
        synchronizeAnimationToModel(own, this.nodes, this.nodesById, reference);
        cache.set(source, synced = own);
      }
      settle(synced.nodes, synced.rootNode);
    };
    const lazy = <K extends 'nodes' | 'rootNode'>(key: K): PropertyDescriptor => ({
      enumerable: true,
      configurable: true,
      get: () => { sync(); return animation[key]; },
      set: (value: OdysseyModelAnimation[K]) => { sync(); animation[key] = value; },
    });
    Object.defineProperties(animation, { nodes: lazy('nodes'), rootNode: lazy('rootNode') });
  }

  private async loadSuperModels(name: string): Promise<void> {
    let positionScale = this.sourceModel.modelHeader?.scale ?? 1;
    for (let depth = 0; name && depth < 8; depth++) {
      const superModel: OdysseyModel | undefined = await MDLLoader.loader.load(name).catch((): undefined => undefined);
      if (!superModel) return;
      this.chainEnd = superModel;
      this.addAnimations(superModel.animations ?? [], true, positionScale);
      positionScale *= superModel.modelHeader?.scale ?? 1;
      const next = (superModel.modelHeader?.superModelName ?? '').toLowerCase();
      name = next && next.indexOf('null') === -1 ? next : '';
    }
  }

  /** Where a mesh of this model draws: effect models come after the solid scene, and after other see-through objects. */
  private drawOrder(): DrawOrder {
    const effect = (Number(this.sourceModel.modelHeader?.classification ?? 0) & OdysseyModelClass.EFFECT) !== 0;
    return { layer: DrawLayer.SCENE, fade: this.opacity, late: effect, group: null, rank: 0 };
  }

  /** A swing ribbon under a lightsaber blade, sharing its material. */
  private addSaberTrail(blade: Mesh, source: OdysseyModelNodeMesh): void {
    const ribbon = new SaberTrailRibbon(source.vertices ?? [], source.tvectors?.[0] ?? []);
    const geometry = new Geometry();
    geometry.name = `${blade.name}_trail`;
    geometry.setAttribute('position', ribbon.positions, 3);
    geometry.setAttribute('uv', ribbon.uvs, 2);
    geometry.setIndex(ribbon.indices);
    const trail = new Mesh(geometry, blade.material);
    trail.name = geometry.name;
    trail.order = blade.order;
    trail.visible = false;
    trail.drawRange = { start: 0, count: 0 };
    blade.add(trail);
    this.saberTrails.push({ blade, trail, ribbon });
  }

  /** Drop every trail's history and show the plain blades again. */
  private resetSaberTrails(): void {
    this.saberTrailsStale = false;
    for (const { blade, trail, ribbon } of this.saberTrails) {
      ribbon.reset();
      trail.visible = false;
      trail.drawRange = { start: 0, count: 0 };
      blade.drawRange = null;
    }
  }

  /**
   * Sample each blade's pose into its ribbon (world matrices are current).
   * A moving blade is drawn as its ribbon alone; a still one as its mesh.
   */
  private updateSaberTrails(delta: number): void {
    for (const { blade, trail, ribbon } of this.saberTrails) {
      if (!ribbon.update(delta, blade.matrixWorld)) continue;
      trail.geometry.markDataChanged(ribbon.positions);
      if (ribbon.uvsChanged) trail.geometry.markDataChanged(ribbon.uvs);
      trail.drawRange = { start: 0, count: ribbon.indexCount };
      trail.visible = ribbon.active && ribbon.indexCount > 0;
      blade.drawRange = trail.visible ? { start: 0, count: 0 } : null;
    }
  }

  /** Bind each skin's palette slots to nodes via GatherBones DFS order. */
  private bindSkins(): void {
    const root = this.children[0] as GpuOdysseyNode | undefined;
    if (!root) return;
    const { dfsNodes } = buildGatherBonesDfsOrder<GpuOdysseyNode>(root, this.names.map((n) => (n ?? '').toLowerCase()));
    this.updateMatrixWorld(true);
    root.traverse((object) => {
      const mesh = object as Mesh;
      if (!mesh.isMesh || !mesh.skin) return;
      const source = mesh.userData.odysseyModelNode as OdysseyModelNodeSkin;
      const parts = source.bone_parts ?? [];
      const bones: (Node | undefined)[] = [];
      const inverses: Matrix4[] = [];
      for (let slot = 0; slot < parts.length; slot++) {
        const { bone, inverse } = resolveSkinBoneSlot(parts[slot], dfsNodes, source.bone_inverse_matrix ?? [], dfsNodes.length, slot);
        bones.push(bone);
        inverses.push(inverse);
      }
      const rest = (mesh.geometry.boundingSphere ?? mesh.geometry.computeBoundingSphere()).clone();
      this.skins.push({ mesh, owner: mesh.parent!, bones, inverses, restSphere: rest });
    });
    this.bonesInitialized = true;
    this.skinsDirty = true;
  }

  /** palette[slot] = inverse(skin space) * bone world * MDL bone inverse. */
  private updateSkins(): void {
    this.skinsDirty = false;
    for (const binding of this.skins) {
      const skin = binding.mesh.skin!;
      const toSkin = _skinInverse.copy(binding.mesh.matrixWorld).invert().elements;
      const { bones, inverses } = binding;
      let reachSq = 0;
      for (let slot = 0; slot < bones.length; slot++) {
        const bone = bones[slot];
        if (!bone) { skin.setBone(slot, _bone.identity().elements); continue; }
        // Bound the posed shape: rest sphere moved by the furthest bone offset.
        const offsetSq = skin.setBoneProduct(slot, toSkin, bone.matrixWorld.elements, inverses[slot].elements);
        if (offsetSq > reachSq) reachSq = offsetSq;
      }
      const reach = Math.sqrt(reachSq);
      const sphere = skin.boundingSphere ??= new Sphere();
      sphere.center.copy(binding.restSphere.center);
      sphere.radius = binding.restSphere.radius * 1.25 + reach;
    }
  }
}

/** Hook fields game logic reads (model.camerahook, model.rhand, ...), resolved from the node table. */
for (const hook of ['talkdummy', 'cutscenedummy', 'headhook', 'camerahook', 'camerahookm', 'camerahookf', 'freelookhook', 'lookathook', 'lightsaberhook', 'deflecthook', 'maskhook', 'gogglehook', 'rhand', 'lhand', 'impact', 'impact_bolt', 'headconjure', 'handconjure', 'trans', 'modelhook', 'bullethook0', 'bullethook1', 'bullethook2', 'bullethook3', 'gunhook0', 'gunhook1', 'gunhook2', 'gunhook3']) {
  Object.defineProperty(GpuOdysseyModel.prototype, hook, {
    configurable: true,
    get(this: GpuOdysseyModel) { return this.findNode(hook); },
    set(this: GpuOdysseyModel, node: GpuOdysseyNode | undefined) {
      ((this as unknown as { hookOverrides?: Record<string, GpuOdysseyNode | undefined> }).hookOverrides ??= {})[hook] = node;
    },
  });
}
