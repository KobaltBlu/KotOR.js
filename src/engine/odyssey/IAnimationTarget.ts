import type { AnimMeshShape } from "@engine/odyssey/AnimMeshShape";
import type { AnimatedChannel } from "@engine/odyssey/BoundAnimation";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import type { OdysseyModelAnimationNode } from "@engine/odyssey/OdysseyModelAnimationNode";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { BoundControllerKind } from "@engine/odyssey/BoundControllerKind";

interface Vec3Like { x: number; y: number; z: number }
interface QuatLike { x: number; y: number; z: number; w: number }

/** The vector API animation uses on node transforms (@math's Vector3 fits). */
export interface AnimVector3 extends Vec3Like {
  set(x: number, y: number, z: number): unknown;
  copy(v: Vec3Like): unknown;
  add(v: Vec3Like): unknown;
  sub(v: Vec3Like): unknown;
  lerp(v: Vec3Like, alpha: number): unknown;
  setScalar(value: number): unknown;
  equals(v: Vec3Like): boolean;
}

/** The quaternion API animation uses on node transforms. */
export interface AnimQuaternion extends QuatLike {
  set(x: number, y: number, z: number, w: number): unknown;
  copy(q: QuatLike): unknown;
  slerp(q: QuatLike, t: number): unknown;
  equals(q: QuatLike): boolean;
  dot(q: QuatLike): number;
}

/** Material state animation controllers drive on a node's mesh, renderer-neutral. */
export interface IAnimatedMaterial {
  setOpacity(value: number): void;
  setSelfIllumColor(r: number, g: number, b: number): void;
}

/**
 * A light node's state light controllers (colour, radius, multiplier) drive,
 * renderer-neutral. `type` is 'OdysseyLight'.
 */
/**
 * Emitter parameters animation controllers drive (renderer free): each
 * renderer reads these every tick.
 */
export interface IAnimatedEmitter {
  colorStart: { setRGB(r: number, g: number, b: number): unknown };
  colorMid: { setRGB(r: number, g: number, b: number): unknown };
  colorEnd: { setRGB(r: number, g: number, b: number): unknown };
  /** Alpha start / mid / end. */
  opacity: number[];
  /** Particle size start / mid / end (and the Y sizes; 0 = square). */
  sizes: number[];
  sizesY: number[];
  /** Birth area (xsize, ysize) in world units. */
  size: Vec3Like;
  frameStart: number;
  frameEnd: number;
  fps: number;
  lifeExp: number;
  /** ParticleRot, radians per second. */
  angle: number;
  drag: number;
  blurLength: number;
  birthRate: number;
  birthRateRandom: number;
  velocity: number;
  randVelocity: number;
  spread: number;
  mass: number;
  gravity: number;
  threshold: number;
  targetSize: number;
  tangentSpread: number;
  tangentLength: number;
  percentStart: number;
  percentMid: number;
  percentEnd: number;
  lightningZigZag: number;
  lightningScale: number;
  lightningDelay: number;
  lightningRadius: number;
  lightningSubDiv: number;
  controlPTCount: number;
  controlPTDelay: number;
  controlPTRadius: number;
  combineTime: number;
  bounceCo: number;
  p2pBezier2: number;
  p2pBezier3: number;
  _detonate: number;
  attributeChanged(attr: string): void;
}

export interface IAnimatedLight {
  type: string;
  color: { r: number; g: number; b: number; setRGB(r: number, g: number, b: number): unknown };
  radius: number;
  multiplier: number;
  verticalDisplacement?: number;
  shadowRadius?: number;
}

/**
 * A model node the animation system can pose: local TRS plus the MDL data
 * controllers read. Renderer-neutral: the WebGPU model's nodes satisfy it.
 */
export interface IAnimatedNode {
  /** The pose batch that last moved it (the animation manager's own mark). */
  touchedInBatch?: number;
  uuid: string;
  name: string;
  position: AnimVector3;
  quaternion: AnimQuaternion;
  scale: AnimVector3;
  /** Euler view of quaternion (emitter orientation reset). */
  rotation?: { x: number; y: number; z: number };
  matrixWorldNeedsUpdate: boolean;
  updateMatrix(): void;
  parent: { position: AnimVector3 } | null;
  userData: Record<string, any>;
  odysseyModelNode?: OdysseyModelNode;
  controllers?: Map<number, OdysseyController>;
  controllerHelpers?: Record<string, any>;
  transitionState?: { position: AnimVector3; quaternion: AnimQuaternion };
  /** When set, alpha / self-illum controllers write here instead of the material directly. */
  animatedMaterial?: IAnimatedMaterial;
  /** Emitter / light attached to this node (render-layer objects controllers drive). */
  emitter?: IAnimatedEmitter;
  light?: IAnimatedLight;
  /** The shape of an animated mesh, which clips sample into. */
  animMesh?: AnimMeshShape;
  /** Last animated values other than transforms, by controller type. */
  animatedChannels?: Map<number, AnimatedChannel>;
}

/** A posable model instance driven by OdysseyModelAnimationManager. */
export interface IAnimatedModel extends IAnimatedNode {
  /** Nodes by MDL name. */
  nodes: Map<string, IAnimatedNode>;
  /** Which nodes a clip's bones move; by name when the model doesn't say. */
  forEachClipTarget?(animation: OdysseyModelAnimation, visit: (bone: OdysseyModelAnimationNode, node: IAnimatedNode) => void): void;
  /** Always-on loops (e.g. ambient idle loops on placeables). */
  animLoops: OdysseyModelAnimation[];
  bonesInitialized: boolean;
  /** When false, stack timing still advances but no pose is sampled. */
  animateFrame: boolean;
  wasOffscreen: boolean;
  rootdummy?: IAnimatedNode;
  playOutOfPlaceActive?: boolean;
  posedThisFrame?: boolean;
  Scale?: number;
  playEvent(name: string, frame: number): void;
  /**
   * Local transforms of these nodes changed (null: unknown, treat the whole
   * model as posed). Renderers use it to refresh skins.
   */
  onNodesPosed?(nodes: readonly IAnimatedNode[] | null): void;
  /**
   * Whether this model can apply a controller kind on a node (e.g. a model
   * without lights skips light controllers). Everything applies when absent.
   */
  appliesControllerKind?(kind: BoundControllerKind, node: IAnimatedNode | undefined): boolean;
  /** This model's version of a clip that `leader`, the body it is the head of, plays. */
  counterpartOf?(animation: OdysseyModelAnimation, leader: IAnimatedModel): OdysseyModelAnimation | undefined;
}
