import { SceneGraphTreeViewManager } from "@apps/forge/managers/SceneGraphTreeViewManager";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import * as KotOR from "@apps/forge/KotOR";
import { Box3, Color, Frustum, Matrix4, Quaternion, Raycaster, Timer, Vector3 } from "@math";
import { EditorOrbitControls, OrbitAction } from '@apps/forge/controls/EditorOrbitControls';
import { EditorTransformControls } from '@apps/forge/controls/EditorTransformControls';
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
  'onBeforeRender'|'onAfterRender'|'onCreate'|'onDispose'|'onResize'|'onCanvasAttached'|'onSelect'|'onMouseDown'|'onMouseUp'|'onMouseMove'|'onMouseWheel'|'onKeyDown'|'onKeyUp'|'onFlyChange';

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

/** A scene node of the viewport (models, cameras, groups, editor helpers). */
type SceneNode = KotOR.Gpu.Node;

/** Size of the box drawn around a selection that has no geometry of its own. */
const SELECTION_FALLBACK_SIZE = 0.25;

/**
 * The white box drawn around the selection (rooms and raw nodes; dynamic GIT
 * instances use outlines instead). `fallback` boxes a node without geometry
 * at its position.
 */
interface SelectionBox {
  visible: boolean;
  object: SceneNode | null;
  fallback: boolean;
  userData: Record<string, any>;
}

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

/** The editor's flat preview lighting. */
const PREVIEW_AMBIENT = { r: 0.5, g: 0.5, b: 0.5 };
const PREVIEW_SUN = { r: 0.35, g: 0.35, b: 0.35 };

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
   * Dangly mesh wind preview (0–2, matches ARE WindPower). Used when this renderer is a model's context (e.g. model viewer); overrides module.area wind when set.
   */
  windowPower: number = 1;

  canvas?: HTMLCanvasElement;
  width: number = 640;
  height: number = 480;

  module: ForgeModule;

  guiMode: boolean = false;
  clock: Timer;
  clearColor: Color = new Color(0x333333);
  /**
   * Lighting and fog to draw with in place of the editor's flat preview
   * lighting (the module editor's area look); none keeps the editor's.
   */
  lookSource: (() => { clearColor: { r: number; g: number; b: number }; ambient: { r: number; g: number; b: number }; sun: { r: number; g: number; b: number }; sunDirection: { x: number; y: number; z: number }; fog: { enabled: boolean; color: { r: number; g: number; b: number }; near: number; far: number } } | null) | null = null;
  scene: KotOR.Gpu.Scene = new KotOR.Gpu.Scene();
  camera: KotOR.Gpu.PerspectiveCamera;
  guiCamera: KotOR.Gpu.OrthographicCamera;
  currentCamera: KotOR.Gpu.PerspectiveCamera;
  cameras: KotOR.Gpu.PerspectiveCamera[] = [];
  lights: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  /** The preview's flat ambient, listed in the scene graph (the view lights with `ambient`). */
  globalLight: SceneNode;
  /** Set by DEPTH_TEXTURE emitters; the WebGPU view draws soft particles itself. */
  softDepthNeeded: boolean = false;
  /** Set by TILE / Gob.distortion emitters; the WebGPU view draws the warp itself. */
  forceDistortionNeeded: boolean = false;
  raycaster: Raycaster = new Raycaster();
  orbitControls: EditorOrbitControls;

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

  /** Forge overlay: the primary shadow light's marker and its shadow frustum, while shadows draw. */
  shadowDebugEnabled = true;

  referenceNode: SceneNode = new KotOR.Gpu.Node();
  /** Aim lightning and point-to-point emitters at the reference node instead of their MDL reference (model viewer). */
  emittersTargetReference = false;

  selectable: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  unselectable: KotOR.Gpu.Group = new KotOR.Gpu.Group();

  resizeObserver: ResizeObserver;
  loadingTextures: boolean;
  enabled: boolean = false;
  /** Right-drag flies the camera (see setFlyNavigation). */
  private flyNavigation = false;
  /** Last user interaction timestamp for idle render throttling. */
  lastInteractionAt: number = Date.now();
  private idleFrameAccumulator = 0;
  private viewportPerfPolicy = defaultViewportPerfPolicy();

  queuedAnimationFrame: number;

  /** Every model in the scene, for the scene graph tree. */
  odysseyModels: KotOR.GpuOdysseyModel[] = [];
  selectionBox: SelectionBox = { visible: false, object: null, fallback: false, userData: {} };
  /** World bounds of the selection, refreshed with the box each frame. */
  private readonly selectionBounds = new Box3();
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
  /** Scene nodes clicks pass through (objects locked in the editor). */
  unpickableRoots: (() => Iterable<unknown>) | null = null;

  transformControls: EditorTransformControls;

  // Camera preview
  /** The WebGPU drawing of this viewport. */
  gpuView: KotOR.GpuForgeView | null = null;
  private gpuViewPending = false;
  private gpuViewSettled!: (view: KotOR.GpuForgeView | null) => void;
  /** Resolves with the WebGPU view once it is attached (null when WebGPU is unavailable). */
  gpuViewReady: Promise<KotOR.GpuForgeView | null> = new Promise((resolve) => { this.gpuViewSettled = resolve; });
  previewCamera: KotOR.Gpu.PerspectiveCamera | null = null;
  previewEnabled: boolean = false;
  previewSize: number = 400; // Size of preview in pixels

  group: { 
    [key in GroupType]: KotOR.Gpu.Group;
  } = {
    [GroupType.CAMERA]: new KotOR.Gpu.Group(),
    [GroupType.LIGHTS]: new KotOR.Gpu.Group(),
    [GroupType.LIGHT_HELPERS]: new KotOR.Gpu.Group(),
    [GroupType.SHADOW_LIGHTS]: new KotOR.Gpu.Group(),
    [GroupType.ROOMS]: new KotOR.Gpu.Group(),
    [GroupType.CREATURE]: new KotOR.Gpu.Group(),
    [GroupType.DOOR]: new KotOR.Gpu.Group(),
    [GroupType.PLACEABLE]: new KotOR.Gpu.Group(),
    [GroupType.ITEM]: new KotOR.Gpu.Group(),
    [GroupType.TRIGGER]: new KotOR.Gpu.Group(),
    [GroupType.WAYPOINT]: new KotOR.Gpu.Group(),
    [GroupType.SOUND]: new KotOR.Gpu.Group(),
    [GroupType.STORE]: new KotOR.Gpu.Group(),
    [GroupType.ENCOUNTER]: new KotOR.Gpu.Group(),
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

    this.clock = new Timer();
    this.selectionBox.visible = false;

    this.group = {
      camera: new KotOR.Gpu.Group(),
      creature: new KotOR.Gpu.Group(),
      lights: new KotOR.Gpu.Group(),
      light_helpers: new KotOR.Gpu.Group(),
      shadow_lights: new KotOR.Gpu.Group(),
      rooms: new KotOR.Gpu.Group(),
      door: new KotOR.Gpu.Group(),
      placeable: new KotOR.Gpu.Group(),
      item: new KotOR.Gpu.Group(),
      trigger: new KotOR.Gpu.Group(),
      waypoint: new KotOR.Gpu.Group(),
      sound: new KotOR.Gpu.Group(),
      store: new KotOR.Gpu.Group(),
      encounter: new KotOR.Gpu.Group(),
    }

    this.resizeObserver = new ResizeObserver((elements: ResizeObserverEntry[]) => {
      for(let i = 0; i < elements.length; i++){
        const entry = elements[i];
        this.setSize(entry.contentRect.width, entry.contentRect.height);
      }
    });

    this.buildCamera();
    if(this.canvas){
      this.sizeCanvas();
      this.buildAmbientLight();
      this.buildScene();
    }
    
    this.selectionBox.visible = false;
    this.buildTransformControls();
    this.buildDOMEventHandlers();
  }

  setModule(module: ForgeModule) {
    this.module = module;
    if(module){
      this.processEventListener('onModuleSet', [module]);
    }
  }

  buildTransformControls() {
    if(this.transformControls){
      this.transformControls.dispose();
    }
    if(this.canvas){
      if(this.orbitControls){
        this.orbitControls.dispose();
      }
      // Created first so a grab on the handle turns orbiting off before the
      // orbit controls see the same pointerdown.
      this.transformControls = new EditorTransformControls(this.currentCamera, this.canvas);

      this.transformControls.addEventListener('dragging-changed', (event) => {
        this.transformControlsDragging = event.value === true;
        this.syncOrbitEnabled();
      });

      this.transformControls.addEventListener('mouseDown', () => {
        this.syncOrbitEnabled(true);
      });
      this.transformControls.addEventListener('mouseUp', () => {
        this.syncOrbitEnabled();
      });

      this.orbitControls = new EditorOrbitControls(this.currentCamera, this.canvas);
      this.orbitControls.enableDamping = true;
      this.orbitControls.enableZoom = true;
      this.orbitControls.enablePan = true;
      this.orbitControls.enableRotate = true;
      this.orbitControls.panSpeed = 2;
      this.orbitControls.onFlyChange = () => {
        this.noteInteraction();
        this.processEventListener('onFlyChange', [this.orbitControls]);
      };
      this.applyOrbitMouseButtons();
      this.syncOrbitEnabled();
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

  /**
   * Right-drag flies (mouse-look, WASD/QE to move, wheel for speed) and
   * middle-drag pans, as in Unity and Unreal. Off, right-drag pans.
   */
  setFlyNavigation(enabled: boolean): void {
    this.flyNavigation = enabled;
    this.applyOrbitMouseButtons();
  }

  setOrbitAltRotate(active: boolean): void {
    this.orbitAltRotate = active;
    this.applyOrbitMouseButtons();
  }

  private applyOrbitMouseButtons(): void {
    if (!this.orbitControls) return;
    this.orbitControls.enableFly = this.flyNavigation;
    if (this.flyNavigation) {
      // Left orbits (Alt+left where left selects), middle pans, right flies.
      this.orbitControls.mouseButtons.LEFT = this.orbitSelectFriendly && !this.orbitAltRotate
        ? OrbitAction.NONE
        : OrbitAction.ROTATE;
      this.orbitControls.mouseButtons.MIDDLE = OrbitAction.PAN;
      this.orbitControls.mouseButtons.RIGHT = OrbitAction.FLY;
    } else if (this.orbitSelectFriendly && !this.orbitAltRotate) {
      // Left does nothing here — pick/marquee owns the button.
      this.orbitControls.mouseButtons.LEFT = OrbitAction.NONE;
      this.orbitControls.mouseButtons.MIDDLE = OrbitAction.ROTATE;
      this.orbitControls.mouseButtons.RIGHT = OrbitAction.PAN;
    } else {
      this.orbitControls.mouseButtons.LEFT = OrbitAction.ROTATE;
      this.orbitControls.mouseButtons.MIDDLE = this.orbitSelectFriendly
        ? OrbitAction.ROTATE
        : OrbitAction.DOLLY;
      this.orbitControls.mouseButtons.RIGHT = OrbitAction.PAN;
    }
  }

  private syncOrbitEnabled(forceOff = false): void {
    if (!this.orbitControls) return;
    this.orbitControls.enabled =
      !forceOff && !this.transformControlsDragging && !this.orbitSuspended;
  }

  lookAtObject(object?: SceneNode) {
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
  public frameObjects(objects: SceneNode[], offset: number = 1.5): boolean {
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

  /**
   * Optional bounds to frame instead of everything in view, e.g. the module
   * editor's walkable area, so backdrop geometry (skies, distant scenery)
   * doesn't shrink the area to a dot. Returns false when it has none.
   */
  public sceneBoundsProvider?: (out: Box3) => boolean;

  /**
   * Optional heading (radians about +Z, 0 = +X) that overview views face, e.g.
   * the direction the player enters the module. The isometric and default
   * views then look from behind it, and Top turns it to screen-up. Returns
   * null when there is none, and the views use the world axes.
   */
  public viewHeadingProvider?: () => number | null;

  private viewHeading(): number | null {
    const heading = this.viewHeadingProvider?.();
    return typeof heading === 'number' && Number.isFinite(heading) ? heading : null;
  }

  public fitCameraToScene(offset: number = 1.25): boolean {
    if (!this.camera || !this.orbitControls) return false;
    if (this.sceneBoundsProvider?.(this.#focusScratchBox) && !this.#focusScratchBox.isEmpty()) {
      return this.fitCameraToBox(this.#focusScratchBox, offset);
    }
    if (!this.updateCameraFocus()) return false;
    return this.fitCameraToBox(this.#box3, offset);
  }

  /** Fit the camera to `box` along the active view direction (as Fit Camera to Scene does). */
  public fitCameraToBox(box: Box3, offset: number = 1.25): boolean {
    if (!this.camera || !this.orbitControls || box.isEmpty()) return false;
    if (box !== this.#box3) this.#box3.copy(box);
    this.#box3.getCenter(this.#center);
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
      case CameraView.Default: {
        const heading = this.viewHeading();
        if (heading === null) {
          // Isometric view: normalized vector for equal distance on all axes
          direction.set(1, 1, 1).normalize();
        } else {
          // The same isometric elevation, looking along the heading from behind.
          const elevation = Math.atan(Math.SQRT1_2);
          direction.set(
            -Math.cos(heading) * Math.cos(elevation),
            -Math.sin(heading) * Math.cos(elevation),
            Math.sin(elevation),
          );
        }
        break;
      }
    }
    
    return direction;
  }

  private updateCameraUpForView(view: CameraView): void {
    switch(view) {
      case CameraView.Top: {
        const heading = this.viewHeading();
        if (heading === null) {
          this.camera.up.set(0, 1, 0);
        } else {
          this.camera.up.set(Math.cos(heading), Math.sin(heading), 0);
        }
        break;
      }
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

  /** Bound once, so removeDOMEventHandlers removes the same listeners it added. */
  #domHandlers = {
    mousedown: (event: MouseEvent) => this.onMouseDown(event),
    mouseup: (event: MouseEvent) => this.onMouseUp(event),
    mousemove: (event: MouseEvent) => this.onMouseMove(event),
    wheel: (event: WheelEvent) => this.onMouseWheel(event),
    keydown: (event: KeyboardEvent) => this.onKeyDown(event),
    keyup: (event: KeyboardEvent) => this.onKeyUp(event),
  };

  buildDOMEventHandlers() {
    if(this.canvas){
      this.canvas.addEventListener('mousedown', this.#domHandlers.mousedown);
      this.canvas.addEventListener('mouseup', this.#domHandlers.mouseup);
      this.canvas.addEventListener('mousemove', this.#domHandlers.mousemove);
      this.canvas.addEventListener('wheel', this.#domHandlers.wheel);
      this.canvas.addEventListener('keydown', this.#domHandlers.keydown);
      this.canvas.addEventListener('keyup', this.#domHandlers.keyup);
      // Make canvas focusable for keyboard events
      this.canvas.setAttribute('tabindex', '0');
      this.canvas.style.outline = 'none'; // Remove focus outline
    }
  }

  removeDOMEventHandlers() {
    if(this.canvas){
      this.canvas.removeEventListener('mousedown', this.#domHandlers.mousedown);
      this.canvas.removeEventListener('mouseup', this.#domHandlers.mouseup);
      this.canvas.removeEventListener('mousemove', this.#domHandlers.mousemove);
      this.canvas.removeEventListener('wheel', this.#domHandlers.wheel);
      this.canvas.removeEventListener('keydown', this.#domHandlers.keydown);
      this.canvas.removeEventListener('keyup', this.#domHandlers.keyup);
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
    // The raycast still returns hits on visible:false meshes; skip hidden objects.
    const closestIntersection = PickService.firstVisibleIntersection(intersects);
    this.selectObject(closestIntersection ? closestIntersection.object : undefined);
  }

  /** Select what the WebGPU viewport drew under the cursor: the mesh's own node, else its model. */
  private async pickWithGpu(view: KotOR.GpuForgeView, x: number, y: number): Promise<void> {
    const object = await this.pickSelectable(view, x, y);
    if(this.transformControlsDragging) return;
    // Every selectable thing is drawn (models, walkmeshes, markers): nothing there clears the selection.
    this.selectObject(object);
  }

  /**
   * The selectable node drawn at canvas pixel (`x`, `y`), without selecting
   * it (e.g. to select what a right-click lands on before opening its menu).
   */
  async pickSelectableAt(x: number, y: number): Promise<SceneNode | undefined> {
    return this.gpuView ? this.pickSelectable(this.gpuView, x, y) : undefined;
  }

  private async pickSelectable(view: KotOR.GpuForgeView, x: number, y: number): Promise<SceneNode | undefined> {
    const hit = await view.pick(x, y);
    if(!hit) return undefined;
    if(hit.marker !== undefined) return hit.marker as SceneNode;
    const root = (hit.wok ? this.walkmeshOwner(hit.wok) : hit.source) as unknown as SceneNode | undefined;
    let object: SceneNode | undefined = root;
    if(root && hit?.node){
      root.traverse((child) => {
        if(!object || object === root){
          if((child as { odysseyModelNode?: unknown }).odysseyModelNode === hit.node) object = child;
        }
      });
    }
    // Only what the editor lets you select.
    for(let n: SceneNode | null = object ?? null; n; n = n.parent){
      if(n === this.selectable) return object;
    }
    return undefined;
  }

  /**
   * What selecting a walkmesh selects: the selectable node carrying it as
   * `wok` (a room model, or an editor's stand-in for the walkmesh).
   */
  walkmeshOwner(wok: KotOR.OdysseyWalkMesh): unknown {
    let owner: unknown;
    this.selectable.traverse((node) => {
      if(!owner && (node as { wok?: unknown }).wok === wok) owner = node;
    });
    return owner;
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

  private isAabbWalkmeshObject(obj: SceneNode): boolean {
    const node =
      (obj as { odysseyModelNode?: { nodeType?: number } }).odysseyModelNode ||
      (obj.userData?.odysseyModelNode as { nodeType?: number } | undefined);
    if (!node || typeof node.nodeType !== "number") {
      return false;
    }
    return (node.nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB;
  }

  /**
   * Room walkmeshes come in two forms: the `.wok` (a walkmesh view each room
   * shows by this layer) and MDL AABB / makmesh nodes inside the room model,
   * shown and hidden here.
   */
  private applyWalkmeshVisibility(visible: boolean): void {
    this.group.rooms.traverse((obj) => {
      if (this.isAabbWalkmeshObject(obj)) obj.visible = visible && !this.roomDrawsItsWok(obj);
    });
  }

  /** Whether the room a node belongs to draws its `.wok` instead of its model's walkmesh nodes. */
  private roomDrawsItsWok(node: SceneNode): boolean {
    for (let n: SceneNode | null = node; n; n = (n.parent as SceneNode | null) ?? null) {
      const gameObject = n.userData?.gameObject as { walkmesh?: unknown } | undefined;
      if (gameObject) return !!gameObject.walkmesh;
    }
    return false;
  }

  private applyVisibilityByType(type: ObjectType, visible: boolean): void {
    switch (type) {
      case ObjectType.ROOM:
        this.group.rooms.visible = visible;
        this.group.rooms.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.WALKMESH:
        this.applyWalkmeshVisibility(visible);
        break;
      case ObjectType.CREATURE:
        this.group.creature.visible = visible;
        this.group.creature.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.DOOR:
        this.group.door.visible = visible;
        this.group.door.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.PLACEABLE:
        this.group.placeable.visible = visible;
        this.group.placeable.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.ITEM:
        this.group.item.visible = visible;
        this.group.item.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.TRIGGER:
        this.group.trigger.visible = visible;
        this.group.trigger.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.WAYPOINT:
        this.group.waypoint.visible = visible;
        this.group.waypoint.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.SOUND:
        this.group.sound.visible = visible;
        this.group.sound.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.CAMERA:
        this.group.camera.visible = visible;
        this.group.camera.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.ENCOUNTER:
        this.group.encounter.visible = visible;
        this.group.encounter.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.STORE:
        this.group.store.visible = visible;
        this.group.store.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      case ObjectType.LIGHT_HELPERS:
        this.group.light_helpers.visible = visible;
        this.group.light_helpers.children.forEach((child) => {
          child.visible = visible && !child.userData?.editorHidden;
        });
        break;
      default:
        console.warn(`setVisibilityByType: unhandled object type, ${type}`);
        break;
    }
  }

  addObjectToGroup(object: SceneNode, group: GroupType) {
    switch(group) {
      case GroupType.ROOMS:
        this.group[GroupType.ROOMS].add(object);
        object.visible = this.visibilityState[ObjectType.ROOM];
        // Apply current walkmesh visibility to the MDL AABB/makmesh nodes under this room.
        object.traverse((node) => {
          if (this.isAabbWalkmeshObject(node)) node.visible = this.visibilityState[ObjectType.WALKMESH] && !this.roomDrawsItsWok(node);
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

  removeObjectFromGroup(object: SceneNode, group: GroupType) {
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

  attachObject(object: SceneNode, selectable: boolean = true){
    if(object){
      if(selectable) this.selectable.add(object);
      else this.unselectable.add(object);

      object.traverse( (node) => {
        if(node instanceof KotOR.GpuOdysseyModel){
          if(this.odysseyModels.indexOf(node) == -1){
            this.odysseyModels.push(node);
          }
        }
      });

      this.sceneGraphManager.rebuild();
    }
  }

  detachObject(object: SceneNode){
    object.removeFromParent();

    object.traverse( (node) => {
      if(node instanceof KotOR.GpuOdysseyModel){
        const index = this.odysseyModels.indexOf(node);
        if(index >= 0){
          this.odysseyModels.splice(index, 1);
        }
      }
    });

    this.sceneGraphManager.rebuild();
  }

  /**
   * A model this viewport draws, built on its WebGPU textures once the view
   * is attached (without WebGPU, a model with untextured meshes). The caller
   * places it in the scene; the viewport animates it unless `animatedByOwner`.
   */
  async createModel(mdl: KotOR.OdysseyModel, options: KotOR.GameModelOptions = {}): Promise<KotOR.GpuOdysseyModel> {
    if(this.offscreenModels) return this.offscreenModels(mdl, { context: this, ...options });
    const view = await this.gpuViewReady;
    if(view) return view.createModel(mdl, { context: this, ...options });
    return KotOR.GameModels.create(mdl, { context: this, ...options });
  }

  /**
   * This viewport is never shown, only photographed (blueprint thumbnails):
   * build its models without waiting for a WebGPU view, which it never gets.
   */
  drawOffscreen(createModel: (mdl: KotOR.OdysseyModel, options: KotOR.GameModelOptions) => Promise<KotOR.GpuOdysseyModel>): void {
    this.offscreenModels = createModel;
    if(!this.gpuView) this.gpuViewSettled(null);
  }

  /** Builds the models of a viewport that is only photographed (see drawOffscreen). */
  private offscreenModels: ((mdl: KotOR.OdysseyModel, options: KotOR.GameModelOptions) => Promise<KotOR.GpuOdysseyModel>) | null = null;

  /** Swap a model a full rebuild replaced in the Forge registry. */
  replaceOdysseyModelInRegistry(prev: KotOR.GpuOdysseyModel, next: KotOR.GpuOdysseyModel): void {
    const index = this.odysseyModels.indexOf(prev);
    if (index >= 0) {
      this.odysseyModels[index] = next;
    } else if (this.odysseyModels.indexOf(next) < 0) {
      this.odysseyModels.push(next);
    }
    this.sceneGraphManager.rebuild();
  }
  
  /** Draw `camera`'s frustum with the editor lines while it is in the scene and visible. */
  attachCamera(camera: KotOR.Gpu.PerspectiveCamera){
    camera.userData.frustumHelper = { visible: true };
    if(this.cameras.indexOf(camera) < 0) this.cameras.push(camera);
  }

  detachCamera(camera: KotOR.Gpu.PerspectiveCamera){
    const index = this.cameras.indexOf(camera);
    if(index >= 0) this.cameras.splice(index, 1);
  }

  /** Whether `node` and all its ancestors are visible, up to this viewport's scene. */
  private shownInScene(node: SceneNode): boolean {
    for(let n: SceneNode | null = node; n; n = n.parent){
      if(!n.visible) return false;
      if(n === this.scene) return true;
    }
    return false;
  }

  selectObject(object: SceneNode | undefined){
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
      let current: SceneNode | null = object;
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
        let current: SceneNode | null = object.parent;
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
    const flags = object as { isMesh?: boolean; isLine?: boolean; isPoints?: boolean };
    const isGeometry = !!(flags.isMesh || flags.isLine || flags.isPoints) || ((nodeType & KotOR.OdysseyModelNodeType.Mesh) == KotOR.OdysseyModelNodeType.Mesh);

    this.selectionBox.object = object;
    this.selectionBox.fallback = false;
    this.updateSelectionBounds();
    // Dynamic GIT instances use inverted-hull outlines; keep the box for rooms / raw nodes.
    this.selectionBox.visible = !isHighlightableGameObject(forgeGameObject);

    if((this.selectionBounds.isEmpty() || !isGeometry) && !forgeGameObject){
      this.selectionBox.fallback = true;
      this.updateSelectionBounds();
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
      this.sizeCanvas();

      // this.buildCamera;
      this.buildAmbientLight();
      this.buildScene();
    }
    if(this.canvas){
      this.buildTransformControls();
        this.buildDOMEventHandlers();
      if(this.canvas.parentElement) this.resizeObserver.observe(this.canvas.parentElement);
      this.setSize(this.canvas.width, this.canvas.height);
      this.processEventListener('onCanvasAttached', [this.canvas]);
      this.attachGpuView();
    }
  }

  /**
   * Shadows as the game draws them: while shadows are on (the user setting
   * and a shadow opacity), from the scene's lights around the light focus.
   */
  private gpuShadows(): KotOR.ForgeViewportSource["shadows"] {
    if(!KotOR.GameState.areShadowsEnabled?.()) return null;
    return {
      alpha: KotOR.GameState.shadowAlpha,
      focus: this.lightFocus(),
      knobs: KotOR.OdysseyLightingDebug.values,
      soft: KotOR.OdysseyLightSettings.softShadows,
      maxShadowLights: KotOR.OdysseyLightSettings.maxShadowLights,
    };
  }

  /** Scene lights are prioritized around the viewing camera. */
  private lightFocus(): { x: number; y: number; z: number } {
    return (this.currentCamera ?? this.camera)?.position ?? { x: 0, y: 0, z: 0 };
  }

  /** Draw this viewport with WebGPU over the canvas. */
  private attachGpuView(): void {
    if(this.gpuView || this.gpuViewPending) return;
    this.gpuViewPending = true;
    const viewport = this;
    void KotOR.GpuForgeView.attach({
      get canvas() { return viewport.canvas; },
      get scene() { return viewport.scene as unknown as KotOR.ForgeViewportSource["scene"]; },
      get currentCamera() { return viewport.guiMode ? null : viewport.currentCamera; },
      get clearColor() { return viewport.lookSource?.()?.clearColor ?? viewport.clearColor; },
      get ambient() { return viewport.lookSource?.()?.ambient ?? PREVIEW_AMBIENT; },
      get sun() { return viewport.lookSource?.()?.sun ?? PREVIEW_SUN; },
      get sunDirection() { return viewport.lookSource?.()?.sunDirection ?? null; },
      get fog() { return viewport.lookSource?.()?.fog ?? null; },
      get enabled() { return viewport.enabled; },
      drawLines(lines) { viewport.drawGpuLines(lines); },
      drawOverlayLines(lines) { for(const draw of viewport.gpuOverlayLines.values()) draw(lines); },
      get transformGizmo() { return viewport.gpuTransformGizmo(); },
      get walkmeshes() { return viewport.gpuWalkmeshes.values(); },
      get markers() { return viewport.gpuMarkerList(); },
      get highlights() { return viewport.gpuHighlightList(); },
      get unpickable() { return viewport.unpickableRoots?.() ?? []; },
      get defaultEnvMap() { return viewport.module?.area?.defaultEnvMap ?? ''; },
      get shadows() { return viewport.gpuShadows(); },
      get shadowDebug() { return viewport.shadowDebugEnabled; },
      get lightFocus() { return viewport.lightFocus(); },
      get lightGizmos() {
        return viewport.group.light_helpers.visible ? { lights: true, boundOnly: false, shadows: false } : null;
      },
      get emitterTarget() {
        if(!viewport.emittersTargetReference) return null;
        viewport.referenceNode.updateMatrixWorld();
        return viewport.referenceNode;
      },
      get gui() {
        if(!viewport.guiMode || !viewport.guiCamera) return null;
        viewport.guiCamera.updateMatrixWorld();
        return {
          root: viewport.scene as unknown as NonNullable<KotOR.ForgeViewportSource["gui"]>["root"],
          projection: viewport.guiCamera.projectionMatrix.elements,
          viewInverse: viewport.guiCamera.matrixWorldInverse.elements,
        };
      },
      onDeviceLost() { viewport.recoverGpuView(); },
    }).then((view) => {
      this.gpuViewPending = false;
      if(!this.canvas){ view?.dispose(); this.gpuViewSettled(null); return; }
      this.gpuView = view;
      // After a device loss, the scene's models move onto the new device.
      if(view) view.rebindModels(this.scene as unknown as Parameters<KotOR.GpuForgeView['rebindModels']>[0]);
      this.gpuViewSettled(view);
    }).catch((error) => {
      this.gpuViewPending = false;
      this.gpuViewSettled(null);
      console.warn('UI3DRenderer: WebGPU viewport unavailable', error);
    });
  }

  /** The WebGPU device was lost: drop the view and attach a new one, which rebuilds the scene's models on it. */
  private recoverGpuView(): void {
    const lost = this.gpuView;
    this.gpuView = null;
    try { lost?.dispose(); } catch(e){ /* the device is already gone */ }
    this.gpuViewReady = new Promise((resolve) => { this.gpuViewSettled = resolve; });
    console.warn('UI3DRenderer: WebGPU device lost; attaching a new viewport');
    if(this.canvas) this.attachGpuView();
  }

  private readonly gizmoPosition = new Vector3();
  private readonly gizmoQuaternion = new Quaternion();
  private readonly gizmoScale = new Vector3();
  private readonly gizmoMatrix = new Matrix4();

  /** The transform controls' handle as plain data, for the WebGPU viewport. */
  private gpuTransformGizmo(): KotOR.ForgeViewportSource['transformGizmo'] {
    const controls = this.transformControls;
    const object = controls?.object;
    if(!controls || !object || !controls.getHelper().visible || !controls.enabled) return null;
    object.updateWorldMatrix(true, false);
    this.gizmoMatrix.fromArray(object.matrixWorld.elements as number[]).decompose(this.gizmoPosition, this.gizmoQuaternion, this.gizmoScale);
    const local = controls.space === 'local' || controls.mode === 'scale';
    return {
      position: this.gizmoPosition,
      quaternion: local ? this.gizmoQuaternion : null,
      mode: controls.mode,
      axis: controls.axis,
      show: { x: controls.showX, y: controls.showY, z: controls.showZ },
      size: controls.size,
    };
  }

  private readonly clipToWorld = new Matrix4();
  private readonly cameraEye = new Vector3();
  private readonly selectionCentre = new Vector3();
  private readonly selectionSize = new Vector3(SELECTION_FALLBACK_SIZE, SELECTION_FALLBACK_SIZE, SELECTION_FALLBACK_SIZE);

  /** Bound the selection: its geometry in world space, or a small box at its position when it has none. */
  private updateSelectionBounds(): void {
    const { object, fallback } = this.selectionBox;
    if(!object){
      this.selectionBounds.makeEmpty();
      return;
    }
    if(fallback){
      object.getWorldPosition(this.selectionCentre);
      this.selectionBounds.setFromCenterAndSize(this.selectionCentre, this.selectionSize);
      return;
    }
    this.selectionBounds.setFromObject(object, true);
  }

  private drawGpuLines(lines: KotOR.LineBuilder): void {
    for(const draw of this.gpuLines.values()) draw(lines);
    for(const camera of this.cameras){
      const helper = camera.userData.frustumHelper as { visible: boolean } | undefined;
      if(!helper?.visible || camera === this.currentCamera || !this.shownInScene(camera)) continue;
      camera.updateWorldMatrix(true, false);
      this.clipToWorld.multiplyMatrices(camera.matrixWorld, camera.projectionMatrixInverse);
      lines.frustum(this.clipToWorld, camera.getWorldPosition(this.cameraEye), 0xffaa00, 0xff0000);
    }
    if(this.selectionBox.visible && !this.selectionBounds.isEmpty()) lines.box(this.selectionBounds, 0xffffff);
  }

  private buildCamera(){
    // if(this.camera) this.camera.dispose;
    this.camera = new KotOR.Gpu.PerspectiveCamera( 50, this.width / this.height, 0.1, 1500 );
    this.camera.up = new Vector3( 0, 0, 1 );
    this.camera.position.set( .1, 5, 1 ); // offset the camera a bit
    this.camera.lookAt(new Vector3( 0, 0, 0 ));
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.currentCamera = this.camera;

    this.guiCamera = new KotOR.Gpu.OrthographicCamera(
      this.width / -2, this.width / 2,
      this.height / 2, this.height / -2,
      1, 1000
    );
    this.guiCamera.up = new Vector3( 0, 0, 1 );
    this.guiCamera.position.z = 500;
    this.guiCamera.updateProjectionMatrix();
  }

  private buildAmbientLight(){
    this.globalLight?.removeFromParent();
    this.globalLight = new KotOR.Gpu.Node();
    this.globalLight.name = 'Ambient Light';
    this.lights.add(this.globalLight);
    // The preview's ambient and sun are the GPU view's (ForgeViewportSource ambient / sun).
  }

  private buildScene(){
    this.group.light_helpers.visible = false;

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
  
  /** Size the viewport canvas; the WebGPU overlay follows its box and pixel size. */
  private sizeCanvas(){
    const canvas = this.canvas;
    if(!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.floor(this.width * ratio)), h = Math.max(1, Math.floor(this.height * ratio));
    if(canvas.width !== w) canvas.width = w;
    if(canvas.height !== h) canvas.height = h;
    canvas.style.width = `${this.width}px`;
    canvas.style.height = `${this.height}px`;
  }

  setSize( width = 100, height = 100){
    this.width = width;
    this.height = height;
    this.sizeCanvas();

    this.camera.up = new Vector3( 0, 0, 1 );
    this.camera.aspect = this.width / this.height;
    this.camera.updateProjectionMatrix();

    this.guiCamera.left = this.width / -2;
    this.guiCamera.right = this.width / 2;
    this.guiCamera.top = this.height / 2;
    this.guiCamera.bottom = this.height / -2;

    this.guiCamera.updateProjectionMatrix();
    this.processEventListener<UI3DRendererEventListenerTypes>('onResize', [this.width, this.height]);
  }

  triggerResize(){
    if(this.canvas){
      this.setSize(this.canvas.width, this.canvas.height);
    }
  }

  resetScene(){
    this.scene = new KotOR.Gpu.Scene();

    return this.scene;
  }

  getScene(){
    return this.scene;
  }

  getCamera(){
    return this.camera;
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

  render(){
    if(!this.enabled || this.destroyed) return;
    // Called while the loop is already running, this takes over from it.
    cancelAnimationFrame(this.queuedAnimationFrame);
    this.queuedAnimationFrame = requestAnimationFrame( () => {
      this.render();
    });

    this.clock.update();
    const rawDelta = this.clock.getDelta();
    // Held fly keys send no events, so flying keeps the viewport at full rate.
    if (this.orbitControls?.flying) this.noteInteraction();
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

    {
      if (this.selectionBox.visible) this.updateSelectionBounds();

      const delta = idle ? (1 / Math.max(1, this.viewportPerfPolicy.idleRenderHz)) : rawDelta;
      this.time += delta;
      this.deltaTime += delta;
      this.deltaTimeFixed += (1/60);

      if(this.orbitControls){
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
      }

      // The WebGPU view (GpuForgeView) draws the scene on its own frame loop.
      this.softDepthNeeded = false;
      this.forceDistortionNeeded = false;

      //Custom render logic can run here
      this.processEventListener('onAfterRender', [delta]);
    }
  }


  /**
   * Enable camera preview with the specified camera
   */
  setPreviewCamera(camera: KotOR.Gpu.PerspectiveCamera | null){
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

  /** Set for good once the tab is closed; something still loading may ask for a frame later. */
  private destroyed = false;

  destroy(){
    this.destroyed = true;
    //remove old event handlers
    this.removeDOMEventHandlers();
    
    this.enabled = false;
    cancelAnimationFrame(this.queuedAnimationFrame);
    
    this.gpuView?.dispose();
    this.gpuView = null;

    if(this.orbitControls){
      this.orbitControls.dispose();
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
