import { Box3, Matrix4, Vector3, type Intersection, type Raycaster } from "@math";
import { ForgeGameObject, POLYGON_FILL_OPACITY } from "@apps/forge/module-editor/ForgeGameObject";
import { shouldBuildFromMdl } from "@apps/forge/helpers/keyModelLoad";
import { roomWalkmeshMatrix } from "@apps/forge/helpers/roomWalkmeshMatrix";
import { ForgeState } from "@apps/forge/states/ForgeState";
import * as KotOR from "@apps/forge/KotOR";
import { createForgeModel } from "@apps/forge/helpers/forgeModels";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { walkmeshDoorways } from "@apps/forge/module-editor/room/roomLinks";
import { roomSource } from "@apps/forge/module-editor/room/roomSources";

/** A room model's files. */
export interface RoomModelBuffers {
  mdl: Uint8Array;
  mdx: Uint8Array;
}

function sameFile(a: Uint8Array, b: Uint8Array): boolean {
  if(a === b) return true;
  if(a.length !== b.length) return false;
  for(let i = 0; i < a.length; i++) if(a[i] !== b[i]) return false;
  return true;
}

export class ForgeRoom extends ForgeGameObject {

  ambientScale: number = 0;
  envAudio: number = 0;
  /** TSL's own room settings, as read from the area file. */
  tslFields: KotOR.GFFField[] = [];
  roomName: string;

  model: KotOR.GpuOdysseyModel | undefined;
  walkmesh: KotOR.OdysseyWalkMesh | undefined;
  /** The walkmesh was painted in the editor: it is saved into the project. */
  walkmeshEdited = false;
  /** The walkmesh was read from the project, not the game. */
  walkmeshFromProject = false;
  /** A face drawn highlighted (the paint brush's), or -1. */
  walkmeshHighlightFace = -1;
  /**
   * The walkmesh's doorways (see roomLinks): the edges that open into a room
   * in the walkmesh the game ships, kept when the room stands somewhere one
   * of them leads nowhere and it is walled off.
   */
  doorways = new Set<string>();
  /**
   * The files the room model was built from, when it wasn't built from the
   * shared model cache: the project's copy, one turned in the editor, or the
   * game's read past the project's (undo back to before a turn was saved).
   */
  private modelFiles: (RoomModelBuffers & { name: string }) | undefined;
  /** The model is the room's own (a copy, turned or reskinned here): it is saved into the project. */
  modelEdited = false;
  /** The model was turned here, so it no longer sits as the game's walkmesh expects. */
  private modelTurned = false;
  /**
   * The room this one was copied from here: until the copy is saved, its
   * walkmesh is read from that room's files, since this name has none yet.
   */
  copiedFrom: string | undefined;
  /** A walkmesh handed over with the copy (one copied from a room in the area), and where it sits. */
  private copiedWalkmesh: { buffer: Uint8Array; origin: Vector3 } | undefined;
  /** The model was read from the project, not the game. */
  modelFromProject = false;
  /** The walkmesh as last written, and the revision it was written at. */
  private walkmeshExport: { revision: number; buffer: Uint8Array } | undefined;

  linkedRoomData: KotOR.IVISRoom[] = [];
  linkedRoomNames: string[] = [];
  linkedRooms: Map<string, ForgeRoom> = new Map<string, ForgeRoom>();

  /** Counts the loads begun, so a slow one for an earlier name can't land on top of a later one. */
  private modelLoad = 0;
  private walkmeshLoad = 0;

  private readonly walkmeshMatrix = new Matrix4();
  /**
   * Where the room stood when its walkmesh loaded. Room .wok vertices are in
   * area space, already at that spot; the walkmesh only follows the room's
   * moves in the editor from there.
   */
  private readonly walkmeshOrigin = new Vector3();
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
        this.dropFiles();
        this.load();
      }
    }
  }

  /**
   * Let go of everything read for the room's old name. Kept, its walkmesh
   * would be saved under the new name when that room has none.
   */
  private dropFiles(): void {
    this.modelLoad++;
    this.walkmeshLoad++;
    this.walkmesh = undefined;
    this.walkmeshFromProject = false;
    this.walkmeshEdited = false;
    this.walkmeshExport = undefined;
    this.walkmeshHighlightFace = -1;
    this.doorways = new Set<string>();
    this.modelFiles = undefined;
    this.modelFromProject = false;
    this.modelEdited = false;
    this.modelTurned = false;
    this.copiedFrom = undefined;
    this.copiedWalkmesh = undefined;
    this.context?.gpuWalkmeshes?.delete(this.walkmeshKey);
    this.area?.invalidateWalkmeshCache?.();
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
   * Toggle the room's walkmesh: its `.wok` when it has one (the copy the
   * brush paints), else the MDL AABB / makmesh nodes inside the room model.
   */
  applyEditorWalkmeshVisibility(visible = this.editorWalkmeshVisible()): void {
    const modelNodesVisible = visible && !this.walkmesh;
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
        obj.visible = modelNodesVisible;
      }
    });
  }

  async loadModel(resRef = ''): Promise<KotOR.GpuOdysseyModel | undefined> {
    const turn = ++this.modelLoad;
    if(this.model){
      this.model.removeFromParent();
      try{ this.model.dispose(); }catch(e){}
      this.model = undefined;
    }

    //Check if the room name is NULL
    if(KotOR.Utility.is2daNULL(this.roomName)){
      return undefined;
    }

    if(!ForgeState.hasGameData){
      return undefined;
    }

    try {
      const name = String(resRef || this.roomName).toLowerCase();
      if(this.modelFiles?.name !== name){
        const project = await ForgeRoom.readProjectModel(name);
        if(turn !== this.modelLoad) return undefined;
        this.modelFiles = project ? { name, ...project } : undefined;
        this.modelFromProject = !!project;
        this.modelEdited = false;
      }
      // A room's own files stay out of the shared model cache.
      const roomFile = this.modelFiles
        ? KotOR.OdysseyModel.FromBuffers(this.modelFiles.mdl, this.modelFiles.mdx)
        : await KotOR.MDLLoader.loader.load(name);
      if(!shouldBuildFromMdl(roomFile, ForgeState.hasGameData)){
        return undefined;
      }
      const room = await createForgeModel(this.context, roomFile, {
        static: true,
        receiveShadow: true,
        aabbMeshes: true,
      });
      if(turn !== this.modelLoad){
        try{ room.dispose(); }catch(e){}
        return undefined;
      }

      this.model = room;
      this.model.userData.gameObject = this;
      this.container.add(this.model);
      this.box.setFromObject(this.container);
      this.model.animLoops = this.model.odysseyAnimations.filter((clip) => (clip.name ?? '').toLowerCase().includes('animloop'));
      if(this.walkmesh) this.model.wok = this.walkmesh;
      // Hide MDL AABB/makmesh until the Layers → Walkmesh toggle enables them.
      this.applyEditorWalkmeshVisibility(false);
      return this.model;
    }catch(e){
      console.error(e);
      return undefined;
    }
  }

  /**
   * Where the room stood for the game's walkmesh: the game's room models
   * carry the same floor as a walkmesh node in their own space, so the
   * walkmesh less that node is the spot. The room's position when the model
   * has no such node (or one not the walkmesh's size), isn't the game's, or
   * the two agree to a centimetre.
   */
  private shippedWalkmeshOrigin(wok: KotOR.OdysseyWalkMesh): Vector3 {
    const out = this.position.clone();
    const model = this.model;
    if(!model || !wok.faces?.length) return out;
    // A copy's model and walkmesh were made together, wherever they came from.
    if(!this.copiedFrom && (this.modelTurned || this.modelFromProject)) return out;
    model.updateWorldMatrix(true, true);
    const toModel = new Matrix4().copy(model.matrixWorld).invert();
    let node: Box3 | undefined;
    model.traverse((obj) => {
      const type = ((obj as { odysseyModelNode?: { nodeType?: number } }).odysseyModelNode
        ?? (obj.userData?.odysseyModelNode as { nodeType?: number } | undefined))?.nodeType;
      if(typeof type !== 'number' || (type & OdysseyModelNodeType.AABB) !== OdysseyModelNodeType.AABB) return;
      const box = new Box3().setFromObject(obj).applyMatrix4(toModel);
      if(!box.isEmpty()) node = node ? node.union(box) : box;
    });
    if(!node) return out;
    // Only a node the same size as the walkmesh is the same floor.
    const nodeSize = node.getSize(new Vector3()), wokSize = wok.box.getSize(new Vector3());
    if(Math.abs(nodeSize.x - wokSize.x) > 0.05 || Math.abs(nodeSize.y - wokSize.y) > 0.05 || Math.abs(nodeSize.z - wokSize.z) > 0.05) return out;
    const floor = wok.box.getCenter(new Vector3());
    const local = node.getCenter(new Vector3());
    const spot = new Vector3(floor.x - local.x, floor.y - local.y, floor.z - local.z);
    return spot.distanceTo(this.position) < 0.01 ? out : spot;
  }

  /** @param gameOnly Read the game's walkmesh even when the project has a copy. */
  async loadWalkmesh(resRef = '', gameOnly = false): Promise<KotOR.OdysseyWalkMesh | undefined> {
    if(!ForgeState.hasGameData){
      return undefined;
    }
    const turn = ++this.walkmeshLoad;
    try {
      const projectBuffer = gameOnly ? undefined : await ForgeRoom.readProjectWalkmesh(resRef);
      // A copy not yet saved has no walkmesh of its own: it starts from its source's.
      const handed = !projectBuffer ? this.copiedWalkmesh : undefined;
      const source = !projectBuffer && !handed && this.copiedFrom ? this.copiedFrom : undefined;
      const sourceBuffer = handed?.buffer ?? (source
        ? (await ForgeRoom.readProjectWalkmesh(source)) ?? await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, source)
        : undefined);
      const buffer = projectBuffer ?? sourceBuffer ?? await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, resRef);
      if(turn !== this.walkmeshLoad) return undefined;
      this.walkmeshFromProject = !!projectBuffer;
      this.walkmeshEdited = !!sourceBuffer;
      this.walkmesh = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
      this.walkmesh.name = resRef;
      // The project's walkmesh was written where the room stands; the game's
      // sits where the room stood in the layout it was made for.
      this.walkmeshOrigin.copy(
        projectBuffer ? this.position
          : handed ? handed.origin
          : this.shippedWalkmeshOrigin(this.walkmesh)
      );
      this.walkmeshExport = undefined;
      this.doorways = walkmeshDoorways(this.walkmesh);
      if(projectBuffer || sourceBuffer) await this.addSourceDoorways();
      if(this.model){
        this.model.wok = this.walkmesh;
      }
      this.registerWalkmeshView();
      return this.walkmesh;
    }catch(e){
      // No walkmesh for a name since changed is no news.
      if(turn === this.walkmeshLoad) console.error(e);
    }
    return undefined;
  }

  /**
   * Add the doorways of the game room this one comes from (itself, or the
   * room it was copied from): its own walkmesh may have them walled off
   * where it stands now.
   */
  async addSourceDoorways(): Promise<void> {
    const name = this.roomName.toLowerCase();
    const root = await roomSource(this.copiedFrom ?? name);
    try{
      const shipped = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.wok, root);
      if(shipped?.length){
        for(const key of walkmeshDoorways(new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(shipped)))) this.doorways.add(key);
      }
    }catch{
      // A room only the project has.
    }
  }

  /** The project's own copy of a room model, when it has both files. */
  private static async readProjectModel(name: string): Promise<RoomModelBuffers | undefined> {
    if(!name) return undefined;
    try{
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      const mdlPath = await ProjectFileSystem.locate(`${name}.mdl`);
      const mdxPath = mdlPath && await ProjectFileSystem.locate(`${name}.mdx`);
      if(!mdlPath || !mdxPath) return undefined;
      const [mdl, mdx] = await Promise.all([ProjectFileSystem.readFile(mdlPath), ProjectFileSystem.readFile(mdxPath)]);
      return mdl?.length ? { mdl, mdx: mdx ?? new Uint8Array(0) } : undefined;
    }catch{
      return undefined;
    }
  }

  /** The game's own files for a room model. */
  private static async readGameModel(name: string): Promise<RoomModelBuffers | undefined> {
    const [mdl, mdx] = await Promise.all([
      KotOR.ResourceLoader.loadGameResource(KotOR.ResourceTypes.mdl, name).catch((): Uint8Array | undefined => undefined),
      KotOR.ResourceLoader.loadGameResource(KotOR.ResourceTypes.mdx, name).catch((): Uint8Array | undefined => undefined),
    ]);
    return mdl?.length ? { mdl, mdx: mdx ?? new Uint8Array(0) } : undefined;
  }

  /** The room model's files when the project keeps them: turned here, or read from the project. */
  modelBuffers(): RoomModelBuffers | undefined {
    if(!(this.modelEdited || this.modelFromProject)) return undefined;
    const files = this.modelFiles;
    return files?.name === this.roomName.toLowerCase() ? { mdl: files.mdl, mdx: files.mdx } : undefined;
  }

  /**
   * Turn the room a number of quarter turns counter-clockwise (seen from
   * above) where it stands: its model and its walkmesh. The game places
   * rooms unturned, so the turn goes into the room's own files. Throws when
   * the model can't be turned this way (see turnModel).
   */
  async turnRoom(quarterTurns: number): Promise<boolean> {
    const turns = ((Math.round(quarterTurns) % 4) + 4) % 4;
    if(!turns) return false;
    const name = this.roomName.toLowerCase();
    const current = await this.currentModelFiles();
    if(!current) throw new Error(`${this.roomName} has no model to turn.`);
    this.modelFiles = { name, ...KotOR.editRoomModelFiles(current, { quarterTurns: turns }) };
    this.modelEdited = true;
    this.modelTurned = true;
    // Room walkmeshes are in area space: turn it about where the model's origin was when it loaded.
    if(this.walkmesh){
      this.walkmesh.turnAboutZ(turns, this.walkmeshOrigin.x, this.walkmeshOrigin.y);
      this.walkmeshEdited = true;
      this.area?.invalidateWalkmeshCache?.();
    }
    await this.loadModel(name);
    this.applyEditorWalkmeshVisibility();
    this.updateBoundingBox();
    this.area?.markRoomsChanged();
    return true;
  }

  /** The files the room's model is built from now: its own, else the game's. */
  async currentModelFiles(): Promise<RoomModelBuffers | undefined> {
    const name = this.roomName.toLowerCase();
    if(this.modelFiles?.name === name) return { mdl: this.modelFiles.mdl, mdx: this.modelFiles.mdx };
    return (await ForgeRoom.readProjectModel(name)) ?? await ForgeRoom.readGameModel(name);
  }

  /** Build the room from these model files when it loads (its own copy, not yet saved). */
  presetModelFiles(files: RoomModelBuffers): void {
    this.modelFiles = { name: this.roomName.toLowerCase(), mdl: files.mdl, mdx: files.mdx };
    this.modelEdited = true;
    this.modelFromProject = false;
  }

  /**
   * Make this room a copy of `source` under its own name: the source's model
   * renamed, and its walkmesh (handed over, else read from the source's
   * files when the room loads). The copy is saved into the project, so it
   * never stands in for the source room.
   */
  async copyFrom(source: string, from?: { files?: RoomModelBuffers; walkmesh?: { buffer: Uint8Array; origin: Vector3 } }): Promise<void> {
    const name = this.roomName.toLowerCase();
    const sourceName = String(source ?? '').toLowerCase();
    const files = from?.files ?? (await ForgeRoom.readProjectModel(sourceName)) ?? await ForgeRoom.readGameModel(sourceName);
    if(!files) throw new Error(`${source} has no model to copy.`);
    this.modelFiles = { name, ...KotOR.editRoomModelFiles(files, { name }) };
    this.modelEdited = true;
    this.modelFromProject = false;
    this.copiedFrom = sourceName;
    this.copiedWalkmesh = from?.walkmesh
      ? { buffer: from.walkmesh.buffer, origin: from.walkmesh.origin.clone() }
      : undefined;
  }

  /** The textures (and lightmaps, apart) the room's model draws with. */
  async textureNames(): Promise<{ textures: string[]; lightmaps: string[] }> {
    const files = await this.currentModelFiles();
    if(!files) return { textures: [], lightmaps: [] };
    return KotOR.modelTextures(KotOR.OdysseyModel.FromBuffers(files.mdl, files.mdx));
  }

  /** Swap the textures the room's model draws with (old name → new name); true when any changed. */
  async retextureRoom(swap: Record<string, string>): Promise<boolean> {
    const changes = Object.fromEntries(Object.entries(swap).filter(([from, to]) => from && to && from.toLowerCase() !== to.toLowerCase()));
    if(!Object.keys(changes).length) return false;
    for(const to of Object.values(changes)){
      if(!KotOR.isResRef(to)) throw new Error(`"${to}" isn't a valid texture name.`);
    }
    const name = this.roomName.toLowerCase();
    const current = await this.currentModelFiles();
    if(!current) throw new Error(`${this.roomName} has no model to reskin.`);
    this.modelFiles = { name, ...KotOR.editRoomModelFiles(current, { textures: changes }) };
    this.modelEdited = true;
    await this.loadModel(name);
    this.applyEditorWalkmeshVisibility();
    this.updateBoundingBox();
    return true;
  }

  /**
   * The room's drawn triangles and walkable floor, in world space, for
   * working out what it can see. Nine floats a triangle.
   */
  async sightGeometry(): Promise<{ geometry: Float32Array; floor: Float32Array }> {
    const floor: number[] = [];
    const wok = this.walkmesh;
    for(const face of wok?.walkableFaces ?? []){
      for(const index of [face.a, face.b, face.c]){
        const v = wok!.vertices[index];
        floor.push(v.x, v.y, v.z);
      }
    }
    const geometry: number[] = [];
    try{
      const files = await this.currentModelFiles();
      if(files){
        const model = KotOR.OdysseyModel.FromBuffers(files.mdl, files.mdx);
        const origin = this.position;
        type Quat = [number, number, number, number];
        const turn = (q: Quat, x: number, y: number, z: number): [number, number, number] => {
          const [qx, qy, qz, qw] = q;
          const ix = qw * x + qy * z - qz * y, iy = qw * y + qz * x - qx * z, iz = qw * z + qx * y - qy * x, iw = -qx * x - qy * y - qz * z;
          return [ix * qw - iw * qx - iy * qz + iz * qy, iy * qw - iw * qy - iz * qx + ix * qz, iz * qw - iw * qz - ix * qy + iy * qx];
        };
        const times = (a: Quat, b: Quat): Quat => [
          a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
          a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
          a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
          a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
        ];
        type SightNode = {
          position: { x: number; y: number; z: number };
          quaternion: { x: number; y: number; z: number; w: number };
          children: SightNode[];
          vertices?: ArrayLike<number>;
          faceIndices?: ArrayLike<number>;
          flagRender?: boolean;
        };
        const visit = (node: SightNode, parentTurn: Quat, parentAt: [number, number, number]) => {
          const offset = turn(parentTurn, node.position.x, node.position.y, node.position.z);
          const at: [number, number, number] = [parentAt[0] + offset[0], parentAt[1] + offset[1], parentAt[2] + offset[2]];
          const q = times(parentTurn, [node.quaternion.x, node.quaternion.y, node.quaternion.z, node.quaternion.w]);
          const v = node.vertices, faces = node.faceIndices;
          if(v && faces?.length && node.flagRender !== false){
            for(let i = 0; i < faces.length; i++){
              const k = faces[i] * 3;
              const p = turn(q, v[k], v[k + 1], v[k + 2]);
              geometry.push(p[0] + at[0] + origin.x, p[1] + at[1] + origin.y, p[2] + at[2] + origin.z);
            }
          }
          for(const child of node.children ?? []) visit(child, q, at);
        };
        visit(model.rootNode as unknown as SightNode, [0, 0, 0, 1], [0, 0, 0]);
      }
    }catch(e){
      console.warn(`Couldn't read ${this.roomName}'s model for visibility`, e);
    }
    return { geometry: new Float32Array(geometry), floor: new Float32Array(floor) };
  }

  /** Where the room's walkmesh sits: the spot the room stood at when its vertices were written. */
  walkmeshSpot(): Vector3 {
    return this.walkmeshOrigin.clone();
  }

  /**
   * Take these model files in place of the current ones (undo and redo of a
   * turn); none means the game's, even when the project has a copy.
   */
  async replaceModel(buffers: RoomModelBuffers | undefined): Promise<void> {
    const name = this.roomName.toLowerCase();
    if(buffers){
      if(this.modelFiles?.name === name && sameFile(this.modelFiles.mdl, buffers.mdl) && sameFile(this.modelFiles.mdx, buffers.mdx)) return;
      this.modelFiles = { name, ...buffers };
      this.modelEdited = true;
    }else{
      if(!this.modelEdited && !this.modelFromProject) return;
      const game = await ForgeRoom.readGameModel(name);
      this.modelFiles = game ? { name, ...game } : undefined;
      this.modelEdited = false;
      this.modelFromProject = false;
    }
    await this.loadModel(name);
    this.applyEditorWalkmeshVisibility();
    this.updateBoundingBox();
  }

  /** The project's own copy of a room walkmesh, if it has one. */
  private static async readProjectWalkmesh(resRef: string): Promise<Uint8Array | undefined> {
    const name = String(resRef || '').toLowerCase();
    if(!name) return undefined;
    try{
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      const path = await ProjectFileSystem.locate(`${name}.wok`);
      if(!path) return undefined;
      const buffer = await ProjectFileSystem.readFile(path);
      return buffer?.length ? buffer : undefined;
    }catch{
      return undefined;
    }
  }

  /** Take this walkmesh in place of the current one (undo and redo of paint). */
  replaceWalkmesh(buffer: Uint8Array, edited: boolean): void {
    this.walkmeshLoad++;
    const wok = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
    wok.name = this.roomName;
    this.walkmesh = wok;
    if(this.model) this.model.wok = wok;
    // The buffer is written where the room stands now.
    this.walkmeshOrigin.copy(this.position);
    this.walkmeshExport = { revision: wok.renderRevision, buffer };
    for(const key of walkmeshDoorways(wok)) this.doorways.add(key);
    this.walkmeshEdited = edited;
    this.walkmeshHighlightFace = -1;
    this.area?.invalidateWalkmeshCache?.();
  }

  /**
   * Move the walkmesh itself to where the room has been moved since it
   * loaded, so it is written in place (the game reads room walkmeshes as they
   * are, wherever the layout puts the room). True when it moved.
   */
  bakeWalkmeshMove(): boolean {
    const wok = this.walkmesh;
    if(!wok) return false;
    const dx = this.position.x - this.walkmeshOrigin.x;
    const dy = this.position.y - this.walkmeshOrigin.y;
    const dz = this.position.z - this.walkmeshOrigin.z;
    if(Math.abs(dx) < 1e-5 && Math.abs(dy) < 1e-5 && Math.abs(dz) < 1e-5) return false;
    wok.translate(dx, dy, dz);
    this.walkmeshOrigin.copy(this.position);
    this.walkmeshEdited = true;
    this.area?.invalidateWalkmeshCache?.();
    return true;
  }

  /** How far the room has moved since its walkmesh was last moved with it. */
  walkmeshOffset(): { x: number; y: number; z: number } {
    return {
      x: this.position.x - this.walkmeshOrigin.x,
      y: this.position.y - this.walkmeshOrigin.y,
      z: this.position.z - this.walkmeshOrigin.z,
    };
  }

  /** Set doorway transitions (edge index → room index, or -1); true when any changed. */
  setWalkmeshTransitions(changes: Map<number, number>): boolean {
    const wok = this.walkmesh;
    if(!wok || !changes.size) return false;
    let changed = false;
    for(const [index, transition] of changes){
      const edge = wok.edges.get(index);
      if(!edge || edge.transition === transition) continue;
      edge.transition = transition;
      changed = true;
    }
    if(changed){
      wok.renderRevision++;
      this.walkmeshEdited = true;
      this.area?.invalidateWalkmeshCache?.();
    }
    return changed;
  }

  /** The walkmesh as written to disk, rewritten only when it changed. */
  walkmeshBuffer(): Uint8Array | undefined {
    const wok = this.walkmesh;
    if(!wok) return undefined;
    if(this.walkmeshExport?.revision !== wok.renderRevision){
      // Writing may put walkable faces first, which counts as a change.
      const buffer = wok.toExportBuffer();
      this.walkmeshExport = { revision: wok.renderRevision, buffer };
    }
    return this.walkmeshExport.buffer;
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
      // Faint, with solid edges, so the room model shows through it.
      opacity: POLYGON_FILL_OPACITY,
      edges: true,
      get highlightFace() { return room.walkmeshHighlightFace; },
      highlightColor: { r: 1, g: 1, b: 1 },
      get visible() { return !!room.walkmesh && room.editorWalkmeshVisible() && room.inViewportScene(); },
    });
  }

  /** Where the walkmesh sits in the world: moved with the room since it loaded, lifted off the floor. */
  walkmeshWorldMatrix(): Matrix4 {
    const frame = (this.model ?? this.container) as unknown as KotOR.Gpu.Node;
    frame.updateWorldMatrix(true, false);
    return roomWalkmeshMatrix(frame.matrixWorld, this.walkmeshOrigin, this.walkmeshMatrix);
  }

  /** Grow `out` by this room's walkmesh in world space. False when it has none. */
  expandByWalkmesh(out: Box3): boolean {
    // Some rooms ship a walkmesh with no faces, whose box sits at the origin.
    const box = this.walkmesh?.faces?.length ? this.walkmesh.box : undefined;
    if(!box || box.isEmpty()) return false;
    out.union(box.clone().applyMatrix4(this.walkmeshWorldMatrix()));
    return true;
  }

  /** The nearest walkmesh face `raycaster` hits, while the room is in the scene. */
  raycastWalkmesh(raycaster: Raycaster, filter?: (face: KotOR.OdysseyFace3) => boolean): Intersection<KotOR.OdysseyWalkMesh> | null {
    if(!this.walkmesh || !this.inViewportScene()) return null;
    this.walkmesh.matrixWorld.copy(this.walkmeshWorldMatrix());
    const hits = this.walkmesh.raycast(raycaster, undefined, filter);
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
