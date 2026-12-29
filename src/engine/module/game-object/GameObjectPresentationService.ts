import { isOutOfShot } from "@engine/multiplayer/hero/storyParty";
import { Frustum, Matrix3, Quaternion, Vector3 } from "@math";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";
import { Node } from "@gpu/scene/Node";
import { CutsceneMode } from '@core/enums/dialog/CutsceneMode';
import type { SWAnimation } from '@engine/rules/SWAnimation';
import { EngineMode } from '@engine/enums/engine/EngineMode';
import type { AreaRoom } from '@engine/module/area/AreaRoom';
import type { GameObject } from '@engine/module/game-object/GameObject';
import { MDLLoader } from '@engine/loaders';
import { GameModels } from '@engine/render/gpu/GameModels';
import {
  getDefaultRuntimeContext,
  type GameObjectRuntimeContext,
} from '@engine/runtime/context';
import { resolveDialogModelVisibility } from './dialogModelVisibility';
import { ReflectionViews } from '@engine/render/ReflectionViews';
import { meshBoxCentre } from './meshBoxCentre';

/** Per model instance: a node at the centre of its mesh bounds (reticle fallback). */
const meshBoxCentreNodes = new WeakMap<object, Node>();

export class GameObjectPresentationService {
  private readonly cameraHookPosition = new Vector3();
  private readonly shadowBlobUp = new Vector3(0, 0, 1);
  private readonly shadowBlobNormal = new Vector3();
  private readonly shadowBlobNormalMatrix = new Matrix3();
  private readonly shadowBlobQuaternion = new Quaternion();

  constructor(
    private readonly host: GameObject,
    private readonly runtime: GameObjectRuntimeContext = getDefaultRuntimeContext(),
  ) {}

  setContext(ctx: any){
    this.host.context = ctx;
  }

  getModel(){
    if((this.host.model as { isObject3D?: boolean } | undefined)?.isObject3D) return this.host.model;
    return this.host.model = GameModels.empty();
  }

  isVisible(){
    return this.host.getModel().visible;
  }

  attachToRoom(room: AreaRoom){
    // Walking re-attaches every tick; staying in the same room changes nothing.
    if(room && room === this.host.room) return;
    this.host.detachFromRoom(this.host.room);
    this.host.room = room;
    this.host.room.attachChildObject(this.host);
    this.host.markCollisionBoundsDirty();
  }

  detachFromRoom(room: AreaRoom){
    if(!room) return;
    room.removeChildObject(this.host);
    this.host.room = undefined;
    this.host.markCollisionBoundsDirty();
  }

  updateRoomAttachment(_delta: number = 0){
    if(this.host.spawned) this.host.updateModelVisibility();
  }

  updatePaused(_delta: number = 0){
    if(this.host.spawned) this.host.updateModelVisibility();
  }

  /**
   * Whether a room that shows holds the object: its own, or any other whose
   * box its middle is in (looking down). One in no room's box is in them all.
   */
  private inActiveRoom(): boolean {
    const own = this.host.room;
    if(own?.model?.userData?.visActive) return true;
    const rooms = this.host.area?.rooms;
    if(!rooms?.length) return false;
    const box = this.host.box;
    const settled = !!box && !box.isEmpty() && !this.host.collisionBoundsDirty;
    const x = settled ? (box.min.x + box.max.x) / 2 : this.host.position.x;
    const y = settled ? (box.min.y + box.max.y) / 2 : this.host.position.y;
    let held = false;
    let active = false;
    for(const room of rooms){
      const shows = !!room?.model?.userData?.visActive;
      active ||= shows;
      const bounds = room?.objectBox;
      if(!bounds || bounds.isEmpty()) continue;
      if(x < bounds.min.x || x > bounds.max.x || y < bounds.min.y || y > bounds.max.y) continue;
      if(shows) return true;
      held = true;
    }
    return !held && active;
  }

  updateModelVisibility(){
    const model = this.host.model;
    if(!model) return;
    model.wasOffscreen = !model.visible;
    if(this.host.enableRendering === false || isOutOfShot(this.host)){
      model.visible = false;
      return;
    }
    const mode = this.runtime.getMode();
    if(mode == EngineMode.FREELOOK){
      const player = this.runtime.getCurrentPlayer?.();
      if(player && this.host.id === player.id){
        model.visible = false;
        return;
      }
    }
    if(mode == EngineMode.INGAME || mode == EngineMode.FREELOOK){
      // A room the VIS pass hid hides its objects outright: no bounds refresh
      // or frustum test (moving creatures would otherwise rebuild bounds every tick).
      if(this.host.room && !this.inActiveRoom()){
        // Unless a reflection draws the room (one the window's room sees).
        if(!ReflectionViews.drawsRoom(this.host.room.roomName)){
          model.visible = false;
          return;
        }
        this.host.isOnScreen(); // Refreshes the bounds isReflected tests.
        model.visible = this.isReflected();
        return;
      }
      // On screen, or in a water or glass reflection of the scene. Lights and
      // particles reach past their object, so models that carry them stay live
      // off screen (the renderer still skips the meshes out of view).
      model.visible = this.host.isOnScreen() || this.isReflected() || !!(model as { shinesOffScreen?: boolean }).shinesOffScreen;
      return;
    }
    if(mode == EngineMode.DIALOG || mode == EngineMode.MINIGAME){
      model.visible = resolveDialogModelVisibility({
        mode,
        cutsceneMode: this.runtime.getCutsceneMode?.() ?? CutsceneMode.DIALOG,
        isPartyMember: this.host.isPartyMember(),
        objectCutsceneMode: !!this.host.cutsceneMode,
        hasRoom: !!this.host.room,
        roomModelVisible: !!this.host.room && this.inActiveRoom(),
        posedInWorld: !!this.host.worldSpaceAnimationPose,
      });
    }
  }

  /** Both games ship with real shadows and never fall back to the painted blob. */
  static blobShadows = false;

  async applyShadowBlob(resref: string): Promise<void> {
    this.host.removeShadowBlob();
    if(!GameObjectPresentationService.blobShadows) return;
    if(!resref || !(this.host.model instanceof GpuOdysseyModel)) return;
    try{
      // TSL names the Fx_Shadow_* blobs but does not ship them: no blob, no error.
      const mdl = await MDLLoader.loader.load(resref, { optional: true });
      if(!mdl || !(this.host.model instanceof GpuOdysseyModel)) return;
      const blob = await GameModels.create(mdl, {
        context: this.host.context,
        castShadow: false,
        receiveShadow: false,
        static: true,
      });
      blob.traverse((object) => {
        const mesh = object as { isMesh?: boolean; castShadow: boolean; receiveShadow: boolean };
        if(mesh.isMesh){
          mesh.castShadow = false;
          mesh.receiveShadow = false;
        }
      });
      this.host.shadowBlobModel = blob;
      this.host.model.add(blob);
      this.host.updateShadowBlobOrientation();
      this.host.updateShadowBlobVisibility();
    }catch(_error){}
  }

  updateShadowBlobVisibility(){
    if(!this.host.shadowBlobModel) return;
    if(this.runtime.getMode() == EngineMode.FREELOOK){
      const player = this.runtime.getCurrentPlayer?.();
      if(player && this.host.id === player.id){
        this.host.shadowBlobModel.visible = false;
        return;
      }
    }
    this.host.shadowBlobModel.visible =
      (this.runtime.areShadowsEnabled?.() ?? false) && this.host.shadowsEnabled;
  }

  updateShadowBlobOrientation(){
    if(!this.host.shadowBlobModel) return;
    // The model already leans with the ground, and the blob with it.
    if((this.host as { leaning?: boolean }).leaning){
      this.host.shadowBlobModel.quaternion.identity();
      return;
    }
    const normal = this.host.getGroundNormalForShadowBlob();
    if(normal.lengthSq() < 1e-8) return;
    this.shadowBlobQuaternion.setFromUnitVectors(this.shadowBlobUp, normal);
    this.host.shadowBlobModel.quaternion.copy(this.shadowBlobQuaternion);
  }

  getGroundNormalForShadowBlob(): Vector3 {
    const face = this.host.collisionManager.groundFace;
    if(face?.normal){
      this.shadowBlobNormal.copy(face.normal);
      if(this.host.room?.model?.matrixWorld){
        this.shadowBlobNormal.applyMatrix3(
          this.shadowBlobNormalMatrix.getNormalMatrix(this.host.room.model.matrixWorld),
        );
      }
      return this.shadowBlobNormal.normalize();
    }
    return this.shadowBlobUp;
  }

  setShadowsEnabled(enabled: boolean){
    this.host.shadowsEnabled = !!enabled;
    this.host.updateShadowBlobVisibility();
  }

  removeShadowBlob(){
    if(!this.host.shadowBlobModel) return;
    this.host.shadowBlobModel.removeFromParent();
    try{ this.host.shadowBlobModel.dispose(); }catch(_error){}
    this.host.shadowBlobModel = undefined;
  }

  getCameraHookPosition(){
    if(this.host.model?.getNodeWorldPosition('camerahook', this.cameraHookPosition)){
      if(this.cameraHookPosition.lengthSq() < 1e-6 && this.host.position.lengthSq() > 1e-4){
        this.cameraHookPosition.copy(this.host.position);
        this.cameraHookPosition.z += 1.5;
      }
      return this.cameraHookPosition;
    }
    this.cameraHookPosition.copy(this.host.position);
    this.cameraHookPosition.z += 1.5;
    return this.cameraHookPosition;
  }

  getCameraHeight(){
    return this.host.model?.camerahook ? this.host.model.camerahook.position.z : 1.5;
  }

  getReticleNode(): Node | undefined {
    const model = this.host.model;
    if(!model) return undefined;
    return model.lookathook || this.getMeshBoxCentreNode(model);
  }

  /**
   * With no lookathook to aim at, both games put the reticle at the centre of the
   * model's mesh bounds (built once at load, hidden meshes included), not at
   * the model's origin. An invisible placeable such as the Ebon Hawk galaxy
   * map has only a hidden box mesh, so its reticle sits in that box.
   */
  private getMeshBoxCentreNode(model: NonNullable<GameObject['model']>): Node {
    const cached = meshBoxCentreNodes.get(model);
    if(cached) return cached;
    const root = (model as { sourceModel?: { rootNode?: unknown } }).sourceModel?.rootNode;
    const centre = meshBoxCentre(root as Parameters<typeof meshBoxCentre>[0]);
    if(!centre) return model;
    const node = new Node();
    node.name = 'reticle_mesh_centre';
    node.position.copy(centre);
    model.add(node);
    meshBoxCentreNodes.set(model, node);
    return node;
  }

  /** A node of the object's own model; for a creature, its body. */
  getModelNodeByName(name: string){
    return this.host.model?.findNode?.(name);
  }

  /** A node of the head a creature wears, or of its body when the two are one model. */
  getFaceNodeByName(name: string){
    return this.host.model?.faceModel?.findNode(name);
  }

  dialogPlayAnimation(anim: SWAnimation = {} as SWAnimation){
    console.log('dialogPlayAnimation', anim);
    if(!this.host.model){
      console.warn('dialogPlayAnimation failed');
      console.log(this.host, anim);
      return;
    }
    const animation = this.host.model.odysseyAnimations.find(
      (candidate) => candidate.name.toLocaleLowerCase() == anim.name.toLocaleLowerCase(),
    );
    if(!animation) return;
    this.host.dialogAnimation = { animation, data: anim, started: false };
  }

  dialogResetAnimationState(){
    this.host.dialogAnimationState = {
      animationIndex: -1,
      animation: undefined,
      data: undefined,
      started: false,
    };
  }

  computeBoundingBox(force: boolean = false){
    if(!force && !this.host.collisionBoundsDirty && !this.host.collisionMatrixDirty){
      return this.host.box;
    }
    if(this.host.collisionManager?.refreshObjectBounds){
      this.host.collisionManager.refreshObjectBounds(force);
      return this.host.box;
    }
    if(this.host.container) this.host.container.updateMatrixWorld(force);
    else if(this.host.model) this.host.model.updateMatrixWorld(force);
    if(this.host.model instanceof GpuOdysseyModel) this.host.model.computeWorldBounds(this.host.box);
    this.host.collisionBoundsDirty = false;
    this.host.collisionMatrixDirty = false;
    return this.host.box;
  }

  /**
   * Whether a planar reflection sees the object (a door behind the camera in
   * the window ahead), or the second camera of a machinima transition does.
   * Runs after isOnScreen, which refreshes the bounds.
   */
  isReflected(){
    const second = ReflectionViews.second;
    if(second && !this.host.area?.renderSettings.fog.isBeyondFar(this.host.position.distanceTo(second.position)) && second.frustum.intersectsSphere(this.host.sphere)) return true;
    if(!ReflectionViews.count) return false;
    if(this.host.area?.renderSettings.fog.isBeyondFar(this.host.distanceToCamera)) return false;
    return ReflectionViews.intersectsSphere(this.host.sphere);
  }

  isOnScreen(frustum: Frustum){
    const cameraPosition = this.runtime.getCurrentCameraPosition?.();
    if(cameraPosition){
      this.host.distanceToCamera = this.host.position.distanceTo(cameraPosition);
    }
    if(this.host.area?.renderSettings.fog.isBeyondFar(this.host.distanceToCamera)) return false;
    if(this.host.collisionMatrixDirty || this.host.collisionBoundsDirty){
      this.host.computeBoundingBox();
    }
    this.host.box.getBoundingSphere(this.host.sphere);
    return frustum.intersectsSphere(this.host.sphere);
  }

  setOpacity(opacity: number){
    if(this.host.model instanceof GpuOdysseyModel) this.host.model.setOpacity(opacity);
  }

  static shadowBlobResRefFromSizeCategory(sizeCategory: number): string {
    switch(sizeCategory | 0){
      case 1:
      case 2: return 'Fx_Shadow_S';
      case 4:
      case 5: return 'Fx_Shadow_L';
      default: return 'Fx_Shadow_M';
    }
  }

  static shadowBlobResRefFromPlaceableShadowSize(shadowSize: number): string {
    switch(shadowSize | 0){
      case 0: return 'Fx_Shadow_S';
      case 2: return 'Fx_Shadow_L';
      default: return 'Fx_Shadow_M';
    }
  }
}
