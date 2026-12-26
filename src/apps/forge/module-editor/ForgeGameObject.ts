import { cloneGffStruct, gffSource, mergeGffStruct, withGffSource, type GffSource } from "@apps/forge/helpers/gffMerge";
import { fitBlueprintNumber } from "@apps/forge/module-editor/blueprintNumbers";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import * as KotOR from "@apps/forge/KotOR";
import { Box3, Color, Euler, LinearSRGBColorSpace, Matrix4, Quaternion, Sphere, Vector3 } from "@math";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import {
  VERTEX_HANDLE_FILL,
  VERTEX_HANDLE_FILL_SELECTED,
  VERTEX_HANDLE_OUTLINE,
  VERTEX_HANDLE_OUTLINE_SCALE,
} from "@apps/forge/module-editor/vertexHandleVisuals";
import { HIGHLIGHT_SELECTED_COLOR } from "@apps/forge/module-editor/kernel/highlightColors";
import { cameraFacingMatrix, SPRITE_ALPHA_TEST, type MarkerSprite } from "@apps/forge/module-editor/markerSprites";

/** TabState.tsx is not type-checkable under Jest (`JSX` types). */
interface BlueprintEditorTab {
  /** Edits with the same `coalesceKey` in quick succession are one undo step. */
  updateFile(options?: { coalesceKey?: string }): void;
}

const _helperMatrix = new Matrix4();
const HANDLE_FILL_SHAPE: KotOR.MarkerShape = { kind: 'box', x: 1, y: 1, z: 1 };
const HANDLE_OUTLINE_SHAPE: KotOR.MarkerShape = { kind: 'box', x: VERTEX_HANDLE_OUTLINE_SCALE, y: VERTEX_HANDLE_OUTLINE_SCALE, z: VERTEX_HANDLE_OUTLINE_SCALE };

/**
 * How much of a trigger, encounter or walkmesh fill shows: faint enough to
 * see the model under it, with its edges drawn solid.
 */
export const POLYGON_FILL_OPACITY = 0.3;
/** The edge sits a little above the fill so it doesn't flicker against it or the floor. */
const POLYGON_OUTLINE_LIFT = 0.02;
const _outlinePoint = new Vector3();
const _spritePoint = new Vector3();
const GROUND_RING_SEGMENTS = 32;

/** A hex colour (sRGB) as the linear hex GPU markers and lines take. */
export function linearHex(hex: number): number {
  return new Color(hex).getHex(LinearSRGBColorSpace);
}

/** Bounds-only geometry an editor helper node carries for framing and selection. */
export interface HelperBoundsGeometry {
  boundingBox: Box3;
  computeBoundingBox(): void;
  getAttribute(name: string): undefined;
}

export function helperBoundsGeometry(boundingBox: Box3 = new Box3()): HelperBoundsGeometry {
  return {
    boundingBox,
    computeBoundingBox(): void {},
    getAttribute(): undefined { return undefined; },
  };
}

/** A scene node standing in for an editor helper (its bounds, its owner). */
export type HelperNode = KotOR.Gpu.Node & { geometry: HelperBoundsGeometry };

export function createHelperNode(name: string, owner: unknown, boundingBox?: Box3): HelperNode {
  const helper = new KotOR.Gpu.Node() as HelperNode;
  helper.name = name;
  helper.userData.forgeGameObject = owner;
  helper.geometry = helperBoundsGeometry(boundingBox);
  return helper;
}

type FieldChangeEvent = { target: { value: string; checked?: boolean } };

export class ForgeGameObject extends EventListenerModel {
  context: any;
  container: KotOR.Gpu.Node = new KotOR.Gpu.Node();
  blueprint: KotOR.GFFObject = new KotOR.GFFObject();
  uuid: string = crypto.randomUUID();

  area: any;

  position: Vector3 = new Vector3();
  rotation: Euler = new Euler();
  scale: Vector3 = new Vector3(1, 1, 1);
  quaternion: Quaternion = new Quaternion();
  box: Box3 = new Box3();
  sphere: Sphere = new Sphere();

  templateResRef: string = '';
  templateResType: typeof KotOR.ResourceTypes = KotOR.ResourceTypes.NA;

  private static projectTemplatePathCache = new Map<string, string>();
  private blueprintReloadTimer: ReturnType<typeof setTimeout> | undefined;
  private blueprintReloadToken = 0;

  constructor(){
    super();
    this.position = this.container.position;
    // The container's Euler/Quaternion share the runtime layout.
    this.rotation = this.container.rotation as unknown as Euler;
    this.scale = this.container.scale;
    this.quaternion = this.container.quaternion as unknown as Quaternion;
    this.container.userData.forgeGameObject = this;
  }

  static invalidateProjectTemplatePathCache(): void {
    ForgeGameObject.projectTemplatePathCache.clear();
  }

  setArea(area: any){
    this.area = area;
  }

  setContext(context: any){
    this.context = context;
  }

  setTemplateResRef(resRef: string, resType: typeof KotOR.ResourceTypes){
    this.templateResRef = resRef;
    this.templateResType = resType;
  }

  private modelRequest?: Promise<KotOR.GpuOdysseyModel>;
  private modelRequestId = 0;

  /**
   * Run `load` as the newest model load. An older one still running is told it is outdated,
   * and gives its caller the newest model.
   */
  protected loadLatestModel(
    load: (outdated: () => boolean) => Promise<KotOR.GpuOdysseyModel | undefined>
  ): Promise<KotOR.GpuOdysseyModel> {
    const id = ++this.modelRequestId;
    const request: Promise<KotOR.GpuOdysseyModel> = load(() => id !== this.modelRequestId)
      .then((model) => model ?? this.modelRequest!);
    this.modelRequest = request;
    return request;
  }

  /**
   * Debounced blueprint reload so typing a resref does not thrash disk/KEY loads.
   */
  protected scheduleBlueprintReload(): void {
    if(this.blueprintReloadTimer){
      clearTimeout(this.blueprintReloadTimer);
    }
    this.blueprintReloadTimer = setTimeout(() => {
      this.blueprintReloadTimer = undefined;
      const token = ++this.blueprintReloadToken;
      void this.loadBlueprint().then(() => {
        if(token !== this.blueprintReloadToken){
          return;
        }
        return this.load();
      });
    }, 350);
  }

  /**
   * Read the blueprint again (it was changed or copied) and rebuild from it.
   * The object's own GIT values stay as they are.
   */
  async reloadBlueprint(): Promise<void> {
    if(this.blueprintReloadTimer){
      clearTimeout(this.blueprintReloadTimer);
      this.blueprintReloadTimer = undefined;
    }
    const token = ++this.blueprintReloadToken;
    await this.loadBlueprint();
    if(token === this.blueprintReloadToken){
      await this.load();
    }
  }

  private async resolveTemplateBuffer(): Promise<Uint8Array | undefined> {
    if(!this.templateResRef || this.templateResType === KotOR.ResourceTypes.NA){
      return undefined;
    }
    try{
      return await ForgeGameObject.loadTemplate(this.templateResRef, this.templateResType as unknown as number);
    }catch{
      return undefined;
    }
  }

  /** Read a blueprint: the project's own copy when it has one, else the game's. */
  static async loadTemplate(resRef: string, resType: number): Promise<Uint8Array> {
    const ext = String(KotOR.ResourceTypes.getKeyByValue?.(resType) || "").toLowerCase();
    if(ext && ProjectFileSystem.hasRoot()){
      const fromProject = await ForgeGameObject.readProjectTemplate(resRef, ext);
      if(fromProject?.byteLength){
        return fromProject;
      }
    }
    return KotOR.ResourceLoader.loadResource(resType, resRef);
  }

  private static async readProjectTemplate(resRef: string, ext: string, rescan = true): Promise<Uint8Array | undefined> {
    const key = `${resRef}.${ext}`.toLowerCase();
    let path = ForgeGameObject.projectTemplatePathCache.get(key);
    if(!path){
      try{
        const files = await ProjectFileSystem.readdir("", { recursive: true });
        for(let i = 0; i < files.length; i++){
          const rel = String(files[i] || "").replace(/\\/g, "/");
          const base = rel.split("/").pop() || "";
          if(base){
            ForgeGameObject.projectTemplatePathCache.set(base.toLowerCase(), rel);
          }
        }
      }catch{
        return undefined;
      }
      path = ForgeGameObject.projectTemplatePathCache.get(key);
    }
    if(!path){
      return undefined;
    }
    try{
      return await ProjectFileSystem.readFile(path);
    }catch{
      // The file was moved or deleted since it was found.
      ForgeGameObject.projectTemplatePathCache.delete(key);
      return rescan ? ForgeGameObject.readProjectTemplate(resRef, ext, false) : undefined;
    }
  }

  /**
   * True once this object has values of its own in the GIT: read from one,
   * pasted, or placed and loaded. Those values override its blueprint's, as
   * they do in the game, so a blueprint (re)load must not replace them. Doors
   * and waypoints keep their tag, links and more in the GIT.
   */
  hasInstanceValues = false;

  async loadBlueprint(){
    if(!this.templateResRef || this.templateResType === KotOR.ResourceTypes.NA) return;
    try{
      const buffer = await this.resolveTemplateBuffer();
      if(buffer?.byteLength){
        const gff = new KotOR.GFFObject(buffer);
        const instance = this.hasInstanceValues ? this.instanceForSaving() : undefined;
        this.blueprint = gff;
        this.loadFromBlueprint();
        if(instance){
          this.readInstance(instance);
        }
        this.hasInstanceValues = true;
      }
    }catch(e){
      console.warn(`loadBlueprint failed for ${this.templateResRef}.${KotOR.ResourceTypes.getKeyByValue?.(this.templateResType) || this.templateResType}`, e);
    }
  }

  /** What `buildBlueprint` gave for the blueprint as it stands, to tell edits from the rest. */
  private written?: KotOR.GFFStruct;

  loadFromBlueprint(){
    this.readBlueprint();
    const built = this.buildBlueprint();
    this.written = built && cloneGffStruct(built.RootNode);
  }

  /** Take this object's properties from its blueprint. */
  protected readBlueprint(){
    // stub method to be overridden by child classes
  }

  /** A blueprint made of nothing but this object's properties, with the fields a new UT* file has. */
  protected buildBlueprint(): KotOR.GFFObject | undefined {
    return undefined;
  }

  /** Put the properties that changed into the blueprint. The rest of it stays as it was read. */
  exportToBlueprint(): KotOR.GFFObject {
    const built = this.buildBlueprint();
    if(!built) return this.blueprint;
    const written = cloneGffStruct(built.RootNode);
    if(this.written && this.blueprint){
      built.RootNode = mergeGffStruct({ original: this.blueprint.RootNode, written: this.written }, built.RootNode);
    }
    this.written = written;
    this.blueprint = built;
    return this.blueprint;
  }

  /**
   * Parse an existing GFF buffer, or seed a blank template when File → New
   * passes an empty/undefined buffer (empty Uint8Array is truthy).
   */
  protected applySourceBuffer(buffer?: Uint8Array){
    if(buffer instanceof Uint8Array && buffer.length >= KotOR.GFFObject.HEADER_SIZE){
      this.loadFromBuffer(buffer);
      return;
    }
    this.exportToBlueprint();
  }

  loadFromBuffer(buffer: Uint8Array){
    this.blueprint = new KotOR.GFFObject(buffer);
    this.loadFromBlueprint();
  }

  protected isTslGame(){
    return KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL;
  }

  async load(){
    
  }

  update(delta: number = 0){
    // Stub method to be overridden by child classes
  }

  /** Editor markers this object shows in the WebGPU viewport (helpers for objects drawn without a model). */
  gpuMarkers(): KotOR.ForgeMarker[] {
    return [];
  }

  /**
   * A wireframe helper marker placed by `local` (relative to the object),
   * shown while the named helper exists and the object is visible. Picking it
   * selects this object.
   */
  protected helperMarker(helperName: string, shape: KotOR.MarkerShape, color: number, local: Matrix4 | null, opacity = 1): KotOR.ForgeMarker | null {
    if(!this.container.getObjectByName(helperName) || !this.shownInScene()) return null;
    const matrix = local ? _helperMatrix.multiplyMatrices(this.container.matrixWorld, local) : this.container.matrixWorld;
    return { key: this, shape, matrix: matrix.elements.slice(), color, opacity, wireframe: true };
  }

  /**
   * A sprite standing square to the viewport camera, `height` metres tall,
   * with its bottom centre (or centre, with `centred`) at `local` in object
   * space. Picking it selects this object. None while there is no camera or
   * the object is hidden.
   */
  protected spriteMarker(sprite: MarkerSprite, height: number, local: { x: number; y: number; z: number }, options: { id?: string; centred?: boolean } = {}): KotOR.ForgeMarker | null {
    const camera: KotOR.Gpu.Node | null | undefined = this.context?.currentCamera;
    if(!camera || !this.shownInScene()) return null;
    this.container.updateWorldMatrix(true, false);
    camera.updateWorldMatrix(true, false);
    const at = _spritePoint.set(local.x, local.y, local.z).applyMatrix4(this.container.matrixWorld);
    return {
      key: this,
      id: options.id ?? `${this.uuid}:sprite`,
      shape: { kind: 'quad', width: height * sprite.aspect, height, originY: options.centred ? 0.5 : 0 },
      matrix: cameraFacingMatrix(camera.matrixWorld.elements, at.x, at.y, at.z),
      color: 0xffffff,
      image: sprite.image,
      alphaTest: SPRITE_ALPHA_TEST,
      doubleSided: true,
      renderOrder: 1,
    };
  }

  /** A sprite floating `lift` metres over the middle of a polygon's points (object space). */
  protected polygonSpriteMarker(sprite: MarkerSprite, height: number, vertices: readonly Vector3[], lift: number): KotOR.ForgeMarker | null {
    if(!vertices.length) return null;
    let x = 0, y = 0, z = 0;
    for(const vertex of vertices){ x += vertex.x; y += vertex.y; z += vertex.z; }
    const n = vertices.length;
    return this.spriteMarker(sprite, height, { x: x / n, y: y / n, z: z / n + lift }, { id: `${this.uuid}:icon`, centred: true });
  }

  /**
   * A flat ring on the ground under the object, in object space: the
   * selection colour while selected. With `facing`, an arrow runs out of it
   * along the object's facing.
   */
  protected groundRing(lines: KotOR.LineBuilder, radius: number, color: number, selected: boolean, facing = false): void {
    if(!this.shownInScene()) return;
    this.container.updateWorldMatrix(true, false);
    const hex = linearHex(selected ? HIGHLIGHT_SELECTED_COLOR : color);
    const points: Vector3[] = [];
    for(let i = 0; i < GROUND_RING_SEGMENTS; i++){
      const a = (i / GROUND_RING_SEGMENTS) * Math.PI * 2;
      points.push(new Vector3(Math.cos(a) * radius, Math.sin(a) * radius, POLYGON_OUTLINE_LIFT));
    }
    lines.loop(points, hex, this.container.matrixWorld);
    if(!facing) return;
    // The object's own +Y is its facing.
    const tip = radius * 1.8, wing = radius * 0.35;
    const arrow = [
      [0, radius, 0, tip],
      [0, tip, wing, tip - wing],
      [0, tip, -wing, tip - wing],
    ];
    const m = this.container.matrixWorld;
    for(const [ax, ay, bx, by] of arrow){
      const a = _spritePoint.set(ax, ay, POLYGON_OUTLINE_LIFT).applyMatrix4(m);
      const a0 = a.x, a1 = a.y, a2 = a.z;
      const b = _spritePoint.set(bx, by, POLYGON_OUTLINE_LIFT).applyMatrix4(m);
      lines.segment(a0, a1, a2, b.x, b.y, b.z, hex);
    }
  }

  /** Lines the viewport draws for this object each frame (a polygon's edge); none by default. */
  gpuOutline(_lines: KotOR.LineBuilder, _selected = false): void {}

  /** A polygon's edge as a solid loop just above its fill, where the object is shown. */
  protected polygonOutline(lines: KotOR.LineBuilder, vertices: readonly Vector3[], color: number): void {
    if(vertices.length < 2 || !this.shownInScene()) return;
    this.container.updateWorldMatrix(true, false);
    const lifted = vertices.map((vertex) => _outlinePoint.copy(vertex).setZ(vertex.z + POLYGON_OUTLINE_LIFT).clone());
    lines.loop(lifted, linearHex(color), this.container.matrixWorld);
  }

  private static nextObjectWalkmeshKey = 0;
  private readonly objectWalkmeshKey = `object:${ForgeGameObject.nextObjectWalkmeshKey++}`;
  private readonly objectWalkmeshMatrix = new Matrix4();
  private readonly objectWalkmeshOffset = new Matrix4();

  /**
   * Draw this object's own walkmesh (a door's .dwk, a placeable's .pwk) with
   * the Walkmeshes layer: placed by the object, plus the offset the walkmesh
   * carries, as the game places it.
   */
  protected registerObjectWalkmesh(getWok: () => KotOR.OdysseyWalkMesh | undefined): void {
    const views: Map<string, KotOR.WalkmeshView> | undefined = this.context?.gpuWalkmeshes;
    if(!views) return;
    const object = this;
    views.set(this.objectWalkmeshKey, {
      get wok() { return getWok()!; },
      get matrix() {
        const wok = getWok();
        object.container.updateWorldMatrix(true, false);
        const offset = wok?.header?.position;
        object.objectWalkmeshOffset.makeTranslation(offset?.x ?? 0, offset?.y ?? 0, (offset?.z ?? 0) + POLYGON_OUTLINE_LIFT);
        return object.objectWalkmeshMatrix.copy(object.container.matrixWorld).multiply(object.objectWalkmeshOffset);
      },
      opacity: POLYGON_FILL_OPACITY,
      edges: true,
      get visible() {
        return !!getWok()?.faces?.length
          && object.context?.visibilityState?.walkmesh === true
          && object.shownInScene()
          && object.inContextScene();
      },
    });
  }

  /** Whether the object is still in the viewport's scene (not removed from the area). */
  private inContextScene(): boolean {
    const scene = this.context?.scene;
    for(let node: KotOR.Gpu.Node | null = this.container; node; node = node.parent){
      if(node === scene) return true;
    }
    return false;
  }

  /** Whether this object and every ancestor are visible. */
  protected shownInScene(): boolean {
    for(let node: KotOR.Gpu.Node | null = this.container; node; node = node.parent){
      if(!node.visible) return false;
    }
    return true;
  }

  /**
   * A flat polygon (a trigger or encounter area) in object space, plus its
   * vertex handles while they are shown: drawn over everything, the
   * selected one highlighted. Picking a handle hands back its handle object.
   */
  protected polygonMarkers(
    polygon: { positions: ArrayLike<number>; index: ArrayLike<number>; revision: number },
    color: number,
    handles: { group: KotOR.Gpu.Node; list: readonly KotOR.Gpu.Node[]; selected: number },
  ): KotOR.ForgeMarker[] {
    if(!this.shownInScene() || polygon.index.length < 3) return [];
    this.container.updateWorldMatrix(true, false);
    const markers: KotOR.ForgeMarker[] = [{
      key: this,
      shape: { kind: 'mesh', id: `${this.uuid}:${polygon.revision}`, positions: polygon.positions, index: polygon.index },
      matrix: this.container.matrixWorld.elements.slice(),
      color: linearHex(color),
      // See-through, so the floor and anything standing in it stay visible; the edge is drawn solid (gpuOutline).
      opacity: POLYGON_FILL_OPACITY,
      doubleSided: true,
    }];
    if(!handles.group.visible) return markers;
    handles.group.updateMatrixWorld(true);
    for(let i = 0; i < handles.list.length; i++){
      const handle = handles.list[i];
      const matrix = handle.matrixWorld.elements.slice();
      markers.push(
        { key: handle, id: `${this.uuid}:outline:${i}`, shape: HANDLE_OUTLINE_SHAPE, matrix, color: linearHex(VERTEX_HANDLE_OUTLINE), onTop: true, renderOrder: 998 },
        { key: handle, id: `${this.uuid}:fill:${i}`, shape: HANDLE_FILL_SHAPE, matrix,
          color: linearHex(i === handles.selected ? VERTEX_HANDLE_FILL_SELECTED : VERTEX_HANDLE_FILL), onTop: true, renderOrder: 999 },
      );
    }
    return markers;
  }

  /**
   * Add (or replace) a named helper node spanning `min`..`max` in object
   * space. The viewport draws it as a marker (see gpuMarkers); its bounds
   * feed selection framing, and picking it resolves to this object.
   */
  protected setHelperBounds(helperName: string, min: [number, number, number], max: [number, number, number]): KotOR.Gpu.Node {
    this.container.getObjectByName(helperName)?.removeFromParent();
    const helper = createHelperNode(helperName, this, new Box3(new Vector3(...min), new Vector3(...max)));
    this.container.add(helper);
    return helper;
  }

  updateBoundingBox(){
    this.box.setFromObject(this.container);
  }
  
  getEditorName(): string {
    return this.templateResRef;
  }

  /** This object's entry in the GIT it came from; none for a new one. */
  private instanceSource?: GffSource;

  /** Take this object's values from its GIT entry, and keep the entry so saving changes only what was edited. */
  readInstance(instance: KotOR.GFFStruct): void {
    this.setGITInstance(instance);
    this.hasInstanceValues = true;
    const written = this.currentGITInstance();
    this.instanceSource = written && gffSource(instance, written);
  }

  /** The GIT entry to save or copy this object with. */
  instanceForSaving(): KotOR.GFFStruct | undefined {
    const built = this.currentGITInstance();
    return built && cloneGffStruct(withGffSource(built, this.instanceSource));
  }

  /** This object's GIT instance as it stands now, if its type has one. */
  private currentGITInstance(): KotOR.GFFStruct | undefined {
    const getGITInstance = (this as unknown as { getGITInstance?: () => KotOR.GFFStruct }).getGITInstance;
    return typeof getGITInstance === 'function' ? getGITInstance.call(this) : undefined;
  }

  setGITInstance(instance: KotOR.GFFStruct){
    // stub method to be overridden by child classes
    console.error(`setGITInstance not implemented for ${this.constructor.name}`);
  }

  /**
   * Sanitizes a string to be a valid ResRef (max 16 chars, lowercase, alphanumeric + underscore only)
   */
  sanitizeResRef = (value: string): string => {
    return value.substring(0, 16).toLowerCase().replace(/[^a-z0-9_]/g, '');
  };
  
  /**
   * Clamps a number to valid BYTE range (0-255)
   */
  clampByte = (value: number): number => {
    return Math.max(0, Math.min(255, value));
  };
  
  /**
   * Clamps a number to valid WORD range (0-65535)
   */
  clampWord = (value: number): number => {
    return Math.max(0, Math.min(0xFFFF, value));
  };
  
  /**
   * Creates a handler for updating number fields on a tab state
   */
  createNumberFieldHandler = <T extends ForgeGameObject>(
    setter: (value: number) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
    parser: (value: number) => number = (v) => v
  ) => {
    return (e: FieldChangeEvent) => {
      const raw = parseInt(e.target.value) || 0;
      const value = fitBlueprintNumber(String(property), parser(raw));
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  /**
   * Creates a handler for fields that hold decimals (FLOAT), for ForgeNumberField's onCommit
   */
  createDecimalFieldHandler = <T extends ForgeGameObject>(
    setter: (value: number) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (value: number) => {
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  createNumberArrayFieldHandler = <T extends ForgeGameObject>(
    setter: (value: number[]) => void,
    index: number,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (e: FieldChangeEvent) => {
      const raw = parseInt(e.target.value) || 0;
      const value = instance.getProperty(property) as number[];
      value[index] = fitBlueprintNumber(String(property), raw);
      setter([...value]);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: `${String(property)}:${index}` });
    };
  };
  
  
  /**
   * Creates a handler for updating BYTE fields (0-255)
   */
  createByteFieldHandler = <T extends ForgeGameObject>(
    setter: (value: number) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return this.createNumberFieldHandler(setter, property, instance, tab, this.clampByte);
  };
  
  /**
   * Creates a handler for updating WORD fields (0-65535)
   */
  createWordFieldHandler = <T extends ForgeGameObject>(
    setter: (value: number) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return this.createNumberFieldHandler(setter, property, instance, tab, this.clampWord);
  };
  
  /**
   * Creates a handler for updating boolean/checkbox fields
   */
  createBooleanFieldHandler = <T extends ForgeGameObject>(
    setter: (value: boolean) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (e: FieldChangeEvent) => {
      const value = !!e.target.checked;
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  /**
   * Creates a handler for updating boolean/checkbox fields
   */
  createForgeCheckboxFieldHandler = <T extends ForgeGameObject>(
    setter: (value: boolean) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (value: boolean) => {
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  /**
   * Creates a handler for updating ResRef string fields
   */
  createResRefFieldHandler = <T extends ForgeGameObject>(
    setter: (value: string) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (e: FieldChangeEvent) => {
      const value = this.sanitizeResRef(e.target.value);
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  /**
   * Creates a handler for updating CExoString (textarea) fields
   */
  createCExoStringFieldHandler = <T extends ForgeGameObject>(
    setter: (value: string) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (e: FieldChangeEvent) => {
      setter(e.target.value);
      instance.setProperty(property as keyof T, e.target.value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };
  
  /**
   * Creates a handler for updating CExoLocString fields
   */
  createCExoLocStringFieldHandler = <T extends ForgeGameObject>(
    setter: (value: KotOR.CExoLocString) => void,
    property: keyof T,
    instance: T,
    tab: BlueprintEditorTab,
  ) => {
    return (value: KotOR.CExoLocString) => {
      setter(value);
      instance.setProperty(property as keyof T, value);
      tab.updateFile({ coalesceKey: String(property) });
    };
  };

  getProperty(property: keyof this): any{
    return (this as any)[property];
  }

  setProperty(property: keyof this, value: any){
    const old = (this as any)[property];
    (this as any)[property] = value;
    if(property === 'templateResRef' && value !== old && this.templateResType !== KotOR.ResourceTypes.NA){
      this.scheduleBlueprintReload();
    }
    this.processEventListener('onPropertyChange', [property, value, old]);
    return value;
  }
}