import * as THREE from "three";
import type { IAnimatedNode } from "@engine/odyssey/IAnimationTarget";
import { Box3, Color, Matrix4, Quaternion, Sphere, Vector3 } from "@math";
import type { IModelHandle, ModelNodeName } from "@engine/interface/odyssey/IModelHandle";
import { IOdysseyControllerGeneric } from "@core/interface/odyssey/controller/IOdysseyControllerGeneric";
import { OdysseyModelClass } from "@core/enums/odyssey/OdysseyModelClass";
import { OdysseyModelControllerType } from "@core/enums/odyssey/OdysseyModelControllerType";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import type { SWAnimation } from "@engine/rules/SWAnimation";
import { TwoDAManager } from "@core/managers/TwoDAManager";
import { IOdysseyModelLoaderOptions } from "@engine/interface/odyssey/IOdysseyModelLoaderOptions";
import { OdysseyModelAnimation } from "@engine/odyssey/OdysseyModelAnimation";
import { OdysseyModelAnimationManager } from "@engine/odyssey/OdysseyModelAnimationManager";
import { AuroraAnimationFlag } from "@core/enums/animation/AuroraAnimationFlag";
import { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { type OdysseyModelNodeLight } from "@engine/odyssey/OdysseyModelNodeLight";
import { type OdysseyModel } from "@engine/odyssey/OdysseyModel";
import { type OdysseyModelChangeEvent } from "@engine/odyssey/OdysseyModel";
import { markWorldMatrixDirty } from "@engine/render/worldMatrix";
import { type OdysseyModelNodeAABB } from "@engine/odyssey/OdysseyModelNodeAABB";
import { type OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import { IOdysseyModelHeader } from "@core/interface/odyssey/IOdysseyModelHeader";
import { OdysseyObject3D } from "@engine/render/three/odyssey/OdysseyObject3D";
import { OdysseyEmitter3D } from "@engine/render/three/odyssey/OdysseyEmitter3D";
import { OdysseyLight3D } from "@engine/render/three/odyssey/OdysseyLight3D";
import { type IGameContext } from "@engine/interface/engine/IGameContext";
import { type NodeParseContext } from "@engine/render/three/odyssey/OdysseyModel3DNodeParseContext";
import { parseOdysseyNode } from "@engine/render/three/odyssey/OdysseyModel3DNodeParser";
import { buildGatherBonesDfsOrder } from "@engine/odyssey/OdysseySkinBones";
import { collectHeadhookAncestorNames, preferHeadBonesForNameCollisions } from "@engine/odyssey/OdysseyHeadBones";
import { buildOdysseyNodeMesh } from "@engine/render/three/odyssey/OdysseyMeshBuilder";
import {
  createOdysseyModel3DFromMDL,
  loadOdysseySuperModel,
} from "@engine/render/three/odyssey/OdysseyModel3DFactory";
import { OdysseyModel3DEditorSync } from "@engine/render/three/odyssey/OdysseyModel3DEditorSync";

export { resolveDanglyWindPower } from "@engine/render/three/odyssey/windPowerContext";
export type { NodeParseContext, NodeParseFlags, OdysseyModel3DParseBuilders } from "@engine/render/three/odyssey/OdysseyModel3DNodeParseContext";
export { createNodeParseContext } from "@engine/render/three/odyssey/OdysseyModel3DNodeParseContext";
export { parseOdysseyNode } from "@engine/render/three/odyssey/OdysseyModel3DNodeParser";
export { buildOdysseyNodeMesh } from "@engine/render/three/odyssey/OdysseyMeshBuilder";

/**
 * OdysseyModel3D class.
 * 
 * THREE.js representation of OdysseyModel
 * 
 * The OdysseyModel3D class takes an OdysseyModel object and converts it into a THREE.js object
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file OdysseyModel3D.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
const _poseScale = new THREE.Vector3();

export class OdysseyModel3D extends OdysseyObject3D implements IModelHandle {

  type = 'OdysseyModel';
  box = new Box3;
  sphere = new Sphere();
  context: IGameContext = undefined;
  odysseyAnimations: OdysseyModelAnimation[] = [];
  odysseyAnimationMap: Map<string, OdysseyModelAnimation> = new Map<string, OdysseyModelAnimation>();
  emitters: OdysseyEmitter3D[] = [];
  lights: any = [];
  aabb: OdysseyModelNodeAABB = {} as any;
  parentModel: any = undefined;

  effects: any[] = [];


  puppeteer: any = undefined; 
  oddFrame = false;

  names: string[] = [];
  supermodels: any[] = [];

  target: any = null;
  controlled = false;

  childModels: OdysseyModel3D[] = [];

  //Beta AnimationManager
  animationManager: OdysseyModelAnimationManager = new OdysseyModelAnimationManager(this);

  wasOffscreen = false;
  animateFrame = true;
  /**
   * Set when animation (or an external bone writer) actually changed a pose
   * this frame. Used by shadow maps to avoid redrawing held poses.
   */
  posedThisFrame = false;
  /**
   * Play-out-of-place: skip root position/orientation controllers so the clip
   * poses in place (server ID bands 0x4B0–0x52F / 0x640–0x6BF).
   */
  playOutOfPlaceActive = false;

  nodes: Map<string, OdysseyObject3D> = new Map<string, OdysseyObject3D>();
  /**
   * Runtime nodes indexed by MDL nameIndex (node index into names).
   * Useful for tools / nameIndex lookups. Skin bone_parts use GatherBones DFS
   * (see dfsNodes), not this table — on p_bastilabb those diverge for legs.
   */
  nodesByNameIndex: OdysseyObject3D[] = [];
  /**
   * Nodes in GatherBones / hierarchy DFS order. Skin bone_parts[slot]
   * and QBone/TBone are parallel to this list.
   */
  dfsNodes: OdysseyObject3D[] = [];
  /**
   * nameIndex → GatherBones DFS index. May differ from nameIndex on models
   * like p_bastilabb; used when mapping names onto DFS (not for bone_parts).
   */
  dfsIndexByNameIndex: number[] = [];
  /**
   * Runtime nodes indexed by MDL nodeNumber (model node.id).
   * Shared across the supermodel chain for skeletal bones; AnimateHierarchy
   * matches Parts to anim nodes by this id. Prefer this over the name Map.
   */
  nodesById: OdysseyObject3D[] = [];
  nodesByUUID: Map<string, OdysseyObject3D> = new Map<string, OdysseyObject3D>();
  sourceModel: OdysseyModel;
  readonly editorSync: OdysseyModel3DEditorSync = new OdysseyModel3DEditorSync(this);

  animNodeCache: {[key: string]: OdysseyObject3D} = {

  }; 

  talkdummy: OdysseyObject3D;
  cutscenedummy: OdysseyObject3D;  
  rootdummy: OdysseyObject3D;
  headhook: OdysseyObject3D;
  camerahook: OdysseyObject3D;  
  camerahookm: OdysseyObject3D;  
  camerahookf: OdysseyObject3D;  
  freelookhook: OdysseyObject3D;  
  lookathook: OdysseyObject3D;
  lightsaberhook: OdysseyObject3D;
  deflecthook: OdysseyObject3D;
  maskhook: OdysseyObject3D;
  gogglehook: OdysseyObject3D;
  rhand: OdysseyObject3D;
  lhand: OdysseyObject3D;
  impact: OdysseyObject3D;
  impact_bolt: OdysseyObject3D;
  headconjure: OdysseyObject3D;
  handconjure: OdysseyObject3D;
  trans: OdysseyObject3D;
  bullethook0: OdysseyObject3D;
  bullethook1: OdysseyObject3D;
  bullethook2: OdysseyObject3D;
  bullethook3: OdysseyObject3D;
  gunhook0: OdysseyObject3D;
  gunhook1: OdysseyObject3D;
  gunhook2: OdysseyObject3D;
  gunhook3: OdysseyObject3D;
  modelhook: OdysseyObject3D;
  hturn_g: OdysseyObject3D;
  /** The head grafted under the headhook (its nodes move here; the model stays out of the scene). */
  attachedHead: OdysseyModel3D | null = null;
  
  bonesInitialized = false;
  Scale: number;
  modelHeader: IOdysseyModelHeader = {} as IOdysseyModelHeader;
  /**
   * Gob.distortion. Set by Gob EnableDistortion / VFX 0x708;
   * cleared by DisableDistortion. Combined with TILE classification for
   * forcePushBucket / emitter stencil mask (ManageSceneBSP / RenderFunc).
   */
  distortion: boolean = false;
  affectedByFog: boolean;
  options: any = {};
  oldAnim: OdysseyModelAnimation;
  wok: OdysseyWalkMesh;
  animLoops: OdysseyModelAnimation[] = [];
  hasCollision: boolean;
  animLoop: any;
  opacity: number = 1;

  /**
   * force-distortion opt-in (ManageSceneBSP / PartEmitter RenderFunc):
   * gob.distortion != 0 OR ((classification >> 1) & 1) — i.e. OdysseyModelClass.TILE.
   */
  isForceDistortionActive(): boolean {
    if(this.distortion) return true;
    const cls = Number(
      this.modelHeader?.classification ??
      (this.sourceModel as any)?.modelHeader?.classification ??
      0
    );
    return (cls & OdysseyModelClass.TILE) !== 0;
  }

  setOpacity(opacity: number){
    this.opacity = opacity;
  }

  attachHead(head: OdysseyModel3D){


    const rootNode = head.getRootOdysseyNode();
    this.attachedHead = head;
    let remapper: [OdysseyObject3D, OdysseyObject3D][] = [];
    if(rootNode){
      rootNode.traverse( (node: OdysseyObject3D) => {
        // console.log('traverse', node);
        if(node == rootNode) return;

        if((node as { geometry?: unknown }).geometry){
          // Head mesh nodes follow the body bone their parent is named after.
          let n_parent = this.nodes.get(node.parent?.name);
          if(n_parent) remapper.push([node, n_parent]);
        }else if(node instanceof THREE.Light){
          let n_parent = this.nodes.get(node.parent?.name);
          if(n_parent) remapper.push([node, n_parent]);
        }else if(node instanceof OdysseyObject3D){
          if(!this.nodes.has(node.name)){
            this.nodes.set(node.name, node);
          }
        }

        if(node.name == 'hturn_g'){
          this.hturn_g = node;
        }

      });

      for(let i = 0; i < remapper.length; i++){
        remapper[i][0].removeFromParent();
        remapper[i][1].add(remapper[i][0]);
      }

      this.headhook.add(rootNode);

      // p_bastilabb embeds neck/head bones that collide with the head MDL
      // (same names + nodeNumbers). Prefer the head's Object3Ds for those
      // collisions so anim (nodes/nodesById) and skins share one hierarchy.
      // Never steal headhook ancestors (torsoupr_g, torso_g,...).
      head.ensureGatherBonesDfs();
      this.ensureGatherBonesDfs();
      preferHeadBonesForNameCollisions(
        this,
        head.dfsNodes,
        collectHeadhookAncestorNames(this.headhook),
      );

      this.buildSkeleton();
    }

  }

  /**
   * Resolve a node the way MDL hooks resolve: the engine hook field, then the
   * lowercased node name, then the name as given. A list tries each name in order.
   */
  findNode(name: ModelNodeName): OdysseyObject3D | undefined {
    if(typeof name !== 'string'){
      for(let i = 0; i < name.length; i++){
        const node = this.findNode(name[i]);
        if(node) return node;
      }
      return undefined;
    }
    if(!name) return undefined;
    const key = name.toLowerCase();
    const hook = (this as unknown as Record<string, unknown>)[key];
    if(hook instanceof THREE.Object3D) return hook as OdysseyObject3D;
    return this.nodes.get(key) || this.nodes.get(name);
  }

  hasNode(name: ModelNodeName): boolean {
    return !!this.findNode(name);
  }

  getNodeWorldPosition(name: ModelNodeName, out: Vector3): boolean {
    const node = this.findNode(name);
    if(!node) return false;
    node.getWorldPosition(out as unknown as THREE.Vector3);
    return true;
  }

  getNodeWorldPose(name: ModelNodeName, outPosition: Vector3, outQuaternion: Quaternion): boolean {
    const node = this.findNode(name);
    if(!node) return false;
    node.updateWorldMatrix(true, false);
    node.matrixWorld.decompose(
      outPosition as unknown as THREE.Vector3,
      outQuaternion as unknown as THREE.Quaternion,
      _poseScale,
    );
    return true;
  }

  getNodeWorldMatrix(name: ModelNodeName, out: Matrix4): boolean {
    const node = this.findNode(name);
    if(!node) return false;
    node.updateWorldMatrix(true, false);
    out.fromArray(node.matrixWorld.elements);
    return true;
  }

  computeWorldBounds(out: Box3): Box3 {
    return out.setFromObject(this as any);
  }

  getRootOdysseyNode(): OdysseyObject3D | undefined {
    for (let i = 0; i < this.children.length; i++) {
      const child = this.children[i];
      if (child instanceof OdysseyObject3D && child.odysseyModelNode) {
        return child;
      }
    }
    return undefined;
  }

  disableEmitters(){
    for(let i = 0; i < this.emitters.length; i++){
      this.emitters[i].disable();
    }
  };

  dispose(node?: THREE.Object3D){

    if(node == null)
      node = this;

    while(this.childModels.length){
      const childModel3D = this.childModels.shift();
      if(childModel3D){
        childModel3D.dispose();
      }
    }

    for(let i = 0; i < this.emitters.length; i++){
      if((this.emitters[i] as any).group)
        this.emitters[i].removeFromParent();
    }

    // console.log('dispose', node)
    for (let i = node.children.length; i > 0; i--) {
      const object = node.children[i-1];
      node.remove(object);
      if(object.type === 'OdysseyLight'){
        if(!!this.context && !!this.context.lightManager){
          this.context.lightManager.removeLight(node as OdysseyLight3D);
        }
      }else{
        if(object.hasOwnProperty('mesh')){
          (object as any).mesh = undefined;
        }
      }

      if((object as any).emitter){
        if(this.modelHeader.classification == 1){
          if((object as any).emitter.group){
            (object as any).emitter.group.dispose();
          }
        }else{
          if((object as any).emitter.group){
            (object as any).emitter.remove();
          }
        }
      }

      this.dispose(object);
    }

    if(node instanceof OdysseyModel3D){
      this.editorSync.unsubscribe();
      this.odysseyAnimations = [];
      this.emitters = [];
      this.lights = [];
      this.aabb = {} as any;

      this.puppeteer = undefined; 
      this.names = [];
      this.supermodels = [];
      this.target = null;
      this.controlled = false;
      this.animationManager.currentAnimation = undefined;
      this.animNodeCache = {};
      this.nodesByUUID.clear();
      this.nodesByNameIndex = [];
      this.dfsNodes = [];
      this.dfsIndexByNameIndex = [];
      this.nodesById = [];
      this.options = {};
    
      this.headhook = null;
      this.lhand = null;
      this.rhand = null;

      if(this.parent instanceof OdysseyModel3D){
        this.parent.remove(this);
      }
      //console.log(node);

      super.dispose();
    }

  }

  setSourceModel(model?: OdysseyModel): void {
    this.editorSync.setSourceModel(model);
  }

  onSourceModelChange(event: OdysseyModelChangeEvent): void {
    this.editorSync.onSourceModelChange(event);
  }

  flushSyncEvents(): void {
    this.editorSync.flushSyncEvents();
  }

  syncNodeTransform(nodeUUID?: string): boolean {
    return this.editorSync.syncNodeTransform(nodeUUID);
  }

  rebuildNode(nodeUUID?: string): boolean {
    return this.editorSync.rebuildNode(nodeUUID);
  }

  rebuildSubtree(nodeUUID?: string): boolean {
    return this.editorSync.rebuildSubtree(nodeUUID);
  }

  rebuildModel(): void {
    this.rebuildFromSourceModel();
  }

  rebuildFromSourceModel(): void {
    this.editorSync.rebuildFromSourceModel();
  }

  update(delta: number = 0){

    // if((GameState.debug as any).disableAnimation) return;

    this.posedThisFrame = false;

    for(let i = 0, len = this.effects.length; i < len; i++){
      this.effects[i].update(delta);
    }

    this.animationManager.update(delta);

    if(this.animateFrame){
      //Update emitters
      for(let i = 0; i < this.emitters.length; i++){
        this.emitters[i].tick(delta);
      }
    }
    
    //Update childModels (propagate pose gate so equipment emitters stay quiet too)
    for(let i = 0; i < this.childModels.length; i++){
      const child = this.childModels[i];
      child.animateFrame = this.animateFrame;
      child.update(delta);
    }

    if(this.animateFrame){
      // Scene matrixWorldAutoUpdate is off — queue a dirty flush for posed leaves.
      markWorldMatrixDirty(this);
    }

    this.oddFrame = !this.oddFrame;

  }

  setEmitterTarget(node: OdysseyObject3D | OdysseyModel3D | THREE.Object3D){
    if(!node) return;
    for(let i = 0; i < this.emitters.length; i++){
      const em = this.emitters[i];
      // Lightning / P2P beams retarget via EffectBeam (e.g. v_coldray_dur).
      // Do not use !!referenceNode — emitters always hold a default placeholder Object3D.
      if(
        em.node?.updateMode === 'Lightning' ||
        em.node?.flags?.isP2P ||
        em.hasReferenceTarget
      ){
        em.setReferenceNode(node);
      }
    }
  };

  setPuppeteer(pup: OdysseyModel3D = undefined){
    this.puppeteer = pup;
  };

  removePuppeteer(){
    this.puppeteer = undefined;
  };

  poseAnimation(anim: OdysseyModelAnimation|string|number){
    let animation: OdysseyModelAnimation;
    if(typeof anim === 'number'){
      animation = this.odysseyAnimations[anim];
    }else if(typeof anim === 'string'){
      animation = this.odysseyAnimationMap.get(anim.toLowerCase().trim());
    }else{
      animation = anim;
    }

    if(animation instanceof OdysseyModelAnimation){
      this.animationManager.currentAnimation = animation;

      let animNodesLen = animation.nodes.length;
      for(let i = 0; i < animNodesLen; i++){
        this.poseAnimationNode(anim, animation.nodes[i]);
      }
    }
  };

  playAnimation(anim: OdysseyModelAnimation|string|number, loop: boolean = false){
    const state: any = {
      loop: loop,
      cFrame: 0,
      elapsed: 0,
      lastTime: 0,
      delta: 0,
      lastEvent: -1,
      events: [],
      speed: 1,
    };

    let clip: OdysseyModelAnimation;
    if(typeof anim === 'number'){
      clip = this.odysseyAnimations[anim];
    }else if(typeof anim === 'string'){
      clip = this.odysseyAnimationMap.get(anim.toLowerCase().trim());
    }else{
      clip = anim;
    }

    if(!clip){
      return undefined;
    }

    let flags = loop ? AuroraAnimationFlag.LOOPING : AuroraAnimationFlag.FIRE_FORGET;
    this.animationManager.playAnimation(clip, flags, state);

    if(typeof this.animationManager.currentAnimation != 'undefined'){
      const animations2DA = TwoDAManager.datatables.get('animations');
      if(animations2DA){
        for(let i = 0, len = animations2DA.rows.length; i < len; i++){
          if(animations2DA.rows[i].name == this.animationManager.currentAnimation.name){
            this.animationManager.currentAnimationState.animation = animations2DA.rows[i];
            break;
          }
        }
      }
      return this.animationManager.currentAnimation;
    }
    return undefined;
  }

  playOverlayAnimation(
    anim: OdysseyModelAnimation|string|number,
    data: SWAnimation,
    flags?: number
  ){
    const state: any = {
      loop: data?.looping,
      cFrame: 0,
      elapsed: 0,
      lastTime: 0,
      delta: 0,
      lastEvent: -1,
      events: [],
      animation: data,
    };

    let clip: OdysseyModelAnimation;
    if(typeof anim === 'number'){
      clip = this.odysseyAnimations[anim];
    }else if(typeof anim === 'string'){
      clip = this.odysseyAnimationMap.get(anim.toLowerCase().trim());
    }else{
      clip = anim;
    }

    if(!clip){
      return;
    }

    let f = typeof flags === 'number' ? flags : AuroraAnimationFlag.OVERLAY_SLOT;
    if(!(f & AuroraAnimationFlag.OVERLAY_SLOT) && !(f & AuroraAnimationFlag.ADDITIVE_GESTURE)){
      f |= AuroraAnimationFlag.OVERLAY_SLOT;
    }
    if(state.loop){
      f |= AuroraAnimationFlag.LOOPING;
    }else if(!(f & AuroraAnimationFlag.FIRE_FORGET) && !(f & AuroraAnimationFlag.ADDITIVE_GESTURE)){
      f |= AuroraAnimationFlag.FIRE_FORGET;
    }
    this.animationManager.playOverlayAnimation(clip, f, state);
  }

  stopAnimation(){
    this.animationManager.stopAnimation();
  }

  getAnimationName(): string {
    if(typeof this.animationManager.currentAnimation !== 'undefined'){
      return this.animationManager.currentAnimation.name;
    }
    return undefined;
  }

  /**
   * Ensure nodesByNameIndex is populated for skin binds.
   * Prefer nodes whose name matches names[nameIndex] so head/weapon attaches
   * with their own nameIndex namespaces do not overwrite body slots.
   */
  ensureNodesByNameIndex(): void {
    if(this.nodesByNameIndex.length > 0){
      return;
    }
    this.traverse((obj: THREE.Object3D) => {
      if(!(obj instanceof OdysseyObject3D) || !obj.odysseyModelNode){
        return;
      }
      const nameIndex = obj.odysseyModelNode.nameIndex;
      if(typeof nameIndex !== 'number' || nameIndex < 0){
        return;
      }
      if(this.names[nameIndex] !== obj.name){
        return;
      }
      if(typeof this.nodesByNameIndex[nameIndex] === 'undefined'){
        this.nodesByNameIndex[nameIndex] = obj;
      }
    });
  }

  /**
   * Ensure dfsNodes / dfsIndexByNameIndex match GatherBones order.
   */
  ensureGatherBonesDfs(): void {
    if(this.dfsNodes.length > 0){
      return;
    }
    const root = this.getRootOdysseyNode() ?? this;
    const { dfsNodes, dfsIndexByNameIndex } = buildGatherBonesDfsOrder(root, this.names);
    this.dfsNodes = dfsNodes as OdysseyObject3D[];
    this.dfsIndexByNameIndex = dfsIndexByNameIndex;
  }

  /**
   * Ensure nodesById is populated for anim / Part-id lookups (model node.id).
   * Only register nodes whose name matches this model's names[nameIndex] so head
   * attaches with colliding nodeNumbers do not overwrite body skeletal slots.
   */
  ensureNodesById(): void {
    if(this.nodesById.length > 0){
      return;
    }
    this.traverse((obj: THREE.Object3D) => {
      if(!(obj instanceof OdysseyObject3D) || !obj.odysseyModelNode){
        return;
      }
      const nodeNumber = obj.odysseyModelNode.nodeNumber;
      const nameIndex = obj.odysseyModelNode.nameIndex;
      if(typeof nodeNumber !== 'number' || nodeNumber < 0){
        return;
      }
      if(typeof nameIndex === 'number' && nameIndex >= 0 && this.names[nameIndex] !== obj.name){
        return;
      }
      if(typeof this.nodesById[nodeNumber] === 'undefined'){
        this.nodesById[nodeNumber] = obj;
      }
    });
  }

  /**
   * Bind each skin to its bone slots.
   *
   * (/ ExecuteSkinTransforms / RenderSkinned):
   * - MDX bone index → bone_parts[slot] → GatherBones DFS index
   * - qbone_ref_inv / tbone_ref_inv are parallel to that same DFS walk
   * - On p_bastilabb, nameIndex ≠ DFS for leg slots; treating bone_parts as
   * nameIndex binds the wrong Object3D (e.g. foot instead of thigh)
   *
   * Resolve bone and inverse both via dfsNodes[bone_parts[j]]. Keep MDL
   * inverses and update in skin-local space.
   */
  buildSkeleton(){
    this.bonesInitialized = false;
    this.oldAnim = this.animationManager.currentAnimation;
    this.animationManager.currentAnimation = undefined;
    this.pose();
    this.ensureNodesByNameIndex();
    this.ensureGatherBonesDfs();
    this.ensureNodesById();
    this.updateMatrixWorld(true);

    this.bonesInitialized = true;
    this.animationManager.currentAnimation = this.oldAnim;
  }

  pose(node: OdysseyModel3D|THREE.Object3D = undefined){
    this.bonesInitialized = false;
    if(node){
      try{
        if((node as any).Controllers){
          (node as any).controllers.forEach( (controller: IOdysseyControllerGeneric) => {
            if(controller.data.length){
              switch(controller.type){
                case OdysseyModelControllerType.Position:
                  node.position.set(controller.data[0].x, controller.data[0].y, controller.data[0].z);
                break;
                case OdysseyModelControllerType.Orientation:
                  node.quaternion.set(controller.data[0].x, controller.data[0].y, controller.data[0].z, controller.data[0].w);
                break;
                case OdysseyModelControllerType.Scale:
                  node.scale.set(controller.data[0].value, controller.data[0].value, controller.data[0].value);
                break;
              }
            }
          });
        }
        //node.updateMatrix;
        node.updateMatrixWorld(true);
      }catch(e){}

      for(let i = 0; i < node.children.length; i++){
        this.pose(node.children[i])
      }
    }else{
      for(let i = 0; i < this.children.length; i++){
        this.pose(this.children[i])
      }
    }
  }

  onNodesPosed(_nodes: readonly IAnimatedNode[] | null): void {}

  playEvent(event: string, index: number = 0){
    //console.log(event)
    if(event == 'detonate'){
      let idx = 0;
      for(let i = 0; i < this.emitters.length; i++){
        let emitter = this.emitters[i];
        if(emitter.type == 'OdysseyEmitter'){
          if(emitter.updateType == 'Explosion'){
            if(idx == index){
              emitter.detonate();
            }
            idx++;
          }
        }
      }
    }else{
      this.dispatchEvent({type: 'playEvent', event: event});
    }

  }

  poseAnimationNode(anim: any, node: any){

    if(!this.bonesInitialized)
      return;

    let modelNode: OdysseyObject3D | undefined;
    if(typeof node?.nodeNumber === 'number' && node.nodeNumber >= 0){
      modelNode = this.nodesById?.[node.nodeNumber];
    }
    if(typeof modelNode === 'undefined'){
      modelNode = this.nodes.get(node.name);
    }

    if(typeof modelNode != 'undefined'){
      modelNode.controllers.forEach( (controller: OdysseyController) => {
      //for(let cIDX in node.controllers){

        //let controller = node.controllers[cIDX];
          
        let data = controller.data[0];
        switch(controller.type){
          case OdysseyModelControllerType.Position:
            let offsetX = 0;
            let offsetY = 0;
            let offsetZ = 0;
            if(typeof modelNode.controllers.get(OdysseyModelControllerType.Position) != 'undefined'){
              offsetX = modelNode.controllers.get(OdysseyModelControllerType.Position).data[0].x;
              offsetY = modelNode.controllers.get(OdysseyModelControllerType.Position).data[0].y;
              offsetZ = modelNode.controllers.get(OdysseyModelControllerType.Position).data[0].z;
            }
            modelNode.position.set((data.x + offsetX) * this.Scale, (data.y + offsetY) * this.Scale, (data.z + offsetZ) * this.Scale);

          break;
          case OdysseyModelControllerType.Orientation:
            let offsetQX = 0;
            let offsetQY = 0;
            let offsetQZ = 0;
            let offsetQW = 1;
            if(typeof modelNode.controllers.get(OdysseyModelControllerType.Orientation) != 'undefined'){  
              offsetQX = modelNode.controllers.get(OdysseyModelControllerType.Orientation).data[0].x;
              offsetQY = modelNode.controllers.get(OdysseyModelControllerType.Orientation).data[0].y;
              offsetQZ = modelNode.controllers.get(OdysseyModelControllerType.Orientation).data[0].z;
              offsetQW = modelNode.controllers.get(OdysseyModelControllerType.Orientation).data[0].w;
            }
            if(data.x == 0 && data.y == 0 && data.z == 0 && data.w == 1){
              data.x = offsetQX;
              data.y = offsetQY;
              data.z = offsetQZ;
              data.w = offsetQW;
            }

            modelNode.quaternion.set(data.x, data.y, data.z, data.w);
          break;
          case OdysseyModelControllerType.SelfIllumColor:
            if(modelNode.userData.mesh){
              if(modelNode.userData.mesh.material instanceof THREE.ShaderMaterial){
                modelNode.userData.mesh.material.uniforms.selfIllumColor.value.setRGB(
                  data.x, 
                  data.y, 
                  data.z
                );
                modelNode.userData.mesh.material.defines.SELFILLUMCOLOR = "";
              }else{
                modelNode.userData.mesh.material.emissive.setRGB(
                  data.x, 
                  data.y, 
                  data.z
                );
              }
            }
          break;
          case OdysseyModelControllerType.Color:
            if ((modelNode.odysseyModelNode.nodeType & OdysseyModelNodeType.Light) == OdysseyModelNodeType.Light) {
              (modelNode.odysseyModelNode as OdysseyModelNodeLight).color.setRGB(
                data.x, 
                data.y, 
                data.z
              );
              const colorLight = (modelNode as any).light as OdysseyLight3D | undefined;
              if(colorLight){
                colorLight.color.setRGB(data.x, data.y, data.z);
              }
            }
          break;
          case OdysseyModelControllerType.Multiplier:
            if ((modelNode.odysseyModelNode.nodeType & OdysseyModelNodeType.Light) == OdysseyModelNodeType.Light) {
              (modelNode.odysseyModelNode as OdysseyModelNodeLight).multiplier = data.value;
              const multLight = (modelNode as any).light as OdysseyLight3D | undefined;
              if(multLight){
                multLight.multiplier = data.value;
              }
            }
          break;
          case OdysseyModelControllerType.Radius:
            if ((modelNode.odysseyModelNode.nodeType & OdysseyModelNodeType.Light) == OdysseyModelNodeType.Light) {
              (modelNode.odysseyModelNode as OdysseyModelNodeLight).radius = data.value;
              const radiusLight = (modelNode as any).light as OdysseyLight3D | undefined;
              if(radiusLight){
                radiusLight.radius = data.value;
              }
            }
          break;
          case OdysseyModelControllerType.ShadowRadius:
            if ((modelNode.odysseyModelNode.nodeType & OdysseyModelNodeType.Light) == OdysseyModelNodeType.Light) {
              const shadowLight = (modelNode as any).light as OdysseyLight3D | undefined;
              if(shadowLight){
                shadowLight.shadowRadius = data.value;
              }
            }
          break;
          case OdysseyModelControllerType.VerticalDisplacement:
            if ((modelNode.odysseyModelNode.nodeType & OdysseyModelNodeType.Light) == OdysseyModelNodeType.Light) {
              const dispLight = (modelNode as any).light as OdysseyLight3D | undefined;
              if(dispLight){
                dispLight.verticalDisplacement = data.value;
              }
            }
          break;
        }

      });
      modelNode.updateMatrix();
      if(modelNode.userData.mesh){
        modelNode.userData.mesh.geometry.computeBoundingSphere();
      }

    }

  }

  disableMatrixUpdate(){
    this.traverse( (node) => {
      // Freeze the full graph (bones + meshes). Animation marks dirty locals
      // via markNodeTransformDirty; renderer skips auto updateMatrix on frozen nodes.
      node.matrixAutoUpdate = false;
    });
    // Model root still participates in parent container moves.
    this.matrixAutoUpdate = true;
  }

  enableMatrixUpdate(){
    this.traverse( (node) => {
      node.matrixAutoUpdate = true;
    });
    this.matrixAutoUpdate = true;
  }


  traverseIgnore( ignoreName: string = '', callback?: Function ){

    if(this.name == ignoreName)
      return;
  
    if(typeof callback == 'function')
      callback( this );
  
    var children = this.children;
  
    for ( var i = 0, l = children.length; i < l; i ++ ) {
      if(typeof (children[ i ] as any).traverseIgnore === 'function'){
        (children[ i ] as any).traverseIgnore( ignoreName, callback );
      }
    }
  
  }

  static async SuperModelLoader(resref: string, odysseyModel: OdysseyModel3D): Promise<OdysseyModel3D> {
    return loadOdysseySuperModel(resref, odysseyModel);
  }

  static async FromMDL(model: OdysseyModel, _options: IOdysseyModelLoaderOptions = {} as IOdysseyModelLoaderOptions): Promise<OdysseyModel3D> {
    return createOdysseyModel3DFromMDL(model, _options);
  }

  /** Delegates to {@link parseOdysseyNode}; retained as `OdysseyModel3D.NodeParser` for existing call sites. */
  static NodeParser(
    odysseyModel: OdysseyModel3D,
    parentNode: THREE.Object3D,
    odysseyNode: OdysseyModelNode,
    parseContext: NodeParseContext,
  ): OdysseyObject3D {
    return parseOdysseyNode(odysseyModel, parentNode, odysseyNode, parseContext);
  }

  static NodeMeshBuilder(
    odysseyModel: OdysseyModel3D,
    parentNode: THREE.Object3D,
    odysseyNode: any,
    options: IOdysseyModelLoaderOptions,
  ){
    return buildOdysseyNodeMesh(odysseyModel, parentNode, odysseyNode, options);
  }


  static NodeLightBuilder(odysseyModel: OdysseyModel3D, parentNode: THREE.Object3D, odysseyNode: OdysseyModelNodeLight, options: IOdysseyModelLoaderOptions): OdysseyLight3D {

    const lightNode = new OdysseyLight3D(odysseyNode);
    lightNode.odysseyModel = odysseyModel;
    lightNode.isAnimated = odysseyNode.isAnimDummyNode;
    lightNode.name = (odysseyNode.name || '').toLowerCase();
    // Parent OdysseyObject3D already owns the node transform (parser sets
    // position/quaternion). Keep the light at local origin so world position
    // is not doubled.
    lightNode.position.set(0, 0, 0);
    parentNode.add(lightNode);

    lightNode.parentUUID = odysseyModel.uuid;
    lightNode.userData.odysseyModel = odysseyModel;
    lightNode.userData.odysseyNode = odysseyNode;

    lightNode.priority = odysseyNode.lightPriority;
    lightNode.authoredPriority = odysseyNode.lightPriority;
    lightNode.isAmbient = odysseyNode.ambientFlag ? true : false;
    lightNode.dynamicType = odysseyNode.dynamicFlag | 0;
    lightNode.isDynamic = lightNode.dynamicType !== 0;
    lightNode.affectDynamic = odysseyNode.affectDynamicFlag ? true : false;
    lightNode.castShadow = odysseyNode.shadowFlag ? true : false;
    lightNode.genFlare = odysseyNode.generateFlareFlag ? true : false;
    lightNode.isFading = odysseyNode.fadingLightFlag;
    // light fade pass: fadingLightFlag → initial fade 0, else 1
    lightNode.fadeFactor = odysseyNode.fadingLightFlag ? 0 : 1;
    lightNode.shadowFadeFactor = 0;
    lightNode.maxIntensity = 1;
    lightNode.color = odysseyNode.color;
    lightNode.radius = odysseyNode.radius || 0;
    lightNode.multiplier = odysseyNode.multiplier || 0;
    lightNode.shadowRadius = 0;
    lightNode.verticalDisplacement = 0;
    OdysseyModel3D.NodeLensflareBuilder(odysseyModel, lightNode, odysseyNode, options);
    // manageLighting defaults true: register with the context LightManager.
    // false keeps the OdysseyLight3D model-local (no manager registration).
    const manageLighting = options?.manageLighting !== false;
    if(manageLighting && !!odysseyModel.context?.lightManager){
      odysseyModel.context.lightManager.addLight(lightNode);
    }
    (parentNode as any).light = lightNode;

    odysseyNode.controllers.forEach( (controller) => {
      switch(controller.type){
        case OdysseyModelControllerType.Color:
          lightNode.color = new Color(controller.data[0].x, controller.data[0].y, controller.data[0].z);
        break;
        case OdysseyModelControllerType.Position:
          //odysseyNode.position.set(controller.data[0].x, controller.data[0].y, controller.data[0].z);
        break;
        case OdysseyModelControllerType.Radius:
          lightNode.radius = controller.data[0].value;
        break;
        case OdysseyModelControllerType.Multiplier:
          lightNode.multiplier = controller.data[0].value;
        break;
        case OdysseyModelControllerType.ShadowRadius:
          lightNode.shadowRadius = controller.data[0].value;
        break;
        case OdysseyModelControllerType.VerticalDisplacement:
          lightNode.verticalDisplacement = controller.data[0].value;
        break;
      }
    });

    return lightNode;
  };

  /**
   * Attach MDL flare arrays to the light for.
   * CollectLightsForGivenRoom gates on flarecolorshifts count, not
   * generateflare or flareradius (radius is cull/falloff at draw time).
   */
  static NodeLensflareBuilder(_odysseyModel: OdysseyModel3D, parentNode: OdysseyLight3D, odysseyNode: OdysseyModelNodeLight, _options: IOdysseyModelLoaderOptions){
    const flare = odysseyNode.flare;
    if(!flare?.colorShifts?.length){
      return;
    }

    parentNode.flareRadius = flare.radius || 0;
    parentNode.flareSizes = flare.sizes.slice();
    parentNode.flarePositions = flare.positions.slice();
    parentNode.flareColorShifts = flare.colorShifts.map((c) => new Color(c.r, c.g, c.b));
    parentNode.flareOcclusionFade = 0;
  }


};
