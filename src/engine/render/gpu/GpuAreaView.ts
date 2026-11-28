import * as THREE from "three";
import { Matrix4, Quaternion, Vector3 } from "@math";
import { GPUCamera, GPUContext, Group, Renderer, Scene, type RenderStats } from "@gpu";
import { GameState } from "@engine/runtime/GameState";
import type { Area } from "@engine/module/Area";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import type { GameObject } from "@engine/module/GameObject";
import { buildGpuModel, registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { GpuOdysseyModel } from "@engine/render/gpu/GpuOdysseyModel";

const _matrix = new Matrix4();
const _quaternion = new Quaternion();
const _unit = new Vector3(1, 1, 1);

/**
 * Debug view of the WebGPU backend, drawn with the game camera into a canvas
 * laid over the game's: the area's rooms (static bundles, lightmaps, fog, VIS)
 * and its placeables, doors and creatures as native GpuOdysseyModels (built
 * from MDL data, animated by their own animation manager, GPU skinned).
 *
 * Until game objects own their render models, each object's model plays the
 * clip the game's animation state names, placed from the object's position
 * and rotation.
 *
 * Toggle from devtools: `KotOR.GpuAreaView.enable()` / `.disable()`, and
 * `view.opacity` to compare against the three.js frame.
 */
export class GpuAreaView {
  static instance: GpuAreaView | null = null;

  readonly scene = new Scene();
  readonly camera = new GPUCamera(55, 1, 0.1, 1000, true);
  readonly renderer: Renderer;
  readonly textures: GpuTextureCache;
  private readonly rooms = new Map<string, Group>();
  private readonly building = new Set<string>();
  /** Placeables, doors and creatures with their native models. */
  private readonly objects = new Map<GameObject, GpuOdysseyModel>();
  private readonly buildingObjects = new Set<GameObject>();
  private frameDelta = 0;
  private area: Area | null = null;
  private frameHandle = 0;
  private lastFrameTime = 0;
  private disposed = false;

  private constructor(readonly canvas: HTMLCanvasElement, readonly gpu: GPUContext) {
    this.renderer = new Renderer(gpu, { autoResize: true });
    registerOdysseyShaders(this.renderer.shaders);
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    this.renderer.visibleBundleGroups = new Set();
  }

  static async enable(): Promise<GpuAreaView> {
    if (GpuAreaView.instance) return GpuAreaView.instance;
    const canvas = document.createElement('canvas');
    canvas.dataset.gpuAreaView = '';
    const style = canvas.style;
    style.position = 'fixed';
    style.pointerEvents = 'none';
    style.zIndex = '1';
    document.body.appendChild(canvas);
    const gpu = await GPUContext.create(canvas, { alphaMode: 'opaque' });
    const view = new GpuAreaView(canvas, gpu);
    GpuAreaView.instance = view;
    view.loop();
    return view;
  }

  static disable(): void {
    GpuAreaView.instance?.dispose();
    GpuAreaView.instance = null;
  }

  get opacity(): number {
    return Number(this.canvas.style.opacity || 1);
  }

  set opacity(value: number) {
    this.canvas.style.opacity = String(value);
  }

  get stats(): RenderStats {
    return this.renderer.stats;
  }

  /** Rooms mirrored so far. */
  get roomCount(): number {
    return this.rooms.size;
  }

  /** Placeables, doors and creatures built so far. */
  get objectCount(): number {
    return this.objects.size;
  }

  /** Resolves once every room requested so far is built and its pipelines compiled. */
  async whenReady(): Promise<void> {
    while (this.building.size || this.buildingObjects.size) await new Promise((r) => setTimeout(r, 50));
    await this.renderer.whenPipelinesReady();
  }

  dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.renderer.dispose();
    this.textures.dispose();
    this.gpu.dispose();
    this.canvas.remove();
  }

  /** Draw one frame now (also driven by requestAnimationFrame). */
  frame(): void {
    const area = GameState.module?.area ?? null;
    if (area !== this.area) this.switchArea(area);
    if (!area) return;
    this.syncRooms(area);
    this.syncObjects(area);
    this.placeCanvas();
    if (!this.syncCamera()) return;
    this.syncEnvironment(area);
    const now = performance.now();
    this.frameDelta = this.lastFrameTime ? (now - this.lastFrameTime) / 1000 : 0;
    this.lastFrameTime = now;
    this.updateObjects();
    this.textures.updateAnimations(this.frameDelta);
    this.textures.refreshLightmapBindings();
    this.renderer.render(this.scene, this.camera);
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      this.frame();
    } catch (error) {
      console.error('GpuAreaView: frame failed', error);
    }
    this.frameHandle = requestAnimationFrame(() => this.loop());
  }

  private switchArea(area: Area | null): void {
    for (const group of this.rooms.values()) this.scene.remove(group);
    for (const group of this.objects.values()) this.scene.remove(group);
    this.rooms.clear();
    this.objects.clear();
    this.area = area;
  }

  private syncRooms(area: Area): void {
    const visible = this.renderer.visibleBundleGroups as Set<string | number>;
    visible.clear();
    for (const room of area.rooms ?? []) {
      const name = room.roomName;
      if (!name) continue;
      if (room.model?.visible) visible.add(name);
      if (this.rooms.has(name) || this.building.has(name)) continue;
      const source = room.model?.sourceModel;
      if (!source) continue;
      this.building.add(name);
      void this.buildRoom(room, name).finally(() => this.building.delete(name));
    }
  }

  private async buildRoom(room: AreaRoom, name: string): Promise<void> {
    const group = await buildGpuModel(room.model.sourceModel, { textures: this.textures, static: true, bundleGroup: name });
    if (this.disposed || this.area !== GameState.module?.area) return;
    group.name = name;
    group.position.copy(room.position);
    this.scene.add(group);
    group.updateMatrixWorld(true);
    this.rooms.set(name, group);
  }

  /** Build a native model for each placeable, door and creature; drop ones that left the area. */
  private syncObjects(area: Area): void {
    const live = new Set<GameObject>();
    const sources = [...(area.placeables ?? []), ...(area.doors ?? []), ...(area.creatures ?? []), ...(GameState.PartyManager?.party ?? [])] as GameObject[];
    for (const object of sources) {
      const source = object?.model?.sourceModel;
      if (!source || live.has(object)) continue;
      live.add(object);
      if (this.objects.has(object) || this.buildingObjects.has(object)) continue;
      this.buildingObjects.add(object);
      void this.buildObject(object).finally(() => this.buildingObjects.delete(object));
    }
    for (const [object, model] of this.objects) {
      if (live.has(object)) continue;
      this.scene.remove(model);
      this.objects.delete(object);
    }
  }

  private async buildObject(object: GameObject): Promise<void> {
    const model = await GpuOdysseyModel.create(object.model.sourceModel, this.textures);
    if (this.disposed || this.area !== GameState.module?.area) return;
    model.matrixAutoUpdate = false;
    this.scene.add(model);
    this.objects.set(object, model);
  }

  /** Place each model from its object and play the clip the game's animation state names. */
  private updateObjects(): void {
    for (const [object, model] of this.objects) {
      model.visible = object.model?.visible !== false;
      _quaternion.setFromEuler(object.rotation);
      model.matrix.compose(object.position, _quaternion, _unit);
      model.matrixWorldNeedsUpdate = true;
      const wanted = object.model?.animationManager?.currentAnimation;
      const name = wanted?.name?.toLowerCase();
      if (name && name !== model.getAnimationName()?.toLowerCase()) {
        model.playAnimation(name, !!object.model.animationManager.currentAnimationState?.loop);
      }
      model.update(this.frameDelta);
    }
  }

  private placeCanvas(): void {
    const target = GameState.canvas;
    if (!target) return;
    const rect = target.getBoundingClientRect();
    const style = this.canvas.style;
    style.left = `${rect.left}px`;
    style.top = `${rect.top}px`;
    style.width = `${rect.width}px`;
    style.height = `${rect.height}px`;
  }

  private syncCamera(): boolean {
    const source = GameState.currentCamera as THREE.PerspectiveCamera | undefined;
    if (!source || !(source as THREE.PerspectiveCamera).isPerspectiveCamera) return false;
    const camera = this.camera;
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    if (camera.fov !== source.fov || camera.near !== source.near || camera.far !== source.far || camera.aspect !== aspect) {
      camera.fov = source.fov;
      camera.near = source.near;
      camera.far = source.far;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
    }
    camera.setWorldMatrix(_matrix.fromArray(source.matrixWorld.elements));
    return true;
  }

  private syncEnvironment(area: Area): void {
    const settings = area.renderSettings;
    const env = this.renderer.environment;
    env.clearColor.copy(settings.clearColor);
    env.fog.enabled = settings.fog.enabled;
    env.fog.color.copy(settings.fog.color);
    env.fog.near = settings.fog.near;
    env.fog.far = settings.fog.far;
  }
}
