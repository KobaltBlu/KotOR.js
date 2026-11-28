import { Matrix4, Quaternion, Sphere, Vector3 } from "@math";
import { Mesh, Node } from "@gpu";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import type { OdysseyModelNodeSkin } from "@engine/odyssey/OdysseyModelNodeSkin";
import type { OdysseyController } from "@engine/odyssey/controllers/OdysseyController";
import type { IAnimatedMaterial, IAnimatedModel, IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { BoundControllerKind, isTransformKind } from "@engine/odyssey/BoundControllerKind";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { synchronizeAnimationToModel } from "@engine/odyssey/OdysseyNodeIdSync";
import { buildGatherBonesDfsOrder, resolveSkinBoneSlot } from "@engine/odyssey/OdysseySkinBones";
import { MDLLoader } from "@engine/loaders/MDLLoader";
import type { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { buildDynamicMesh, buildSkinMesh } from "@engine/render/gpu/GpuModelBuilder";

const _skinInverse = new Matrix4();
const _bone = new Matrix4();

/** Alpha / self-illum controller target for a node's mesh. */
export class GpuAnimatedMaterial implements IAnimatedMaterial {
  /** Animated self-illumination colour (shaded once materials support it). */
  readonly selfIllum = new Vector3();

  constructor(readonly mesh: Mesh) {}

  setOpacity(value: number): void {
    const material = this.mesh.material;
    if (material.opacity === value) return;
    material.opacity = value;
    material.markDataChanged();
    if (value < 1 && !material.transparent) {
      material.transparent = true;
      material.depthWrite = false;
      material.markStateChanged();
    }
  }

  setSelfIllumColor(r: number, g: number, b: number): void {
    this.selfIllum.set(r, g, b);
  }
}

/** A model node on the WebGPU scene graph, posable by the animation manager. */
export class GpuOdysseyNode extends Node implements IAnimatedNode {
  odysseyModelNode?: OdysseyModelNode;
  /** The mesh built for this node, if any. */
  mesh?: Mesh;
  animatedMaterial?: GpuAnimatedMaterial;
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
 * Not drawn yet: emitters, lights, sabers, walkmesh nodes, dangly motion.
 */
export class GpuOdysseyModel extends GpuOdysseyNode implements IAnimatedModel {
  readonly nodes = new Map<string, GpuOdysseyNode>();
  nodesById: GpuOdysseyNode[] = [];
  names: string[] = [];
  readonly animations: OdysseyModelAnimation[] = [];
  readonly animationMap = new Map<string, OdysseyModelAnimation>();
  animLoops: OdysseyModelAnimation[] = [];
  bonesInitialized = false;
  animateFrame = true;
  wasOffscreen = false;
  rootdummy?: GpuOdysseyNode;
  playOutOfPlaceActive = false;
  posedThisFrame = false;
  Scale = 1;
  readonly animationManager: OdysseyModelAnimationManager;
  readonly skins: SkinBinding[] = [];
  private skinsDirty = true;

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
  static async create(model: OdysseyModel, textures: GpuTextureCache): Promise<GpuOdysseyModel> {
    const instance = new GpuOdysseyModel(model);
    const pending: Promise<void>[] = [];
    if (model.rootNode) instance.add(instance.buildNode(model.rootNode, textures, pending));
    instance.indexNodes();
    instance.addAnimations(model.animations ?? []);
    const superModel = (model.modelHeader?.superModelName ?? '').toLowerCase();
    if (superModel && superModel.indexOf('null') === -1) await instance.loadSuperModels(superModel);
    instance.bindSkins();
    instance.ready = Promise.all(pending).then((): void => undefined);
    return instance;
  }

  /** Resolves when every mesh's textures are bound. */
  ready: Promise<void> = Promise.resolve();

  /** Advance animation and refresh skin palettes. */
  update(delta: number): void {
    this.posedThisFrame = false;
    this.animationManager.update(delta);
    this.updateMatrixWorld();
    if (this.skinsDirty || this.posedThisFrame) this.updateSkins();
  }

  /** Start an animation by name or index; returns the clip, or undefined if the model lacks it. */
  playAnimation(animation: OdysseyModelAnimation | string | number, loop = false): OdysseyModelAnimation | undefined {
    const clip = this.resolveAnimation(animation);
    if (!clip) return undefined;
    const state = { loop, cFrame: 0, elapsed: 0, lastTime: 0, delta: 0, lastEvent: -1, events: [] as unknown[], speed: 1 };
    this.animationManager.playAnimation(clip, loop ? AuroraAnimationFlag.LOOPING : AuroraAnimationFlag.FIRE_FORGET, state as never);
    return clip;
  }

  stopAnimation(): void {
    this.animationManager.stopAnimation();
  }

  getAnimationName(): string | undefined {
    return this.animationManager.currentAnimation?.name;
  }

  playEvent(_name: string, _frame: number): void {
    // Sound / effect events belong to game logic; the render model ignores them.
  }

  /** Transforms everywhere; material controllers on nodes with a mesh; no lights or emitters yet. */
  appliesControllerKind(kind: BoundControllerKind, node: IAnimatedNode | undefined): boolean {
    if (isTransformKind(kind)) return true;
    if (kind === BoundControllerKind.Material) return !!node?.animatedMaterial;
    return false;
  }

  onNodesPosed(): void {
    this.skinsDirty = true;
  }

  resolveAnimation(animation: OdysseyModelAnimation | string | number): OdysseyModelAnimation | undefined {
    if (typeof animation === 'number') return this.animations[animation];
    if (typeof animation === 'string') return this.animationMap.get(animation.toLowerCase().trim());
    return animation;
  }

  private buildNode(source: OdysseyModelNode, textures: GpuTextureCache, pending: Promise<void>[]): GpuOdysseyNode {
    const node = new GpuOdysseyNode(source);
    const type = source.nodeType;
    const isMesh = (type & OdysseyModelNodeType.Mesh) !== 0
      && (type & (OdysseyModelNodeType.AABB | OdysseyModelNodeType.Saber)) === 0
      && (source as OdysseyModelNodeMesh).flagRender;
    if (isMesh) {
      const mesh = (type & OdysseyModelNodeType.Skin)
        ? buildSkinMesh(source as OdysseyModelNodeSkin, textures, pending)
        : (source as OdysseyModelNodeMesh).vertices?.length && (source as OdysseyModelNodeMesh).indices?.length
          ? buildDynamicMesh(source as OdysseyModelNodeMesh, textures, pending)
          : null;
      if (mesh) {
        mesh.userData.odysseyModelNode = source;
        node.add(mesh);
        node.mesh = mesh;
        node.animatedMaterial = new GpuAnimatedMaterial(mesh);
      }
    }
    for (const child of source.children ?? []) node.add(this.buildNode(child, textures, pending));
    return node;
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
  }

  private addAnimations(animations: readonly OdysseyModelAnimation[], fromSuperModel = false): void {
    for (const source of animations) {
      const name = (source.name ?? '').toLowerCase();
      if (this.animationMap.has(name)) continue;
      const animation = OdysseyModelAnimation.From(source);
      // Supermodel node ids are remapped onto this model's id space.
      if (fromSuperModel) synchronizeAnimationToModel(animation, this.nodes, this.nodesById);
      this.animations.push(animation);
      this.animationMap.set(animation.name, animation);
    }
  }

  private async loadSuperModels(name: string): Promise<void> {
    for (let depth = 0; name && depth < 8; depth++) {
      const superModel: OdysseyModel | undefined = await MDLLoader.loader.load(name).catch((): undefined => undefined);
      if (!superModel) return;
      this.addAnimations(superModel.animations ?? [], true);
      const next = (superModel.modelHeader?.superModelName ?? '').toLowerCase();
      name = next && next.indexOf('null') === -1 ? next : '';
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
      _skinInverse.copy(binding.mesh.matrixWorld).invert();
      let reach = 0;
      for (let slot = 0; slot < binding.bones.length; slot++) {
        const bone = binding.bones[slot];
        if (!bone) { skin.setBone(slot, _bone.identity().elements); continue; }
        _bone.multiplyMatrices(_skinInverse, bone.matrixWorld).multiply(binding.inverses[slot]);
        skin.setBone(slot, _bone.elements);
        // Bound the posed shape: rest sphere moved by the furthest bone offset.
        const e = _bone.elements;
        reach = Math.max(reach, Math.hypot(e[12], e[13], e[14]));
      }
      const sphere = skin.boundingSphere ??= new Sphere();
      sphere.center.copy(binding.restSphere.center);
      sphere.radius = binding.restSphere.radius * 1.25 + reach;
    }
  }
}
