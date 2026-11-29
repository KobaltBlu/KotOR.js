import { Matrix4, type Intersection, type Raycaster } from "@math";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { shouldBuildFromMdl } from "@apps/forge/helpers/keyModelLoad";
import { ForgeState } from "@apps/forge/states/ForgeState";
import * as KotOR from "@apps/forge/KotOR";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

export class ForgeRoom extends ForgeGameObject {

  ambientScale: number = 0;
  envAudio: number = 0;
  roomName: string;

  model: KotOR.OdysseyModel3D | undefined;
  walkmesh: KotOR.OdysseyWalkMesh | undefined;

  linkedRoomData: KotOR.IVISRoom[] = [];
  linkedRoomNames: string[] = [];
  linkedRooms: Map<string, ForgeRoom> = new Map<string, ForgeRoom>();

  /** Whether the Layers → Walkmesh toggle wants this room's .wok drawn. */
  private walkmeshShown = false;
  private readonly walkmeshMatrix = new Matrix4();
  private static readonly walkmeshLift = new Matrix4().makeTranslation(0, 0, 0.001);
  private static nextWalkmeshKey = 0;
  private readonly walkmeshKey = `room:${ForgeRoom.nextWalkmeshKey++}`;

  constructor(roomName: string){
    super();
    this.roomName = roomName;
    this.addEventListener('onPropertyChange', this.onPropertyChange.bind(this));
  }

  onPropertyChange(property: string, newValue: any, oldValue: any){
    if(property === 'roomName'){
      if(newValue !== oldValue){
        this.load();
      }
    }
  }

  setAmbientScale(scale: number){
    this.ambientScale = scale;
  }

  setEnvAudio(audio: number){
    this.envAudio = audio;
  }

  setRoomName(name: string){
    const oldName = this.roomName;
    this.roomName = name;
    // Invalidate walkmesh cache when room name changes
    if(oldName !== name && this.area){
      this.area.invalidateWalkmeshCache();
    }
  }

  getEditorName(): string {
    return this.roomName;
  }

  setLinkedRooms(array: KotOR.IVISRoom[] = []){
    this.linkedRoomData = array;
    this.linkedRoomNames = array.map(room => room.name);
  }

  linkRooms(){
    for(let i = 0, iLen = this.linkedRoomData.length; i < iLen; i++){
      const room = this.area?.getRoomByName(this.linkedRoomData[i].name);
      if(!room){ continue; }
      this.linkedRooms.set(this.linkedRoomData[i].name, room);
    }
  }

  async load(){
    await this.loadModel(this.roomName);
    await this.loadWalkmesh(this.roomName);
    this.applyEditorWalkmeshVisibility();
    this.updateBoundingBox();
  }

  /** Whether the module editor currently wants walkmeshes shown. */
  private editorWalkmeshVisible(): boolean {
    return this.context?.visibilityState?.walkmesh === true;
  }

  /**
   * Toggle both room walkmesh representations:
   * - `.wok` collision mesh
   * - MDL AABB / makmesh nodes inside the room model
   */
  applyEditorWalkmeshVisibility(visible = this.editorWalkmeshVisible()): void {
    this.walkmeshShown = visible;
    if (!this.model) {
      return;
    }
    this.model.traverse((obj) => {
      const node =
        (obj as { odysseyModelNode?: { nodeType?: number } }).odysseyModelNode ||
        (obj.userData?.odysseyModelNode as { nodeType?: number } | undefined);
      if (!node || typeof node.nodeType !== "number") {
        return;
      }
      if ((node.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB) {
        obj.visible = visible;
      }
    });
  }

  async loadModel(resRef = ''): Promise<KotOR.OdysseyModel3D | undefined> {
    //Check if the room name is NULL
    if(KotOR.Utility.is2daNULL(this.roomName)){
      return this.model;
    }

    if(this.model instanceof KotOR.OdysseyModel3D){
      this.model.removeFromParent();
      try{ this.model.dispose(); }catch(e){}
      this.model = undefined;
    }

    if(!ForgeState.hasGameData){
      return undefined;
    }

    try {
      const roomFile = await KotOR.MDLLoader.loader.load(resRef || this.roomName);
      if(!shouldBuildFromMdl(roomFile, ForgeState.hasGameData)){
        return undefined;
      }
      const room: KotOR.OdysseyModel3D = await KotOR.OdysseyModel3D.FromMDL(roomFile, {
        context: this.context,
        castShadow: false,
        receiveShadow: true,
        mergeStatic: true,
        disableMatrixUpdate: false,
        editorMode: true,
        attachMdlAabbMesh: true,
      });

      this.model = room;
      this.model.userData.gameObject = this;
      this.container.add(this.model);
      this.box.setFromObject(this.container);

      if(this.model.odysseyAnimations.length){
        for(let animI = 0; animI < this.model.odysseyAnimations.length; animI++){
          if(this.model.odysseyAnimations[animI].name.indexOf('animloop') >= 0){
            this.model.animLoops.push(
              this.model.odysseyAnimations[animI]
            );
          }
        }
      }
      // Hide MDL AABB/makmesh until the Layers → Walkmesh toggle enables them.
      this.applyEditorWalkmeshVisibility(false);
      return this.model;
    }catch(e){
      console.error(e);
      return undefined;
    }
  }

  async loadWalkmesh(resRef = ''): Promise<KotOR.OdysseyWalkMesh | undefined> {
    if(!ForgeState.hasGameData){
      return undefined;
    }
    try {
      const buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, resRef);
      this.walkmesh = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
      this.walkmesh.name = resRef;
      if(this.model){
        this.model.wok = this.walkmesh;
      }
      this.walkmeshShown = this.editorWalkmeshVisible();
      this.registerWalkmeshView();
      return this.walkmesh;
    }catch(e){
      console.error(e);
    }
    return undefined;
  }

  /**
   * Draw the .wok in the viewport while the walkmesh layer is on: in the room
   * model's frame (the container's when there is no model), lifted a hair
   * off the floor so it doesn't z-fight it.
   */
  private registerWalkmeshView(): void {
    const room = this;
    const views: Map<string, KotOR.WalkmeshView> | undefined = this.context?.gpuWalkmeshes;
    if(!views) return;
    views.set(this.walkmeshKey, {
      get wok() { return room.walkmesh!; },
      get matrix() { return room.walkmeshWorldMatrix(); },
      opacity: 1,
      get visible() { return !!room.walkmesh && room.walkmeshShown && room.inViewportScene(); },
    });
  }

  /** Where the walkmesh sits in the world: the room model's frame, lifted off the floor. */
  walkmeshWorldMatrix(): Matrix4 {
    const frame = (this.model ?? this.container) as unknown as KotOR.Gpu.Node;
    frame.updateWorldMatrix(true, false);
    return this.walkmeshMatrix.multiplyMatrices(frame.matrixWorld, ForgeRoom.walkmeshLift);
  }

  /** The nearest walkmesh face `raycaster` hits, while the room is in the scene. */
  raycastWalkmesh(raycaster: Raycaster): Intersection<KotOR.OdysseyWalkMesh> | null {
    if(!this.walkmesh || !this.inViewportScene()) return null;
    this.walkmesh.matrixWorld.copy(this.walkmeshWorldMatrix());
    const hits = this.walkmesh.raycast(raycaster);
    let nearest: Intersection<KotOR.OdysseyWalkMesh> | null = null;
    for(const hit of hits){
      if(!nearest || hit.distance < nearest.distance) nearest = hit;
    }
    return nearest;
  }

  /** Whether this room's container is still in the viewport's scene (not removed from the area). */
  private inViewportScene(): boolean {
    const scene = this.context?.scene;
    for(let n: { parent?: unknown } | null = this.container as unknown as { parent?: unknown }; n; n = (n.parent as typeof n) ?? null){
      if(n === scene) return true;
    }
    return false;
  }

}
