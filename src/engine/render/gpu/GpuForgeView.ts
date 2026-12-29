import { GPUContext, type Material, type Mesh, type Texture } from "@gpu";
import { GpuGUIRenderer } from "@engine/render/gpu/GpuGUIRenderer";
import { GpuGUITargets } from "@engine/render/gpu/GpuGUITargets";
import type { GUISceneNode } from "@engine/render/gpu/GpuGUIDrawList";
import { MathUtils, Matrix4, Sphere, Vector3 } from "@math";
import { GpuGUI3DView, type GUI3DViewShadows, type GUI3DViewSource } from "@engine/render/gpu/GpuGUI3DView";
import type { LightGizmoOptions } from "@engine/render/gpu/GpuLightGizmos";
import { GpuTextureCache } from "@engine/render/gpu/GpuTextureCache";
import { RingDistortionTexture } from "@engine/render/gpu/GpuDistortionTexture";
import type { MiniGameSceneNode } from "@engine/render/gpu/GpuMiniGameVisuals";
import type { OdysseyModelNode } from "@engine/odyssey/OdysseyModelNode";
import type { OdysseyModelNodeMesh } from "@engine/odyssey/OdysseyModelNodeMesh";
import { applyOdysseyTextures, bumpMeshOf } from "@engine/render/gpu/GpuModelBuilder";
import type { OdysseyWalkMesh } from "@engine/odyssey/OdysseyWalkMesh";
import { GpuMarkers, type ForgeMarker } from "@engine/render/gpu/GpuMarkers";
import { GpuHighlights, type ForgeHighlight } from "@engine/render/gpu/GpuHighlights";
import { transformGizmoUnit } from "@engine/render/gpu/TransformGizmoShapes";
import { GpuWalkmeshes, type WalkmeshView } from "@engine/render/gpu/GpuWalkmeshes";
import { GpuDebugLines, type LineBuilder, type TransformGizmo } from "@engine/render/gpu/GpuDebugLines";
import { GpuOdysseyModel, type GpuOdysseyModelOptions } from "@engine/render/gpu/GpuOdysseyModel";
import type { OdysseyModel } from "@engine/odyssey/OdysseyModel";
import type { Node } from "@gpu/scene/Node";

const GIZMO_DISTANCE = 1;
/** Gizmo centre's inset from the corner, and its axis length, in pixels. */
const GIZMO_MARGIN = 64;
const GIZMO_PIXELS = 40;
const _right = new Vector3(), _up = new Vector3(), _forward = new Vector3(), _center = new Vector3();
/** Shadow debug overlay: the primary shadow light's marker. */
const SHADOW_MARKER_COLOR = 0xff6600;
const SHADOW_MARKER_RADIUS = 0.15;
const SHADOW_FRUSTUM_COLOR = 0xffaa00;
const _shadowMarker = new Sphere();
const _clipToWorld = new Matrix4();

/** What a viewport click hit: the scene model and the MDL node of the mesh under the cursor. */
export interface ForgePickHit {
  /** The model hit (null for a walkmesh). */
  source: MiniGameSceneNode | null;
  node: OdysseyModelNode | null;
  /** The walkmesh hit, when it was one. */
  wok?: OdysseyWalkMesh | null;
  /** The marker's key, when a marker was hit. */
  marker?: unknown;
}

/** What the GPU side reads from a Forge 3D viewport. */
export interface ForgeViewportSource {
  /** The viewport's own canvas; the GPU canvas sits exactly over it. */
  canvas?: HTMLCanvasElement | null;
  scene: MiniGameSceneNode;
  currentCamera?: GUI3DViewSource['currentCamera'];
  clearColor: { r: number; g: number; b: number };
  /** Preview lighting: flat ambient and a sun. */
  ambient: { r: number; g: number; b: number };
  sun: { r: number; g: number; b: number };
  /** Where the sun shines from (world space, toward the sun); the view's own when absent. */
  sunDirection?: { x: number; y: number; z: number } | null;
  /** Distance fog (the module editor's area look); none when absent. */
  fog?: { enabled: boolean; color: { r: number; g: number; b: number }; near: number; far: number } | null;
  enabled: boolean;
  /** The area's DefaultEnvMap, which TXI envmaps named "DEFAULT" resolve to (module editor). */
  defaultEnvMap?: string;
  /** Shadows from the scene's lights, as the game draws them (none when absent). */
  shadows?: GUI3DViewShadows | null;
  /** Where scene lights are prioritized around (the camera when absent). */
  lightFocus?: { x: number; y: number; z: number } | null;
  /** Light / shadow-light gizmos (the light helper toggles); none when absent. */
  lightGizmos?: LightGizmoOptions | null;
  /** Show the primary shadow light's marker and its shadow frustum while shadows draw. */
  shadowDebug?: boolean;
  /** Where lightning and point-to-point emitters aim (the model viewer's reference node); none uses their MDL reference. */
  emitterTarget?: { matrixWorld: { elements: ArrayLike<number> } } | null;
  /** Editor lines for this frame (grids, selection bounds), in world space. */
  drawLines?(lines: LineBuilder): void;
  /** Editor lines drawn over the scene, never hidden by it (wireframes). */
  drawOverlayLines?(lines: LineBuilder): void;
  /**
   * A GUI scene to draw instead of the 3D view (the GUI editor): its root and
   * its orthographic camera's projection and inverse world matrix.
   */
  gui?: { root: GUISceneNode; projection: ArrayLike<number>; viewInverse: ArrayLike<number> } | null;
  /** Walkmeshes the editor shows. */
  walkmeshes?: Iterable<WalkmeshView>;
  /** Editor markers (path points, placement previews), pickable. */
  markers?: Iterable<ForgeMarker>;
  /** Objects outlined (the selection, and a faint rim on everything selectable). */
  highlights?: Iterable<ForgeHighlight>;
  /** Objects clicks pass through (locked in the editor): their models are drawn but never picked. */
  unpickable?: Iterable<unknown>;
  /** Called once if the device is lost: the viewport should dispose this view and attach a new one. */
  onDeviceLost?(): void;
  /** The transform handle on the selection, with its size multiplier; none when nothing is attached. */
  transformGizmo?: (TransformGizmo & { size: number }) | null;
}

/**
 * A Forge 3D viewport drawn with WebGPU: its models built natively from
 * their MDL data, following the editor scene and camera, on a canvas laid
 * over the viewport's own.
 */
export class GpuForgeView {
  private readonly view: GpuGUI3DView;
  private readonly textures: GpuTextureCache;
  private readonly lines: GpuDebugLines;
  private readonly walkmeshes: GpuWalkmeshes;
  private readonly markers: GpuMarkers;
  private readonly highlights = new GpuHighlights();
  /** Meshes made unpickable for `source.unpickable`, restored when their object is unlocked. */
  private unpickableMeshes = new Set<Mesh>();
  private gui: GpuGUIRenderer | null = null;
  private guiTargets: GpuGUITargets | null = null;
  private readonly guiTextures = new Map<string, Texture | null>();
  private readonly guiViewProjection = new Float64Array(16);
  /** The corner orientation gizmo, over the scene. */
  private readonly gizmo: GpuDebugLines;
  private frameHandle = 0;
  private shadowMarker: Sphere | null = null;
  private readonly emitterTarget = { matrixWorld: new Matrix4() };
  private lastTime = 0;
  private disposed = false;
  /** The game's procedural distortiontex, when the install has no image for it. */
  private ringDistortion: RingDistortionTexture | null = null;
  /** While a still is taken the viewport's own frames wait. */
  private capturing = false;

  private constructor(private readonly source: ForgeViewportSource, private readonly canvas: HTMLCanvasElement, private readonly gpu: GPUContext) {
    this.textures = new GpuTextureCache(gpu.device, gpu.capabilities.textureCompressionBC);
    this.view = new GpuGUI3DView(gpu, this.textures);
    this.view.models.shadowOptions = true;
    this.view.models.mirrorVisibility = true;
    // Models nothing else advances (rooms, placed objects) animate with the viewport.
    this.view.animateNative = (model, delta) => { if (!model.animatedByOwner) model.update(delta); };
    this.lines = new GpuDebugLines(this.view.scene);
    this.walkmeshes = new GpuWalkmeshes(this.view.scene);
    this.markers = new GpuMarkers(this.view.scene, (geometry) => this.view.renderer.geometries.delete(geometry), gpu.device);
    this.gizmo = new GpuDebugLines(this.view.scene, { overlay: true });
    const renderer = this.view.renderer;
    if (!renderer.postEffects.includes(renderer.overlay)) renderer.postEffects.push(renderer.overlay);
    void this.loadDistortionTexture();
  }

  /** Force-distortion emitters warp the view through distortiontex: the install's image, else the game's procedural rings. */
  private async loadDistortionTexture(): Promise<void> {
    const entry = await this.textures.load('distortiontex').catch((): null => null);
    if (this.disposed) return;
    if (!entry) this.ringDistortion = new RingDistortionTexture(this.gpu.device);
    this.view.renderer.environment.distortion.texture = entry?.uploaded.texture ?? this.ringDistortion!.texture;
    const rings = this.ringDistortion;
    this.view.renderer.environment.distortion.prepare = rings ? () => rings.flush() : undefined;
  }

  /** Lay a GPU canvas over the viewport and start drawing it. */
  static async attach(source: ForgeViewportSource): Promise<GpuForgeView | null> {
    const target = source.canvas;
    const parent = target?.parentElement;
    if (!target || !parent || !GPUContext.isSupported()) return null;
    const canvas = document.createElement('canvas');
    canvas.dataset.gpuForgeView = '';
    canvas.style.position = 'absolute';
    canvas.style.pointerEvents = 'none';
    if (getComputedStyle(parent).position === 'static') parent.style.position = 'relative';
    parent.insertBefore(canvas, target.nextSibling);
    const gpu = await GPUContext.create(canvas, {
      alphaMode: 'opaque',
      onDeviceLost: (info) => { if (info.reason !== 'destroyed') source.onDeviceLost?.(); },
    });
    const view = new GpuForgeView(source, canvas, gpu);
    view.loop();
    return view;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.frameHandle);
    this.lines.dispose();
    this.walkmeshes.clear();
    this.markers.dispose();
    this.gui?.dispose();
    this.guiTargets?.dispose();
    this.gizmo.dispose();
    this.view.dispose();
    this.textures.dispose();
    this.gpu.dispose();
    this.canvas.remove();
  }

  /**
   * What is drawn at a point given in CSS pixels from the viewport's
   * top-left corner, read from the last frame's object IDs.
   */
  async pick(x: number, y: number): Promise<ForgePickHit | null> {
    const canvas = this.canvas;
    if (this.disposed || !canvas.clientWidth || !canvas.clientHeight) return null;
    const mesh = await this.view.renderer.pick(x * (canvas.width / canvas.clientWidth), y * (canvas.height / canvas.clientHeight));
    if (!mesh) return null;
    const marker = this.markers.keyOf(mesh);
    if (marker !== undefined) return { source: null, node: null, marker };
    const wok = this.walkmeshes.wokOf(mesh);
    if (wok) return { source: null, node: null, wok };
    let source = this.view.models.sourceOf(mesh);
    if (!source) {
      // The viewport's own GPU models sit in the editor scene: the hit is the model the mesh hangs on.
      for (let n: Node | null = mesh as unknown as Node; n; n = n.parent) {
        if (n instanceof GpuOdysseyModel) { source = n as unknown as MiniGameSceneNode; break; }
      }
    }
    if (!source) return null;
    return { source, node: (mesh.userData.odysseyModelNode as OdysseyModelNode | undefined) ?? null };
  }

  /** Make the models under each root unpickable, and those no longer listed pickable again. */
  private syncUnpickable(roots: Iterable<unknown>): void {
    const next = new Set<Mesh>();
    for (const root of roots) {
      for (const model of this.modelsUnder(root)) {
        model.traverse((node) => {
          if ((node as Mesh).isMesh) next.add(node as Mesh);
        });
      }
    }
    for (const mesh of this.unpickableMeshes) {
      if (!next.has(mesh)) mesh.pickable = true;
    }
    for (const mesh of next) mesh.pickable = false;
    this.unpickableMeshes = next;
  }

  /**
   * A model drawn by this viewport, built on its textures and emitting into
   * its particles. Its owner places it in the editor scene; the viewport
   * animates it unless `animatedByOwner` says the owner does.
   */
  async createModel(mdl: OdysseyModel, options: GpuOdysseyModelOptions & { context?: unknown; animatedByOwner?: boolean } = {}): Promise<GpuOdysseyModel> {
    const { context, animatedByOwner, ...build } = options;
    const model = await GpuOdysseyModel.create(mdl, this.textures, { particles: this.view.particleSystem, ...build });
    model.context = context;
    model.animatedByOwner = !!animatedByOwner;
    model.options = { ...options };
    return model;
  }

  /**
   * Move every model under `root` built on another device (one that was lost)
   * onto this viewport's textures and particles, rebuilt in place.
   */
  rebindModels(root: { traverse(cb: (node: unknown) => void): void }): number {
    const models = new Set<GpuOdysseyModel>();
    root.traverse((node) => { if (node instanceof GpuOdysseyModel) models.add(node); });
    let rebound = 0;
    for (const model of models) {
      if (model.usesTextures(this.textures)) continue;
      model.rebindDevice(this.textures, this.view.particleSystem);
      rebound++;
    }
    return rebound;
  }

  /**
   * The models drawn for `root` and everything under it: those mirrored from
   * its legacy models, and its own GPU models (outermost only; a head or
   * attachment draws with the model it hangs on).
   */
  *modelsUnder(root: unknown): Generator<GpuOdysseyModel> {
    yield* this.view.models.modelsUnder(root);
    const found: GpuOdysseyModel[] = [];
    const visit = (node: Node): void => {
      if (node instanceof GpuOdysseyModel) { found.push(node); return; }
      for (const child of node.children) visit(child);
    };
    if (root && typeof (root as Node).traverse === 'function') visit(root as Node);
    yield* found;
  }

  /** The material the viewport draws `modelNode` with, on a model drawn for `root`. */
  materialOf(root: unknown, modelNode: object): Material | null {
    for (const model of this.modelsUnder(root)) {
      for (const mesh of model.meshes) {
        if (mesh.userData.odysseyModelNode === modelNode) return mesh.material;
      }
    }
    return null;
  }

  /**
   * Redraw `modelNode` (on the model mirrored from `root`) with diffuse
   * texture `resref`, keeping its lightmap. False when the node has no
   * built mesh yet or the texture is missing.
   */
  async swapTexture(root: unknown, modelNode: OdysseyModelNodeMesh, resref: string): Promise<boolean> {
    const material = this.materialOf(root, modelNode);
    if (!material || !(await this.textures.load(resref).catch((): null => null))) return false;
    const lightmap = modelNode.hasLightmap ? (modelNode.textureMap2 || '').toLowerCase() : '';
    await applyOdysseyTextures(material, resref, lightmap, this.textures, '', undefined, false, bumpMeshOf(modelNode));
    return true;
  }

  /**
   * A picture of the scene straight down, as near flat as a camera gets (a
   * long lens from far above): `center` in the middle, `right` and `up` the
   * world directions of the picture's right and top, covering `widthMetres`
   * by `heightMetres`. Everything above `cutZ` is left out (ceilings, roofs),
   * as are the editor's own lines, markers and walkmeshes, fog and outlines.
   * What the scene shows is drawn, so hide what shouldn't be in it first.
   * RGBA rows, top row first; null when it couldn't be drawn.
   */
  async captureTopDown(shot: {
    center: { x: number; y: number };
    right: { x: number; y: number };
    up: { x: number; y: number };
    widthMetres: number;
    heightMetres: number;
    cutZ: number;
    bottomZ: number;
    pixelWidth: number;
    pixelHeight: number;
  }): Promise<Uint8ClampedArray<ArrayBuffer> | null> {
    if (this.disposed || this.capturing) return null;
    const distance = Math.max(2000, shot.widthMetres * 40, shot.heightMetres * 40);
    const fov = MathUtils.radToDeg(2 * Math.atan(shot.heightMetres / 2 / distance));
    const right = new Vector3(shot.right.x, shot.right.y, 0).normalize();
    const up = new Vector3(shot.up.x, shot.up.y, 0).normalize();
    const matrixWorld = new Matrix4()
      .makeBasis(right, up, new Vector3(0, 0, 1))
      .setPosition(shot.center.x, shot.center.y, shot.cutZ + distance);
    const camera = { fov, near: distance, far: distance + Math.max(1, shot.cutZ - shot.bottomZ), matrixWorld };

    const renderer = this.view.renderer;
    const env = renderer.environment;
    const fogWas = env.fog.enabled;
    const clearWas = env.clearColor.clone();
    const hidden: Node[] = [];
    this.capturing = true;
    try {
      // The editor's own lines, walkmeshes and markers hang off the view's scene beside the models.
      for (const child of this.view.scene.children) {
        const helper = child === this.lines.mesh || child === this.gizmo.mesh
          || child.userData?.wok !== undefined || child.userData?.markerKey !== undefined;
        if (!helper || !child.visible) continue;
        child.visible = false;
        hidden.push(child);
      }
      env.fog.enabled = false;
      env.clearColor.setRGB(0, 0, 0);
      renderer.outline.set([]);
      return await this.view.capture({
        width: shot.pixelWidth,
        height: shot.pixelHeight,
        visible: true,
        scene: this.source.scene,
        currentCamera: camera,
        shadows: null,
        lightFocus: { x: shot.center.x, y: shot.center.y, z: shot.cutZ },
        lightGizmos: null,
      });
    } finally {
      for (const node of hidden) node.visible = true;
      env.fog.enabled = fogWas;
      env.clearColor.copy(clearWas);
      this.capturing = false;
    }
  }

  private loop(): void {
    if (this.disposed) return;
    try {
      if (!this.capturing) this.frame();
    } catch (error) {
      console.error('GpuForgeView: frame failed', error);
    }
    this.frameHandle = requestAnimationFrame(() => this.loop());
  }

  private frame(): void {
    const source = this.source, target = source.canvas;
    if (!source.enabled || !target || !target.isConnected) {
      this.canvas.style.display = 'none';
      return;
    }
    this.canvas.style.display = '';
    this.place(target);
    const now = performance.now();
    const delta = this.lastTime ? Math.min((now - this.lastTime) / 1000, 0.1) : 0;
    this.lastTime = now;
    if (source.gui) {
      this.frameGui(source.gui, source.clearColor, delta);
      return;
    }
    const env = this.view.renderer.environment;
    const clear = source.clearColor, ambient = source.ambient, sun = source.sun;
    env.clearColor.setRGB(clear.r, clear.g, clear.b);
    env.ambientColor.setRGB(ambient.r, ambient.g, ambient.b);
    env.sun.enabled = sun.r > 0 || sun.g > 0 || sun.b > 0;
    env.sun.color.setRGB(sun.r, sun.g, sun.b);
    const sunDirection = source.sunDirection;
    if (sunDirection) env.sun.direction.set(sunDirection.x, sunDirection.y, sunDirection.z).normalize();
    const fog = source.fog;
    env.fog.enabled = !!fog?.enabled;
    if (fog) {
      env.fog.color.setRGB(fog.color.r, fog.color.g, fog.color.b);
      env.fog.near = fog.near;
      env.fog.far = fog.far;
    }
    this.walkmeshes.sync(source.walkmeshes ?? []);
    const lines = this.lines.begin();
    this.markers.sync(source.markers ?? [], lines);
    source.drawLines?.(lines);
    for (const set of this.view.lightGizmos.lineSets()) lines.lines(set);
    this.drawShadowDebug(source, lines);
    this.lines.end();
    // Outline widths are given in CSS pixels.
    const pixelRatio = this.canvas.clientWidth > 0 ? this.canvas.width / this.canvas.clientWidth : 1;
    this.view.renderer.outline.set(this.highlights.groups(source.highlights ?? [], (root) => this.modelsUnder(root), pixelRatio));
    this.syncUnpickable(source.unpickable ?? []);
    this.drawGizmo(source);
    const aim = source.emitterTarget;
    if (aim?.matrixWorld) this.emitterTarget.matrixWorld.fromArray(aim.matrixWorld.elements);
    this.view.models.emitterTarget = aim?.matrixWorld ? this.emitterTarget : null;
    // Models built from here on resolve "DEFAULT" envmaps to the area's.
    this.textures.defaultEnvMap = source.defaultEnvMap ?? '';
    // Animated textures advance, and materials follow lightmap pools that grew.
    this.textures.updateAnimations(delta);
    this.ringDistortion?.update(delta);
    this.textures.refreshLightmapBindings();
    this.view.present({ width: this.canvas.width, height: this.canvas.height, visible: true, scene: source.scene, currentCamera: source.currentCamera, shadows: source.shadows, lightFocus: source.lightFocus, lightGizmos: source.lightGizmos }, delta);
  }

  /** The GUI editor's menu: its draw list over the clear colour, straight to the canvas. */
  private frameGui(gui: NonNullable<ForgeViewportSource['gui']>, clear: { r: number; g: number; b: number }, delta: number): void {
    const device = this.gpu.device;
    if (!this.gui) {
      this.gui = new GpuGUIRenderer(device);
      this.guiTargets = new GpuGUITargets(this.gpu, this.textures, (name) => this.guiTexture(name));
      this.gui.textureFor = (name) => this.guiTargets!.texture(name);
      this.gui.additiveFor = (texture) => this.textures.isAdditive(texture);
      this.gui.premultipliedFor = (name) => this.guiTargets!.premultiplied(name);
    }
    this.gui.clearColor = { r: clear.r, g: clear.g, b: clear.b, a: 1 };
    multiply4(gui.projection, gui.viewInverse, this.guiViewProjection);
    this.gui.update(gui.root, this.guiViewProjection);
    this.guiTargets!.render(this.gui, delta, this.canvas.width, this.canvas.height);
    const texture = this.gpu.getCurrentTexture();
    const color = { width: texture.width, height: texture.height, createView: () => texture.createView() } as unknown as Texture;
    const encoder = device.createCommandEncoder({ label: 'forge-gui' });
    this.gui.encode(encoder, { color, format: this.gpu.format, generation: 0 });
    device.queue.submit([encoder.finish()]);
  }

  /** A GUI texture by resref, loaded on first use (null until it is in). */
  private guiTexture(name: string): Texture | null {
    if (this.guiTextures.has(name)) return this.guiTextures.get(name)!;
    this.guiTextures.set(name, null);
    void this.textures.load(name).then((entry) => {
      if (!this.disposed && entry) this.guiTextures.set(name, entry.uploaded.texture);
    }).catch((): void => undefined);
    return null;
  }

  /**
   * World axes in the bottom-right corner, turning with the camera: placed a
   * fixed distance down the ray through that corner and sized to stay
   * GIZMO_PIXELS across.
   */
  /**
   * The primary shadow light (the strongest one staged) as a marker, and the
   * frustum its map covers, while shadows draw. They follow the last frame's
   * staging, which is what is on screen.
   */
  private drawShadowDebug(source: ForgeViewportSource, lines: LineBuilder): void {
    const maps = this.view.renderer.shadows;
    if (!source.shadowDebug || !(source.shadows && source.shadows.alpha > 0) || maps.count === 0) {
      this.shadowMarker = null;
      return;
    }
    const staged = maps.read(0);
    this.shadowMarker = _shadowMarker.set(_center.set(staged[0], staged[1], staged[2]), SHADOW_MARKER_RADIUS);
    _clipToWorld.fromArray(maps.viewProjection(0)).invert();
    lines.frustum(_clipToWorld, _shadowMarker.center, SHADOW_FRUSTUM_COLOR, SHADOW_FRUSTUM_COLOR, 0, 1);
  }

  private drawGizmo(source: ForgeViewportSource): void {
    const lines = this.gizmo.begin();
    const camera = source.currentCamera;
    const width = this.canvas.width, height = this.canvas.height;
    if (camera?.matrixWorld && width > 0 && height > 0) {
      const e = camera.matrixWorld.elements;
      const fov = camera.fov ?? 50;
      const right = _right.set(e[0], e[1], e[2]).normalize();
      const up = _up.set(e[4], e[5], e[6]).normalize();
      const forward = _forward.set(-e[8], -e[9], -e[10]).normalize();
      const halfHeight = Math.tan(MathUtils.DEG2RAD * fov * 0.5) * GIZMO_DISTANCE;
      const halfWidth = halfHeight * (width / height);
      const cx = 1 - (2 * GIZMO_MARGIN) / width, cy = -1 + (2 * GIZMO_MARGIN) / height;
      _center.set(e[12], e[13], e[14])
        .addScaledVector(forward, GIZMO_DISTANCE)
        .addScaledVector(right, cx * halfWidth)
        .addScaledVector(up, cy * halfHeight);
      lines.axes(_center, ((2 * GIZMO_PIXELS) / height) * halfHeight, right, up);
      const handle = source.transformGizmo;
      if (handle) {
        // A fixed size on screen: from its depth along the view, in CSS pixels.
        const p = handle.position;
        const depth = (p.x - e[12]) * forward.x + (p.y - e[13]) * forward.y + (p.z - e[14]) * forward.z;
        const cssHeight = this.canvas.clientHeight || height;
        lines.transformGizmo(handle, transformGizmoUnit(depth, fov, cssHeight, handle.size), right, up);
      }
    }
    source.drawOverlayLines?.(lines);
    // The shadow light marker shows through the scene.
    if (this.shadowMarker) lines.sphere(this.shadowMarker, SHADOW_MARKER_COLOR);
    this.gizmo.end();
  }

  /** Match the viewport canvas's box and pixel size. */
  private place(target: HTMLCanvasElement): void {
    const style = this.canvas.style;
    const left = `${target.offsetLeft}px`, top = `${target.offsetTop}px`;
    const width = `${target.clientWidth}px`, height = `${target.clientHeight}px`;
    if (style.left !== left) style.left = left;
    if (style.top !== top) style.top = top;
    if (style.width !== width) style.width = width;
    if (style.height !== height) style.height = height;
    if (this.canvas.width !== target.width) this.canvas.width = target.width;
    if (this.canvas.height !== target.height) this.canvas.height = target.height;
  }
}

/** out = a × b for column-major 4×4 matrices. */
function multiply4(a: ArrayLike<number>, b: ArrayLike<number>, out: Float64Array): Float64Array {
  for (let c = 0; c < 4; c++) {
    for (let r = 0; r < 4; r++) {
      out[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
    }
  }
  return out;
}
