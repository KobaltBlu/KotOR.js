import { SceneGraphTreeViewManager } from "@apps/forge/managers/SceneGraphTreeViewManager";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import * as KotOR from "@apps/forge/KotOR";
import * as THREE from 'three';
import { Box3, Color, Frustum, Matrix4, Raycaster, Vector3, Vector4 } from "@math";
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FirstPersonControls } from 'three/examples/jsm/controls/FirstPersonControls.js';
import { TransformControls } from 'three/examples/jsm/controls/TransformControls';
import { ViewHelper } from 'three/examples/jsm/helpers/ViewHelper.js';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass';
import { CopyShader } from 'three/examples/jsm/shaders/CopyShader';
import { ForceDistortionPass } from "@apps/forge/KotOR";
import { ForgeModule } from "@apps/forge/module-editor/ForgeModule";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { resolveVertexHandleRoot } from "@apps/forge/module-editor/vertexHandleVisuals";
import {
  defaultViewportPerfPolicy,
  shouldIdleRender,
} from "@apps/forge/module-editor/kernel/ViewportPerfPolicy";
import {
  computeFocusDistance,
  expandFocusBounds,
  FOCUS_FALLBACK_RADIUS,
  focusNearFar,
} from "@apps/forge/module-editor/kernel/CameraFocusPolicy";
import { PickService } from "@apps/forge/module-editor/kernel/PickService";
import { isHighlightableGameObject } from "@apps/forge/module-editor/kernel/SelectionHighlightService";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";

// Preserve r149-like color appearance until a dedicated color-management pass.
THREE.ColorManagement.enabled = false;

export enum CameraView {
  Top = 'top',
  Bottom = 'bottom',
  Left = 'left',
  Right = 'right',
  Front = 'front',
  Back = 'back',
  Orthogonal = 'orthogonal',
  Default = 'default'
}

/** Named camera orientations for View menus / viewport toolbars (keys 1–7, 0). */
export const CAMERA_VIEW_PRESETS: ReadonlyArray<{
  view: CameraView;
  label: string;
  shortcut: string;
}> = [
  { view: CameraView.Top, label: 'Top', shortcut: '1' },
  { view: CameraView.Bottom, label: 'Bottom', shortcut: '2' },
  { view: CameraView.Left, label: 'Left', shortcut: '3' },
  { view: CameraView.Right, label: 'Right', shortcut: '4' },
  { view: CameraView.Front, label: 'Front', shortcut: '5' },
  { view: CameraView.Back, label: 'Back', shortcut: '6' },
  { view: CameraView.Orthogonal, label: 'Isometric', shortcut: '7' },
  { view: CameraView.Default, label: 'Default', shortcut: '0' },
];

export type UI3DRendererEventListenerTypes =
  'onBeforeRender'|'onAfterRender'|'onCreate'|'onDispose'|'onResize'|'onCanvasAttached'|'onSelect'|'onMouseDown'|'onMouseUp'|'onMouseMove'|'onMouseWheel'|'onKeyDown'|'onKeyUp';

export interface UI3DRendererEventListeners {
  onBeforeRender: Function[],
  onAfterRender:  Function[],
  onCreate:       Function[],
  onDispose:      Function[],
  onResize:       Function[],
  onCanvasAttached: Function[],
  onSelect: Function[],
  onMouseDown: Function[],
  onMouseUp: Function[],
  onMouseMove: Function[],
  onMouseWheel: Function[],
  onKeyDown: Function[],
  onKeyUp: Function[],
  
}

const dummyMesh = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.25, 0.25), new THREE.MeshBasicMaterial({color: 0x00ff00}));

interface CameraViewCache {
  position: Vector3;
  target: Vector3;
}

export enum CameraFocusMode {
  SELECTABLE = 'selectable',
  SCENE = 'scene',
}

export enum GroupType {
  CAMERA = 'camera',
  CREATURE = 'creature',
  DOOR = 'door',
  PLACEABLE = 'placeable',
  ITEM = 'item',
  TRIGGER = 'trigger',
  WAYPOINT = 'waypoint',
  SOUND = 'sound',
  LIGHTS = 'lights',
  LIGHT_HELPERS = 'light_helpers',
  SHADOW_LIGHTS = 'shadow_lights',
  ROOMS = 'rooms',
  STORE = 'store',
  ENCOUNTER = 'encounter',
}

export enum ObjectType {
  CAMERA = 'camera',
  CREATURE = 'creature',
  DOOR = 'door',
  PLACEABLE = 'placeable',
  ITEM = 'item',
  TRIGGER = 'trigger',
  WAYPOINT = 'waypoint',
  SOUND = 'sound',
  ROOM = 'room',
  WALKMESH = 'walkmesh',
  STORE = 'store',
  ENCOUNTER = 'encounter',
  LIGHT_HELPERS = 'light_helpers',
}

/**
 * UI3DRenderer class.
 * 
 * This class is used to create and manage 3d rendering instances in the KotOR Forge application.
 * The main use is for the model previews in the template editors for UTC, UTD, and UTP files
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file UI3DRenderer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class UI3DRenderer extends EventListenerModel {
  
  static CameraMoveSpeed: number = 10;

  uuid: string;

  sceneGraphManager: SceneGraphTreeViewManager;
  
  time: number;
  deltaTime: number;
  deltaTimeFixed: number = 0;

  /**
   * Dangly mesh wind preview (0–2, matches ARE WindPower). Used when this renderer is OdysseyModel3D context (e.g. model viewer); overrides module.area wind when set.
   */
  windowPower: number = 1;

  canvas?: HTMLCanvasElement;
  width: number = 640;
  height: number = 480;

  module: ForgeModule;

  guiMode: boolean = false;
  clock: THREE.Timer;
  renderer?: THREE.WebGLRenderer;
  clearColor: Color = new Color(0x333333);
  scene: THREE.Scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  guiCamera: THREE.OrthographicCamera;
  currentCamera: THREE.PerspectiveCamera;
  cameras: THREE.PerspectiveCamera[] = [];
  light: THREE.AmbientLight;
  lights: THREE.Group = new THREE.Group();
  globalLight: THREE.Light;
  depthTarget: THREE.WebGLRenderTarget;
  /** Set by DEPTH_TEXTURE emitters; triggers a depth prepass before render. */
  softDepthNeeded: boolean = false;
  private _depthPrepassHidden: THREE.Object3D[] = [];
  /**
   * Set by TILE / Gob.distortion emitters during tick. Triggers force-distortion
   * post-pass (RenderForceDistortion) after the scene color is drawn.
   */
  forceDistortionNeeded: boolean = false;
  forceDistortionTexture: THREE.Texture | null = null;
  private forceDistortionPass: ForceDistortionPass | null = null;
  /** Scene color + stencil for force-distortion (Forge has no EffectComposer). */
  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private copyToScreenQuad: FullScreenQuad | null = null;
  raycaster: Raycaster = new Raycaster();
  orbitControls: OrbitControls;

  /**
   * Camera Views
   */
  cameraView: CameraView = CameraView.Default;
  cameraViewCache: {
    top?: CameraViewCache,
    bottom?: CameraViewCache,
    left?: CameraViewCache,
    right?: CameraViewCache,
    front?: CameraViewCache,
    back?: CameraViewCache,
    orthogonal?: CameraViewCache,
    default?: CameraViewCache
  } = {
    top: undefined,
    bottom: undefined,
    left: undefined,
    right: undefined,
    front: undefined,
    back: undefined,
    orthogonal: undefined,
    default: undefined
  }

  lightManager: KotOR.LightManager = new KotOR.LightManager();
  odysseyShadowManager: KotOR.OdysseyShadowManager = new KotOR.OdysseyShadowManager();
  /** Forge overlay — shadow light position markers. */
  shadowDebugEnabled = true;
  private shadowDebugGroup = new THREE.Group();
  private shadowLightDebugMarkers: THREE.Mesh[] = [];
  private shadowFrustumHelper: THREE.CameraHelper | undefined;

  referenceNode: THREE.Object3D = new THREE.Object3D();

  selectable: THREE.Group = new THREE.Group();
  unselectable: THREE.Group = new THREE.Group();

  resizeObserver: ResizeObserver;
  loadingTextures: boolean;
  enabled: boolean = false;
  /** Last user interaction timestamp for idle render throttling. */
  lastInteractionAt: number = Date.now();
  private idleFrameAccumulator = 0;
  private viewportPerfPolicy = defaultViewportPerfPolicy();

  queuedAnimationFrame: number;

  odysseyModels: KotOR.OdysseyModel3D[] = [];
  selectionBox = new THREE.BoxHelper(new THREE.Object3D(), 0xffffff);
  /** World bounds of the selection, refreshed with the box each frame. */
  private readonly selectionBounds = new THREE.Box3();
  /** Editor line drawers for the WebGPU viewport (grids and the like), keyed by owner. */
  readonly gpuLines = new Map<string, (lines: KotOR.LineBuilder) => void>();
  /** Editor line drawers shown over the scene in the WebGPU viewport, keyed by owner. */
  readonly gpuOverlayLines = new Map<string, (lines: KotOR.LineBuilder) => void>();
  /** Pickable editor markers in the WebGPU viewport, keyed by owner; a picked marker selects its key. */
  readonly gpuMarkers = new Map<string, () => Iterable<KotOR.ForgeMarker>>();

  private *gpuMarkerList(): Generator<KotOR.ForgeMarker> {
    for(const list of this.gpuMarkers.values()) yield* list();
  }
  /** Outlined objects in the WebGPU viewport, keyed by owner. */
  readonly gpuHighlights = new Map<string, () => Iterable<KotOR.ForgeHighlight>>();

  private *gpuHighlightList(): Generator<KotOR.ForgeHighlight> {
    for(const list of this.gpuHighlights.values()) yield* list();
  }
  /** Walkmeshes for the WebGPU viewport, keyed by owner. */
  readonly gpuWalkmeshes = new Map<string, KotOR.WalkmeshView>();
  disableSelection: boolean = false;

  flyControls: FirstPersonControls;
  transformControls: TransformControls;
  viewHelper: ViewHelper;

  // Camera preview
  /** The WebGPU drawing of this viewport (`?renderer=webgpu`). */
  gpuView: KotOR.GpuForgeView | null = null;
  private gpuViewPending = false;
  previewCamera: THREE.PerspectiveCamera | null = null;
  previewEnabled: boolean = false;
  previewSize: number = 400; // Size of preview in pixels

  group: { 
    [key in GroupType]: THREE.Group;
  } = {
    [GroupType.CAMERA]: new THREE.Group(),
    [GroupType.LIGHTS]: new THREE.Group(),
    [GroupType.LIGHT_HELPERS]: new THREE.Group(),
    [GroupType.SHADOW_LIGHTS]: new THREE.Group(),
    [GroupType.ROOMS]: new THREE.Group(),
    [GroupType.CREATURE]: new THREE.Group(),
    [GroupType.DOOR]: new THREE.Group(),
    [GroupType.PLACEABLE]: new THREE.Group(),
    [GroupType.ITEM]: new THREE.Group(),
    [GroupType.TRIGGER]: new THREE.Group(),
    [GroupType.WAYPOINT]: new THREE.Group(),
    [GroupType.SOUND]: new THREE.Group(),
    [GroupType.STORE]: new THREE.Group(),
    [GroupType.ENCOUNTER]: new THREE.Group(),
  };

  visibilityState: { [key in ObjectType]: boolean } = {
    [ObjectType.CAMERA]: true,
    [ObjectType.ROOM]: true,
    [ObjectType.WALKMESH]: false,
    [ObjectType.CREATURE]: true,
    [ObjectType.DOOR]: true,
    [ObjectType.PLACEABLE]: true,
    [ObjectType.ITEM]: true,
    [ObjectType.TRIGGER]: true,
    [ObjectType.WAYPOINT]: true,
    [ObjectType.SOUND]: true,
    [ObjectType.STORE]: true,
    [ObjectType.ENCOUNTER]: true,
    [ObjectType.LIGHT_HELPERS]: false,
  };

  frustumMat4: Matrix4;
  viewportFrustum: Frustum;

  transformControlsDragging: boolean = false;
  /** Left mouse reserved for pick/marquee; orbit via middle / right / Alt+left. */
  private orbitSelectFriendly = false;
  /** Temporarily disable orbit (e.g. while marquee drag is active). */
  private orbitSuspended = false;
  /** Alt held: temporarily restore left-button rotate while select-friendly. */
  private orbitAltRotate = false;
  focusMode: CameraFocusMode = CameraFocusMode.SCENE;
  /** Keys claimed by an owning tab so the built-in canvas handler does not also act on them. */
  private reservedKeys = new Set<string>();
  #lookAtWorldPos: Vector3 = new Vector3();
  #frameDirection: Vector3 = new Vector3();
  #frameBoxSize: Vector3 = new Vector3();

  constructor( canvas?: HTMLCanvasElement, width: number = 640, height: number = 480 ){
    super();
    this.uuid = crypto.randomUUID();
    this.sceneGraphManager = new SceneGraphTreeViewManager();
    this.sceneGraphManager.attachUI3DRenderer(this);
    this.canvas = canvas;
    this.width = width;
    this.height = height;

    this.frustumMat4 = new Matrix4();
    this.viewportFrustum = new Frustum();

    this.time = 0;
    this.deltaTime = 0;

    this.clock = new THREE.Timer();
    this.selectionBox.visible = false;

    this.group = {
      camera: new THREE.Group(),
      creature: new THREE.Group(),
      lights: new THREE.Group(),
      light_helpers: new THREE.Group(),
      shadow_lights: new THREE.Group(),
      rooms: new THREE.Group(),
      door: new THREE.Group(),
      placeable: new THREE.Group(),
      item: new THREE.Group(),
      trigger: new THREE.Group(),
      waypoint: new THREE.Group(),
      sound: new THREE.Group(),
      store: new THREE.Group(),
      encounter: new THREE.Group(),
    }

    this.resizeObserver = new ResizeObserver((elements: ResizeObserverEntry[]) => {
      for(let i = 0; i < elements.length; i++){
        const entry = elements[i];
        this.setSize(entry.contentRect.width, entry.contentRect.height);
      }
    });

    this.buildCamera();
    if(this.canvas){
      this.buildWebGLRenderer();
      this.buildDepthTarget();
      this.buildAmbientLight();
      this.buildScene();
    }
    
    this.selectionBox.visible = false;
    this.buildTransformControls();
    this.buildViewHelper();
    this.buildDOMEventHandlers();

    this.lightManager.init(this);
    this.odysseyShadowManager.init(this.lightManager, this.scene);
    this.odysseyShadowManager.syncQualityFromLightManager();
    this.shadowDebugGroup.name = 'shadow_debug';
    this.scene.add(this.shadowDebugGroup);
  }

  setModule(module: ForgeModule) {
    this.module = module;
    if(module){
      this.processEventListener('onModuleSet', [module]);
    }
  }

  buildTransformControls() {
    if(this.transformControls){
      const prevHelper = this.transformControls.getHelper();
      prevHelper.removeFromParent();
      this.transformControls.dispose();
    }
    if(this.canvas){
      if(this.orbitControls){
        this.orbitControls.dispose();
      }
      this.orbitControls = new OrbitControls(this.currentCamera, this.canvas);
      this.orbitControls.enableDamping = true;
      this.orbitControls.enableZoom = true;
      this.orbitControls.enablePan = true;
      this.orbitControls.enableRotate = true;
      this.orbitControls.panSpeed = 2;
      this.applyOrbitMouseButtons();
      this.syncOrbitEnabled();
      this.transformControls = new TransformControls(this.currentCamera, this.canvas);
      const helper = this.transformControls.getHelper();
      helper.visible = false;
      this.unselectable.add(helper);

      this.transformControls.addEventListener('dragging-changed', (event: any) => {
        this.transformControlsDragging = event.value === true;
        this.syncOrbitEnabled();
      });

      this.transformControls.addEventListener('mouseDown', () => {
        this.syncOrbitEnabled(true);
      });
      this.transformControls.addEventListener('mouseUp', () => {
        this.syncOrbitEnabled();
      });
    }
  }

  /**
   * In select/marquee mode, left-drag must not orbit. Middle rotates, right pans,
   * Alt+left restores rotate (matches marquee skipping when Alt is held).
   */
  setOrbitSelectFriendly(enabled: boolean): void {
    this.orbitSelectFriendly = enabled;
    if (!enabled) {
      this.orbitAltRotate = false;
    }
    this.applyOrbitMouseButtons();
  }

  setOrbitSuspended(suspended: boolean): void {
    this.orbitSuspended = suspended;
    this.syncOrbitEnabled();
  }

  setOrbitAltRotate(active: boolean): void {
    this.orbitAltRotate = active;
    this.applyOrbitMouseButtons();
  }

  private applyOrbitMouseButtons(): void {
    if (!this.orbitControls) return;
    if (this.orbitSelectFriendly && !this.orbitAltRotate) {
      // No THREE.MOUSE action for left — pick/marquee owns the button.
      (this.orbitControls.mouseButtons as any).LEFT = -1;
      this.orbitControls.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
      this.orbitControls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    } else {
      this.orbitControls.mouseButtons.LEFT = THREE.MOUSE.ROTATE;
      this.orbitControls.mouseButtons.MIDDLE = this.orbitSelectFriendly
        ? THREE.MOUSE.ROTATE
        : THREE.MOUSE.DOLLY;
      this.orbitControls.mouseButtons.RIGHT = THREE.MOUSE.PAN;
    }
  }

  private syncOrbitEnabled(forceOff = false): void {
    if (!this.orbitControls) return;
    this.orbitControls.enabled =
      !forceOff && !this.transformControlsDragging && !this.orbitSuspended;
  }

  buildViewHelper() {
    if(this.viewHelper) this.viewHelper.dispose();
    if(this.canvas){
      this.viewHelper = new ViewHelper(this.currentCamera as any, this.canvas);
    }
  }

  lookAtObject(object?: THREE.Object3D) {
    if(!object || !this.camera || !this.orbitControls) return;
    object.getWorldPosition(this.#lookAtWorldPos);
    this.orbitControls.target.copy(this.#lookAtWorldPos);
    this.orbitControls.update();
  }

  /**
   * Claim keys so the built-in canvas key handler skips them (owning tab handles them instead).
   */
  reserveKeys(keys: string[]): void {
    for (let i = 0; i < keys.length; i++) {
      this.reservedKeys.add(keys[i].toLowerCase());
    }
  }

  reorientCamera(view: CameraView) {
    if(!this.camera || !this.orbitControls) return;

    const oldView = this.cameraView;
    if(oldView == view) return;
    this.cameraView = view;

    this.cameraViewCache[oldView] = {
      position: this.camera.position.clone(),
      target: this.orbitControls.target.clone()
    };

    if(this.cameraViewCache[view]){
      // Top/Bottom leave camera.up as (0,1,0); Default and orthographic side views need Z-up.
      // lookAt / OrbitControls both use up, so restore it before re-aiming.
      this.updateCameraUpForView(view);
      this.camera.position.copy(this.cameraViewCache[view].position);
      this.orbitControls.target.copy(this.cameraViewCache[view].target);
      this.camera.lookAt(this.cameraViewCache[view].target);
      this.orbitControls.update();
      this.orbitControls.enableRotate = view === CameraView.Default;
      return;
    }

    this.cameraView = view;
    const distance = 10; // Distance from origin
    const lookAt = new Vector3(0, 0, 0);
    
    switch(view) {
      case CameraView.Top:
        this.camera.position.set(0, 0, distance);
        this.camera.up.set(0, 1, 0);
        break;
      case CameraView.Bottom:
        this.camera.position.set(0, 0, -distance);
        this.camera.up.set(0, 1, 0);
        break;
      case CameraView.Left:
        this.camera.position.set(distance, 0, 0);
        this.camera.up.set(0, 0, 1);
        break;
      case CameraView.Right:
        this.camera.position.set(-distance, 0, 0);
        this.camera.up.set(0, 0, 1);
        break;
      case CameraView.Front:
        this.camera.position.set(0, distance, 0);
        this.camera.up.set(0, 0, 1);
        break;
      case CameraView.Back:
        this.camera.position.set(0, -distance, 0);
        this.camera.up.set(0, 0, 1);
        break;
      case CameraView.Orthogonal:
      case CameraView.Default:
        // Isometric view: equal distance on all axes
        const isoDistance = distance * 1.5;
        this.camera.position.set(isoDistance, isoDistance, isoDistance);
        this.camera.up.set(0, 0, 1);
        break;
    }

    this.camera.lookAt(lookAt);
    this.camera.updateProjectionMatrix();
    
    // Update orbit controls target to maintain the look-at point
    if(this.orbitControls) {
      this.orbitControls.target.copy(lookAt);
      this.orbitControls.update();
      this.orbitControls.enableRotate = view === CameraView.Default;
    }

    this.fitCameraToScene();
  }

  setCameraFocusMode(mode: CameraFocusMode) {
    this.focusMode = mode;
  }
  
  #center: Vector3 = new Vector3();
  #box3: Box3 = new Box3();
  #focusScratchBox: Box3 = new Box3();

  /**
   * Recompute focus bounds from the current focus mode roots.
   * Does not mutate orbitControls.target when the box is empty.
   * @returns true when a non-empty focus box was computed
   */
  private updateCameraFocus(): boolean {
    this.#box3.makeEmpty();
    const objects = this.focusMode === CameraFocusMode.SELECTABLE ? this.selectable.children : this.scene.children;
    for (let i = 0; i < objects.length; i++) {
      const root = objects[i];
      root.updateWorldMatrix(true, true);
      expandFocusBounds(root, this.#box3, this.#focusScratchBox);
    }
    if (this.#box3.isEmpty()) {
      this.#center.set(0, 0, 0);
      return false;
    }
    this.#box3.getCenter(this.#center);
    return true;
  }

  /**
   * Frame the playable scene (or selectable roots), excluding skyboxes / helpers.
   * Snaps to the active orthographic/isometric view direction (Fit Camera to Scene).
   */
  public frameAll(offset: number = 1.25): boolean {
    return this.fitCameraToScene(offset);
  }

  /**
   * Frame one or more objects (selection). Preserves the current orbit direction
   * so framing a creature zooms in place rather than snapping to isometric.
   */
  public frameObjects(objects: THREE.Object3D[], offset: number = 1.5): boolean {
    if (!this.camera || !this.orbitControls || !objects.length) {
      return false;
    }

    this.#box3.makeEmpty();
    for (let i = 0; i < objects.length; i++) {
      const root = objects[i];
      if (!root) continue;
      root.updateWorldMatrix(true, true);
      expandFocusBounds(root, this.#box3, this.#focusScratchBox);
    }

    if (this.#box3.isEmpty()) {
      for (let i = 0; i < objects.length; i++) {
        const root = objects[i];
        if (!root) continue;
        root.getWorldPosition(this.#lookAtWorldPos);
        this.#focusScratchBox.setFromCenterAndSize(
          this.#lookAtWorldPos,
          this.#frameBoxSize.set(
            FOCUS_FALLBACK_RADIUS * 2,
            FOCUS_FALLBACK_RADIUS * 2,
            FOCUS_FALLBACK_RADIUS * 2,
          ),
        );
        this.#box3.union(this.#focusScratchBox);
      }
    }

    if (this.#box3.isEmpty()) {
      return false;
    }

    this.#box3.getCenter(this.#center);
    this.#box3.getSize(this.#frameBoxSize);

    const distance = computeFocusDistance({
      boxSize: this.#frameBoxSize,
      fovDeg: this.camera.fov,
      aspect: this.camera.aspect,
      offset,
    });

    this.#frameDirection.subVectors(this.camera.position, this.orbitControls.target);
    if (this.#frameDirection.lengthSq() < 1e-8) {
      this.#frameDirection.copy(this.getDirectionForView(this.cameraView));
    } else {
      this.#frameDirection.normalize();
    }

    this.camera.position.copy(this.#center).add(this.#frameDirection.multiplyScalar(distance));
    this.orbitControls.target.copy(this.#center);
    this.camera.lookAt(this.#center);

    const clip = focusNearFar(distance);
    this.camera.near = clip.near;
    this.camera.far = clip.far;
    this.camera.updateProjectionMatrix();
    this.orbitControls.update();
    return true;
  }

  public fitCameraToScene(offset: number = 1.25): boolean {
    if (!this.camera || !this.orbitControls) return false;
    if (!this.updateCameraFocus()) return false;

    this.#box3.getSize(this.#frameBoxSize);
    const maxSize = Math.max(this.#frameBoxSize.x, this.#frameBoxSize.y, this.#frameBoxSize.z);
    if (maxSize <= 0) return false;

    const distance = computeFocusDistance({
      boxSize: this.#frameBoxSize,
      fovDeg: this.camera.fov,
      aspect: this.camera.aspect,
      offset,
      minDistance: 0.01,
    });

    const direction = this.getDirectionForView(this.cameraView);
    this.camera.position.copy(this.#center).add(direction.multiplyScalar(distance));
    this.updateCameraUpForView(this.cameraView);
    this.orbitControls.target.copy(this.#center);
    this.camera.lookAt(this.#center);

    const clip = focusNearFar(distance);
    this.camera.near = clip.near;
    this.camera.far = clip.far;
    this.camera.updateProjectionMatrix();
    this.orbitControls.update();
    return true;
  }

  private getDirectionForView(view: CameraView): Vector3 {
    const direction = new Vector3();
    
    switch(view) {
      case CameraView.Top:
        direction.set(0, 0, 1);
        break;
      case CameraView.Bottom:
        direction.set(0, 0, -1);
        break;
      case CameraView.Left:
        direction.set(1, 0, 0);
        break;
      case CameraView.Right:
        direction.set(-1, 0, 0);
        break;
      case CameraView.Front:
        direction.set(0, 1, 0);
        break;
      case CameraView.Back:
        direction.set(0, -1, 0);
        break;
      case CameraView.Orthogonal:
      case CameraView.Default:
        // Isometric view: normalized vector for equal distance on all axes
        direction.set(1, 1, 1).normalize();
        break;
    }
    
    return direction;
  }

  private updateCameraUpForView(view: CameraView): void {
    switch(view) {
      case CameraView.Top:
      case CameraView.Bottom:
        this.camera.up.set(0, 1, 0);
        break;
      case CameraView.Left:
      case CameraView.Right:
      case CameraView.Front:
      case CameraView.Back:
      case CameraView.Orthogonal:
      case CameraView.Default:
        this.camera.up.set(0, 0, 1);
        break;
    }
  }

  buildDOMEventHandlers() {
    if(this.canvas){
      this.canvas.addEventListener('mousedown', this.onMouseDown.bind(this));
      this.canvas.addEventListener('mouseup', this.onMouseUp.bind(this));
      this.canvas.addEventListener('mousemove', this.onMouseMove.bind(this));
      this.canvas.addEventListener('wheel', this.onMouseWheel.bind(this));
      this.canvas.addEventListener('keydown', this.onKeyDown.bind(this));
      this.canvas.addEventListener('keyup', this.onKeyUp.bind(this));
      // Make canvas focusable for keyboard events
      this.canvas.setAttribute('tabindex', '0');
      this.canvas.style.outline = 'none'; // Remove focus outline
    }
  }

  removeDOMEventHandlers() {
    if(this.canvas){
      this.canvas.removeEventListener('mousedown', this.onMouseDown.bind(this));
      this.canvas.removeEventListener('mouseup', this.onMouseUp.bind(this));
      this.canvas.removeEventListener('mousemove', this.onMouseMove.bind(this));
      this.canvas.removeEventListener('wheel', this.onMouseWheel.bind(this));
      this.canvas.removeEventListener('keydown', this.onKeyDown.bind(this));
      this.canvas.removeEventListener('keyup', this.onKeyUp.bind(this));
    }
  }

  onKeyDown(event: KeyboardEvent) {
    this.noteInteraction();
    this.processEventListener('onKeyDown', [event]);
    // Only handle key events when canvas is visible and enabled
    if(!this.canvas || !this.enabled) {
      return;
    }

    // Check if canvas is visible in the viewport
    const rect = this.canvas.getBoundingClientRect();
    if(rect.width === 0 || rect.height === 0) {
      return;
    }

    // Prevent default behavior for camera view keys
    const key = event.key.toLowerCase();
    if (this.reservedKeys.has(key)) {
      return;
    }

    switch(key) {
      case '1':
        event.preventDefault();
        this.reorientCamera(CameraView.Top);
        break;
      case '2':
        event.preventDefault();
        this.reorientCamera(CameraView.Bottom);
        break;
      case '3':
        event.preventDefault();
        this.reorientCamera(CameraView.Left);
        break;
      case '4':
        event.preventDefault();
        this.reorientCamera(CameraView.Right);
        break;
      case '5':
        event.preventDefault();
        this.reorientCamera(CameraView.Front);
        break;
      case '6':
        event.preventDefault();
        this.reorientCamera(CameraView.Back);
        break;
      case '7':
        event.preventDefault();
        this.reorientCamera(CameraView.Orthogonal);
        break;
      case '0':
        event.preventDefault();
        this.reorientCamera(CameraView.Default);
        break;
      case 'f':
        event.preventDefault();
        this.fitCameraToScene();
        break;
      case 'r':
        event.preventDefault();
        this.toggleVisibilityByType(ObjectType.ROOM);
        break;
      case 'w':
        event.preventDefault();
        this.toggleVisibilityByType(ObjectType.WALKMESH);
        break;
    }
  }

  onKeyUp(event: KeyboardEvent) {
    this.processEventListener('onKeyUp', [event]);
  }

  onMouseDown(event: MouseEvent) {
    this.noteInteraction();
    this.processEventListener('onMouseDown', [event]);
    if(event.target != this.canvas){
      return;
    }

    const offset = this.canvas.getBoundingClientRect();
    KotOR.Mouse.ButtonState = event.which;
    KotOR.Mouse.MouseDown = true;
    KotOR.Mouse.MouseX = event.pageX - offset.left;
    KotOR.Mouse.MouseY = event.pageY - offset.top;
    KotOR.Mouse.Vector.x = ( (KotOR.Mouse.MouseX) / this.canvas.width ) * 2 - 1;
    KotOR.Mouse.Vector.y = - ( (KotOR.Mouse.MouseY) / this.canvas.height ) * 2 + 1;

    if(KotOR.Mouse.ButtonState == KotOR.MouseState.LEFT && !this.transformControlsDragging && this.gpuView){
      void this.pickWithGpu(this.gpuView, KotOR.Mouse.MouseX, KotOR.Mouse.MouseY);
      return;
    }

    if(KotOR.Mouse.ButtonState == KotOR.MouseState.LEFT && !this.transformControlsDragging){
      this.pickWithRaycast();
    }
  }

  private pickWithRaycast(): void {
    this.raycaster.setFromCamera( KotOR.Mouse.Vector, this.camera );
    const intersects = this.raycaster.intersectObjects( this.selectable.children, true );
    // Three.js may still return hits on visible:false meshes; skip Layer-hidden objects.
    const closestIntersection = PickService.firstVisibleIntersection(intersects);
    this.selectObject(closestIntersection ? closestIntersection.object : undefined);
  }

  /** Select what the WebGPU viewport drew under the cursor: the mesh's own node, else its model. */
  private async pickWithGpu(view: KotOR.GpuForgeView, x: number, y: number): Promise<void> {
    const hit = await view.pick(x, y);
    if(this.transformControlsDragging) return;
    // Nothing the GPU draws there: editor helpers it does not draw yet may still be.
    if(!hit){
      this.pickWithRaycast();
      return;
    }
    if(hit.marker !== undefined){
      this.selectObject(hit.marker as THREE.Object3D);
      return;
    }
    const root = (hit.wok ? KotOR.WalkmeshRenderAdapter.for(hit.wok).mesh : hit.source) as unknown as THREE.Object3D | undefined;
    let object: THREE.Object3D | undefined = root;
    if(root && hit?.node){
      root.traverse((child) => {
        if(!object || object === root){
          if((child as { odysseyModelNode?: unknown }).odysseyModelNode === hit.node) object = child;
        }
      });
    }
    // Only what the editor lets you select.
    let inSelectable = false;
    for(let n: THREE.Object3D | null = object ?? null; n; n = n.parent){
      if(n === this.selectable){ inSelectable = true; break; }
    }
    this.selectObject(inSelectable ? object : undefined);
  }

  onMouseUp(event: MouseEvent) {
    this.processEventListener('onMouseUp', [event]);
    KotOR.Mouse.MouseDown = false;
    KotOR.Mouse.Dragging = false;
    KotOR.Mouse.ButtonState = KotOR.MouseState.NONE;
  }

  onMouseMove(event: MouseEvent) {
    if (KotOR.Mouse.MouseDown) {
      this.noteInteraction();
    }
    this.processEventListener('onMouseMove', [event]);
    if(event.target != this.canvas){
      return;
    }

    const offset = this.canvas.getBoundingClientRect();
    KotOR.Mouse.MouseX = event.pageX - offset.left;
    KotOR.Mouse.MouseY = event.pageY - offset.top;
    KotOR.Mouse.Vector.x = ( (KotOR.Mouse.MouseX) / this.canvas.width ) * 2 - 1;
    KotOR.Mouse.Vector.y = - ( (KotOR.Mouse.MouseY) / this.canvas.height ) * 2 + 1;
  }

  onMouseWheel(event: WheelEvent) {
    this.noteInteraction();
    this.processEventListener('onMouseWheel', [event]);
  }

  toggleVisibilityByType(type: ObjectType) {
    this.setVisibilityByType(type, !this.visibilityState[type]);
  }

  /**
   * Show or hide a scene object class. Walkmeshes toggle material visibility
   * so placement raycasts can still snap when the walkmesh layer is off;
   * object Layers use `.visible` and are excluded from selection picks.
   */
  setVisibilityByType(type: ObjectType, visible: boolean) {
    if (this.visibilityState[type] === visible) {
      this.applyVisibilityByType(type, visible);
      return;
    }
    this.visibilityState[type] = visible;
    this.applyVisibilityByType(type, visible);
  }

  private setMaterialVisible(
    material: THREE.Material | THREE.Material[] | undefined,
    visible: boolean,
  ): void {
    if (!material) return;
    if (Array.isArray(material)) {
      for (let i = 0; i < material.length; i++) {
        material[i].visible = visible;
      }
    } else {
      material.visible = visible;
    }
  }

  private isAabbWalkmeshObject(obj: THREE.Object3D): boolean {
    const node =
      (obj as { odysseyModelNode?: { nodeType?: number } }).odysseyModelNode ||
      (obj.userData?.odysseyModelNode as { nodeType?: number } | undefined);
    if (!node || typeof node.nodeType !== "number") {
      return false;
    }
    return (node.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB;
  }

  /**
   * Room walkmeshes come in two forms:
   * 1) `.wok` collision mesh (`userData.wok`)
   * 2) MDL AABB / makmesh nodes embedded in the room model
   */
  private applyWalkmeshVisibility(visible: boolean): void {
    this.group.rooms.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.isMesh && mesh.userData?.wok) {
        this.setMaterialVisible(mesh.material, visible);
        return;
      }
      if (this.isAabbWalkmeshObject(obj)) {
        obj.visible = visible;
        if (mesh.isMesh) {
          this.setMaterialVisible(mesh.material, visible);
        }
      }
    });
  }

  private applyVisibilityByType(type: ObjectType, visible: boolean): void {
    switch (type) {
      case ObjectType.ROOM:
        this.group.rooms.visible = visible;
        this.group.rooms.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.WALKMESH:
        this.applyWalkmeshVisibility(visible);
        break;
      case ObjectType.CREATURE:
        this.group.creature.visible = visible;
        this.group.creature.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.DOOR:
        this.group.door.visible = visible;
        this.group.door.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.PLACEABLE:
        this.group.placeable.visible = visible;
        this.group.placeable.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.ITEM:
        this.group.item.visible = visible;
        this.group.item.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.TRIGGER:
        this.group.trigger.visible = visible;
        this.group.trigger.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.WAYPOINT:
        this.group.waypoint.visible = visible;
        this.group.waypoint.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.SOUND:
        this.group.sound.visible = visible;
        this.group.sound.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.CAMERA:
        this.group.camera.visible = visible;
        this.group.camera.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.ENCOUNTER:
        this.group.encounter.visible = visible;
        this.group.encounter.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.STORE:
        this.group.store.visible = visible;
        this.group.store.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      case ObjectType.LIGHT_HELPERS:
        this.group.light_helpers.visible = visible;
        this.group.light_helpers.children.forEach((child) => {
          child.visible = visible;
        });
        break;
      default:
        console.warn(`setVisibilityByType: unhandled object type, ${type}`);
        break;
    }
  }

  addObjectToGroup(object: THREE.Object3D, group: GroupType) {
    switch(group) {
      case GroupType.ROOMS:
        this.group[GroupType.ROOMS].add(object);
        object.visible = this.visibilityState[ObjectType.ROOM];
        // Apply current walkmesh visibility to WOK + MDL AABB/makmesh under this room.
        object.traverse((node) => {
          const mesh = node as THREE.Mesh;
          if (mesh.isMesh && mesh.userData?.wok) {
            this.setMaterialVisible(mesh.material, this.visibilityState[ObjectType.WALKMESH]);
            return;
          }
          if (this.isAabbWalkmeshObject(node)) {
            const walkVisible = this.visibilityState[ObjectType.WALKMESH];
            node.visible = walkVisible;
            if (mesh.isMesh) {
              this.setMaterialVisible(mesh.material, walkVisible);
            }
          }
        });
        break;
      case GroupType.LIGHT_HELPERS:
        this.group[GroupType.LIGHT_HELPERS].add(object);
        break;
      case GroupType.SHADOW_LIGHTS:
        this.group[GroupType.SHADOW_LIGHTS].add(object);
        break;
      case GroupType.LIGHTS:
        this.group[GroupType.LIGHTS].add(object);
        break;
      case GroupType.CREATURE:
        this.group[GroupType.CREATURE].add(object);
        break;
      case GroupType.DOOR:
        this.group[GroupType.DOOR].add(object);
        object.visible = this.visibilityState[ObjectType.DOOR];
        break;
      case GroupType.PLACEABLE:
        this.group[GroupType.PLACEABLE].add(object);
        object.visible = this.visibilityState[ObjectType.PLACEABLE];
        break;
      case GroupType.ITEM:
        this.group[GroupType.ITEM].add(object);
        object.visible = this.visibilityState[ObjectType.ITEM];
        break;
      case GroupType.TRIGGER:
        this.group[GroupType.TRIGGER].add(object);
        object.visible = this.visibilityState[ObjectType.TRIGGER];
        break;
      case GroupType.ENCOUNTER:
        this.group[GroupType.ENCOUNTER].add(object);
        object.visible = this.visibilityState[ObjectType.ENCOUNTER];
        break;
      case GroupType.WAYPOINT:
        this.group[GroupType.WAYPOINT].add(object);
        object.visible = this.visibilityState[ObjectType.WAYPOINT];
        break;
      case GroupType.SOUND:
        this.group[GroupType.SOUND].add(object);
        object.visible = this.visibilityState[ObjectType.SOUND];
        break;
      case GroupType.STORE:
        this.group[GroupType.STORE].add(object);
        object.visible = this.visibilityState[ObjectType.STORE];
        break;
      case GroupType.CAMERA:
        this.group[GroupType.CAMERA].add(object);
        object.visible = this.visibilityState[ObjectType.CAMERA];
        break;
      default:
        console.warn(`addObjectToGroup: unhandled group type, ${group}`);
        break;
    }
  }

  removeObjectFromGroup(object: THREE.Object3D, group: GroupType) {
    switch(group) {
      case GroupType.ROOMS:
        this.group[GroupType.ROOMS].remove(object);
        break;
      case GroupType.LIGHT_HELPERS:
        this.group[GroupType.LIGHT_HELPERS].remove(object);
        break;
      case GroupType.SHADOW_LIGHTS:
        this.group[GroupType.SHADOW_LIGHTS].remove(object);
        break;
      case GroupType.LIGHTS:
        this.group[GroupType.LIGHTS].remove(object);
        break;
      case GroupType.CREATURE:
        this.group[GroupType.CREATURE].remove(object);
        break;
      case GroupType.DOOR:
        this.group[GroupType.DOOR].remove(object);
        break;
      case GroupType.PLACEABLE:
        this.group[GroupType.PLACEABLE].remove(object);
        break;
      case GroupType.ITEM:
        this.group[GroupType.ITEM].remove(object);
        break;
      case GroupType.TRIGGER:
        this.group[GroupType.TRIGGER].remove(object);
        break;
      case GroupType.ENCOUNTER:
        this.group[GroupType.ENCOUNTER].remove(object);
        break;
      case GroupType.WAYPOINT:
        this.group[GroupType.WAYPOINT].remove(object);
        break;
      case GroupType.SOUND:
        this.group[GroupType.SOUND].remove(object);
        break;
      case GroupType.STORE:
        this.group[GroupType.STORE].remove(object);
        break;
      case GroupType.CAMERA:
        this.group[GroupType.CAMERA].remove(object);
        break;
      default:
        console.warn(`removeObjectFromGroup: unhandled group type, ${group}`);
        break;
    }
  }

  attachObject(object: THREE.Object3D, selectable: boolean = true){
    if(object){
      if(selectable) this.selectable.add(object);
      else this.unselectable.add(object);

      object.traverse( (node) => {
        if(node instanceof KotOR.OdysseyModel3D){
          if(this.odysseyModels.indexOf(node) == -1){
            this.odysseyModels.push(node);
          }
        }
      });

      this.sceneGraphManager.rebuild();
    }
  }

  detachObject(object: THREE.Object3D){
    object.removeFromParent();

    object.traverse( (node) => {
      if(node instanceof KotOR.OdysseyModel3D){
        const index = this.odysseyModels.indexOf(node);
        if(index >= 0){
          this.odysseyModels.splice(index, 1);
        }
      }
    });

    this.sceneGraphManager.rebuild();
  }

  /** Swap a replaced OdysseyModel3D instance in the Forge registry (e.g. after rebuildFromSourceModel). */
  replaceOdysseyModelInRegistry(prev: KotOR.OdysseyModel3D, next: KotOR.OdysseyModel3D): void {
    const index = this.odysseyModels.indexOf(prev);
    if (index >= 0) {
      this.odysseyModels[index] = next;
    } else if (this.odysseyModels.indexOf(next) < 0) {
      this.odysseyModels.push(next);
    }
    this.sceneGraphManager.rebuild();
  }
  
  attachCamera(camera: THREE.PerspectiveCamera){
    camera.userData.heler = new THREE.CameraHelper( camera );
    this.scene.add( camera.userData.heler );
    this.cameras.push(camera);
  }

  selectObject(object: THREE.Object3D | undefined){
    if(!object || this.disableSelection){
      this.selectionBox.visible = false;
      this.processEventListener('onSelect', [undefined]);
      return;
    }

    // Check if this is a vertex helper - if so, pass the handle root through
    if(object.userData?.vertexIndex !== undefined){
      this.processEventListener('onSelect', [resolveVertexHandleRoot(object)]);
      return;
    }

    // Handle ForgeGameObject picking
    let forgeGameObject: ForgeGameObject | undefined;
    if(object instanceof ForgeGameObject){
      forgeGameObject = object;
      object = object.container;
    } else {
      // Try to find ForgeGameObject from userData or by traversing up the tree
      let current: THREE.Object3D | null = object;
      while(current){
        if(current.userData?.forgeGameObject instanceof ForgeGameObject){
          forgeGameObject = current.userData.forgeGameObject;
          object = forgeGameObject.container;
          break;
        }
        current = current.parent;
      }
    }

    if(object instanceof KotOR.OdysseyWalkMesh){
      // Prefer selecting the parent ForgeRoom (authoring unit) over raw walkmesh
      if(forgeGameObject){
        object = forgeGameObject.container;
      } else {
        let current: THREE.Object3D | null = object.parent;
        while(current){
          if(current.userData?.forgeGameObject instanceof ForgeGameObject){
            forgeGameObject = current.userData.forgeGameObject;
            object = forgeGameObject.container;
            break;
          }
          current = current.parent;
        }
        if(object instanceof KotOR.OdysseyWalkMesh){
          console.warn('selectObject: object picking is not supported yet for OdysseyWalkMesh without a parent ForgeRoom');
          return;
        }
      }
    }

    const nodeType: KotOR.OdysseyModelNodeType = (object as any).odysseyModelNode?.nodeType || 1;
    const isGeometry = (object instanceof THREE.Mesh) || (object instanceof THREE.Line) || (object instanceof THREE.Points) || ((nodeType & KotOR.OdysseyModelNodeType.Mesh) == KotOR.OdysseyModelNodeType.Mesh);
    const arr = ((this.selectionBox.geometry.attributes.position as THREE.BufferAttribute).array as Float32Array)
    arr.fill(0);
    this.selectionBox.geometry.attributes.position.needsUpdate = true;

    //@ts-ignore
    this.selectionBox.setFromObject(object, true);
    // Dynamic GIT instances use inverted-hull outlines; keep BoxHelper for rooms / raw nodes.
    this.selectionBox.visible = !isHighlightableGameObject(forgeGameObject);

    const size = arr.reduce( (a, b) => a + b, 0 );

    if((!size || !isGeometry) && !forgeGameObject){
      dummyMesh.position.copy(object.position);
      // object.getWorldPosition(dummyMesh.position);
      object.getWorldQuaternion(dummyMesh.quaternion);
      // dummyMesh.scale.copy(object.scale);
      //@ts-ignore
      this.selectionBox.setFromObject(dummyMesh, true);
      this.selectionBox.visible = true;
    }

    // Store the ForgeGameObject reference in selectionBox userData for easy access
    if(forgeGameObject){
      this.selectionBox.userData.forgeGameObject = forgeGameObject;
      this.processEventListener('onSelect', [forgeGameObject]);
    } else {
      delete this.selectionBox.userData.forgeGameObject;
      this.processEventListener('onSelect', [object]);
    }
  }

  setCanvas(canvas: HTMLCanvasElement){
    //remove old event handlers
    this.removeDOMEventHandlers();

    const oCanvas = this.canvas;
    if(oCanvas?.parentElement) this.resizeObserver.unobserve(oCanvas.parentElement);
    this.canvas = canvas;
    if(this.canvas && oCanvas != this.canvas){
      this.buildWebGLRenderer();
      this.buildDepthTarget();

      // this.buildCamera;
      this.buildAmbientLight();
      this.buildScene();
    }
    if(this.canvas){
      this.buildTransformControls();
      this.buildViewHelper();
      this.buildDOMEventHandlers();
      if(this.canvas.parentElement) this.resizeObserver.observe(this.canvas.parentElement);
      this.setSize(this.canvas.width, this.canvas.height);
      this.processEventListener('onCanvasAttached', [this.canvas]);
      this.attachGpuView();
    }
  }

  /** `?renderer=webgpu`: draw this viewport with WebGPU over the canvas. */
  private attachGpuView(): void {
    if(this.gpuView || this.gpuViewPending) return;
    if(KotOR.resolveRendererBackend(globalThis.location?.search) !== 'webgpu') return;
    this.gpuViewPending = true;
    const viewport = this;
    void KotOR.GpuForgeView.attach({
      get canvas() { return viewport.canvas; },
      get scene() { return viewport.scene as unknown as KotOR.ForgeViewportSource["scene"]; },
      get currentCamera() { return viewport.guiMode ? null : viewport.currentCamera; },
      get clearColor() { return viewport.clearColor; },
      get enabled() { return viewport.enabled; },
      drawLines(lines) { viewport.drawGpuLines(lines); },
      drawOverlayLines(lines) { for(const draw of viewport.gpuOverlayLines.values()) draw(lines); },
      get transformGizmo() { return viewport.gpuTransformGizmo(); },
      get walkmeshes() { return viewport.gpuWalkmeshes.values(); },
      get markers() { return viewport.gpuMarkerList(); },
      get highlights() { return viewport.gpuHighlightList(); },
      get gui() {
        if(!viewport.guiMode || !viewport.guiCamera) return null;
        viewport.guiCamera.updateMatrixWorld();
        return {
          root: viewport.scene as unknown as NonNullable<KotOR.ForgeViewportSource["gui"]>["root"],
          projection: viewport.guiCamera.projectionMatrix.elements,
          viewInverse: viewport.guiCamera.matrixWorldInverse.elements,
        };
      },
      ambient: { r: 0.5, g: 0.5, b: 0.5 },
      sun: { r: 0.35, g: 0.35, b: 0.35 },
    }).then((view) => {
      this.gpuViewPending = false;
      if(!this.canvas){ view?.dispose(); return; }
      this.gpuView = view;
    }).catch((error) => {
      this.gpuViewPending = false;
      console.warn('UI3DRenderer: WebGPU viewport unavailable', error);
    });
  }

  private readonly gizmoPosition = new THREE.Vector3();
  private readonly gizmoQuaternion = new THREE.Quaternion();

  /** The transform controls' handle as plain data, for the WebGPU viewport. */
  private gpuTransformGizmo(): KotOR.ForgeViewportSource['transformGizmo'] {
    const controls = this.transformControls;
    const object = controls?.object;
    if(!controls || !object || !controls.getHelper().visible || !controls.enabled) return null;
    object.updateMatrixWorld();
    object.getWorldPosition(this.gizmoPosition);
    const local = controls.space === 'local' || controls.mode === 'scale';
    if(local) object.getWorldQuaternion(this.gizmoQuaternion);
    return {
      position: this.gizmoPosition,
      quaternion: local ? this.gizmoQuaternion : null,
      mode: controls.mode,
      axis: controls.axis,
      size: controls.size,
    };
  }

  private readonly clipToWorld = new THREE.Matrix4();
  private readonly cameraEye = new THREE.Vector3();

  private drawGpuLines(lines: KotOR.LineBuilder): void {
    for(const draw of this.gpuLines.values()) draw(lines);
    for(const camera of this.cameras){
      const helper = camera.userData.heler as THREE.Object3D | undefined;
      if(!helper?.visible || camera === this.currentCamera) continue;
      camera.updateMatrixWorld();
      this.clipToWorld.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      lines.frustum(this.clipToWorld, camera.getWorldPosition(this.cameraEye), 0xffaa00, 0xff0000);
    }
    if(this.selectionBox.visible && !this.selectionBounds.isEmpty()) lines.box(this.selectionBounds, 0xffffff);
  }

  private buildCamera(){
    // if(this.camera) this.camera.dispose;
    this.camera = new THREE.PerspectiveCamera( 50, this.width / this.height, 0.1, 1500 );
    this.camera.up = new Vector3( 0, 0, 1 );
    this.camera.position.set( .1, 5, 1 ); // offset the camera a bit
    this.camera.lookAt(new Vector3( 0, 0, 0 ));
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.currentCamera = this.camera;

    this.guiCamera = new THREE.OrthographicCamera(
      this.width / -2, this.width / 2,
      this.height / 2, this.height / -2,
      1, 1000
    );
    this.guiCamera.up = new Vector3( 0, 0, 1 );
    this.guiCamera.position.z = 500;
    this.guiCamera.updateProjectionMatrix();
  }

  private buildAmbientLight(){
    if(this.globalLight) {
      this.globalLight.removeFromParent();
      this.globalLight.dispose();
    }
    // Odyssey materials use OdysseyLightingBinder (lights:false); keep a debug AmbientLight
    // only for non-Odyssey helpers that still use Mesh*Material with lights.
    this.globalLight = new THREE.AmbientLight(0x7F7F7F);
    this.globalLight.name = 'Ambient Light';
    this.globalLight.position.set(0, 0, 0);
    this.globalLight.intensity = 1;
    this.lights.add(this.globalLight);
    // Preview ambient/sun live on this renderer's LightManager.
    this.lightManager.setAreaAmbient(0.5, 0.5, 0.5);
    this.lightManager.setAreaSun(0.35, 0.35, 0.35);
  }

  private buildScene(){
    // this.scene = new THREE.Scene;
    this.group.light_helpers.visible = false;

    this.scene.add(this.selectionBox);
    this.scene.add(this.lights);
    this.scene.add(this.selectable);
    this.scene.add(this.unselectable);
    this.scene.add(this.referenceNode);
    this.scene.add(this.group.lights);
    this.scene.add(this.group.light_helpers);
    this.scene.add(this.group.shadow_lights);
    this.selectable.add(this.group.rooms);
    this.selectable.add(this.group.creature);
    this.selectable.add(this.group.door);
    this.selectable.add(this.group.placeable);
    this.selectable.add(this.group.item);
    this.selectable.add(this.group.trigger);
    this.selectable.add(this.group.waypoint);
    this.selectable.add(this.group.sound);
    this.selectable.add(this.group.camera);
    this.selectable.add(this.group.encounter);
    this.selectable.add(this.group.store);
    this.sceneGraphManager.rebuild();
  }
  
  private buildWebGLRenderer(){
    if(this.renderer) this.renderer.dispose();
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      // autoClear: false,
      depth: true,
      alpha: true,
      // Stencil required for force-distortion emitter masks
      stencil: true,
      logarithmicDepthBuffer: false,
      preserveDrawingBuffer: false,
    });

    if(this.renderer){
      this.renderer.setClearColor(this.clearColor)
      this.renderer.autoClear = false;
      this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.renderer.setSize( this.width, this.height );
    }

    if(!this.forceDistortionPass){
      this.forceDistortionPass = new ForceDistortionPass();
    }
    if(!this.copyToScreenQuad){
      const mat = new THREE.ShaderMaterial({
        uniforms: THREE.UniformsUtils.clone(CopyShader.uniforms),
        vertexShader: CopyShader.vertexShader,
        fragmentShader: CopyShader.fragmentShader,
        depthTest: false,
        depthWrite: false,
        blending: THREE.NoBlending,
      });
      this.copyToScreenQuad = new FullScreenQuad(mat);
    }
    this.ensureSceneTarget();
    void this.ensureForceDistortionTexture();
  }

  private ensureSceneTarget(){
    const w = Math.max(1, this.width || 1);
    const h = Math.max(1, this.height || 1);
    if(
      this.sceneTarget &&
      this.sceneTarget.width === w &&
      this.sceneTarget.height === h
    ){
      return;
    }
    if(this.sceneTarget){
      this.sceneTarget.dispose();
    }
    this.sceneTarget = new THREE.WebGLRenderTarget(w, h, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      format: THREE.RGBAFormat,
      depthBuffer: true,
      stencilBuffer: true,
    });
  }

  private async ensureForceDistortionTexture(){
    if(this.forceDistortionTexture && !(this.forceDistortionTexture as any)._forceDistortionFallback){
      return;
    }
    if(!this.forceDistortionTexture){
      this.forceDistortionTexture = KotOR.OdysseyRenderPipeline.createFallbackDistortionTexture();
      this.forceDistortionPass?.setDistortionTexture(this.forceDistortionTexture);
    }
    try {
      const tex = await KotOR.TextureLoader.Load('distortiontex');
      if(tex){
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        this.forceDistortionTexture = tex;
        this.forceDistortionPass?.setDistortionTexture(tex);
      }
    }catch(e){
      console.warn('UI3DRenderer: failed to load distortiontex', e);
    }
  }

  private buildDepthTarget(){
    if(this.depthTarget) this.depthTarget.dispose();
    const pars = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, format: THREE.RGBAFormat };
		this.depthTarget = new THREE.WebGLRenderTarget( window.innerWidth, window.innerHeight, pars );
    this.depthTarget.texture.generateMipmaps = false;
    this.depthTarget.stencilBuffer = false;
    this.depthTarget.depthBuffer = true;
    this.depthTarget.depthTexture = new THREE.DepthTexture(window.innerWidth, window.innerHeight);
    this.depthTarget.depthTexture.type = THREE.UnsignedShortType;
    this.syncDepthTargetTextureSize();
  }

  /** Keep DepthTexture.image size in sync after WebGLRenderTarget.setSize. */
  private syncDepthTargetTextureSize(): void {
    const rt = this.depthTarget;
    const dt = rt?.depthTexture;
    if(!rt || !dt) return;
    if(!dt.image){
      dt.image = { width: rt.width, height: rt.height } as any;
    }else{
      dt.image.width = rt.width;
      dt.image.height = rt.height;
    }
    dt.needsUpdate = true;
  }

  setSize( width = 100, height = 100){
    this.width = width;
    this.height = height;
    if(this.renderer) this.renderer.setSize(this.width, this.height);

    this.camera.up = new Vector3( 0, 0, 1 );
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();
    this.depthTarget.setSize( this.width, this.height );
    this.syncDepthTargetTextureSize();
    this.ensureSceneTarget();

    this.guiCamera.left = this.width / -2;
    this.guiCamera.right = this.width / 2;
    this.guiCamera.top = this.height / 2;
    this.guiCamera.bottom = this.height / -2;

    this.guiCamera.updateProjectionMatrix();
  }

  triggerResize(){
    if(this.canvas){
      this.setSize(this.canvas.width, this.canvas.height);
    }
  }

  resetScene(){
    this.scene = new THREE.Scene();
    this.scene.add(this.light);

    return this.scene;
  }

  getScene(){
    return this.scene;
  }

  getCamera(){
    return this.camera;
  }

  getRenderedImage(): string {
    if(this.canvas){
      return this.canvas.toDataURL();
    }
    return '';
  }

  /** Mark an interaction so the viewport returns to the active render rate. */
  noteInteraction(): void {
    this.lastInteractionAt = Date.now();
  }

  /**
   * Enable/disable the render loop. Disabling stops rAF; enabling starts it again.
   * Assigning `.enabled = true` alone does not restart rendering.
   */
  setEnabled(enabled: boolean): void {
    if(this.enabled === enabled){
      if(enabled){
        this.render();
      }
      return;
    }
    this.enabled = enabled;
    if(!enabled){
      cancelAnimationFrame(this.queuedAnimationFrame);
      this.queuedAnimationFrame = 0 as any;
      return;
    }
    this.syncSizeFromParent();
    this.render();
  }

  /** Resize from the canvas parent after it becomes visible again (e.g. exit preview). */
  syncSizeFromParent(): void {
    const parent = this.canvas?.parentElement;
    if(!parent){
      return;
    }
    const width = parent.clientWidth;
    const height = parent.clientHeight;
    if(width > 0 && height > 0){
      this.setSize(width, height);
    }
  }

  /** Scene depth into depthTarget for soft particles. */
  renderDepthPrepass(): void {
    if(!this.softDepthNeeded || !this.depthTarget || !this.renderer || !this.currentCamera) return;
    this.softDepthNeeded = false;

    KotOR.runOdysseyDepthPrepass({
      scene: this.scene,
      renderer: this.renderer,
      camera: this.guiMode ? this.guiCamera : this.currentCamera,
      depthTarget: this.depthTarget,
    });
  }

  render(){
    if(!this.enabled) return;
    this.queuedAnimationFrame = requestAnimationFrame( () => {
      this.render();
    });

    this.clock.update();
    const rawDelta = this.clock.getDelta();
    const idle = shouldIdleRender(this.lastInteractionAt);
    if (idle) {
      this.idleFrameAccumulator += rawDelta;
      const frameBudget = 1 / Math.max(1, this.viewportPerfPolicy.idleRenderHz);
      if (this.idleFrameAccumulator < frameBudget) {
        return;
      }
      this.idleFrameAccumulator = 0;
    } else {
      this.idleFrameAccumulator = 0;
    }

    if(this.renderer){
      this.renderer.clear();
      if (this.selectionBox.visible) {
        this.selectionBox.update();
        if (this.gpuView) this.selectionBounds.setFromObject(this.selectionBox.object, true);
      }

      const delta = idle ? (1 / Math.max(1, this.viewportPerfPolicy.idleRenderHz)) : rawDelta;
      this.time += delta;
      this.deltaTime += delta;
      this.deltaTimeFixed += (1/60);

      if(this.viewHelper && this.viewHelper.animating === true ) {
        this.viewHelper.update(delta);
      }

      if(this.orbitControls){
        //@ts-ignore
        this.orbitControls.update(delta);
      }

      //Custom render logic can run here
      this.processEventListener('onBeforeRender', [delta]);

      if(!this.loadingTextures && KotOR.TextureLoader.queue.length){
        this.loadingTextures = true;
        KotOR.TextureLoader.LoadQueue().then( () => {
          this.loadingTextures = false;
        });
      }

      if(this.currentCamera){
        this.currentCamera.updateProjectionMatrix();
        this.frustumMat4.multiplyMatrices( this.currentCamera.projectionMatrix, this.currentCamera.matrixWorldInverse )
        this.viewportFrustum.setFromProjectionMatrix(this.frustumMat4);
        this.lightManager.update(delta, this.currentCamera);
        const focus = this.lightManager.focusPosition;
        this.odysseyShadowManager.update(this.currentCamera, focus, delta);
        if(KotOR.GameState.areShadowsEnabled?.() && this.odysseyShadowManager.activeLightCount){
          this.odysseyShadowManager.markShadowMapForRender(this.renderer!);
        }
        this.updateShadowDebugOverlay();
        this.selectable.traverse((obj: any) => {
          if(obj?.materials && typeof obj.update === 'function'){
            KotOR.OdysseyLightingBinder.bindSceneModel(this.lightManager, obj, this.currentCamera);
          }
        });
      }

      // Soft-particle depth (DEPTH_TEXTURE emitters) before color pass
      this.renderDepthPrepass();

      const cam = this.guiMode ? this.guiCamera : this.currentCamera;
      const forceNeeded = this.forceDistortionNeeded;
      this.forceDistortionNeeded = false;

      // Force distortion (TILE / Gob.distortion): scene→stencil RT, warp, blit
      if(forceNeeded && this.forceDistortionPass && this.sceneTarget && cam){
        if(!this.forceDistortionTexture){
          this.forceDistortionTexture = KotOR.OdysseyRenderPipeline.createFallbackDistortionTexture();
          this.forceDistortionPass.setDistortionTexture(this.forceDistortionTexture);
          void this.ensureForceDistortionTexture();
        }
        this.ensureSceneTarget();
        const rt = this.sceneTarget!;
        this.renderer.setRenderTarget(rt);
        this.renderer.clear(true, true, true);
        this.renderer.render(this.scene, cam);

        this.forceDistortionPass.setDistortionTexture(this.forceDistortionTexture);
        this.forceDistortionPass.render(this.renderer, rt, rt);

        this.renderer.setRenderTarget(null);
        const copyMat = this.copyToScreenQuad!.material as THREE.ShaderMaterial;
        copyMat.uniforms.tDiffuse.value = rt.texture;
        this.copyToScreenQuad!.render(this.renderer);
      }else{
        this.renderer.setRenderTarget(null);
        this.renderer.render( this.scene, cam );
      }

      if(KotOR.GameState.areShadowsEnabled?.() && this.odysseyShadowManager.activeLightCount){
        this.odysseyShadowManager.noteShadowMapRendered();
        KotOR.OdysseyLightingBinder.refreshSceneShadowMapUniforms(this.scene);
      }

      // Render camera preview if enabled
      if(this.previewEnabled && this.previewCamera && this.canvas){
        const previewSize = this.previewSize;
        const x = this.width - previewSize - 10; // 10px margin from right
        const y = 10; // 10px margin from top
        
        // Save current viewport and scissor state
        const currentViewport = new Vector4();
        const currentScissor = new Vector4();
        this.renderer.getViewport(currentViewport);
        this.renderer.getScissor(currentScissor);
        const scissorTest = this.renderer.getScissorTest();
        
        // Hide camera helpers from preview
        const hiddenHelpers: THREE.Object3D[] = [];
        if(this.module){
          for(const camera of this.module.area.cameras){
            camera.cameraHelper.visible = false;
            hiddenHelpers.push(camera.cameraHelper);
          }
        }
        const transformHelper = this.transformControls?.getHelper();
        const wasTransformControlsVisible = transformHelper?.visible ?? false;
        if(transformHelper) transformHelper.visible = false;
        // Update preview camera aspect ratio (square preview)
        this.previewCamera.aspect = 1.0;
        this.previewCamera.updateProjectionMatrix();
        
        // Set viewport for preview (top right corner)
        // Note: WebGL viewport uses bottom-left origin
        const viewportY = this.height - y - previewSize;
        this.renderer.setViewport(x, viewportY, previewSize, previewSize);
        this.renderer.setScissor(x, viewportY, previewSize, previewSize);
        this.renderer.setScissorTest(true);
        
        // Clear only the preview area (color and depth, but not stencil)
        // This ensures the preview area is clean before rendering
        this.renderer.clear(true, true, false);
        
        // Render preview scene
        this.renderer.render(this.scene, this.previewCamera);
        
        // Restore camera helpers visibility
        for(const helper of hiddenHelpers){
          helper.visible = true;
        }
        if(transformHelper) transformHelper.visible = wasTransformControlsVisible;
        // Restore viewport and scissor
        this.renderer.setViewport(currentViewport);
        this.renderer.setScissor(currentScissor);
        this.renderer.setScissorTest(scissorTest);
      }

      if(this.viewHelper){
        this.viewHelper.render(this.renderer);
      }

      //Custom render logic can run here
      this.processEventListener('onAfterRender', [delta]);
    }
  }

  /** Update Forge shadow debug overlays (primary light marker + shadow frustum). */
  updateShadowDebugOverlay(){
    this.shadowDebugGroup.visible = this.shadowDebugEnabled
      && !!KotOR.GameState.areShadowsEnabled?.();
    if(!this.shadowDebugGroup.visible){
      return;
    }

    const manager = this.odysseyShadowManager;
    const lightWorld = manager.lightWorld;
    const hasLight = manager.activeLightCount > 0;

    while(this.shadowLightDebugMarkers.length < 1){
      const marker = new THREE.Mesh(
        new THREE.SphereGeometry(0.15, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff6600, depthTest: false })
      );
      this.shadowLightDebugMarkers.push(marker);
      this.shadowDebugGroup.add(marker);
    }

    const marker = this.shadowLightDebugMarkers[0];
    if(hasLight){
      marker.position.copy(lightWorld);
      marker.visible = true;
    }else{
      marker.visible = false;
    }

    const shadowCam = manager.getShadowCamera() ?? undefined;
    if(shadowCam){
      if(!this.shadowFrustumHelper){
        this.shadowFrustumHelper = new THREE.CameraHelper(shadowCam);
        this.shadowDebugGroup.add(this.shadowFrustumHelper);
      }else if(this.shadowFrustumHelper.camera !== shadowCam){
        this.shadowFrustumHelper.dispose();
        this.shadowFrustumHelper = new THREE.CameraHelper(shadowCam);
        this.shadowDebugGroup.add(this.shadowFrustumHelper);
      }
      this.shadowFrustumHelper.visible = hasLight;
      this.shadowFrustumHelper.update();
    }else if(this.shadowFrustumHelper){
      this.shadowFrustumHelper.visible = false;
    }
  }

  /**
   * Enable camera preview with the specified camera
   */
  setPreviewCamera(camera: THREE.PerspectiveCamera | null){
    this.previewCamera = camera;
    this.previewEnabled = camera !== null;
  }

  /**
   * Disable camera preview
   */
  disablePreview(){
    this.previewEnabled = false;
    this.previewCamera = null;
  }

  destroy(){
    //remove old event handlers
    this.removeDOMEventHandlers();
    
    this.enabled = false;
    cancelAnimationFrame(this.queuedAnimationFrame);
    
    if(this.renderer) this.renderer.dispose();
    this.renderer = undefined;
    this.gpuView?.dispose();
    this.gpuView = null;

    if(this.orbitControls){
      this.orbitControls.dispose();
    }

    if(this.forceDistortionPass){
      this.forceDistortionPass.dispose();
      this.forceDistortionPass = null;
    }
    if(this.copyToScreenQuad){
      (this.copyToScreenQuad.material as THREE.Material).dispose();
      this.copyToScreenQuad.dispose();
      this.copyToScreenQuad = null;
    }
    if(this.sceneTarget){
      this.sceneTarget.dispose();
      this.sceneTarget = null;
    }

    if(this.camera){
      this.camera.removeFromParent();
    }
    if(this.guiCamera){
      this.guiCamera.removeFromParent();
    }
    while(this.scene.children.length){
      this.scene.children[0].removeFromParent();
    }
    this.canvas = undefined;
  }

}
