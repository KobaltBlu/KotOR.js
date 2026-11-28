import * as THREE from "three";
import { Matrix4 } from "@math";
import { GPUCamera, GPUContext, Group, Renderer, Scene, type RenderStats } from "@gpu";
import { GameState } from "@engine/runtime/GameState";
import type { Area } from "@engine/module/Area";
import type { AreaRoom } from "@engine/module/area/AreaRoom";
import type { OdysseyModel3D } from "@engine/render/three/odyssey/OdysseyModel3D";
import { buildGpuModel, registerOdysseyShaders } from "@engine/render/gpu/GpuModelBuilder";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";

const _matrix = new Matrix4();

/**
 * Milestone-1 view of the WebGPU backend: mirrors the current area's rooms
 * (static geometry, lightmaps, fog, VIS visibility) into the @gpu renderer and
 * draws them with the game camera into a canvas laid over the game's. Debug
 * only: three.js still renders the game underneath.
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
  /** Placeables and doors, keyed by their three.js model; transforms follow it each frame. */
  private readonly objects = new Map<THREE.Object3D, Group>();
  private readonly buildingObjects = new Set<THREE.Object3D>();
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

  /** Placeables and doors mirrored so far. */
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
    this.textures.updateAnimations(this.lastFrameTime ? (now - this.lastFrameTime) / 1000 : 0);
    this.lastFrameTime = now;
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

  /**
   * Mirror placeable and door models as dynamic meshes (GPU culled) that copy
   * the three.js model's world matrix and visibility each frame. Node
   * animation (door panels) arrives with the animation phase; until then they
   * show their rest pose.
   */
  private syncObjects(area: Area): void {
    const live = new Set<THREE.Object3D>();
    for (const object of [...(area.placeables ?? []), ...(area.doors ?? [])]) {
      const model = object?.model;
      if (!model?.sourceModel) continue;
      live.add(model);
      const group = this.objects.get(model);
      if (group) {
        group.visible = model.visible !== false && model.parent !== null;
        group.matrix.fromArray(model.matrixWorld.elements);
        group.matrixWorldNeedsUpdate = true;
        continue;
      }
      if (this.buildingObjects.has(model)) continue;
      this.buildingObjects.add(model);
      void this.buildObject(model).finally(() => this.buildingObjects.delete(model));
    }
    for (const [model, group] of this.objects) {
      if (live.has(model)) continue;
      this.scene.remove(group);
      this.objects.delete(model);
    }
  }

  private async buildObject(model: OdysseyModel3D): Promise<void> {
    const group = await buildGpuModel(model.sourceModel, { textures: this.textures });
    if (this.disposed || this.area !== GameState.module?.area) return;
    group.name = model.name;
    group.matrixAutoUpdate = false;
    group.matrix.fromArray(model.matrixWorld.elements);
    group.matrixWorldNeedsUpdate = true;
    this.scene.add(group);
    this.objects.set(model, group);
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
