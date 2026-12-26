import { askConfirm, askText, notifyError } from "@apps/forge/messages/ForgeMessages";
import React from "react";
import { CAMERA_VIEW_PRESETS, CameraFocusMode, UI3DRenderer, UI3DRendererEventListenerTypes, GroupType, ObjectType } from "@apps/forge/UI3DRenderer";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabState, UpdateFileOptions } from "@apps/forge/states/tabs";
import { EditorFile } from "@apps/forge/EditorFile";
import { Box3, Color, type Intersection, MathUtils, Plane, Raycaster, Vector2, Vector3 } from "@math";
import { entryCameraDistance } from "@apps/forge/helpers/entryCameraDistance";
import { FloorFollower, floorBelow } from "@apps/forge/module-editor/FloorFollower";
import { LoadedObjects, sameBytes } from "@apps/forge/module-editor/LoadedObjects";
import { cameraFacing, type PreviewSpawnPoint } from "@apps/forge/module-editor/previewSpawn";
import { wrapAngle } from "@apps/forge/module-editor/angles";
import { humanizeKey, objectsLabel } from "@apps/forge/helpers/historyLabels";
import { createHelperNode, type HelperNode } from "@apps/forge/module-editor/ForgeGameObject";
import * as KotOR from "@apps/forge/KotOR";
import { Project } from "@apps/forge/Project";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { ForgeArea } from "@apps/forge/module-editor/ForgeArea";
import { ForgeModule } from "@apps/forge/module-editor/ForgeModule";
import { TabModuleEditor } from "@apps/forge/components/tabs/tab-module-editor/TabModuleEditor";
import { ForgeGameObject } from "@apps/forge/module-editor/ForgeGameObject";
import { ForgeCreature } from "@apps/forge/module-editor/ForgeCreature";
import { ForgeCamera } from "@apps/forge/module-editor/ForgeCamera";
import { areaLookFor, type AreaLookMode } from "@apps/forge/module-editor/areaLook";
import { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";
import { ForgeEncounter } from "@apps/forge/module-editor/ForgeEncounter";
import { ForgeItem } from "@apps/forge/module-editor/ForgeItem";
import { ForgePlaceable } from "@apps/forge/module-editor/ForgePlaceable";
import { ForgeSound } from "@apps/forge/module-editor/ForgeSound";
import { ForgeStore } from "@apps/forge/module-editor/ForgeStore";
import { ForgeTrigger } from "@apps/forge/module-editor/ForgeTrigger";
import { ForgeWaypoint } from "@apps/forge/module-editor/ForgeWaypoint";
import { resolveVertexHandleRoot } from "@apps/forge/module-editor/vertexHandleVisuals";
import { BlueprintType } from "@apps/forge/states/modal/ModalBlueprintBrowserState";
import { openBlueprintBrowser, openResRefBrowser } from "@apps/forge/helpers/openGameResRefPicker";
import { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";
import { ForgeAreaPath, type AreaPathPoint } from "@apps/forge/module-editor/ForgeAreaPath";
import { generateAreaPath, type PathFloorTriangle } from "@apps/forge/module-editor/ForgeAreaPathGenerator";
import { areaMapShot, encodeTga, generateAreaMap, type AreaMapBackdrop, type AreaMapShot } from "@apps/forge/module-editor/ForgeAreaMapGenerator";
import {
  forgeModuleSettings,
  MODULE_HELPER_TYPES,
  setModuleSettings,
  type ModuleHelperType,
} from "@apps/forge/settings/forgeEditorsSettings";
import { ModuleEditorTabMode } from "@apps/forge/enum/ModuleEditorTabMode";
import {
  CommandHistory,
  EditorTool,
  PerformanceBaseline,
  PickService,
  PreviewController,
  SceneVisibilityService,
  SelectionHighlightService,
  isHighlightableGameObject,
  HIGHLIGHT_SELECTED_COLOR,
  SelectionService,
  SpatialPickIndex,
  ToolService,
} from "@apps/forge/module-editor/kernel";
import { AssetIndexService } from "@apps/forge/module-editor/assets/AssetIndexService";
import {
  type BlueprintExt,
  blueprintNameChecker,
  cleanBlueprintResRef,
  cloneBlueprint as cloneBlueprintFile,
  copyBlueprintIntoProject,
  isBlueprintExt,
  locateBlueprint,
  nextBlueprintName,
  resetBlueprintFields as resetBlueprintFieldsInFile,
} from "@apps/forge/module-editor/blueprints/blueprintClone";
import { buildKeepingText } from "@apps/forge/helpers/lostCharacters";
import { openBlueprintFile } from "@apps/forge/helpers/openBlueprintFile";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { invalidateBlueprintSuggestCache } from "@apps/forge/helpers/blueprintResRefSuggest";
import { ModuleValidationService } from "@apps/forge/module-editor/validation/ModuleValidationService";
import { ModuleRecovery } from "@apps/forge/module-editor/recovery/ModuleRecovery";
import { ModuleExtensionRegistry } from "@apps/forge/module-editor/extensions/ModuleExtensionTypes";
import type { ValidationIssue, ValidationReport } from "@apps/forge/module-editor/validation/ModuleValidationTypes";
import { executeCommand } from "@apps/forge/commands/forgeCommands";
import type { ScreenRect } from "@apps/forge/module-editor/kernel/PickService";
import { EditorMode } from "@apps/forge/module-editor/kernel/EditorMode";
import type { EditorCommandDescriptor } from "@apps/forge/module-editor/kernel/EditorCommand";
import { ProjectVFS } from "@apps/forge/module-editor/vfs/ProjectVFS";
import { DEFAULT_MODULE_WORKSPACE, type ModuleWorkspaceState } from "@apps/forge/module-editor/workspace/ModuleWorkspaceState";
import { TabModuleEditorControlMode, GameObjectType } from "@apps/forge/states/tabs/TabModuleEditorTypes";
import { doorwaySnap } from "@apps/forge/module-editor/room/roomLinks";
import type { CatalogRoom } from "@apps/forge/module-editor/room/roomCatalog";
import { ModalRoomBrowserState } from "@apps/forge/states/modal/ModalRoomBrowserState";
import { nextRoomName, projectRoomModels } from "@apps/forge/module-editor/room/roomNames";
import { recordRoomSources } from "@apps/forge/module-editor/room/roomSources";
import spawnGroundImage from "@assets/forge/images/module-editor/spawn-ground.png";
import spawnPlayerImage from "@assets/forge/images/module-editor/spawn-player.png";
import { cameraFacingMatrix } from "@apps/forge/module-editor/markerSprites";

export { TabModuleEditorControlMode, GameObjectType } from "@apps/forge/states/tabs/TabModuleEditorTypes";

const MODULE_OBJECT_TYPE_TO_HELPER: Partial<Record<ObjectType, ModuleHelperType>> = {
  [ObjectType.CREATURE]: "creature",
  [ObjectType.DOOR]: "door",
  [ObjectType.ENCOUNTER]: "encounter",
  [ObjectType.PLACEABLE]: "placeable",
  [ObjectType.STORE]: "merchant",
  [ObjectType.SOUND]: "sound",
  [ObjectType.TRIGGER]: "trigger",
  [ObjectType.WAYPOINT]: "waypoint",
};

export interface ModuleEditorSnapshot {
  ifo: Uint8Array;
  are: Uint8Array;
  git: Uint8Array;
  lyt?: Uint8Array;
  vis?: Uint8Array;
  /** The area's path (.pth), when it has one. */
  pth?: Uint8Array;
  /** The area's map image (lbl_map<area>.tga), when the project has one. */
  map?: Uint8Array;
  /** Room walkmeshes painted in the editor or read from the project, by room name. */
  woks?: Record<string, Uint8Array>;
  /** Room models turned in the editor or read from the project, by room name. */
  models?: Record<string, { mdl: Uint8Array; mdx: Uint8Array }>;
  /**
   * What was selected in this state (each object's area list and index), so
   * undo and redo bring back the selection that went with it.
   */
  selection?: { list: string; index: number }[];
}

/** Whether two sets of room models hold the same files. */
function sameRoomModels(a?: ModuleEditorSnapshot['models'], b?: ModuleEditorSnapshot['models']): boolean {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for(const key of keys){
    if(!sameBytes(a?.[key]?.mdl, b?.[key]?.mdl) || !sameBytes(a?.[key]?.mdx, b?.[key]?.mdx)) return false;
  }
  return true;
}

/** Whether two sets of room walkmeshes hold the same bytes. */
function sameWalkmeshes(a?: Record<string, Uint8Array>, b?: Record<string, Uint8Array>): boolean {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})]);
  for(const key of keys){
    if(!sameBytes(a?.[key], b?.[key])) return false;
  }
  return true;
}

/** The brush's first material: stone if the table has it, else the first walkable one. */
function defaultPaintMaterial(): number {
  const materials = KotOR.OdysseyModelUtility?.SURFACEMATERIALS ?? [];
  const stone = materials.findIndex((m) => m?.walk && String(m.label || '').toLowerCase() === 'stone');
  if(stone >= 0) return stone;
  const walkable = materials.findIndex((m) => m?.walk);
  return walkable >= 0 ? walkable : 0;
}

/** Whether two snapshots hold the same module. */
export function sameModuleSnapshot(a?: ModuleEditorSnapshot, b?: ModuleEditorSnapshot): boolean {
  if(!a || !b) return false;
  return sameBytes(a.ifo, b.ifo) && sameBytes(a.are, b.are) && sameBytes(a.git, b.git)
    && sameBytes(a.lyt, b.lyt) && sameBytes(a.vis, b.vis) && sameBytes(a.pth, b.pth)
    && sameBytes(a.map, b.map) && sameWalkmeshes(a.woks, b.woks) && sameRoomModels(a.models, b.models);
}

/** Object types that are placed from a blueprint (.ut*), so need one picked first. */
const TYPES_PLACED_FROM_BLUEPRINTS = [GameObjectType.CREATURE, GameObjectType.DOOR, GameObjectType.ENCOUNTER, GameObjectType.ITEM, GameObjectType.PLACEABLE, GameObjectType.SOUND, GameObjectType.STORE, GameObjectType.TRIGGER, GameObjectType.WAYPOINT];

/** A viewport scene node (as opposed to a ForgeGameObject). */
function isSceneNode(object: unknown): object is KotOR.Gpu.Node {
  return !!object && (object as { isObject3D?: boolean }).isObject3D === true;
}

/** The game object a picked node belongs to (the object itself, or an ancestor's). */
function forgeGameObjectOf(picked: unknown): ForgeGameObject | undefined {
  if(picked instanceof ForgeGameObject) return picked;
  if(!isSceneNode(picked)) return undefined;
  for(let node: KotOR.Gpu.Node | null = picked; node; node = node.parent){
    if(node.userData?.forgeGameObject instanceof ForgeGameObject) return node.userData.forgeGameObject;
  }
  return undefined;
}

/**
 * Copied GIT instances, shared by every module editor so objects can be pasted
 * into another module. Each is a snapshot taken when copied.
 */
const moduleClipboard: { items: { type: GameObjectType; instance: KotOR.GFFStruct }[]; pastes: number } = {
  items: [],
  pastes: 0,
};

/** Area object lists, in a fixed order, for finding an object again after a rebuild. */
const AREA_OBJECT_LISTS = [
  'cameras', 'creatures', 'doors', 'encounters', 'items', 'placeables',
  'rooms', 'sounds', 'stores', 'triggers', 'waypoints',
] as const;

const UP_AXIS = new Vector3(0, 0, 1);
/** The entry disc image's full width in metres (its ring is about half of it across). */
const ENTRY_DISC_SIZE = 2.4;
/** The entry figure's height in metres, and its image's width over height. */
const ENTRY_FIGURE_HEIGHT = 1.8;
const ENTRY_FIGURE_ASPECT = 260 / 640;

/** Path points and links are drawn this far above the floor, so they don't sink into it. */
const PATH_POINT_LIFT = 0.15;
const PATH_POINT_COLOR = 0xffcc66;
const PATH_POINT_SELECTED_COLOR = 0xffffff;
const PATH_LINK_IDLE_COLOR = 0x8a6d2e;
const PATH_LINK_COLOR = 0xffcc66;
const PATH_LINK_SELECTED_COLOR = 0xffffff;
/** Room doorways: one that opens into a room, and one with nothing beyond it (walled off). */
const DOORWAY_JOINED_COLOR = 0x33ff77;
const DOORWAY_OPEN_COLOR = 0xff3344;
const DOORWAY_LIFT = 0.25;

/** Editor aids that can be shown or hidden from the Layers menu. */
export type EditorAidLayer = 'grid' | 'entry' | 'paths';

export class TabModuleEditorState extends TabState {

  tabName: string = `Module Editor`;
  controlMode: TabModuleEditorControlMode = TabModuleEditorControlMode.SELECT;
  selectedGameObjectType: GameObjectType | undefined;
  selectedBlueprintResRef: string = '';
  tabMode: ModuleEditorTabMode = ModuleEditorTabMode.EDIT;
  /** Stay in place mode after each placement (Esc cancels; Shift+click one-shots). */
  placeSticky: boolean = true;
  lastBlueprintByType: Partial<Record<GameObjectType, string>> = {};
  /** Phase-2 keymap overlay */
  showKeymapHelp: boolean = false;
  /** Preview spawn: module entry, editor camera, or waypoint tag */
  previewSpawnMode: 'entry' | 'camera' | 'waypoint' = 'entry';
  /** What the viewport lights with: the editor's flat lighting, or the area's own by day or night. */
  areaLookMode: AreaLookMode = 'editor';
  /** Non-permanent warp waypoint tag for preview (area-transition style). */
  previewWarpWaypointTag: string | null = null;
  /** Where Play From Here starts the player, until the preview stops (wins over the spawn mode). */
  previewSpawnOverride: PreviewSpawnPoint | null = null;
  private ghostBoundsToken: number = 0;

  ui3DRenderer: UI3DRenderer;
  module: ForgeModule | undefined;
  areFile: EditorFile | undefined;
  gitFile: EditorFile | undefined;
  groundColor: Color;
  /** The ground grid (drawn by the viewport while visible); placement falls back to its z=0 plane. */
  groundMesh: KotOR.Gpu.Node;
  private readonly groundPlane = new Plane(new Vector3(0, 0, 1), 0);
  private readonly groundHit = new Vector3();
  private static readonly GROUND_HALF_SIZE = 1250;
  
  // Ghost preview for object placement
  ghostPreviewMesh: HelperNode;
  entryMarker: KotOR.Gpu.Group;
  selectedEntryPoint: boolean = false;
  previewPosition: Vector3 = new Vector3();
  previewValid: boolean = false;
  /** Whether the cursor has been over the viewport since Place mode began (before that, validity is unknown). */
  previewAimed: boolean = false;
  
  // Selected game object
  selectedGameObject: ForgeGameObject | undefined;
  selectedGameObjects: ForgeGameObject[] = [];
  private snapshotRestore: Promise<void> = Promise.resolve();
  /** The state the undo or redo under way ends at. */
  private restoringTo: ModuleEditorSnapshot | undefined;
  private ctrlSnapToggle: boolean = false;
  private shiftSelecting: boolean = false;
  private pathOverlayGroup: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  private multiSelectPrevPos: Vector3 = new Vector3();
  private multiSelectPrevRotZ: number = 0;
  private multiSelectTracking: boolean = false;
  /** Casts straight down onto the room walkmeshes. */
  private floorRay = new Raycaster();
  /** Objects (or the entry marker) that keep to the floor during the current move drag. */
  private floorFollower = new FloorFollower<KotOR.Gpu.Node>((x, y, fromZ) => this.castFloorDown(x, y, fromZ));

  /** Phase 0+ editor kernel services. */
  readonly commandHistory = new CommandHistory();
  /** The module as of the last recorded edit (or load / undo). */
  private undoBaseline: ModuleEditorSnapshot | undefined;
  /** The module as last loaded or saved; back at it (by undo) the tab is clean again. */
  private savedState: ModuleEditorSnapshot | undefined;
  readonly selectionService = new SelectionService();
  readonly toolService = new ToolService();
  readonly visibilityService = new SceneVisibilityService();
  readonly highlightService = new SelectionHighlightService();
  /** Objects already subscribed for outline refresh on model swap. */
  private readonly highlightModelListeners = new WeakSet<ForgeGameObject>();
  readonly previewController = new PreviewController();
  readonly validationService = new ModuleValidationService();
  readonly assetIndex = new AssetIndexService();
  readonly spatialPickIndex = new SpatialPickIndex(16);
  lastValidation: ValidationReport | undefined;
  private autosaveTimer: ReturnType<typeof setInterval> | undefined;
  private marqueeStart: { x: number; y: number } | null = null;
  /** Objects hidden in the viewport (editor state, never saved to the module). */
  readonly hiddenObjects = new Set<ForgeGameObject>();
  /** Objects viewport clicks and marquees pass through (editor state, never saved). */
  readonly lockedObjects = new Set<ForgeGameObject>();
  private marqueeCurrent: { x: number; y: number } | null = null;
  private pendingFocusEntry = false;
  
  // Mouse vector for raycasting (reused to avoid allocation)
  private mouseVector: Vector2 = new Vector2();
  private onModuleHelpersChange = (): void => {
    this.visibilityService.loadFromSettings();
    this.applyModuleHelperVisibility();
    this.syncSnapFromSettings();
  };

  /** Snap toggles and steps follow the settings, from the toolbar or the settings page. */
  private syncSnapFromSettings(): void {
    const settings = forgeModuleSettings.get();
    this.toolService.setSnap({
      positionEnabled: settings.snapPosition,
      positionStep: settings.snapPositionStep,
      angleEnabled: settings.snapAngle,
      angleStep: settings.snapAngleStep,
    });
    this.applySnapToControls();
  }

  /** Give the gizmo the snap in effect now (Ctrl inverts it while held). */
  private applySnapToControls(): void {
    const controls = this.ui3DRenderer?.transformControls as any;
    if(!controls){
      return;
    }
    const snap = this.toolService.getSnap();
    const active = this.toolService.isSnapActive(this.ctrlSnapToggle);
    controls.setTranslationSnap?.(active.position ? snap.positionStep : null);
    controls.setRotationSnap?.(active.angle ? MathUtils.degToRad(snap.angleStep) : null);
  }

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    this.singleInstance = true;
    this.isClosable = true;
    
    // Create UI3DRenderer first
    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.lookSource = () => areaLookFor(this.module?.area, this.areaLookMode);
    this.ui3DRenderer.setCameraFocusMode(CameraFocusMode.SELECTABLE);
    // Viewport clicks pass through locked objects.
    this.ui3DRenderer.unpickableRoots = () => [...this.lockedObjects].map((object) => object.container);
    // View presets and Fit frame the walkable area, not the backdrop rooms around it.
    this.ui3DRenderer.sceneBoundsProvider = (out) => !!this.module?.area?.walkableBounds(out);
    // Overviews (Fit Scene, Isometric, Top) face the way the player enters.
    this.ui3DRenderer.viewHeadingProvider = () => {
      const dirX = this.module?.entryDirectionX ?? 0;
      const dirY = this.module?.entryDirectionY ?? 0;
      return Math.hypot(dirX, dirY) > 1e-4 ? Math.atan2(dirY, dirX) : null;
    };
    // Camera view keys are handled here too, so they work without the canvas focused.
    this.ui3DRenderer.reserveKeys(['f', 'q', 'w', 'e', 'r', 'b', 'x', ...CAMERA_VIEW_PRESETS.map((preset) => preset.shortcut)]);
    this.ui3DRenderer.setFlyNavigation(true);
    // The fly speed is kept between sessions; save it once a fly ends.
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onFlyChange', () => {
      const controls = this.ui3DRenderer.orbitControls;
      if(controls && !controls.flying && controls.flySpeed !== forgeModuleSettings.get().flySpeed){
        forgeModuleSettings.set({ flySpeed: controls.flySpeed });
      }
    });
    this.applyModuleHelperVisibility();
    forgeModuleSettings.addListener(this.onModuleHelpersChange);
    
    // Geometry
    this.groundColor = new Color(0.5, 0.5, 0.5);
    this.groundMesh = new KotOR.Gpu.Node();
    this.groundMesh.name = 'module-ground';
    this.groundMesh.userData.excludeFromCameraFocus = true;

    // Ghost preview box for object placement (a unit box scaled to the blueprint's bounds)
    this.ghostPreviewMesh = createHelperNode('placement-ghost', undefined, new Box3(new Vector3(-0.5, -0.5, -0.5), new Vector3(0.5, 0.5, 0.5)));
    this.ghostPreviewMesh.userData.color = 0x00ff00;
    this.ghostPreviewMesh.visible = false;
    this.ghostPreviewMesh.userData.excludeFromCameraFocus = true;

    // Entry marker: a disc on the ground pointing the way the player faces,
    // and a player figure turned to the camera (both drawn as GPU markers).
    this.entryMarker = new KotOR.Gpu.Group();
    this.entryMarker.name = 'module-entry';
    this.entryMarker.userData.excludeFromCameraFocus = true;
    this.entryMarker.add(createHelperNode('entry-bounds', undefined, new Box3(new Vector3(-ENTRY_DISC_SIZE * 0.24, -ENTRY_DISC_SIZE * 0.24, 0), new Vector3(ENTRY_DISC_SIZE * 0.24, ENTRY_DISC_SIZE * 0.24, ENTRY_FIGURE_HEIGHT))));
    this.entryMarker.userData.moduleEntry = true;
    this.registerGpuViews();

    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onBeforeRender', this.animate.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseDown', this.onMouseDown.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseMove', this.onMouseMove.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseUp', this.onMouseUp.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onSelect', this.onSelect.bind(this));
    
    // Listen for keyboard events (Delete key to remove selected object)
    this.addEventListener('onKeyDown', this.onKeyDown.bind(this));
    this.addEventListener('onHistoryChanged', this.scheduleRevalidation);
    this.addEventListener('onKeyUp', this.onKeyUp.bind(this));

    // Add ground mesh and ghost preview to scene when scene is available
    // The scene is initialized in UI3DRenderer, but buildScene is called when canvas is attached
    const addMeshesToScene = () => {
      if(this.ui3DRenderer?.scene){
        if(!this.ui3DRenderer.scene.children.includes(this.groundMesh)){
          this.ui3DRenderer.scene.add(this.groundMesh);
        }
        if(!this.ui3DRenderer.scene.children.includes(this.ghostPreviewMesh)){
          this.ui3DRenderer.scene.add(this.ghostPreviewMesh);
        }
        if(!this.ui3DRenderer.scene.children.includes(this.entryMarker)){
          this.ui3DRenderer.scene.add(this.entryMarker);
        }
        this.pathOverlayGroup.name = 'module-path-overlay';
        this.pathOverlayGroup.userData.excludeFromCameraFocus = true;
        if(!this.ui3DRenderer.scene.children.includes(this.pathOverlayGroup)){
          this.ui3DRenderer.scene.add(this.pathOverlayGroup);
        }
      }
    };
    
    // Try to add immediately if scene exists (scene is initialized in UI3DRenderer class definition)
    if(this.ui3DRenderer.scene){
      addMeshesToScene();
    }
    
    // Also listen for when canvas is attached (which calls buildScene and ensures scene is ready)
    this.ui3DRenderer.addEventListener('onCanvasAttached', () => {
      addMeshesToScene();
      const canvas = this.ui3DRenderer.canvas;
      if(canvas && !canvas.dataset.hoverClears){
        canvas.dataset.hoverClears = '1';
        canvas.addEventListener('mouseleave', () => {
          this.#hoverPickNext = undefined;
          this.setHoveredObject(undefined);
        });
      }
      if (this.pendingFocusEntry) {
        this.focusCameraOnModuleEntry();
      }
      // Place is the default tool; select mode reserves left-drag for pick/marquee when enabled.
      this.ui3DRenderer.setOrbitSelectFriendly(
        this.controlMode === TabModuleEditorControlMode.SELECT
          && forgeModuleSettings.get().marqueeSelect,
      );
      this.ui3DRenderer.disableSelection =
        this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT;
    });
    this.setContentView(<TabModuleEditor tab={this}></TabModuleEditor>);

    // Listen to transform controls changes to update point positions
    // Add listener immediately if transform controls exist, otherwise wait for canvas attachment
    const bindTransformControlListeners = () => {
      const controls = this.ui3DRenderer.transformControls;
      if (!controls) {
        return;
      }
      this.applySnapToControls();
      if(this.ui3DRenderer.orbitControls){
        this.ui3DRenderer.orbitControls.flySpeed = forgeModuleSettings.get().flySpeed;
      }
      controls.addEventListener('change', this.onTransformControlsChange.bind(this));
      controls.addEventListener('mouseDown', () => {
        this.beginMultiSelectTransformTracking();
        this.beginFloorFollow();
        // Gizmo / vertex-handle drag must not complete as a marquee selection.
        this.cancelMarquee();
      });
      controls.addEventListener('dragging-changed', (event: any) => {
        if (event.value === true) {
          this.cancelMarquee();
        }else{
          this.floorFollower.clear();
        }
      });
    };
    if(this.ui3DRenderer.transformControls){
      bindTransformControlListeners();
    } else {
      // Wait for canvas to be attached so transform controls are built
      this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', () => {
        bindTransformControlListeners();
      });
    }

    this.initEditorKernel();
    // A blueprint saved anywhere (its own editor, a copy) updates the objects made from it.
    this.stopWatchingBlueprints = EditorFile.onWritten((file) => { void this.onFileWritten(file); });
    // Open on Select, as other editors do: clicks pick, nothing is placed until a blueprint is armed.
    this.setControlMode(TabModuleEditorControlMode.SELECT);
  }

  private initEditorKernel(): void {
    const settings = forgeModuleSettings.get();
    this.syncSnapFromSettings();
    this.toolService.setSpace(settings.transformSpace);
    this.visibilityService.loadFromSettings();
    this.restartAutosaveTimer();
    void this.assetIndex.rebuild().catch((error) => {
      console.warn("Failed to build module asset index", error);
    });
  }

  private restartAutosaveTimer(): void {
    if (this.autosaveTimer !== undefined) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = undefined;
    }
    const settings = forgeModuleSettings.get();
    if (!settings.autosaveEnabled) {
      return;
    }
    const ms = Math.max(30, settings.autosaveIntervalSec) * 1000;
    this.autosaveTimer = setInterval(() => {
      void this.writeRecoverySnapshot("autosave");
    }, ms);
  }

  async writeRecoverySnapshot(reason: "autosave" | "crash" | "manual" = "autosave"): Promise<boolean> {
    // With nothing unsaved the project's own files are the copy.
    if (reason === "autosave" && !this.hasUnsavedModule()) {
      return false;
    }
    const buffers = this.serializeModuleBuffers();
    if (!buffers || !this.module?.area) {
      return false;
    }
    if (sameModuleSnapshot(buffers, this.recoverySnapshot)) {
      return true;
    }
    // Claimed before writing, so closing the editor meanwhile still removes it.
    const previous = this.recoverySnapshot;
    this.recoverySnapshot = buffers;
    const saved = await ModuleRecovery.saveSnapshot(buffers, {
      area: this.module.area.getLayoutResRef(),
      reason,
      roomCopies: [...this.roomCopies],
    });
    if (!saved && this.recoverySnapshot === buffers) {
      this.recoverySnapshot = previous;
    }
    return saved;
  }

  /** The state last kept as a recovery copy by this editor, or restored from one. */
  private recoverySnapshot?: ModuleEditorSnapshot;

  /** True when the recovery copy on disk is this editor's, to be removed once it is saved or closed. */
  get ownsRecovery(): boolean {
    return !!this.recoverySnapshot;
  }

  private hasUnsavedModule(): boolean {
    return [this.file, this.areFile, this.gitFile].some((file) => file instanceof EditorFile && file.unsaved_changes);
  }

  private async clearRecovery(): Promise<void> {
    this.recoverySnapshot = undefined;
    await ModuleRecovery.clear().catch((error) => console.warn("Failed to clear the recovery copy", error));
  }

  /**
   * Work kept by autosave that never reached the project's files (the page or
   * app went away first): offer to bring it back, as unsaved changes that can
   * be undone.
   */
  private async offerRecovery(): Promise<void> {
    const area = this.module?.area?.getLayoutResRef();
    if (!area) return;
    const copy = await ModuleRecovery.load(area).catch((error): undefined => {
      console.warn("Failed to read the recovery copy", error);
      return undefined;
    });
    if (!copy) return;
    if (sameModuleSnapshot(copy.snapshot, this.savedState)) {
      await this.clearRecovery();
      return;
    }
    const restore = await askConfirm({
      title: `Restore unsaved changes to ${area}?`,
      message: `Changes from ${new Date(copy.manifest.savedAt).toLocaleString()} were recovered. They come back as unsaved changes.\n\n`
        + "Otherwise the module opens as it was last saved, and the recovered copy is kept until you change the module.",
      confirmLabel: "Restore",
      cancelLabel: "Open Last Save",
    });
    if (!restore) return;
    const before = new Map(this.roomCopies);
    try {
      this.roomCopies = new Map(copy.manifest.roomCopies ?? []);
      this.captureUndoSnapshot(undefined, "Restore recovered changes");
      await this.applyModuleSnapshot(copy.snapshot);
      this.recoverySnapshot = copy.snapshot;
    } catch (error) {
      console.error("Failed to restore the recovery copy", error);
      this.roomCopies = before;
      if (this.savedState) await this.applyModuleSnapshot(this.savedState);
      this.clearUndoHistory();
      notifyError("The recovered changes could not be restored. The copy is still in .forge/recovery.");
    }
  }

  getWorkspace(): ModuleWorkspaceState {
    return forgeModuleSettings.get().workspace || DEFAULT_MODULE_WORKSPACE;
  }

  patchWorkspace(patch: Partial<ModuleWorkspaceState>): ModuleWorkspaceState {
    const current = this.getWorkspace();
    const next: ModuleWorkspaceState = {
      ...current,
      ...patch,
      layout: {
        ...current.layout,
        ...(patch.layout || {}),
      },
    };
    setModuleSettings({ workspace: next });
    this.processEventListener("onWorkspaceChanged", [next]);
    return next;
  }

  /**
   * Push a named transactional command. Still captures a snapshot when
   * command history is disabled or as a compatibility safety net.
   */
  pushEditorCommand(descriptor: EditorCommandDescriptor, captureSnapshot = true): void {
    const settings = forgeModuleSettings.get();
    if (settings.commandHistoryEnabled) {
      this.commandHistory.push(descriptor);
    }
    if (captureSnapshot && !settings.commandHistoryEnabled) {
      if (descriptor.coalesceKey) {
        this.captureCoalescedUndo(descriptor.coalesceKey);
      } else {
        this.captureUndoSnapshot();
      }
    }
  }

  /** The live objects an issue is about (those still in the area). */
  issueObjects(issue: ValidationIssue): ForgeGameObject[] {
    const area = this.module?.area;
    if(!area || !issue.objects?.length) return [];
    const present = new Set(AREA_OBJECT_LISTS.flatMap((list) => area[list] as ForgeGameObject[]));
    return issue.objects.filter((object) => present.has(object));
  }

  /** Select what an issue is about and frame it, as clicking a problem does in other editors. */
  selectIssueObjects(issue: ValidationIssue): boolean {
    const objects = this.issueObjects(issue).filter((object) => !this.hiddenObjects.has(object));
    if(!objects.length) return false;
    objects.forEach((object, i) => this.selectGameObject(object, i > 0));
    this.focusSelection();
    return true;
  }

  /** Apply an issue's quick fix as one undoable step, then check the module again. */
  async applyValidationFix(issue: ValidationIssue): Promise<void> {
    const fix = issue.fix;
    const area = this.module?.area;
    if(!fix || !area) return;
    switch(fix.kind){
      case 'rename-tags': {
        const renames = [...fix.renames].filter(([object]) => this.issueObjects({ ...issue, objects: [object] }).length);
        if(!renames.length) break;
        for(const [object, tag] of renames) (object as unknown as { tag: string }).tag = tag;
        this.updateFile({ label: renames.length > 1 ? `Rename ${renames.length} Tags` : `Rename Tag to ${renames[0][1]}` });
        this.processEventListener('onObjectStateChanged', []);
        break;
      }
      case 'delete-objects': {
        const objects = this.issueObjects(issue);
        if(!objects.length) break;
        objects.forEach((object, i) => this.selectGameObject(object, i > 0));
        await this.deleteSelectedGameObject();
        break;
      }
      case 'create-layout': {
        const label = area.layout ? 'Create VIS' : 'Create Layout';
        if(area.layout) area.syncLayoutAndVisInMemory();
        else area.ensureLayout();
        this.updateFile({ label });
        break;
      }
      case 'compile-scripts':
        await executeCommand('forge.project.compileAllNss');
        break;
      case 'edit-path':
        this.editAreaPath();
        break;
      case 'generate-path':
        this.generateAreaPathFromWalkmesh();
        break;
      case 'generate-map':
        await this.generateAreaMapFromWalkmesh();
        break;
      case 'copy-blueprint': {
        if(!isBlueprintExt(fix.ext)) break;
        try{
          await copyBlueprintIntoProject(fix.resref, fix.ext);
          void this.assetIndex.rebuild().catch((): undefined => undefined);
          await this.reloadBlueprintUsers(fix.resref, fix.ext);
        }catch(e){
          notifyError(`Couldn't copy ${fix.resref}.${fix.ext}: ${e instanceof Error ? e.message : String(e)}`);
        }
        break;
      }
    }
    await this.validateModule();
  }

  #revalidateTimer: ReturnType<typeof setTimeout> | undefined;

  /** Once the module has been validated, check it again shortly after each edit, undo or redo. */
  private scheduleRevalidation = (): void => {
    if(!this.lastValidation) return;
    clearTimeout(this.#revalidateTimer);
    this.#revalidateTimer = setTimeout(() => {
      this.#revalidateTimer = undefined;
      void this.validateModule();
    }, 600);
  };

  async validateModule(): Promise<ValidationReport> {
    const report = await this.validationService.validateModule(this.module);
    const contribIssues = [];
    for (const validator of ModuleExtensionRegistry.validators()) {
      try {
        const extra = await validator.validate(this.module!);
        contribIssues.push(...extra);
      } catch (error) {
        console.warn(`Extension validator ${validator.id} failed`, error);
      }
    }
    if (contribIssues.length) {
      report.issues.push(...contribIssues);
      report.errorCount += contribIssues.filter((i) => i.severity === "error").length;
      report.warningCount += contribIssues.filter((i) => i.severity === "warning").length;
      report.infoCount += contribIssues.filter((i) => i.severity === "info").length;
    }
    this.lastValidation = report;
    this.processEventListener("onValidationCompleted", [report]);
    return report;
  }

  beginMarquee(x: number, y: number): void {
    if (!forgeModuleSettings.get().marqueeSelect) {
      return;
    }
    // Don't start a marquee while the move/rotate gizmo (or vertex handle) is being used.
    if (this.isTransformGizmoPointerActive()) {
      return;
    }
    this.marqueeStart = { x, y };
    this.marqueeCurrent = { x, y };
    this.ui3DRenderer.setOrbitSuspended(true);
    this.processEventListener("onMarqueeChanged", [this.getMarqueeRect()]);
  }

  updateMarquee(x: number, y: number): void {
    if (!this.marqueeStart) {
      return;
    }
    // Gizmo drag won the pointer — abandon the marquee without changing selection.
    if (this.ui3DRenderer.transformControlsDragging) {
      this.cancelMarquee();
      return;
    }
    this.marqueeCurrent = { x, y };
    this.processEventListener("onMarqueeChanged", [this.getMarqueeRect()]);
  }

  completeMarquee(additive = false): ForgeGameObject[] {
    if (this.ui3DRenderer.transformControlsDragging) {
      this.cancelMarquee();
      return [];
    }
    const rect = this.getMarqueeRect();
    this.marqueeStart = null;
    this.marqueeCurrent = null;
    this.ui3DRenderer.setOrbitSuspended(false);
    this.processEventListener("onMarqueeChanged", [null]);
    if (!rect || !this.module?.area || !this.ui3DRenderer.camera || !this.ui3DRenderer.canvas) {
      return [];
    }
    const width = Math.abs(rect.right - rect.left);
    const height = Math.abs(rect.bottom - rect.top);
    if (width < 4 && height < 4) {
      return [];
    }
    const objects = this.collectSelectableObjects();
    const hits = PickService.marqueeSelect(
      objects,
      this.ui3DRenderer.camera,
      this.ui3DRenderer.canvas,
      rect,
    );
    if (additive) {
      // Shift adds to what is already selected.
      if (hits.length) {
        this.selectGameObjects([...new Set([...this.selectedGameObjects, ...hits])]);
      }
    } else {
      // A box over nothing clears the selection, as a click on empty floor does.
      this.selectGameObjects(hits);
    }
    return hits;
  }

  /** Clear an in-progress marquee without applying selection. */
  cancelMarquee(): void {
    if (!this.marqueeStart && !this.marqueeCurrent) {
      this.ui3DRenderer.setOrbitSuspended(false);
      return;
    }
    this.marqueeStart = null;
    this.marqueeCurrent = null;
    this.ui3DRenderer.setOrbitSuspended(false);
    this.processEventListener("onMarqueeChanged", [null]);
  }

  /** True when the pointer is on a TransformControls axis or a gizmo drag is active. */
  isTransformGizmoPointerActive(): boolean {
    if (this.ui3DRenderer.transformControlsDragging) {
      return true;
    }
    const controls = this.ui3DRenderer.transformControls as { axis?: string | null; object?: unknown } | undefined;
    if (!controls?.object) {
      return false;
    }
    const axis = controls.axis;
    return typeof axis === "string" && axis.length > 0;
  }

  getMarqueeRect(): ScreenRect | null {
    if (!this.marqueeStart || !this.marqueeCurrent) {
      return null;
    }
    return PickService.normalizeRect(this.marqueeStart, this.marqueeCurrent);
  }

  private collectSelectableObjects(): ForgeGameObject[] {
    const area = this.module?.area;
    if (!area) return [];
    const objects = [
      ...(area.creatures || []),
      ...(area.doors || []),
      ...(area.placeables || []),
      ...(area.triggers || []),
      ...(area.encounters || []),
      ...(area.waypoints || []),
      ...(area.sounds || []),
      ...(area.stores || []),
      ...(area.items || []),
      // Rooms are only selectable outside place mode (large meshes steal picks).
      ...(this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT
        ? []
        : (area.rooms || [])),
    ].filter((object) => PickService.isWorldVisible(object.container) && !this.lockedObjects.has(object));
    this.spatialPickIndex.rebuild(objects);
    return objects;
  }

  getProjectVfsCapabilities() {
    return ProjectVFS.shared.capabilities();
  }

  exportPerformanceReport(): string {
    return PerformanceBaseline.exportJson();
  }

  show(): void {
    super.show();
    this.ui3DRenderer.setEnabled(true);
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.setEnabled(false);
  }

  /** What the WebGPU viewport draws for the editor: ground, object helpers, the entry marker, placement ghost and path overlay. */
  private registerGpuViews(): void {
    const shown = (object: KotOR.Gpu.Node): boolean => {
      for(let node: KotOR.Gpu.Node | null = object; node; node = node.parent){
        if(!node.visible) return false;
      }
      return true;
    };
    this.ui3DRenderer.gpuLines.set('module', (lines) => {
      if(this.groundMesh?.visible && this.groundMesh.parent){
        lines.grid(2500, 100, this.groundColor.getHex('srgb-linear'));
      }
      this.drawSnapGrid(lines);
      this.drawPathLinks(lines);
      this.drawRoomDoorways(lines);
      const area = this.module?.area;
      for(const object of [...(area?.triggers || []), ...(area?.encounters || []), ...(area?.sounds || []), ...(area?.waypoints || []), ...(area?.stores || [])]){
        object.gpuOutline(lines, this.selectedGameObjects.includes(object));
      }
    });
    this.ui3DRenderer.gpuMarkers.set('module', () => this.moduleGpuMarkers(shown));
    this.ui3DRenderer.gpuHighlights.set('module', () => this.highlightService.gpuHighlights());
  }

  /**
   * While an object is moved with position snap on, the cells it snaps to:
   * a small world-aligned grid at the snap step around it, at its height,
   * with whole metres drawn brighter.
   */
  private drawSnapGrid(lines: KotOR.LineBuilder): void {
    const controls = this.ui3DRenderer?.transformControls as any;
    const step: number | null = controls?.translationSnap ?? null;
    const object = controls?.object;
    if(!controls?.dragging || controls.mode !== 'translate' || controls.space !== 'world' || !step || !object){
      return;
    }
    const e = object.matrixWorld.elements;
    const half = Math.min(Math.max(step * 10, 1), step * 50);
    const cx = Math.round(e[12] / step) * step;
    const cy = Math.round(e[13] / step) * step;
    const z = e[14] + 0.01;
    const count = Math.round(half / step);
    for(let i = -count; i <= count; i++){
      const x = cx + i * step;
      const y = cy + i * step;
      const color = (value: number) => Math.abs(value - Math.round(value)) < step * 1e-3 ? 0x8fb4d8 : 0x47607a;
      lines.segment(x, cy - half, z, x, cy + half, z, color(x));
      lines.segment(cx - half, y, z, cx + half, y, z, color(y));
    }
  }

  /** The floor (walkmesh, else the ground grid) under a point on the page, or null. */
  floorPointAt(clientX: number, clientY: number): Vector3 | null {
    const canvas = this.ui3DRenderer?.canvas;
    if(!canvas || !this.module?.area){
      return null;
    }
    const rect = canvas.getBoundingClientRect();
    if(!rect.width || !rect.height) return null;
    const ndc = new Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1,
    );
    const raycaster = this.ui3DRenderer.raycaster;
    raycaster.setFromCamera(ndc, this.ui3DRenderer.currentCamera ?? this.ui3DRenderer.camera);
    const hit = this.module.area.raycastWalkmeshes(raycaster);
    if(hit) return hit.point.clone();
    const point = raycaster.ray.intersectPlane(this.groundPlane, new Vector3());
    const groundHalf = TabModuleEditorState.GROUND_HALF_SIZE;
    return point && Math.abs(point.x) <= groundHalf && Math.abs(point.y) <= groundHalf ? point : null;
  }

  /** The floor point under the cursor, for the status strip (null off the floor or outside the viewport). */
  cursorWorld: Vector3 | null = null;
  #cursorClient: { x: number; y: number } | null = null;
  #cursorFrame = 0;

  /** Follow the cursor's floor point, once a frame. */
  private trackCursor(event: MouseEvent): void {
    this.#cursorClient = event.target === this.ui3DRenderer.canvas ? { x: event.clientX, y: event.clientY } : null;
    if(this.#cursorFrame) return;
    this.#cursorFrame = requestAnimationFrame(() => {
      this.#cursorFrame = 0;
      const at = this.#cursorClient;
      this.cursorWorld = at ? this.floorPointAt(at.x, at.y) : null;
      this.processEventListener('onCursorChanged', [this.cursorWorld]);
    });
  }

  /**
   * The player's start: the disc lies on the ground with its arrows along the
   * facing, and the figure stands on the point turned square to the camera.
   */
  private entryGpuMarkers(entry: KotOR.Gpu.Group): KotOR.ForgeMarker[] {
    entry.updateWorldMatrix(true, false);
    const e = entry.matrixWorld.elements;
    const x = e[12], y = e[13], z = e[14];
    const facing = entry.rotation.z;
    const c = Math.cos(facing), s = Math.sin(facing);
    // The image's up (+Y) runs along the facing; its right is the facing's right.
    const disc = [s, -c, 0, 0, c, s, 0, 0, 0, 0, 1, 0, x, y, z + 0.03, 1];
    const markers: KotOR.ForgeMarker[] = [{
      key: entry,
      id: 'module-entry-disc',
      shape: { kind: 'quad', width: ENTRY_DISC_SIZE, height: ENTRY_DISC_SIZE },
      matrix: disc,
      color: 0xffffff,
      image: spawnGroundImage,
      alphaTest: 0.02,
      doubleSided: true,
    }];
    const camera = this.ui3DRenderer?.currentCamera;
    if(camera){
      camera.updateWorldMatrix(true, false);
      // The figure stays flat to the view, standing on its feet.
      markers.push({
        key: entry,
        id: 'module-entry-figure',
        shape: { kind: 'quad', width: ENTRY_FIGURE_HEIGHT * ENTRY_FIGURE_ASPECT, height: ENTRY_FIGURE_HEIGHT, originY: 0 },
        matrix: cameraFacingMatrix(camera.matrixWorld.elements, x, y, z),
        color: 0xffffff,
        image: spawnPlayerImage,
        alphaTest: 0.02,
        doubleSided: true,
        renderOrder: 1,
      });
    }
    return markers;
  }

  private moduleGpuMarkers(shown: (object: KotOR.Gpu.Node) => boolean): KotOR.ForgeMarker[] {
    const markers: KotOR.ForgeMarker[] = [];
    const area = this.module?.area;
    if(area){
      for(const list of [area.waypoints, area.items, area.stores, area.sounds, area.triggers, area.encounters, area.cameras]){
        for(const object of list as ForgeGameObject[]){
          // A selected object with no model to outline shows its selection on its helper.
          const selected = this.selectedGameObjects.includes(object) && !this.highlightService.getMeshCount(object);
          for(const marker of object.gpuMarkers()){
            markers.push(selected && marker.key === object && marker.wireframe
              ? { ...marker, color: HIGHLIGHT_SELECTED_COLOR, opacity: 1 }
              : marker);
          }
        }
      }
    }
    const entry = this.entryMarker;
    if(entry && entry.parent && shown(entry)){
      markers.push(...this.entryGpuMarkers(entry));
    }
    const ghost = this.ghostPreviewMesh;
    if(ghost?.visible && ghost.parent){
      ghost.updateWorldMatrix(true, false);
      markers.push({ key: ghost, shape: { kind: 'box', x: 1, y: 1, z: 1 }, matrix: ghost.matrixWorld.elements, color: ghost.userData.color ?? 0x00ff00, opacity: 0.5, wireframe: true, pickable: false });
    }
    const overlay = this.pathOverlayGroup;
    if(overlay.parent && shown(overlay)){
      const editing = this.controlMode === TabModuleEditorControlMode.PATH_EDIT;
      overlay.children.forEach((child, index) => {
        const selected = editing && index === this.selectedPathPoint;
        markers.push({
          key: child,
          position: { x: child.position.x, y: child.position.y, z: child.position.z + PATH_POINT_LIFT },
          radius: selected ? 0.18 : 0.12,
          color: selected ? PATH_POINT_SELECTED_COLOR : PATH_POINT_COLOR,
          opacity: editing ? 1 : 0.7,
          onTop: true,
          pickable: false,
        });
      });
    }
    return markers;
  }

  applyModuleHelperVisibility(): void {
    const helpers = forgeModuleSettings.get().helpers;
    const mapping: Record<ModuleHelperType, { group: GroupType; objectType: ObjectType }> = {
      creature: { group: GroupType.CREATURE, objectType: ObjectType.CREATURE },
      door: { group: GroupType.DOOR, objectType: ObjectType.DOOR },
      encounter: { group: GroupType.ENCOUNTER, objectType: ObjectType.ENCOUNTER },
      placeable: { group: GroupType.PLACEABLE, objectType: ObjectType.PLACEABLE },
      merchant: { group: GroupType.STORE, objectType: ObjectType.STORE },
      sound: { group: GroupType.SOUND, objectType: ObjectType.SOUND },
      trigger: { group: GroupType.TRIGGER, objectType: ObjectType.TRIGGER },
      waypoint: { group: GroupType.WAYPOINT, objectType: ObjectType.WAYPOINT },
    };
    for (let i = 0; i < MODULE_HELPER_TYPES.length; i++) {
      const key = MODULE_HELPER_TYPES[i];
      const visible = helpers[key];
      const target = mapping[key];
      this.ui3DRenderer.setVisibilityByType(target.objectType, visible);
      this.visibilityService.setHelperVisible(key, visible);
    }
    // Layers not covered by helper settings
    this.ui3DRenderer.setVisibilityByType(
      ObjectType.WALKMESH,
      this.visibilityService.isLayerVisible("walkmesh"),
    );
    this.ui3DRenderer.setVisibilityByType(
      ObjectType.ROOM,
      this.visibilityService.isLayerVisible("rooms"),
    );
    this.ui3DRenderer.setVisibilityByType(
      ObjectType.CAMERA,
      this.visibilityService.isLayerVisible("cameras"),
    );
  }

  isObjectTypeVisible(type: ObjectType): boolean {
    return this.ui3DRenderer.visibilityState[type] !== false;
  }

  setObjectTypeVisible(type: ObjectType, visible: boolean): void {
    this.ui3DRenderer.setVisibilityByType(type, visible);

    const helperKey = MODULE_OBJECT_TYPE_TO_HELPER[type];
    if (helperKey) {
      this.visibilityService.setHelperVisible(helperKey, visible);
      const helpers = { ...forgeModuleSettings.get().helpers, [helperKey]: visible };
      setModuleSettings({ helpers });
    } else if (type === ObjectType.WALKMESH) {
      this.visibilityService.setLayerVisible("walkmesh", visible);
    } else if (type === ObjectType.ROOM) {
      this.visibilityService.setLayerVisible("rooms", visible);
    } else if (type === ObjectType.CAMERA) {
      this.visibilityService.setLayerVisible("cameras", visible);
    } else if (type === ObjectType.ITEM) {
      // Items are not a module helper setting; keep renderer state only.
    }

    this.processEventListener("onVisibilityChanged", [type, visible]);
  }

  toggleObjectTypeVisible(type: ObjectType): void {
    this.setObjectTypeVisible(type, !this.isObjectTypeVisible(type));
  }

  /** Whether an editor aid (ground grid, entry marker, path points) is drawn. */
  isSceneLayerVisible(layer: EditorAidLayer): boolean {
    return this.visibilityService.isLayerVisible(layer);
  }

  setSceneLayerVisible(layer: EditorAidLayer, visible: boolean): void {
    this.visibilityService.setLayerVisible(layer, visible);
    this.applySceneLayerVisibility();
    this.processEventListener("onVisibilityChanged", [layer, visible]);
  }

  /** Show or hide the editor aids to match their layers. */
  private applySceneLayerVisibility(): void {
    if(this.groundMesh) this.groundMesh.visible = this.isSceneLayerVisible('grid');
    if(this.entryMarker) this.entryMarker.visible = !!this.module && this.isSceneLayerVisible('entry');
    this.pathOverlayGroup.visible = this.isSceneLayerVisible('paths');
  }

  protected onRemoved(): void {
    const project = ForgeState.project instanceof Project ? ForgeState.project : undefined;
    // Closed, saved or not: nothing is left to recover. A closing project clears its own.
    if(this.ownsRecovery && !project?.isClosing) void this.clearRecovery();
    project?.onModuleEditorClosed(this);
  }

  destroy(): void {
    this.stopWatchingBlueprints?.();
    this.assetIndex.dispose();
    void this.stopPlayablePreview();
    if (this.autosaveTimer !== undefined) {
      clearInterval(this.autosaveTimer);
      this.autosaveTimer = undefined;
    }
    forgeModuleSettings.removeListener(this.onModuleHelpersChange);
    // Dispose ghost preview
    if(this.ghostPreviewMesh){
      this.ui3DRenderer.scene.remove(this.ghostPreviewMesh);
    }
    
    this.ui3DRenderer.destroy();
    // this.disposeLayout;
    super.destroy();
  }

  animate(delta: number = 0){
    // Don't update ghost preview every frame - only on mouse move
    this.processEventListener('onAnimate', [delta]);

    // Update the module area (which updates all game objects)
    if(this.module?.area){
      this.module.area.update(delta);
    }
  }
  
  private onTransformControlsChange(): void {
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      return;
    }
    this.applySnapToControls();
    if(this.controlMode === TabModuleEditorControlMode.PATH_EDIT){
      if((this.ui3DRenderer.transformControls as any).dragging) this.syncSelectedPathPointFromNode();
      return;
    }
    if(this.selectedEntryPoint && this.module){
      // Selecting the entry point, or pointing at its handles, is not a move.
      if(!(this.ui3DRenderer.transformControls as any).dragging) return;
      this.keepFollowersOnFloor();
      this.module.entryX = this.entryMarker.position.x;
      this.module.entryY = this.entryMarker.position.y;
      this.module.entryZ = this.entryMarker.position.z;
      this.module.entryDirectionX = Math.cos(this.entryMarker.rotation.z);
      this.module.entryDirectionY = Math.sin(this.entryMarker.rotation.z);
      this.updateFile({ coalesceKey: 'entry-gizmo' });
      return;
    }
    if(!this.selectedGameObject) return;

    const object3D = this.selectedGameObject.container;
    if(!object3D) return;

    // For cameras: split display Euler into authored Pitch + Orientation (never bake pitch into Orientation).
    if(this.selectedGameObject instanceof ForgeCamera){
      (this.selectedGameObject as ForgeCamera).syncAuthoredFieldsFromDisplayPose();
    }

    // Room world positions live in LYT; only sync while the user is dragging
    // (attach/detach also fires `change` and must not invent a zeroed layout).
    const dragging = !!(this.ui3DRenderer.transformControls as any).dragging;

    // Upright objects only turn about Z; drop any tilt a rotate drag picked up.
    if(dragging && this.isYawOnly(this.selectedGameObject) && (object3D.rotation.x || object3D.rotation.y)){
      object3D.rotation.set(0, 0, object3D.rotation.z);
      object3D.updateMatrixWorld(true);
    }
    if(dragging && this.selectedGameObject instanceof ForgeRoom && this.module?.area){
      this.snapRoomToDoorway(this.selectedGameObject);
      this.module.area.ensureLayout();
      this.module.area.syncLayoutAndVisInMemory();
    }

    if(dragging){
      this.applyMultiSelectTransformDelta();
      this.keepFollowersOnFloor();
      this.updateFile({ coalesceKey: 'transform' });
    }
  }

  /**
   * While one room is dragged, set it doorway to doorway with another room's
   * doorway when one of its own comes close to one that matches.
   */
  private snapRoomToDoorway(room: ForgeRoom): void {
    const area = this.module?.area;
    if(!area || !room.walkmesh || this.selectedGameObjects.length > 1) return;
    const index = area.rooms.indexOf(room);
    const others = (area.roomLinks?.doorways ?? []).filter((doorway) => doorway.room !== index);
    const move = doorwaySnap({ walkmesh: room.walkmesh, doorways: room.doorways, offset: room.walkmeshOffset() }, others);
    if(!move) return;
    room.position.x += move.x;
    room.position.y += move.y;
    room.position.z += move.z;
    room.container?.updateMatrixWorld(true);
  }

  /** Height of the first room walkmesh below (x, y, fromZ), or null if there is none. */
  private castFloorDown(x: number, y: number, fromZ: number): number | null {
    const area = this.module?.area;
    if(!area){
      return null;
    }
    this.floorRay.set(new Vector3(x, y, fromZ), new Vector3(0, 0, -1));
    const hit = area.raycastWalkmeshes(this.floorRay);
    return hit ? hit.point.z : null;
  }

  /**
   * What floor commands act on: the entry marker when it is selected, else the
   * selected objects. Rooms are left out, as they hold the floor.
   */
  private floorTargets(): KotOR.Gpu.Node[] {
    if(this.selectedEntryPoint){
      return this.entryMarker ? [this.entryMarker] : [];
    }
    const objects = this.selectedGameObjects.length
      ? this.selectedGameObjects
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    return objects
      .filter((object) => !(object instanceof ForgeRoom) && object.container)
      .map((object) => object.container);
  }

  /**
   * At the start of a move along X, Y or the XY plane, note which targets stand
   * on the floor so they can keep to it. Targets above it keep their height.
   */
  private beginFloorFollow(): void {
    this.floorFollower.clear();
    const controls = this.ui3DRenderer.transformControls as any;
    const axis: string | null = controls?.axis ?? null;
    if(!forgeModuleSettings.get().followFloor || controls?.mode !== 'translate' || !axis || axis.includes('Z')){
      return;
    }
    for(const target of this.floorTargets()){
      this.floorFollower.addIfOnFloor(target, target.position.x, target.position.y, target.position.z);
    }
  }

  /** Sets each floor follower's height to the floor under it. */
  private keepFollowersOnFloor(): void {
    if(!this.floorFollower.size){
      return;
    }
    // The gizmo moves the primary object in a plane through its starting point,
    // so its raw height is what multi-select deltas are measured against.
    const primary = this.selectedGameObject?.container;
    const rawPrimaryZ = primary ? primary.position.z : undefined;
    for(const target of this.floorTargets()){
      const height = this.floorFollower.heightAt(target, target.position.x, target.position.y);
      if(height === undefined){
        continue;
      }
      target.position.z = height;
      target.updateMatrixWorld(true);
    }
    if(rawPrimaryZ !== undefined && this.multiSelectTracking){
      this.multiSelectPrevPos.z = rawPrimaryZ;
    }
  }

  /**
   * Moves the selection (or the entry marker) straight down onto the walkmesh,
   * or up onto it if sunk into the floor. Returns how many moved; one undo step.
   */
  dropSelectionToFloor(): number {
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      return 0;
    }
    let moved = 0;
    for(const target of this.floorTargets()){
      const floor = floorBelow(target.position.x, target.position.y, target.position.z, (x, y, z) => this.castFloorDown(x, y, z));
      if(floor === null || Math.abs(floor - target.position.z) < 1e-4){
        continue;
      }
      target.position.z = floor;
      target.updateMatrixWorld(true);
      moved++;
    }
    if(!moved){
      return 0;
    }
    const what = this.selectedEntryPoint ? 'Module Entry' : this.selectionHistoryName();
    if(this.selectedEntryPoint && this.module){
      this.module.entryZ = this.entryMarker.position.z;
    }
    this.updateFile({ label: `Drop ${what} to Floor` });
    return moved;
  }

  /** The [ and ] turn: the angle snap step. */
  rotateStepDegrees(): number {
    return forgeModuleSettings.get().snapAngleStep;
  }

  /**
   * Turn the selection about the vertical axis by `degrees` (positive turns
   * left, counter-clockwise seen from above): each object in place, as the
   * rotate gizmo turns a multi-selection, or the module entry marker. Rooms
   * keep their MDL orientation. Repeated turns make one undo step. Returns
   * how many things turned.
   */
  rotateSelectionBy(degrees: number): number {
    if(this.tabMode === ModuleEditorTabMode.PREVIEW || !degrees){
      return 0;
    }
    const radians = MathUtils.degToRad(degrees);
    if(this.selectedEntryPoint && this.module){
      this.entryMarker.rotation.z = wrapAngle(this.entryMarker.rotation.z + radians);
      this.entryMarker.updateMatrixWorld(true);
      this.module.entryDirectionX = Math.cos(this.entryMarker.rotation.z);
      this.module.entryDirectionY = Math.sin(this.entryMarker.rotation.z);
      this.updateFile({ coalesceKey: 'rotate-key', label: 'Rotate Module Entry' });
      return 1;
    }
    const selected = (this.selectedGameObjects.length ? this.selectedGameObjects : [this.selectedGameObject])
      .filter((object): object is ForgeGameObject => !!object);
    const objects = selected.filter((object) => !(object instanceof ForgeRoom));
    if(!objects.length && selected.length){
      // Rooms only turn a quarter at a time; a smaller step still turns them one.
      const quarters = Math.abs(degrees) % 90 === 0 ? degrees / 90 : Math.sign(degrees);
      void this.turnSelectedRooms(quarters);
      return selected.length;
    }
    for(const object of objects){
      object.container.rotateOnWorldAxis(UP_AXIS, radians);
      if(object instanceof ForgeCamera){
        object.syncAuthoredFieldsFromDisplayPose();
      }else{
        object.rotation.z = wrapAngle(object.rotation.z);
      }
      object.container.updateMatrixWorld(true);
    }
    if(!objects.length){
      return 0;
    }
    if(this.selectedGameObject){
      this.multiSelectPrevRotZ = this.selectedGameObject.rotation.z;
    }
    this.updateFile({ coalesceKey: 'rotate-key', label: `Rotate ${this.selectionHistoryName(objects)}` });
    return objects.length;
  }

  /**
   * Turn each selected room a number of quarter turns counter-clockwise
   * where it stands. The game can't turn rooms in the layout, so the turn
   * goes into each room's model and walkmesh, saved with the project.
   */
  async turnSelectedRooms(quarterTurns: number): Promise<number> {
    if(this.tabMode === ModuleEditorTabMode.PREVIEW || !Math.round(quarterTurns)) return 0;
    const rooms = [...new Set((this.selectedGameObjects.length ? this.selectedGameObjects : [this.selectedGameObject])
      .filter((object): object is ForgeRoom => object instanceof ForgeRoom))];
    const turned: ForgeRoom[] = [];
    const failed: string[] = [];
    for(const room of rooms){
      try{
        if(await room.turnRoom(quarterTurns)) turned.push(room);
      }catch(e){
        failed.push(`${room.roomName}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if(failed.length){
      notifyError(`Couldn't turn ${failed.length === 1 ? 'this room' : 'these rooms'}:\n\n${failed.join('\n')}`);
    }
    if(!turned.length) return 0;
    const direction = ((Math.round(quarterTurns) % 4) + 4) % 4 === 3 ? 'Right' : 'Left';
    this.updateFile({ label: `Turn ${this.selectionHistoryName(turned)} ${direction}` });
    return turned.length;
  }

  private beginMultiSelectTransformTracking(): void {
    if(!this.selectedGameObject || this.selectedGameObjects.length <= 1){
      this.multiSelectTracking = false;
      return;
    }
    this.multiSelectPrevPos.copy(this.selectedGameObject.position);
    this.multiSelectPrevRotZ = this.selectedGameObject.rotation.z;
    this.multiSelectTracking = true;
  }

  private applyMultiSelectTransformDelta(): void {
    if(!this.multiSelectTracking || !this.selectedGameObject || this.selectedGameObjects.length <= 1){
      if(this.selectedGameObject){
        this.multiSelectPrevPos.copy(this.selectedGameObject.position);
        this.multiSelectPrevRotZ = this.selectedGameObject.rotation.z;
      }
      return;
    }
    const primary = this.selectedGameObject;
    const dx = primary.position.x - this.multiSelectPrevPos.x;
    const dy = primary.position.y - this.multiSelectPrevPos.y;
    const dz = primary.position.z - this.multiSelectPrevPos.z;
    const dYaw = primary.rotation.z - this.multiSelectPrevRotZ;
    const primaryIsRoom = primary instanceof ForgeRoom;
    const selectionAllRooms = this.selectedGameObjects.every((obj) => obj instanceof ForgeRoom);
    const selectionNoRooms = this.selectedGameObjects.every((obj) => !(obj instanceof ForgeRoom));
    const allowRoomBulk = primaryIsRoom && selectionAllRooms;
    const allowNonRoomBulk = !primaryIsRoom && selectionNoRooms;

    if(allowRoomBulk || allowNonRoomBulk){
      for(let i = 0; i < this.selectedGameObjects.length; i++){
        const obj = this.selectedGameObjects[i];
        if(obj === primary){
          continue;
        }
        obj.position.x += dx;
        obj.position.y += dy;
        obj.position.z += dz;
        // Rooms do not rotate in the module editor (orientation is MDL-authored).
        if(!(obj instanceof ForgeRoom) && !(primary instanceof ForgeRoom)){
          obj.rotation.z += dYaw;
        }
        obj.container.updateMatrixWorld(true);
      }
      if(allowRoomBulk && this.module?.area){
        this.module.area.ensureLayout();
        this.module.area.syncLayoutAndVisInMemory();
      }
    }

    this.multiSelectPrevPos.copy(primary.position);
    this.multiSelectPrevRotZ = primary.rotation.z;
  }

  onMouseMove(event: MouseEvent){
    if(this.tabMode !== ModuleEditorTabMode.PREVIEW){
      this.trackCursor(event);
    }
    // Update ghost preview only when mouse moves
    if(this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT){
      this.previewAimed = true;
      this.updateGhostPreview();
    }
    if(this.controlMode === TabModuleEditorControlMode.WALKMESH_PAINT && this.tabMode !== ModuleEditorTabMode.PREVIEW){
      this.onPaintMouseMove(event);
    }
    // Hover outline: only while no button is held (not during orbit, pan or gizmo drags).
    if(
      this.controlMode !== TabModuleEditorControlMode.ADD_GAME_OBJECT &&
      this.controlMode !== TabModuleEditorControlMode.PATH_EDIT &&
      this.controlMode !== TabModuleEditorControlMode.WALKMESH_PAINT &&
      this.tabMode !== ModuleEditorTabMode.PREVIEW &&
      event.buttons === 0 &&
      event.target === this.ui3DRenderer.canvas
    ){
      this.queueHoverPick(event.clientX, event.clientY);
    }else{
      this.setHoveredObject(undefined);
    }
  }

  #hoverPickBusy = false;
  #hoverPickNext: { x: number; y: number } | undefined;

  /** Pick what is under the cursor for the hover outline, one GPU pick at a time. */
  private queueHoverPick(clientX: number, clientY: number): void {
    this.#hoverPickNext = { x: clientX, y: clientY };
    if(this.#hoverPickBusy) return;
    this.#hoverPickBusy = true;
    void (async () => {
      try{
        while(this.#hoverPickNext){
          const { x, y } = this.#hoverPickNext;
          this.#hoverPickNext = undefined;
          const canvas = this.ui3DRenderer.canvas;
          if(!canvas) break;
          const rect = canvas.getBoundingClientRect();
          const picked = await this.ui3DRenderer.pickSelectableAt(x - rect.left, y - rect.top);
          this.setHoveredObject(this.pickableGameObjectOf(picked));
        }
      }finally{
        this.#hoverPickBusy = false;
      }
    })();
  }

  /** Outline `object` as hovered (undefined clears it). */
  setHoveredObject(object: ForgeGameObject | undefined): void {
    if(this.highlightService.setHovered(object)){
      this.ui3DRenderer.noteInteraction();
    }
  }

  updateGhostPreview(): void {
    if(this.controlMode !== TabModuleEditorControlMode.ADD_GAME_OBJECT || !this.hasPlacementChoice()){
      if(this.ghostPreviewMesh){
        this.ghostPreviewMesh.visible = false;
      }
      this.previewValid = false;
      return;
    }
    
    if(!this.ui3DRenderer || !this.ui3DRenderer.canvas || !this.module?.area){
      if(this.ghostPreviewMesh){
        this.ghostPreviewMesh.visible = false;
      }
      this.previewValid = false;
      return;
    }
    
    // Find intersection point using same logic as placement
    const intersection = this.findPlacementIntersection();
    if(intersection && intersection.point && this.ghostPreviewMesh){
      this.previewPosition.copy(intersection.point);
      this.ghostPreviewMesh.position.copy(this.previewPosition);
      this.ghostPreviewMesh.visible = true;
      this.previewValid = true;
      this.ghostPreviewMesh.userData.color = 0x00ff00;
    } else {
      if(this.ghostPreviewMesh){
        this.ghostPreviewMesh.visible = false;
        this.ghostPreviewMesh.userData.color = 0xff0000;
      }
      this.previewValid = false;
    }
  }

  refreshGhostBlueprintBounds(): void {
    const token = ++this.ghostBoundsToken;
    const type = this.selectedGameObjectType;
    const resref = this.selectedBlueprintResRef;
    if(!type || !resref || !this.ghostPreviewMesh){
      if(this.ghostPreviewMesh){
        this.ghostPreviewMesh.scale.set(1, 1, 1);
      }
      return;
    }
    void import("@apps/forge/helpers/ghostBlueprintBounds").then(({ estimateBlueprintGhostSize }) => {
      estimateBlueprintGhostSize(type, resref).then((size) => {
        if(token !== this.ghostBoundsToken || !this.ghostPreviewMesh){
          return;
        }
        if(size){
          // BoxGeometry is unit-sized; scale to model AABB (keep a small floor so it stays visible).
          this.ghostPreviewMesh.scale.set(
            Math.max(0.35, size.x),
            Math.max(0.35, size.y),
            Math.max(0.35, size.z)
          );
        }else{
          this.ghostPreviewMesh.scale.set(1, 1, 1);
        }
      }).catch(() => {
        if(token === this.ghostBoundsToken && this.ghostPreviewMesh){
          this.ghostPreviewMesh.scale.set(1, 1, 1);
        }
      });
    });
  }

  findPlacementIntersection(): Intersection | null {
    if(!this.ui3DRenderer || !this.ui3DRenderer.canvas || !this.module?.area){
      return null;
    }

    // Get mouse position in normalized device coordinates
    // Reuse Vector2 to avoid allocation
    this.mouseVector.x = ((KotOR.Mouse.MouseX) / this.ui3DRenderer.canvas.width) * 2 - 1;
    this.mouseVector.y = -((KotOR.Mouse.MouseY) / this.ui3DRenderer.canvas.height) * 2 + 1;

    // Perform raycast
    this.ui3DRenderer.raycaster.setFromCamera(this.mouseVector, this.ui3DRenderer.camera);
    
    // Try to intersect with walkmesh first, then ground plane
    let intersection: Intersection | null = null;
    
    // Room walkmeshes, where they are drawn
    intersection = this.module.area.raycastWalkmeshes(this.ui3DRenderer.raycaster);

    // Fallback to the ground grid's plane if no walkmesh intersection
    if(!intersection && this.groundMesh){
      const ray = this.ui3DRenderer.raycaster.ray;
      const point = ray.intersectPlane(this.groundPlane, this.groundHit);
      const half = TabModuleEditorState.GROUND_HALF_SIZE;
      if(point && Math.abs(point.x) <= half && Math.abs(point.y) <= half){
        intersection = { distance: ray.origin.distanceTo(point), point: point.clone(), object: this.groundMesh } as Intersection;
      }
    }

    return intersection;
  }

  onMouseDown(event: MouseEvent){
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      return;
    }
    if(event.button !== 0 || !this.ui3DRenderer.canvas){ // Left mouse button only
      return;
    }
    if(this.controlMode === TabModuleEditorControlMode.PATH_EDIT){
      this.onPathMouseDown(event);
      return;
    }
    if(this.controlMode === TabModuleEditorControlMode.WALKMESH_PAINT){
      this.onPaintMouseDown(event);
      return;
    }

    // Handle placement when in ADD_GAME_OBJECT mode
    if(this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT && this.selectedGameObjectType && this.module?.area){
      const intersection = this.findPlacementIntersection();
      if(intersection && intersection.point){
        const oneShot = event.shiftKey || !this.placeSticky;
        this.placeGameObject(intersection.point, { oneShot });
      }
      return;
    }
    // if(this.controlMode === TabModuleEditorControlMode.SELECT){
    // this.ui3DRenderer.selectObject(undefined);
    // }
  }

  onMouseUp(event: MouseEvent){
    if(this.tabMode === ModuleEditorTabMode.PREVIEW) return;
    if(this.controlMode === TabModuleEditorControlMode.PATH_EDIT){
      this.onPathMouseUp(event);
    }
    if(this.controlMode === TabModuleEditorControlMode.WALKMESH_PAINT){
      this.endPaintStroke();
    }
  }

  setControlMode(mode: TabModuleEditorControlMode){
    // Room orientation is authored in the MDL — never enable the rotate gizmo for rooms.
    if(
      mode === TabModuleEditorControlMode.ROTATE_CONTROL &&
      (this.selectedGameObject instanceof ForgeRoom ||
        (this.selectedGameObjects.length > 0 &&
          this.selectedGameObjects.every((obj) => obj instanceof ForgeRoom)))
    ){
      mode = TabModuleEditorControlMode.TRANSFORM_CONTROL;
    }

    if(mode !== this.controlMode) this.previewAimed = false;
    this.controlMode = mode;

    const isTransformTool = 
      mode === TabModuleEditorControlMode.TRANSFORM_CONTROL || 
      mode === TabModuleEditorControlMode.ROTATE_CONTROL;

    const isSelectModeTool = 
      mode === TabModuleEditorControlMode.SELECT;
    const isPlaceMode = mode === TabModuleEditorControlMode.ADD_GAME_OBJECT;
    const isPathMode = mode === TabModuleEditorControlMode.PATH_EDIT;
    const isPaintMode = mode === TabModuleEditorControlMode.WALKMESH_PAINT;
    
    // Detach transform controls when not in SELECT mode
    if(!isTransformTool && !isSelectModeTool){
      this.selectedGameObject = undefined;
      this.selectedGameObjects = [];
      this.selectedEntryPoint = false;
      this.ui3DRenderer.transformControls?.detach();
      this.syncSelectionHighlights();
      this.ui3DRenderer.sceneGraphManager?.syncSelectionFromGameObjects([]);
      this.processEventListener('onSelectionChanged', [undefined, []]);
    }
    if(!isPathMode && this.selectedPathPoint >= 0){
      // Leaving the Path tool takes the handle off its point.
      if(this.pathOverlayGroup.children.includes(this.ui3DRenderer.transformControls?.object as KotOR.Gpu.Node)){
        this.ui3DRenderer.transformControls.detach();
      }
      this.selectedPathPoint = -1;
    }
    if(!isPathMode) this.pathNotice = '';

    // Select only picks: the move/rotate handle shows (and drags) with those tools.
    if(this.ui3DRenderer.transformControls){
      this.ui3DRenderer.transformControls.enabled = isTransformTool || isPathMode;
    }

    // Place mode owns left-click for placement; skip viewport picks (rooms would steal clicks).
    this.ui3DRenderer.disableSelection = isPlaceMode || isPathMode || isPaintMode;

    // Select + marquee and the walkmesh brush own left-drag; camera uses middle/right or Alt+left.
    this.ui3DRenderer.setOrbitSelectFriendly(
      (isSelectModeTool && forgeModuleSettings.get().marqueeSelect) || isPaintMode,
    );
    if(isPaintMode){
      // The brush paints what it shows.
      if(!this.isObjectTypeVisible(ObjectType.WALKMESH)) this.setObjectTypeVisible(ObjectType.WALKMESH, true);
      this.paintWalkIndex = this.paintWalkIndex >= 0 ? this.paintWalkIndex : defaultPaintMaterial();
    }else{
      this.endPaintStroke();
      this.setPaintHover(null);
    }

    if(mode === TabModuleEditorControlMode.TRANSFORM_CONTROL){
      if(this.ui3DRenderer.transformControls){
        this.ui3DRenderer.transformControls.mode = 'translate';
      }
      this.updateTransformControlHelpers(this.selectedGameObject!);
      this.toolService.setTool(EditorTool.TRANSLATE);
    } else if(mode === TabModuleEditorControlMode.ROTATE_CONTROL){
      if(this.ui3DRenderer.transformControls){
        this.ui3DRenderer.transformControls.mode = 'rotate';
      }
      this.updateTransformControlHelpers(this.selectedGameObject!);
      this.toolService.setTool(EditorTool.ROTATE);
    } else if(mode === TabModuleEditorControlMode.ADD_GAME_OBJECT){
      this.toolService.setTool(EditorTool.PLACE);
      this.toolService.setMode(EditorMode.PLACE);
    } else if(isPathMode){
      this.toolService.setTool(EditorTool.PATH);
    } else if(isPaintMode){
      this.toolService.setTool(EditorTool.PAINT);
    } else {
      this.toolService.setTool(EditorTool.SELECT);
      this.toolService.setMode(EditorMode.EDIT);
    }

    this.processEventListener('onControlModeChange', [mode]);
  }

  onSelect(gameObject: ForgeGameObject | KotOR.Gpu.Node | undefined){
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      return;
    }
    // Place and Path: no viewport selection (rooms especially would steal their clicks).
    if(
      this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT ||
      this.controlMode === TabModuleEditorControlMode.PATH_EDIT ||
      this.controlMode === TabModuleEditorControlMode.WALKMESH_PAINT
    ){
      return;
    }
    if(isSceneNode(gameObject)){
      let current: KotOR.Gpu.Node | null = gameObject;
      while(current){
        if(current.userData?.moduleEntry){
          this.selectedEntryPoint = true;
          this.selectGameObject(undefined);
          this.ui3DRenderer.transformControls.detach();
          this.ui3DRenderer.transformControls.attach(this.entryMarker);
          return;
        }
        current = current.parent;
      }
    }
    this.selectedEntryPoint = false;
    
    // Check if a vertex helper was selected (pick may hit fill/outline child mesh)
    if(isSceneNode(gameObject) && gameObject.userData?.vertexIndex !== undefined){
      const forgeGameObject = gameObject.userData.forgeGameObject as ForgeTrigger | ForgeEncounter;
      if(forgeGameObject && (forgeGameObject instanceof ForgeTrigger || forgeGameObject instanceof ForgeEncounter)){
        const vertexIndex = gameObject.userData.vertexIndex as number;
        const handleRoot = resolveVertexHandleRoot(gameObject);
        forgeGameObject.selectVertex(vertexIndex);
        // Attach transform controls to the handle root (not fill/outline child)
        this.ui3DRenderer.transformControls.detach();
        this.ui3DRenderer.transformControls.attach(handleRoot);
        return;
      }
    }
    
    // Otherwise, select the game object: Shift adds, Ctrl toggles, and a
    // modified click on empty space keeps the selection.
    const picked = this.pickableGameObjectOf(gameObject);
    this.clickSelect(picked, { add: this.shiftSelecting, toggle: this.ctrlSnapToggle });
  }

  /**
   * Select from a click in the viewport or scene tree: `toggle` (Ctrl) adds
   * or removes the object, `add` (Shift) adds it, and either one keeps the
   * selection when nothing was clicked.
   */
  clickSelect(gameObject: ForgeGameObject | undefined, modifiers: { add?: boolean; toggle?: boolean } = {}): void {
    if(!gameObject){
      if(!modifiers.add && !modifiers.toggle) this.selectGameObject(undefined);
      return;
    }
    if(modifiers.toggle){
      this.toggleGameObjectSelection(gameObject);
    }else{
      this.selectGameObject(gameObject, !!modifiers.add);
    }
  }

  /**
   * Right-click: select the object under the cursor unless it is already in
   * the selection (so the menu acts on what was clicked). Rooms and empty
   * space keep the selection, so right-clicking the floor still offers Add.
   */
  selectForContextMenu(picked: unknown): void {
    const gameObject = this.pickableGameObjectOf(picked);
    if(!gameObject || gameObject instanceof ForgeRoom) return;
    if(this.selectedGameObjects.includes(gameObject) || this.selectedGameObject === gameObject) return;
    this.selectGameObject(gameObject);
  }

  /** Add `gameObject` to the selection, or take it out if it is already in. */
  toggleGameObjectSelection(gameObject: ForgeGameObject): void {
    const current = this.selectedGameObjects.length
      ? this.selectedGameObjects
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    if(!current.includes(gameObject)){
      this.selectGameObject(gameObject, true);
      return;
    }
    const rest = current.filter((object) => object !== gameObject);
    this.selectGameObject(rest[0]);
    for(let i = 1; i < rest.length; i++){
      this.selectGameObject(rest[i], true);
    }
  }

  onKeyDown(event: KeyboardEvent, tab: TabState){
    const target = event.target as HTMLElement | null;
    if(target){
      const tag = target.tagName;
      if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable){
        return;
      }
    }
    if(event.key === 'Alt'){
      this.ui3DRenderer.setOrbitAltRotate(true);
    }
    if(event.key === 'Control'){
      this.ctrlSnapToggle = true;
      this.applySnapToControls();
    }
    if(event.key === 'Shift'){
      this.shiftSelecting = true;
    }
    if(event.key.toLowerCase() === 'p' && !(event.ctrlKey || event.metaKey || event.altKey)){
      if(event.shiftKey && this.tabMode !== ModuleEditorTabMode.PREVIEW){
        this.playFromCamera();
        return;
      }
      void this.setPreviewMode(this.tabMode !== ModuleEditorTabMode.PREVIEW);
      return;
    }
    if(event.key === '?' || (event.shiftKey && event.key === '/')){
      this.showKeymapHelp = !this.showKeymapHelp;
      this.processEventListener('onKeymapHelpChange', [this.showKeymapHelp]);
      return;
    }
    if(event.key.toLowerCase() === 't' && this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT){
      this.setPlaceSticky(!this.placeSticky);
      return;
    }
    if(event.key === 'Escape' && this.tabMode === ModuleEditorTabMode.PREVIEW){
      event.preventDefault();
      event.stopPropagation();
      void this.stopPlayablePreview();
      return;
    }
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      return;
    }
    if(this.controlMode === TabModuleEditorControlMode.PATH_EDIT && !(event.ctrlKey || event.metaKey || event.altKey)){
      if(event.key === 'Escape'){
        // Esc clears the point, then leaves the Path tool.
        event.preventDefault();
        if(this.selectedPathPoint >= 0) this.selectPathPoint(-1);
        else this.setControlMode(TabModuleEditorControlMode.SELECT);
        return;
      }
      if((event.key === 'Delete' || event.key === 'Backspace') && this.selectedPathPoint >= 0){
        event.preventDefault();
        event.stopPropagation();
        this.deleteSelectedPathPoint();
        return;
      }
    }
    if(event.key === 'Escape' && this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT){
      event.preventDefault();
      event.stopPropagation();
      this.selectedBlueprintResRef = '';
      this.selectedGameObjectType = undefined;
      this.setControlMode(TabModuleEditorControlMode.SELECT);
      return;
    }
    if(event.key === 'Escape' && (this.selectedGameObject || this.selectedGameObjects.length || this.selectedEntryPoint)){
      // Esc clears the selection, as in other editors.
      this.selectedEntryPoint = false;
      this.selectGameObject(undefined);
      this.ui3DRenderer.transformControls.detach();
      return;
    }
    // Tool keys are plain keys: Ctrl/Alt/Cmd chords belong to the app and browser.
    if((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey){
      // Editing chords: duplicate, copy, cut, paste and select all.
      const chordKey = event.key.toLowerCase();
      const actions: Record<string, () => void> = {
        d: () => this.duplicateSelectedGameObjects(),
        c: () => { this.copySelection(); },
        x: () => { void this.cutSelection(); },
        v: () => this.pasteClipboard(),
        a: () => this.selectAllObjects(),
      };
      if(actions[chordKey]){
        event.preventDefault();
        actions[chordKey]();
        return;
      }
    }
    const chord = event.ctrlKey || event.metaKey || event.altKey;
    const key = chord ? '' : event.key.toLowerCase();
    const viewPreset = key ? CAMERA_VIEW_PRESETS.find((preset) => preset.shortcut === key) : undefined;
    if(viewPreset){
      event.preventDefault();
      this.ui3DRenderer.reorientCamera(viewPreset.view);
    }else if(key === 'q'){
      this.setControlMode(TabModuleEditorControlMode.SELECT);
    }else if(key === 'a'){
      this.setControlMode(TabModuleEditorControlMode.ADD_GAME_OBJECT);
    }else if(key === 'w'){
      this.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
    }else if(key === 'e'){
      this.setControlMode(TabModuleEditorControlMode.ROTATE_CONTROL);
    }else if(key === 'r'){
      this.editAreaPath();
    }else if(key === 'b'){
      this.setControlMode(TabModuleEditorControlMode.WALKMESH_PAINT);
    }else if(key === 'f'){
      event.preventDefault();
      if(event.shiftKey){
        this.ui3DRenderer.frameAll();
      }else{
        this.focusSelection();
      }
    }else if(event.code === 'KeyH' && !event.ctrlKey && !event.metaKey && !event.shiftKey){
      // H hides the selection, Alt+H shows everything hidden.
      event.preventDefault();
      if(event.altKey) this.revealAllObjects();
      else this.hideSelection();
    }else if(event.key === 'End' && !chord){
      event.preventDefault();
      this.dropSelectionToFloor();
    }else if((event.code === 'BracketLeft' || event.code === 'BracketRight') && !chord){
      // [ turns left (counter-clockwise from above), ] right; Shift turns 90°.
      event.preventDefault();
      const step = event.shiftKey ? 90 : this.rotateStepDegrees();
      this.rotateSelectionBy(event.code === 'BracketLeft' ? step : -step);
    }else if(key === 'x'){
      // Cameras author Pitch/Orientation in world space; do not toggle to local.
      if(
        this.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL &&
        this.selectedGameObject instanceof ForgeCamera
      ){
        this.forceCameraRotateWorldSpace();
        return;
      }
      const controls = this.ui3DRenderer.transformControls as any;
      const next = controls.space === 'local' ? 'world' : 'local';
      controls.setSpace?.(next);
      controls.space = next;
    }
    // Handle Delete key to remove selected object(s)
    if((event.key === 'Delete') && this.selectedGameObjects.length && this.module?.area){
      // Prevent default browser behavior (e.g., going back in history)
      event.preventDefault();
      event.stopPropagation();
      void this.deleteSelectedGameObject();
    }
  }

  onKeyUp(event: KeyboardEvent): void {
    if(event.key === 'Alt'){
      this.ui3DRenderer.setOrbitAltRotate(false);
    }
    if(event.key === 'Control'){
      this.ctrlSnapToggle = false;
      this.applySnapToControls();
    }
    if(event.key === 'Shift'){
      this.shiftSelecting = false;
    }
  }

  async deleteSelectedGameObject(verb: string = 'Delete'): Promise<void> {
    if(!this.module?.area){
      return;
    }
    const targets = this.selectedGameObjects.length
      ? this.selectedGameObjects.slice()
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    if(!targets.length){
      return;
    }
    const label = `${verb} ${this.selectionHistoryName(targets)}`;
    let touchedRoom = false;
    for(let i = 0; i < targets.length; i++){
      if(targets[i] instanceof ForgeRoom){
        touchedRoom = true;
      }
      this.highlightService.detach(targets[i]);
      this.module.area.detachObject(targets[i]);
    }
    this.selectGameObject(undefined);
    if(touchedRoom){
      this.module.area.ensureLayout();
      this.module.area.syncLayoutAndVisInMemory();
    }
    this.updateFile({ label });
  }

  setPlaceSticky(enabled: boolean): void {
    this.placeSticky = !!enabled;
    this.processEventListener('onPlaceStickyChange', [this.placeSticky]);
    this.processEventListener('onControlModeChange', [this.controlMode]);
  }

  updateTransformControlHelpers(gameObject: ForgeGameObject){
    if(!gameObject || !this.ui3DRenderer.transformControls) return;
    if(this.controlMode === TabModuleEditorControlMode.TRANSFORM_CONTROL){
      this.ui3DRenderer.transformControls.showX = true;
      this.ui3DRenderer.transformControls.showY = true;
      this.ui3DRenderer.transformControls.showZ = true;
    } else if(this.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL){
      if(gameObject instanceof ForgeRoom){
        // Rooms are not rotatable in the module editor.
        this.ui3DRenderer.transformControls.showX = false;
        this.ui3DRenderer.transformControls.showY = false;
        this.ui3DRenderer.transformControls.showZ = false;
      } else if(this.isYawOnly(gameObject)){
        this.ui3DRenderer.transformControls.showX = false;
        this.ui3DRenderer.transformControls.showY = false;
        this.ui3DRenderer.transformControls.showZ = true;
      } else if(gameObject instanceof ForgeCamera){
        // World X = Pitch, world Z = Orientation yaw. Local Z on a pitched cam changes pitch.
        this.ui3DRenderer.transformControls.showX = true;
        this.ui3DRenderer.transformControls.showY = false;
        this.ui3DRenderer.transformControls.showZ = true;
        this.forceCameraRotateWorldSpace();
      }
    }
  }

  /** Objects whose only rotation is a facing about world Z (they always stand upright). */
  private isYawOnly(gameObject: ForgeGameObject | undefined): boolean {
    return gameObject instanceof ForgeCreature || gameObject instanceof ForgeDoor || gameObject instanceof ForgeEncounter
      || gameObject instanceof ForgeItem || gameObject instanceof ForgePlaceable || gameObject instanceof ForgeStore
      || gameObject instanceof ForgeTrigger || gameObject instanceof ForgeWaypoint;
  }

  /** Cameras author Pitch (X) and Orientation yaw (Z) in world space only. */
  private forceCameraRotateWorldSpace(): void {
    const controls = this.ui3DRenderer.transformControls as any;
    if(!controls) return;
    controls.setSpace?.('world');
    controls.space = 'world';
    this.toolService.setSpace('world');
  }

  selectGameObject(gameObject: ForgeGameObject | undefined, additive: boolean = false){
    // Rooms are not selectable while placing — they cover the walkmesh and steal focus.
    if(
      this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT &&
      gameObject instanceof ForgeRoom
    ){
      return;
    }
    // Picking an object (scene tree, problems list) with nothing armed to place
    // means the user wants to work on it: leave Place for Select.
    if(
      gameObject &&
      this.controlMode === TabModuleEditorControlMode.ADD_GAME_OBJECT &&
      !this.hasPlacementChoice()
    ){
      this.setControlMode(TabModuleEditorControlMode.SELECT);
    }
    // Picking an object (scene tree, problems list) in the Path tool leaves it for Select.
    if(gameObject && this.controlMode === TabModuleEditorControlMode.PATH_EDIT){
      this.setControlMode(TabModuleEditorControlMode.SELECT);
    }
    const previous = this.selectedGameObject;
    this.selectedGameObject = gameObject;
    if(gameObject && additive){
      this.selectedGameObjects = this.selectedGameObjects.includes(gameObject)
        ? this.selectedGameObjects
        : [...this.selectedGameObjects, gameObject];
    }else{
      this.selectedGameObjects = gameObject ? [gameObject] : [];
    }
    this.ui3DRenderer.transformControls.detach();
    
    // Hide vertex helpers for previously selected trigger/encounter
    if(previous instanceof ForgeTrigger || previous instanceof ForgeEncounter){
      const prevObject = previous as ForgeTrigger | ForgeEncounter;
      prevObject.showVertexHelpers(false);
      prevObject.selectVertex(-1);
    }
    
    // Enable/disable camera preview
    if(gameObject instanceof ForgeCamera){
      const camera = gameObject as ForgeCamera;
      camera.applyEditorPose();
      if(camera.perspectiveCamera){
        this.ui3DRenderer.setPreviewCamera(camera.perspectiveCamera);
      }
    } else {
      // Disable preview when not selecting a camera
      this.ui3DRenderer.disablePreview();
    }
    
    // Show vertex helpers for triggers and encounters
    if(gameObject instanceof ForgeTrigger || gameObject instanceof ForgeEncounter){
      gameObject.showVertexHelpers(true);
    }
    
    if(gameObject){
      // Selecting a room while in rotate mode falls back to move — rooms aren't rotatable here.
      if(
        gameObject instanceof ForgeRoom &&
        this.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL
      ){
        this.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
      }
      this.ui3DRenderer.transformControls.attach(gameObject.container);
      this.updateTransformControlHelpers(gameObject);
      this.beginMultiSelectTransformTracking();
    }
    this.ui3DRenderer.sceneGraphManager?.syncSelectionFromGameObjects(this.selectedGameObjects);
    this.selectionService.selectMany(this.selectedGameObjects, false);
    this.syncSelectionHighlights();
    this.recordBaselineSelection();
    this.processEventListener('onSelectionChanged', [gameObject, this.selectedGameObjects]);
  }

  /** The next recorded edit undoes back to the selection as it is now. */
  private recordBaselineSelection(): void {
    if(this.undoBaseline) this.undoBaseline.selection = this.selectionSlots();
  }

  /** Idle outlines for all dynamics; strengthen the current selection. */
  private syncSelectionHighlights(): void {
    this.highlightService.setSelected(this.selectedGameObjects);
    // BoxHelper is redundant (and noisy) when inverted-hull outlines are active.
    if (
      this.selectedGameObjects.length > 0 &&
      this.selectedGameObjects.every((object) => isHighlightableGameObject(object))
    ) {
      this.ui3DRenderer.selectionBox.visible = false;
    }
  }

  /** Attach or refresh outlines after an object's visuals finish loading. */
  private attachObjectHighlight(object: ForgeGameObject): void {
    if (!isHighlightableGameObject(object)) {
      return;
    }
    this.highlightService.attach(object);
    if (this.selectedGameObjects.includes(object)) {
      this.highlightService.setObjectSelected(object, true);
    }
    if (this.highlightModelListeners.has(object)) {
      return;
    }
    this.highlightModelListeners.add(object);
    // Models may swap later (appearance / blueprint reload).
    object.addEventListener('onModelChange', () => {
      this.highlightService.refresh(object);
      if (this.selectedGameObjects.includes(object)) {
        this.highlightService.setObjectSelected(object, true);
      }
    });
  }

  /** Rebuild idle outlines for every dynamic instance currently in the area. */
  private rebuildAreaHighlights(): void {
    this.highlightService.clear();
    this.highlightService.attachAllFromArea(this.module?.area);
    this.syncSelectionHighlights();
  }

  cyclePreviewSpawnMode(): void {
    const order: Array<'entry' | 'camera' | 'waypoint'> = ['entry', 'camera', 'waypoint'];
    const idx = order.indexOf(this.previewSpawnMode);
    this.previewSpawnMode = order[(idx + 1) % order.length];
    this.processEventListener('onPreviewSpawnModeChange', [this.previewSpawnMode]);
  }

  getPreviewSpawnWaypointTag(): string | null {
    if(this.previewSpawnMode !== 'waypoint' || this.previewSpawnOverride){
      return null;
    }
    const pinned = String(this.previewWarpWaypointTag || '').trim();
    if(pinned){
      return pinned;
    }
    const wp = this.selectedGameObject instanceof ForgeWaypoint
      ? this.selectedGameObject
      : this.selectedGameObjects.find((o) => o instanceof ForgeWaypoint) as ForgeWaypoint | undefined;
    const tag = String(wp?.tag || '').trim();
    return tag || null;
  }

  setPreviewWarpFromSelection(): boolean {
    const wp = this.selectedGameObject instanceof ForgeWaypoint
      ? this.selectedGameObject
      : this.selectedGameObjects.find((o) => o instanceof ForgeWaypoint) as ForgeWaypoint | undefined;
    const tag = String(wp?.tag || '').trim();
    if(!tag){
      return false;
    }
    this.previewWarpWaypointTag = tag;
    this.previewSpawnMode = 'waypoint';
    this.processEventListener('onPreviewSpawnModeChange', [this.previewSpawnMode]);
    return true;
  }

  clearPreviewWarp(): void {
    this.previewWarpWaypointTag = null;
    if(this.previewSpawnMode === 'waypoint'){
      this.previewSpawnMode = 'entry';
    }
    this.processEventListener('onPreviewSpawnModeChange', [this.previewSpawnMode]);
  }

  /** Whether something is chosen to place: a type, and a blueprint for the types placed from one. */
  hasPlacementChoice(): boolean {
    const type = this.selectedGameObjectType;
    if(!type) return false;
    return !TYPES_PLACED_FROM_BLUEPRINTS.includes(type) || !!this.selectedBlueprintResRef;
  }

  placeGameObject(position: Vector3, options?: { oneShot?: boolean }){
    if(!this.module?.area || !this.selectedGameObjectType){
      return;
    }

    const placedType = this.selectedGameObjectType;
    const placedResRef = this.selectedBlueprintResRef;

    if(!this.hasPlacementChoice()){
      return;
    }

    const gameObject = this.createGameObject(this.selectedGameObjectType);
    if(!gameObject){
      console.error(`Failed to create game object of type: ${this.selectedGameObjectType}`);
      return;
    }

    // Set template resref if one was selected
    if(this.selectedGameObjectType === GameObjectType.ROOM && this.selectedBlueprintResRef){
      (gameObject as ForgeRoom).roomName = this.selectedBlueprintResRef;
    }else if(this.selectedBlueprintResRef){
      const resType = this.getResourceTypeForGameObjectType(this.selectedGameObjectType);
      gameObject.setTemplateResRef(this.selectedBlueprintResRef, resType);
    }

    if(placedResRef){
      this.lastBlueprintByType[placedType] = placedResRef;
      // Listed under Recent in the Assets panel.
      const placedExt = String(KotOR.ResourceTypes.getKeyByValue?.(this.getResourceTypeForGameObjectType(placedType)) || '').toLowerCase();
      if(isBlueprintExt(placedExt)) this.assetIndex.touchRecent(placedExt, placedResRef);
    }

    // Set position
    gameObject.position.copy(position);

    // Set area
    this.module.area.attachObject(gameObject);

    // Load all async loaders
    (async () => {
      if(TYPES_PLACED_FROM_BLUEPRINTS.includes(placedType)){
        await gameObject.loadBlueprint();
      }
      await gameObject.load();
      if(gameObject instanceof ForgeRoom){
        this.module?.area.ensureLayout();
        this.module?.area.syncLayoutAndVisInMemory();
      }
      this.attachObjectHighlight(gameObject);
    })();

    // Notify listeners
    this.processEventListener('onGameObjectPlaced', [gameObject, placedType]);
    this.updateFile({ label: `Place ${this.selectionHistoryName([gameObject])}` });

    const oneShot = options?.oneShot === true || !this.placeSticky;
    if(oneShot){
      this.selectedBlueprintResRef = '';
      this.selectedGameObjectType = undefined;
      this.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
      this.ghostPreviewMesh.visible = false;
      this.selectGameObject(gameObject);
    }else{
      // Stay in place mode with the same blueprint.
      this.processEventListener('onControlModeChange', [this.controlMode]);
    }
  }

  openBlueprintBrowser(){
    this.openBlueprintBrowserForType('utc');
  }

  cloneGameObject(gameObject: ForgeGameObject, options?: { select?: boolean }): ForgeGameObject | undefined {
    if(!gameObject || !this.module?.area){
      return undefined;
    }
    if(typeof (gameObject as any).getGITInstance !== 'function'){
      return undefined;
    }
    const gameObjectType = this.getGameObjectTypeFromGameObject(gameObject);
    if(!gameObjectType || gameObjectType === GameObjectType.ROOM){
      return undefined;
    }
    const clone = this.instantiateGITCopy(gameObjectType, gameObject.instanceForSaving()!, 0.5);
    if(!clone){
      return undefined;
    }
    if(options?.select !== false){
      this.selectGameObject(clone);
      this.updateFile({ label: `Duplicate ${this.selectionHistoryName([gameObject])}` });
    }
    return clone;
  }

  /** Add an object made from a GIT instance to the area, `offset` along X and Y from where it was. */
  private instantiateGITCopy(type: GameObjectType, instance: KotOR.GFFStruct, offset: number): ForgeGameObject | undefined {
    if(!this.module?.area) return undefined;
    const clone = this.createGameObject(type);
    if(!clone){
      return undefined;
    }
    clone.readInstance(instance);
    clone.position.x += offset;
    clone.position.y += offset;
    // Only types whose GIT keeps a tag (doors, waypoints) can hold a new one;
    // the rest take theirs from the blueprint.
    if(typeof (clone as any).tag === 'string' && (clone as any).tag){
      (clone as any).tag = `${(clone as any).tag}_copy`.slice(0, 32);
    }
    this.module.area.attachObject(clone);
    void (async () => {
      await clone.loadBlueprint();
      await clone.load();
      this.attachObjectHighlight(clone);
    })();
    return clone;
  }

  /** The selection, primary object included when nothing is multi-selected. */
  private selectionList(): ForgeGameObject[] {
    return this.selectedGameObjects.length
      ? this.selectedGameObjects.slice()
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
  }

  /** Copy the selected objects (not rooms) to the module clipboard. Returns how many. */
  copySelection(): number {
    const items: { type: GameObjectType; instance: KotOR.GFFStruct }[] = [];
    for(const object of this.selectionList()){
      const type = this.getGameObjectTypeFromGameObject(object);
      if(!type || type === GameObjectType.ROOM || typeof (object as any).getGITInstance !== 'function') continue;
      items.push({ type, instance: object.instanceForSaving()! });
    }
    if(items.length){
      moduleClipboard.items = items;
      moduleClipboard.pastes = 0;
    }
    return items.length;
  }

  /** Copy the selection, then delete it. */
  async cutSelection(): Promise<void> {
    if(this.copySelection()){
      await this.deleteSelectedGameObject('Cut');
    }
  }

  /** Paste the module clipboard, each paste a little further along so copies don't stack. */
  pasteClipboard(): void {
    if(!moduleClipboard.items.length || !this.module?.area) return;
    moduleClipboard.pastes++;
    const offset = 0.5 * moduleClipboard.pastes;
    const clones: ForgeGameObject[] = [];
    for(const item of moduleClipboard.items){
      const clone = this.instantiateGITCopy(item.type, item.instance, offset);
      if(clone) clones.push(clone);
    }
    if(!clones.length) return;
    this.updateFile({ label: `Paste ${this.selectionHistoryName(clones)}` });
    this.selectCreatedObjects(clones);
  }

  /** Whether `object` is hidden in the viewport (editor only; never saved to the module). */
  isObjectHidden(object: ForgeGameObject): boolean {
    return this.hiddenObjects.has(object);
  }

  /** Whether `object` is locked: drawn, but viewport clicks and marquees pass through it. */
  isObjectLocked(object: ForgeGameObject): boolean {
    return this.lockedObjects.has(object);
  }

  /**
   * Hide or show objects in the viewport, as the eye toggles of Unity's
   * hierarchy do. Hidden objects are taken out of the selection, and come
   * back with their layer (a hidden layer keeps them hidden).
   */
  setObjectsHidden(objects: ForgeGameObject[], hidden: boolean): void {
    if(!objects.length) return;
    for(const object of objects){
      if(hidden) this.hiddenObjects.add(object);
      else this.hiddenObjects.delete(object);
      this.applyObjectHidden(object);
    }
    if(hidden){
      const selected = this.selectedGameObjects.length
        ? this.selectedGameObjects
        : (this.selectedGameObject ? [this.selectedGameObject] : []);
      const kept = selected.filter((object) => !this.hiddenObjects.has(object));
      if(kept.length !== selected.length){
        this.selectGameObject(undefined);
        kept.forEach((object, i) => this.selectGameObject(object, i > 0));
      }
      this.setHoveredObject(undefined);
    }
    this.processEventListener('onObjectStateChanged', []);
  }

  /** Lock or unlock objects: locked objects can still be selected from the scene tree. */
  setObjectsLocked(objects: ForgeGameObject[], locked: boolean): void {
    if(!objects.length) return;
    for(const object of objects){
      if(locked) this.lockedObjects.add(object);
      else this.lockedObjects.delete(object);
    }
    if(locked) this.setHoveredObject(undefined);
    this.processEventListener('onObjectStateChanged', []);
  }

  /** H: hide the selection. */
  hideSelection(): void {
    const selected = this.selectedGameObjects.length
      ? this.selectedGameObjects.slice()
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    this.setObjectsHidden(selected, true);
  }

  /** Alt+H: show every hidden object. */
  revealAllObjects(): void {
    this.setObjectsHidden([...this.hiddenObjects], false);
  }

  /** Unlock every locked object. */
  unlockAllObjects(): void {
    this.setObjectsLocked([...this.lockedObjects], false);
  }

  /** Show or hide `object`'s model to match its hidden state, the VIS preview and its layer. */
  private applyObjectHidden(object: ForgeGameObject): void {
    const container = object.container;
    const hidden = this.hiddenObjects.has(object);
    container.userData.editorHidden = hidden;
    container.visible = !hidden && !this.hiddenByVisPreview(object) && (container.parent?.visible ?? true);
  }

  /** The room whose VIS the viewport shows (lower case), or empty when it shows every room. Editor only. */
  visPreviewRoom = '';

  /** Whether the VIS preview hides `object`: a room the previewed room doesn't see. */
  private hiddenByVisPreview(object: ForgeGameObject): boolean {
    const area = this.module?.area;
    if(!this.visPreviewRoom || !area || !(object instanceof ForgeRoom)) return false;
    const name = object.roomName.toLowerCase();
    if(name === this.visPreviewRoom) return false;
    return !area.getRoomVisibility(this.visPreviewRoom).some((other) => other.toLowerCase() === name);
  }

  /**
   * Show only the rooms seen from `roomName`, as the game draws them with
   * the player standing in it; none shows every room again.
   */
  previewRoomVisibility(roomName?: string): void {
    const area = this.module?.area;
    const name = (roomName ?? '').toLowerCase();
    this.visPreviewRoom = area?.rooms.some((room) => room.roomName.toLowerCase() === name) ? name : '';
    this.applyRoomVisPreview();
  }

  /** Bring the rooms' visibility in line with the VIS preview (after the VIS or the rooms change). */
  applyRoomVisPreview(): void {
    const area = this.module?.area;
    if(!area) return;
    if(this.visPreviewRoom && !area.rooms.some((room) => room.roomName.toLowerCase() === this.visPreviewRoom)){
      this.visPreviewRoom = '';
    }
    for(const room of area.rooms) this.applyObjectHidden(room);
    this.processEventListener('onRoomVisibilityChanged', [this.visPreviewRoom]);
  }

  /** What the last VIS generation did, for the Area inspector. */
  visNotice = '';

  /** Work out the area's VIS from its rooms' doorways and geometry. Undo brings the old one back. */
  async generateRoomVisibility(): Promise<boolean> {
    const area = this.module?.area;
    if(!area?.rooms.length){
      this.visNotice = 'The area has no rooms yet.';
      this.processEventListener('onRoomVisibilityChanged', [this.visPreviewRoom]);
      return false;
    }
    this.visNotice = 'Working out what each room can see…';
    this.processEventListener('onRoomVisibilityChanged', [this.visPreviewRoom]);
    // Let the notice show before the work starts.
    await new Promise((resolve) => setTimeout(resolve, 0));
    const { links, rooms, doorless } = await area.generateRoomVisibility();
    this.updateFile({ label: 'Generate Room Visibility' });
    this.visNotice = `Set ${links} links across ${rooms} rooms from their doorways and geometry`
      + (doorless ? ` (${doorless} room${doorless === 1 ? ' has' : 's have'} no doorways, so ${doorless === 1 ? 'it is' : 'they are'} placed by sight and distance)` : '')
      + '. Undo brings the old VIS back.';
    this.applyRoomVisPreview();
    return true;
  }

  /** The object under a viewport pick, unless it is locked (clicks pass through locked objects). */
  private pickableGameObjectOf(picked: unknown): ForgeGameObject | undefined {
    const object = forgeGameObjectOf(picked);
    return object && !this.lockedObjects.has(object) ? object : undefined;
  }

  /** Select every object in the area except rooms, and those hidden or locked. */
  /**
   * Select exactly these objects (none clears), through the same path as a
   * click so the gizmo, vertex handles, tree and outlines all follow.
   */
  selectGameObjects(objects: ForgeGameObject[]): void {
    if(!objects.length){
      this.selectGameObject(undefined);
      return;
    }
    this.selectGameObject(objects[0]);
    for(let i = 1; i < objects.length; i++){
      this.selectGameObject(objects[i], true);
    }
  }

  selectAllObjects(): void {
    const area = this.module?.area;
    if(!area) return;
    const objects: ForgeGameObject[] = [];
    for(const list of AREA_OBJECT_LISTS){
      if(list === 'rooms') continue;
      objects.push(...(area[list] as ForgeGameObject[]).filter((object) => !this.isObjectHidden(object) && !this.isObjectLocked(object)));
    }
    if(!objects.length) return;
    this.selectGameObjects(objects);
  }

  /** Whether Duplicate has anything to copy (rooms are copied under names of their own). */
  canDuplicateSelection(): boolean {
    return this.selectedGameObjects.length > 0 || !!this.selectedGameObject;
  }

  duplicateSelectedGameObjects(): void {
    const sources = this.selectedGameObjects.length
      ? this.selectedGameObjects.slice()
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    if(!sources.length){
      return;
    }
    if(sources.some((source) => source instanceof ForgeRoom)){
      void this.duplicateWithRooms(sources);
      return;
    }
    const clones: ForgeGameObject[] = [];
    for(let i = 0; i < sources.length; i++){
      const clone = this.cloneGameObject(sources[i], { select: false });
      if(clone){
        clones.push(clone);
      }
    }
    if(!clones.length){
      return;
    }
    this.updateFile({ label: `Duplicate ${this.selectionHistoryName(sources)}` });
    this.selectCreatedObjects(clones);
  }

  /** Duplicate a selection that holds rooms: each room is copied under a name of its own. */
  private async duplicateWithRooms(sources: ForgeGameObject[]): Promise<void> {
    const clones: ForgeGameObject[] = [];
    const failed: string[] = [];
    for(const source of sources){
      if(source instanceof ForgeRoom){
        try{
          const room = await this.duplicateRoom(source);
          if(room) clones.push(room);
        }catch(e){
          failed.push(`${source.roomName}: ${e instanceof Error ? e.message : String(e)}`);
        }
        continue;
      }
      const clone = this.cloneGameObject(source, { select: false });
      if(clone) clones.push(clone);
    }
    if(failed.length){
      notifyError(`Couldn't copy ${failed.length === 1 ? 'this room' : 'these rooms'}:\n\n${failed.join('\n')}`);
    }
    if(!clones.length) return;
    this.updateFile({ label: `Duplicate ${this.selectionHistoryName(sources)}` });
    this.selectCreatedObjects(clones);
  }

  /** Select objects just added (duplicated or pasted), with the gizmo on the first. */
  private selectCreatedObjects(clones: ForgeGameObject[]): void {
    this.selectedGameObjects = clones;
    this.selectedGameObject = clones[0];
    this.selectionService.selectMany(clones, false);
    this.ui3DRenderer.transformControls.detach();
    this.ui3DRenderer.transformControls.attach(clones[0].container);
    this.beginMultiSelectTransformTracking();
    this.ui3DRenderer.sceneGraphManager?.syncSelectionFromGameObjects(clones);
    this.syncSelectionHighlights();
    this.recordBaselineSelection();
    this.processEventListener('onSelectionChanged', [clones[0], clones]);
  }

  /** Whether there is anything to paste. */
  canPaste(): boolean {
    return moduleClipboard.items.length > 0;
  }

  openBlueprintBrowserForType(blueprintType: BlueprintType){
    const gameObjectType = this.getGameObjectTypeFromBlueprintType(blueprintType);
    const initial = (gameObjectType && this.lastBlueprintByType[gameObjectType]) || undefined;
    openBlueprintBrowser(blueprintType, (blueprint, type) => {
      const nextType = this.getGameObjectTypeFromBlueprintType(type);
      if(nextType){
        this.setGameObjectControlOptions(nextType, blueprint.resref, type);
      }
    }, initial, {
      actionLabel: 'Place',
      // A copy made from the browser is opened to change, and is what Place puts down next.
      onClone: (blueprint, type) => { void this.cloneBlueprintToPlace(blueprint.resref, type); },
    });
  }

  private stopWatchingBlueprints?: () => void;

  /** The blueprint type an object is made from (utc, utp…), if it's made from one. */
  blueprintExtOf(object: ForgeGameObject | undefined): BlueprintExt | undefined {
    if(!object || object instanceof ForgeRoom || object.templateResType === KotOR.ResourceTypes.NA) return undefined;
    const ext = String(KotOR.ResourceTypes.getKeyByValue?.(object.templateResType) || '').toLowerCase();
    return isBlueprintExt(ext) ? ext : undefined;
  }

  /** The placed objects made from blueprint `resref` of type `ext`. */
  objectsUsingBlueprint(resref: string, ext: BlueprintExt): ForgeGameObject[] {
    const lower = String(resref || '').toLowerCase();
    if(!lower) return [];
    return AREA_OBJECT_LISTS
      .flatMap((list) => (this.module?.area?.[list] ?? []) as ForgeGameObject[])
      .filter((object) => this.blueprintExtOf(object) === ext && String(object.templateResRef || '').toLowerCase() === lower);
  }

  /** Select every placed object made from blueprint `resref`; how many there are. */
  selectBlueprintUsers(resref: string, ext: BlueprintExt): number {
    const users = this.objectsUsingBlueprint(resref, ext);
    if(users.length) this.selectGameObjects(users);
    return users.length;
  }

  /**
   * Make `objects` (those of blueprint type `ext`) use blueprint `resref`
   * instead, as one undo step. Each reloads from the new blueprint and keeps
   * its own placement and instance values. Returns how many changed.
   */
  replaceBlueprint(objects: ForgeGameObject[], resref: string, ext: BlueprintExt): number {
    const next = cleanBlueprintResRef(resref);
    if(!next) return 0;
    const targets = objects.filter((object) => this.blueprintExtOf(object) === ext
      && String(object.templateResRef || '').toLowerCase() !== next);
    if(!targets.length) return 0;
    for(const object of targets){
      object.setProperty('templateResRef' as keyof ForgeGameObject, next as never);
    }
    this.updateFile({ label: `Replace blueprint of ${this.selectionHistoryName(targets)} with ${next}` });
    this.processEventListener('onObjectsEdited', [targets]);
    return targets.length;
  }

  /** Pick, in the blueprint browser, the blueprint `objects` should use instead of theirs. */
  pickReplacementBlueprint(objects: ForgeGameObject[]): void {
    const ext = this.blueprintExtOf(objects[0]);
    if(!ext) return;
    const same = objects.filter((object) => this.blueprintExtOf(object) === ext);
    openBlueprintBrowser(ext, (blueprint) => {
      this.replaceBlueprint(same, blueprint.resref, ext);
    }, String(objects[0].templateResRef || ''), { actionLabel: same.length > 1 ? `Replace ${same.length}` : 'Replace' });
  }

  /** A blueprint was saved: the objects made from it take its new values. */
  private async onFileWritten(file: EditorFile): Promise<void> {
    const ext = String(file.ext || '').toLowerCase();
    if(!isBlueprintExt(ext)) return;
    await this.reloadBlueprintUsers(String(file.resref || ''), ext);
  }

  /** Read blueprint `resref` again into every object made from it. */
  async reloadBlueprintUsers(resref: string, ext: BlueprintExt): Promise<number> {
    ForgeGameObject.invalidateProjectTemplatePathCache();
    invalidateBlueprintSuggestCache();
    const users = this.objectsUsingBlueprint(resref, ext);
    if(!users.length) return 0;
    await Promise.all(users.map((object) => object.reloadBlueprint().catch((e) => {
      console.warn(`Couldn't reload ${resref}.${ext}`, e);
    })));
    this.processEventListener('onObjectsEdited', []);
    // Tell the editor how far the change reached (the inspector reads it again, a notice shows the count).
    this.processEventListener('onBlueprintPropagated', [String(resref).toLowerCase(), ext, users.length]);
    return users.length;
  }

  /**
   * Put fields of clone `resref` back to the values of the blueprint it was
   * cloned from (every changed field but its name and tag when `labels` is
   * left out), then update the objects made from it and an editor tab open
   * on it. Refused while that tab has unsaved edits.
   */
  async resetBlueprintFields(resref: string, ext: BlueprintExt, labels?: string[]): Promise<string[]> {
    const located = await locateBlueprint(resref, ext);
    const path = String(located.path || '').replace(/\\/g, '/').toLowerCase();
    const openTab = path ? ForgeState.tabManager?.tabs?.find((tab) => {
      const file = tab.getFile?.();
      return !!file?.useProjectFileSystem && String(file.path || '').replace(/\\/g, '/').toLowerCase() === path;
    }) : undefined;
    if(openTab?.getFile?.()?.unsaved_changes){
      notifyError(`${resref}.${ext} has unsaved changes in its editor. Save or close it first.`);
      return [];
    }
    let reset: string[] = [];
    try{
      reset = await resetBlueprintFieldsInFile(resref, ext, labels);
    }catch(e){
      notifyError(`Couldn't reset ${resref}.${ext}: ${e instanceof Error ? e.message : String(e)}`);
      return [];
    }
    if(!reset.length) return reset;
    // An editor open on it would show what it read before: it is opened again from the file.
    if(openTab && located.path) await openBlueprintFile({ path: located.path });
    await this.reloadBlueprintUsers(resref, ext);
    return reset;
  }

  /**
   * Open an object's blueprint to change. The project's own copy opens as
   * it is; one from the game or the module is copied into the project first
   * (under a name of its own, see {@link cloneBlueprint}), since editing it
   * in place would change every object made from it in every module.
   */
  async editBlueprintOf(object: ForgeGameObject | undefined = this.selectedGameObject): Promise<boolean> {
    const ext = this.blueprintExtOf(object);
    const resref = String(object?.templateResRef || '').trim().toLowerCase();
    if(!object || !ext || !resref) return false;
    const located = await locateBlueprint(resref, ext);
    if(located.location === 'project' && located.path){
      void openBlueprintFile({ path: located.path });
      return true;
    }
    if(located.location === 'missing'){
      notifyError(`There's no blueprint named ${resref}.${ext} in the project or the game.`);
      return false;
    }
    if(!ProjectFileSystem.hasRoot()){
      void openBlueprintFile({ resref, ext, buffer: located.buffer });
      return true;
    }
    const where = located.location === 'module' ? "this module's archive" : 'the game';
    if(!(await askConfirm({
      title: `Copy ${resref}.${ext} into the project?`,
      message: `It comes from ${where}. To change it, copy it under a name of its own: the copy is used here.`,
      confirmLabel: 'Copy',
      cancelLabel: 'View Original',
    }))){
      void openBlueprintFile({ resref, ext, buffer: located.buffer });
      return true;
    }
    return !!(await this.cloneBlueprintOf(object));
  }

  /**
   * Copy an object's blueprint under a name of its own, use the copy for the
   * selected objects made from the same blueprint, and open it to change.
   * Returns the copy's name.
   */
  async cloneBlueprintOf(object: ForgeGameObject | undefined = this.selectedGameObject): Promise<string | undefined> {
    const ext = this.blueprintExtOf(object);
    const source = String(object?.templateResRef || '').trim().toLowerCase();
    if(!object || !ext || !source) return undefined;
    const sameBlueprint = (other: ForgeGameObject) =>
      this.blueprintExtOf(other) === ext && String(other.templateResRef || '').toLowerCase() === source;
    const selected = this.selectionList().filter(sameBlueprint);
    const targets = selected.includes(object) ? selected : [object];
    const copy = await this.cloneBlueprint(source, ext, { open: false });
    if(!copy) return undefined;
    const resType = KotOR.ResourceTypes[ext];
    for(const target of targets){
      target.setTemplateResRef(copy, resType);
    }
    await Promise.all(targets.map((target) => target.reloadBlueprint()));
    this.processEventListener('onObjectsEdited', []);
    this.updateFile({ label: `Use Blueprint Clone ${copy}` });
    void openBlueprintFile({ resref: copy, ext });
    return copy;
  }

  /**
   * Open blueprint `resref` (from the asset list, say) to change. A project
   * blueprint opens as it is; one from the game or a module is cloned into
   * the project first, and the clone is armed to place, or opened to look
   * at when the user would rather not clone it.
   */
  async editBlueprintByName(resref: string, ext: BlueprintExt): Promise<boolean> {
    const lower = String(resref || '').trim().toLowerCase();
    if(!lower) return false;
    const located = await locateBlueprint(lower, ext);
    if(located.location === 'project' && located.path){
      void openBlueprintFile({ path: located.path });
      return true;
    }
    if(located.location === 'missing'){
      notifyError(`There's no blueprint named ${lower}.${ext} in the project or the game.`);
      return false;
    }
    const where = located.location === 'module' ? "a module's archive" : 'the game';
    if(!ProjectFileSystem.hasRoot() || !(await askConfirm({
      title: `Clone ${lower}.${ext} into the project?`,
      message: `It comes from ${where}. To change it, clone it under a name of its own.`,
      confirmLabel: 'Clone',
      cancelLabel: 'View Original',
    }))){
      void openBlueprintFile({ resref: lower, ext, buffer: located.buffer });
      return true;
    }
    return !!(await this.cloneBlueprintToPlace(lower, ext));
  }

  /** Clone blueprint `source`, open the clone, and arm Place with it. */
  async cloneBlueprintToPlace(source: string, ext: BlueprintExt): Promise<string | undefined> {
    const copy = await this.cloneBlueprint(source, ext);
    const type = copy ? this.getGameObjectTypeFromBlueprintType(ext) : undefined;
    if(copy && type){
      this.setGameObjectControlOptions(type, copy, KotOR.ResourceTypes[ext]);
    }
    return copy;
  }

  /**
   * Duplicate the selected objects made from the primary's blueprint, with
   * a clone of that blueprint for the copies: change the copies freely,
   * the originals keep the blueprint they had. The copies are selected.
   */
  async duplicateWithNewBlueprint(object: ForgeGameObject | undefined = this.selectedGameObject): Promise<string | undefined> {
    const ext = this.blueprintExtOf(object);
    const source = String(object?.templateResRef || '').trim().toLowerCase();
    const type = object && this.getGameObjectTypeFromGameObject(object);
    if(!object || !ext || !source || !type || typeof (object as any).getGITInstance !== 'function') return undefined;
    const sameBlueprint = (other: ForgeGameObject) =>
      this.blueprintExtOf(other) === ext && String(other.templateResRef || '').toLowerCase() === source;
    const selected = this.selectionList().filter(sameBlueprint);
    const targets = selected.includes(object) ? selected : [object];
    const copy = await this.cloneBlueprint(source, ext, { open: false });
    if(!copy) return undefined;
    const copies: ForgeGameObject[] = [];
    for(const target of targets){
      const instance: KotOR.GFFStruct = target.instanceForSaving()!;
      if(instance.hasField('TemplateResRef')){
        instance.getFieldByLabel('TemplateResRef').setValue(copy);
      }else{
        instance.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, 'TemplateResRef', copy));
      }
      const clone = this.instantiateGITCopy(type, instance, 0.5);
      if(clone) copies.push(clone);
    }
    if(!copies.length) return copy;
    copies.forEach((clone, i) => this.selectGameObject(clone, i > 0));
    this.updateFile({ label: `Duplicate as ${copy}` });
    void openBlueprintFile({ resref: copy, ext });
    return copy;
  }

  /**
   * Copy blueprint `source` into the project under a name the user picks
   * (the next free one is offered), then open it. Returns the copy's name.
   */
  async cloneBlueprint(source: string, ext: BlueprintExt, options?: { open?: boolean }): Promise<string | undefined> {
    if(!ProjectFileSystem.hasRoot()){
      notifyError('Open a project first: blueprint clones are saved into it.');
      return undefined;
    }
    const isTaken = await blueprintNameChecker(ext);
    let suggested = '';
    try{
      suggested = nextBlueprintName(source, new Set(), isTaken);
    }catch{
      // Every numbered name is taken: the user types one.
    }
    const typed = await askText({
      title: `Clone ${source}.${ext}`,
      label: 'New name (up to 16 letters, digits and _)',
      value: suggested,
      maxLength: 16,
      confirmLabel: 'Clone',
    });
    if(typed == null) return undefined;
    const name = cleanBlueprintResRef(typed);
    try{
      const copy = await cloneBlueprintFile(source, ext, name);
      ForgeGameObject.invalidateProjectTemplatePathCache();
      invalidateBlueprintSuggestCache();
      void this.assetIndex.rebuild().catch((): undefined => undefined);
      if(options?.open !== false){
        void openBlueprintFile({ resref: copy.resref, ext });
      }
      return copy.resref;
    }catch(e){
      notifyError(`Couldn't clone ${source}.${ext}: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }

  setGameObjectControlOptions(gameObjectType: GameObjectType, resref: string, resType: typeof KotOR.ResourceTypes){
    this.selectedGameObjectType = gameObjectType;
    this.selectedBlueprintResRef = resref || this.lastBlueprintByType[gameObjectType] || '';
    if(this.selectedBlueprintResRef){
      this.lastBlueprintByType[gameObjectType] = this.selectedBlueprintResRef;
    }
    this.setControlMode(TabModuleEditorControlMode.ADD_GAME_OBJECT);
    this.refreshGhostBlueprintBounds();
  }

  /**
   * A blueprint dragged from the asset palette: shown under the cursor (the
   * place tool's ghost) while over the viewport, and placed where it is
   * dropped. `prior` is the tool and selection to go back to.
   */
  private assetDrag: {
    type: GameObjectType;
    resref: string;
    prior?: {
      mode: TabModuleEditorControlMode;
      type: GameObjectType | undefined;
      resref: string;
      selection: ForgeGameObject[];
    };
  } | undefined;

  /** The asset palette started dragging a blueprint. */
  beginAssetDrag(type: GameObjectType, resref: string): void {
    this.cancelAssetDrag();
    this.assetDrag = { type, resref };
  }

  /**
   * The dragged blueprint is over the viewport at (`clientX`, `clientY`):
   * arm the place tool with it (once) and move its ghost under the cursor.
   * True when it can be dropped there (over a walkmesh or the ground grid).
   */
  dragAssetOver(clientX: number, clientY: number): boolean {
    const drag = this.assetDrag;
    const canvas = this.ui3DRenderer?.canvas;
    if(!drag || !canvas || this.tabMode === ModuleEditorTabMode.PREVIEW) return false;
    if(!drag.prior){
      drag.prior = {
        mode: this.controlMode,
        type: this.selectedGameObjectType,
        resref: this.selectedBlueprintResRef,
        selection: this.selectedGameObjects.length
          ? this.selectedGameObjects.slice()
          : (this.selectedGameObject ? [this.selectedGameObject] : []),
      };
      this.setGameObjectControlOptions(drag.type, drag.resref, this.getResourceTypeForGameObjectType(drag.type));
    }
    const rect = canvas.getBoundingClientRect();
    KotOR.Mouse.MouseX = clientX - rect.left;
    KotOR.Mouse.MouseY = clientY - rect.top;
    this.previewAimed = true;
    this.updateGhostPreview();
    this.ui3DRenderer.noteInteraction();
    return this.previewValid;
  }

  /** The drag left the viewport or ended elsewhere: go back to the tool and selection from before. */
  cancelAssetDrag(): void {
    const drag = this.assetDrag;
    this.assetDrag = undefined;
    const prior = drag?.prior;
    if(!prior) return;
    if(prior.mode === TabModuleEditorControlMode.ADD_GAME_OBJECT && prior.type){
      this.setGameObjectControlOptions(prior.type, prior.resref, this.getResourceTypeForGameObjectType(prior.type));
      return;
    }
    this.selectedGameObjectType = prior.type;
    this.selectedBlueprintResRef = prior.resref;
    this.ghostPreviewMesh.visible = false;
    this.setControlMode(prior.mode);
    const present = new Set(AREA_OBJECT_LISTS.flatMap((list) => (this.module?.area?.[list] ?? []) as ForgeGameObject[]));
    prior.selection.filter((object) => present.has(object)).forEach((object, i) => this.selectGameObject(object, i > 0));
  }

  /**
   * Drop the dragged blueprint at (`clientX`, `clientY`): place it there,
   * select it, and go back to the tool from before (Move after Place).
   * False when there is nothing to drop it on.
   */
  dropAsset(clientX: number, clientY: number): boolean {
    const drag = this.assetDrag;
    if(!drag || !this.dragAssetOver(clientX, clientY)){
      this.cancelAssetDrag();
      return false;
    }
    const prior = drag.prior;
    this.assetDrag = undefined;
    this.placeGameObject(this.previewPosition.clone(), { oneShot: true });
    if(prior && prior.mode !== TabModuleEditorControlMode.ADD_GAME_OBJECT && prior.mode !== this.controlMode){
      const placed = this.selectedGameObject;
      this.setControlMode(prior.mode);
      if(placed) this.selectGameObject(placed);
    }
    return true;
  }

  getGameObjectTypeFromBlueprintType(blueprintType: BlueprintType): GameObjectType | undefined {
    const mapping: Record<BlueprintType, GameObjectType> = {
      'utc': GameObjectType.CREATURE,
      'utd': GameObjectType.DOOR,
      'ute': GameObjectType.ENCOUNTER,
      'uti': GameObjectType.ITEM,
      'utp': GameObjectType.PLACEABLE,
      'utm': GameObjectType.STORE,
      'uts': GameObjectType.SOUND,
      'utt': GameObjectType.TRIGGER,
      'utw': GameObjectType.WAYPOINT,
    };
    return mapping[blueprintType];
  }

  getGameObjectTypeFromGameObject(gameObject: ForgeGameObject): GameObjectType | undefined {
    if(gameObject instanceof ForgeCreature) return GameObjectType.CREATURE;
    if(gameObject instanceof ForgeDoor) return GameObjectType.DOOR;
    if(gameObject instanceof ForgeEncounter) return GameObjectType.ENCOUNTER;
    if(gameObject instanceof ForgeItem) return GameObjectType.ITEM;
    if(gameObject instanceof ForgePlaceable) return GameObjectType.PLACEABLE;
    if(gameObject instanceof ForgeStore) return GameObjectType.STORE;
    if(gameObject instanceof ForgeTrigger) return GameObjectType.TRIGGER;
    if(gameObject instanceof ForgeWaypoint) return GameObjectType.WAYPOINT;
    if(gameObject instanceof ForgeCamera) return GameObjectType.CAMERA;
    if(gameObject instanceof ForgeRoom) return GameObjectType.ROOM;
    if(gameObject instanceof ForgeSound) return GameObjectType.SOUND;
    return undefined;
  }

  getResourceTypeForGameObjectType(gameObjectType: GameObjectType): typeof KotOR.ResourceTypes {
    const mapping: Record<GameObjectType, typeof KotOR.ResourceTypes> = {
      [GameObjectType.ROOM]: KotOR.ResourceTypes.NA,
      [GameObjectType.CREATURE]: KotOR.ResourceTypes.utc,
      [GameObjectType.DOOR]: KotOR.ResourceTypes.utd,
      [GameObjectType.ENCOUNTER]: KotOR.ResourceTypes.ute,
      [GameObjectType.ITEM]: KotOR.ResourceTypes.uti,
      [GameObjectType.PLACEABLE]: KotOR.ResourceTypes.utp,
      [GameObjectType.STORE]: KotOR.ResourceTypes.utm,
      [GameObjectType.SOUND]: KotOR.ResourceTypes.uts,
      [GameObjectType.TRIGGER]: KotOR.ResourceTypes.utt,
      [GameObjectType.WAYPOINT]: KotOR.ResourceTypes.utw,
      [GameObjectType.CAMERA]: KotOR.ResourceTypes.NA, // Camera doesn't use blueprints
    };
    return mapping[gameObjectType] || KotOR.ResourceTypes.NA;
  }

  createGameObject(type: GameObjectType): ForgeGameObject | null {
    switch(type){
      case GameObjectType.CREATURE:
        return new ForgeCreature();
      case GameObjectType.CAMERA:
        return new ForgeCamera();
      case GameObjectType.DOOR:
        return new ForgeDoor();
      case GameObjectType.ENCOUNTER:
        return new ForgeEncounter();
      case GameObjectType.ITEM:
        return new ForgeItem();
      case GameObjectType.PLACEABLE:
        return new ForgePlaceable();
      case GameObjectType.SOUND:
        return new ForgeSound();
      case GameObjectType.STORE:
        return new ForgeStore();
      case GameObjectType.TRIGGER:
        return new ForgeTrigger();
      case GameObjectType.WAYPOINT:
        return new ForgeWaypoint();
      case GameObjectType.ROOM:
        return new ForgeRoom(this.selectedBlueprintResRef || 'room');
      default:
        console.error(`Unknown game object type: ${type}`);
        return null;
    }
  }

  editorFileUpdated(): void {
    const entryArea = this.module?.entryArea?.trim();
    this.setTabName(entryArea ? `${entryArea} · Module` : 'Module Editor');
  }

  bindProjectFiles(project: Project): void {
    this.setEditorFile(project.module_ifo);
    this.areFile = project.module_are;
    this.gitFile = project.module_git;
  }

  async loadFromProject(project: Project): Promise<boolean> {
    this.bindProjectFiles(project);
    const module = await TabModuleEditorState.FromProject(project);
    if(!module){
      return false;
    }
    this.module = module;
    this.editorFileUpdated();
    this.module.setContext(this.ui3DRenderer);
    await this.module.load();
    this.rebuildAreaHighlights();
    this.updateEntryMarker();
    await this.loadAreaPath();
    await this.loadAreaMapImage();
    this.focusCameraOnModuleEntry();
    this.resetUndoBaseline();
    this.savedState = this.undoBaseline;
    this.processEventListener('onModuleLoaded', [this.module]);
    await this.offerRecovery();
    return true;
  }

  /**
   * The area's path: the project's .pth, else the game's, else none. Its
   * points take their height from the floor under them (the file has none).
   */
  async loadAreaPath(): Promise<void> {
    const area = this.module?.area;
    if(!area){
      return;
    }
    const resref = area.getLayoutResRef();
    let buffer: Uint8Array | undefined;
    try{
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      if(ProjectFileSystem.hasRoot() && await ProjectFileSystem.exists(`${resref}.pth`)){
        buffer = await ProjectFileSystem.readFile(`${resref}.pth`);
      }
    }catch(e){
      console.warn('Failed to read the project path file', e);
    }
    if(!buffer?.length && resref){
      try{
        buffer = await KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.pth, resref);
      }catch{
        buffer = undefined;
      }
    }
    try{
      area.path = buffer?.length ? ForgeAreaPath.fromBuffer(buffer) : null;
    }catch(e){
      console.warn('Failed to read the area path', e);
      area.path = null;
    }
    this.placePathOnFloor();
    this.selectedPathPoint = -1;
    this.syncPathNodes();
  }

  /** Set each path point's height from the floor under it (the entry height where there is none). */
  private placePathOnFloor(points?: AreaPathPoint[]): void {
    const path = this.module?.area?.path;
    if(!path) return;
    for(const point of points ?? path.points){
      point.z = this.pathFloorZ(point.x, point.y, point.z);
    }
  }

  /** The floor under (x, y): the walkmesh nearest below `nearZ` (from the top when unknown). */
  private pathFloorZ(x: number, y: number, nearZ?: number): number {
    const from = nearZ !== undefined && nearZ !== 0 ? nearZ + 1.5 : 1000;
    return this.castFloorDown(x, y, from) ?? this.castFloorDown(x, y, 1000) ?? this.module?.entryZ ?? 0;
  }

  /**
   * Place the viewport camera behind Mod_Entry looking at the spawn point.
   */
  focusCameraOnModuleEntry(): void {
    if (!this.module || !this.ui3DRenderer?.camera) {
      return;
    }
    if (!this.ui3DRenderer.orbitControls) {
      this.pendingFocusEntry = true;
      return;
    }
    this.pendingFocusEntry = false;

    const entry = new Vector3(
      this.module.entryX,
      this.module.entryY,
      this.module.entryZ,
    );
    let facingX = this.module.entryDirectionX;
    let facingY = this.module.entryDirectionY;
    const facingLen = Math.hypot(facingX, facingY);
    if (facingLen < 1e-4) {
      facingX = 0;
      facingY = 1;
    } else {
      facingX /= facingLen;
      facingY /= facingLen;
    }

    // Back off along the facing only as far as the floor runs, so a narrow
    // corridor doesn't open with the camera behind a wall.
    const area = this.module.area;
    const down = new Raycaster();
    const floorAt = (x: number, y: number): number | null => {
      if(!area) return null;
      down.set(new Vector3(x, y, entry.z + 3), new Vector3(0, 0, -1));
      const hit = area.raycastWalkmeshes(down);
      return hit ? hit.point.z : null;
    };
    const distance = Math.max(1.5, entryCameraDistance(entry, { x: facingX, y: facingY }, 8, floorAt));
    const height = 2 + distance * 0.25;
    const camera = this.ui3DRenderer.camera;
    camera.up.set(0, 0, 1);
    camera.position.set(
      entry.x - facingX * distance,
      entry.y - facingY * distance,
      entry.z + height,
    );
    // Aim at chest height so a close camera looks along the room, not at the floor.
    const target = new Vector3(entry.x, entry.y, entry.z + 1);
    camera.lookAt(target);
    this.ui3DRenderer.orbitControls.target.copy(target);
    this.ui3DRenderer.orbitControls.update();
  }

  updateEntryMarker(): void {
    if(!this.module || !this.entryMarker){
      return;
    }
    this.entryMarker.position.set(this.module.entryX, this.module.entryY, this.module.entryZ);
    this.entryMarker.rotation.z = Math.atan2(this.module.entryDirectionY, this.module.entryDirectionX);
    this.entryMarker.visible = this.isSceneLayerVisible('entry');
  }

  setEntryFromSelection(): void {
    if(!this.module){
      return;
    }
    const source = this.selectedGameObject;
    if(!source){
      return;
    }
    this.module.entryX = source.position.x;
    this.module.entryY = source.position.y;
    this.module.entryZ = source.position.z;
    if(source instanceof ForgeWaypoint){
      const yaw = source.rotation?.z ?? 0;
      this.module.entryDirectionX = Math.cos(yaw);
      this.module.entryDirectionY = Math.sin(yaw);
    }else{
      this.module.entryDirectionX = Math.cos(source.rotation.z);
      this.module.entryDirectionY = Math.sin(source.rotation.z);
    }
    this.updateEntryMarker();
  }

  setEntryFromCamera(): void {
    if(!this.module || !this.ui3DRenderer?.camera){
      return;
    }
    const cam = this.ui3DRenderer.camera;
    this.module.entryX = cam.position.x;
    this.module.entryY = cam.position.y;
    this.module.entryZ = cam.position.z;
    const forward = new Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const len = Math.hypot(forward.x, forward.y) || 1;
    this.module.entryDirectionX = forward.x / len;
    this.module.entryDirectionY = forward.y / len;
    this.updateEntryMarker();
  }

  /**
   * Frame the current selection (or entry marker). With nothing selected, frames the walkable area
   * (room walkmeshes), falling back to the whole scene.
   */
  focusSelection(): boolean {
    const targets = this.selectedGameObjects.length
      ? this.selectedGameObjects
      : (this.selectedGameObject ? [this.selectedGameObject] : []);
    if(targets.length){
      return this.ui3DRenderer.frameObjects(targets.map((o) => o.container));
    }
    if(this.selectedEntryPoint){
      return this.ui3DRenderer.frameObjects([this.entryMarker]);
    }
    // Frames the walkable area (sceneBoundsProvider), else the whole scene.
    this.ui3DRenderer.frameAll();
    return true;
  }

  focusEntryMarker(): void {
    if(!this.module || !this.entryMarker){
      return;
    }
    this.updateEntryMarker();
    this.selectedEntryPoint = true;
    this.selectGameObject(undefined);
    this.setControlMode(TabModuleEditorControlMode.TRANSFORM_CONTROL);
    this.ui3DRenderer.transformControls.detach();
    this.ui3DRenderer.transformControls.attach(this.entryMarker);
    this.ui3DRenderer.frameObjects([this.entryMarker]);
  }

  /** Unique GIT tag for waypoints (max 16/32 chars used elsewhere — keep ≤32). */
  private allocateUniqueWaypointTag(base: string): string {
    const root = String(base || 'waypoint').trim() || 'waypoint';
    const existing = new Set(
      (this.module?.area?.waypoints || []).map((wp) => String(wp.tag || '').trim().toLowerCase()).filter(Boolean),
    );
    if(!existing.has(root.toLowerCase())){
      return root.slice(0, 32);
    }
    for(let i = 2; i < 1000; i++){
      const suffix = `_${i}`;
      const next = `${root.slice(0, Math.max(1, 32 - suffix.length))}${suffix}`;
      if(!existing.has(next.toLowerCase())){
        return next;
      }
    }
    return `${root.slice(0, 28)}_${Date.now() % 10000}`.slice(0, 32);
  }

  /**
   * Place a waypoint at Mod_Entry. If a waypoint is selected, clone its fields;
   * otherwise create a blank waypoint instance.
   */
  placeWaypointAtEntry(): ForgeWaypoint | undefined {
    if(!this.module?.area){
      return undefined;
    }
    const source = this.selectedGameObject instanceof ForgeWaypoint
      ? this.selectedGameObject
      : undefined;

    let wp: ForgeWaypoint | undefined;
    if(source){
      const clone = this.cloneGameObject(source, { select: false });
      if(!(clone instanceof ForgeWaypoint)){
        return undefined;
      }
      wp = clone;
      wp.tag = this.allocateUniqueWaypointTag(String(source.tag || 'waypoint'));
    }else{
      const created = this.createGameObject(GameObjectType.WAYPOINT);
      if(!(created instanceof ForgeWaypoint)){
        return undefined;
      }
      wp = created;
      wp.tag = this.allocateUniqueWaypointTag('entry');
      this.module.area.attachObject(wp);
      void (async () => {
        try{
          await wp!.load();
        }catch(e){
          console.warn('placeWaypointAtEntry: failed to load waypoint', e);
        }
      })();
    }

    wp.position.set(this.module.entryX, this.module.entryY, this.module.entryZ);
    wp.rotation.z = Math.atan2(this.module.entryDirectionY, this.module.entryDirectionX);
    wp.container.updateMatrixWorld(true);
    this.selectGameObject(wp);
    this.updateFile({ label: 'Clone Waypoint at Module Entry' });
    return wp;
  }

  /**
   * A waypoint for arriving through a transition: beside the door or
   * trigger, on floor, on the side toward the module entry, facing away from
   * it. Another module's transition back names its tag.
   */
  /**
   * Point a GIT camera the way the viewport looks: its lens goes where the
   * viewport camera is, with the same heading, tilt and field of view.
   */
  matchCameraToView(camera: ForgeCamera): boolean {
    const view = this.ui3DRenderer?.camera;
    if(!view || !camera.perspectiveCamera) return false;
    view.updateWorldMatrix(true, false);
    const eye = new Vector3();
    const dir = new Vector3();
    view.getWorldPosition(eye);
    view.getWorldDirection(dir);
    // A GIT camera looks along +Y turned by its yaw, tilted up from straight down by its pitch.
    camera.pitch = MathUtils.radToDeg(Math.acos(MathUtils.clamp(-dir.z, -1, 1)));
    camera.rotation.reorder('YZX');
    camera.rotation.x = MathUtils.degToRad(camera.pitch);
    camera.rotation.z = Math.atan2(-dir.x, dir.y);
    camera.syncAuthoredFieldsFromDisplayPose();
    const fov = Number((view as any).fov);
    if(Number.isFinite(fov) && fov > 1) camera.fov = Math.round(fov * 10) / 10;
    // The lens sits Height above the camera's origin, turned with it; move the origin so the lens lands on the eye.
    camera.container.updateWorldMatrix(true, true);
    const lens = new Vector3();
    camera.perspectiveCamera.getWorldPosition(lens);
    camera.position.add(eye.sub(lens));
    camera.container.updateWorldMatrix(true, true);
    camera.updateBoundingBox();
    this.updateFile({ label: `Match ${camera.getEditorName()} to View` });
    return true;
  }

  /** Put the viewport where a GIT camera is, looking the way it looks. */
  viewThroughCamera(camera: ForgeCamera): boolean {
    const view = this.ui3DRenderer?.camera;
    const controls = this.ui3DRenderer?.orbitControls;
    if(!view || !camera.perspectiveCamera) return false;
    camera.container.updateWorldMatrix(true, true);
    const eye = new Vector3();
    const dir = new Vector3();
    camera.perspectiveCamera.getWorldPosition(eye);
    camera.perspectiveCamera.getWorldDirection(dir);
    const target = eye.clone().addScaledVector(dir, 5);
    view.up.set(0, 0, 1);
    view.position.copy(eye);
    view.lookAt(target);
    if(controls){
      controls.target.copy(target);
      controls.update();
    }
    return true;
  }

  /** Light the viewport with the editor's lighting, or the area's by day or night. */
  setAreaLookMode(mode: AreaLookMode): void {
    this.areaLookMode = mode;
    this.processEventListener('onAreaLookChanged', [mode]);
  }

  addArrivalWaypoint(source: ForgeGameObject): ForgeWaypoint | undefined {
    const area = this.module?.area;
    if(!area) return undefined;
    const created = this.createGameObject(GameObjectType.WAYPOINT);
    if(!(created instanceof ForgeWaypoint)) return undefined;
    const wp = created;
    // The stock waypoint blueprint both games ship.
    wp.templateResRef = 'sw_waypoint001';
    const from = String((source as any).linkedToModule || '').trim().toLowerCase();
    wp.tag = this.allocateUniqueWaypointTag(from ? `from_${from}` : `from_${String((source as any).tag || 'transition').toLowerCase()}`);
    // A trigger's points are relative to its position.
    let cx = source.position.x, cy = source.position.y;
    const vertices: Vector3[] | undefined = (source as any).vertices;
    if(Array.isArray(vertices) && vertices.length){
      const cos = Math.cos(source.rotation.z), sin = Math.sin(source.rotation.z);
      let sx = 0, sy = 0;
      for(const v of vertices){
        sx += v.x * cos - v.y * sin;
        sy += v.x * sin + v.y * cos;
      }
      cx += sx / vertices.length;
      cy += sy / vertices.length;
    }
    const entry = { x: this.module!.entryX, y: this.module!.entryY };
    let best: { x: number; y: number; z: number; angle: number } | undefined;
    let bestDistance = Infinity;
    for(let k = 0; k < 16; k++){
      const angle = (k / 16) * Math.PI * 2;
      const x = cx + Math.cos(angle) * 2.5, y = cy + Math.sin(angle) * 2.5;
      const z = this.castFloorDown(x, y, source.position.z + 3);
      if(z === null) continue;
      const distance = Math.hypot(x - entry.x, y - entry.y);
      if(distance < bestDistance){
        bestDistance = distance;
        best = { x, y, z, angle };
      }
    }
    wp.position.set(best?.x ?? cx, best?.y ?? cy, best?.z ?? source.position.z);
    wp.rotation.z = best?.angle ?? 0;
    area.attachObject(wp);
    void wp.load().catch((e) => console.warn('addArrivalWaypoint: failed to load waypoint', e));
    wp.container.updateMatrixWorld(true);
    this.selectGameObject(wp);
    this.updateFile({ label: `Add Arrival Waypoint ${wp.tag}` });
    return wp;
  }

  // --- Area path (.pth) editing ---------------------------------------------

  /** The selected path point (Path tool), or -1. */
  selectedPathPoint = -1;
  /** Where a left press started in the Path tool, to tell a click from a camera drag. */
  #pathPress: { x: number; y: number; onGizmo: boolean } | null = null;

  /** Path points are picked within this many CSS pixels of the cursor. */
  static readonly PATH_PICK_RADIUS = 12;

  /** The area's path, creating an empty one when it has none. */
  ensureAreaPath(): ForgeAreaPath | null {
    const area = this.module?.area;
    if(!area) return null;
    if(!area.path) area.path = new ForgeAreaPath();
    return area.path;
  }

  /** Start the Path tool, making the area a path first when it has none. */
  editAreaPath(): void {
    if(!this.module?.area) return;
    const created = !this.module.area.path;
    this.ensureAreaPath();
    if(created){
      this.syncPathNodes();
      this.updateFile({ label: 'Create Path' });
    }
    if(!this.isSceneLayerVisible('paths')) this.setSceneLayerVisible('paths', true);
    this.setControlMode(TabModuleEditorControlMode.PATH_EDIT);
  }

  /** What the last path generation did, shown in the Path tool until it is left. */
  pathNotice = '';

  /** The walkable floor of every room walkmesh, in area space. */
  private walkableFloorTriangles(): PathFloorTriangle[] {
    const triangles: PathFloorTriangle[] = [];
    const v = new Vector3();
    for(const room of this.module?.area?.getWalkmeshRooms() ?? []){
      const wok = room.walkmesh;
      if(!wok) continue;
      const matrix = room.walkmeshWorldMatrix();
      const at = (index: number): AreaPathPoint => {
        v.copy(wok.vertices[index]).applyMatrix4(matrix);
        return { x: v.x, y: v.y, z: v.z };
      };
      for(const face of wok.walkableFaces){
        triangles.push({ a: at(face.a), b: at(face.b), c: at(face.c) });
      }
    }
    return triangles;
  }

  /**
   * Replace the area's path with one built from its room walkmeshes: a point
   * off each corner the floor turns around, linked to those it can see.
   * One undo step; the Path tool opens on the result.
   */
  generateAreaPathFromWalkmesh(): boolean {
    const area = this.module?.area;
    if(!area) return false;
    const triangles = this.walkableFloorTriangles();
    if(!triangles.length){
      this.pathNotice = 'No room walkmeshes are loaded, so there is no floor to build a path on.';
      this.editAreaPath();
      this.processEventListener('onPathChanged', [this.selectedPathPoint]);
      return false;
    }
    // Only floor someone can get to needs a path: the spawn point and
    // everything placed in the area mark where that is.
    const occupied = [
      { x: this.module.entryX, y: this.module.entryY, z: this.module.entryZ },
      ...[
        ...(area.creatures || []),
        ...(area.doors || []),
        ...(area.placeables || []),
        ...(area.waypoints || []),
        ...(area.triggers || []),
        ...(area.encounters || []),
        ...(area.stores || []),
      ].map((object) => ({ x: object.position.x, y: object.position.y, z: object.position.z })),
    ];
    const { path } = generateAreaPath(triangles, { occupied });
    const had = area.path?.points.length ?? 0;
    area.path = path;
    this.selectedPathPoint = -1;
    this.ui3DRenderer?.transformControls?.detach();
    this.placePathOnFloor();
    this.syncPathNodes();
    this.updateFile({ label: 'Generate Path' });
    this.pathNotice = path.points.length
      ? `Generated ${path.points.length} points and ${path.links.length} links from the walkmesh${had ? ` (replacing ${had} points; undo brings them back)` : ''}.`
      : 'No floor wide enough to walk was found near the spawn point or placed objects, so the path is empty.';
    this.editAreaPath();
    this.processEventListener('onPathChanged', [this.selectedPathPoint]);
    return true;
  }

  /** The area map's texture name: lbl_map and the area's name, as the game looks it up. */
  areaMapResRef(): string {
    return `lbl_map${this.module?.area?.getLayoutResRef() ?? ''}`.toLowerCase();
  }

  /** The project's map image for the area, when it has one (the game's own maps stay in the game). */
  async loadAreaMapImage(): Promise<void> {
    const area = this.module?.area;
    if(!area) return;
    area.mapImage = undefined;
    try{
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      const file = `${this.areaMapResRef()}.tga`;
      if(ProjectFileSystem.hasRoot() && await ProjectFileSystem.exists(file)){
        area.mapImage = await ProjectFileSystem.readFile(file);
      }
    }catch(e){
      console.warn('Failed to read the project map image', e);
    }
  }

  /** What the last map generation did, for the Area inspector. */
  mapNotice = '';

  /**
   * Draw the in-game map from the walkmesh and set the ARE map fields to
   * match. `northAxis` turns the map (0: +Y up, 1: -Y, 2: -X, 3: +X); omitted, the
   * area is turned on its side when that shows it larger.
   */
  /** How far above the highest floor the map's picture of the rooms is cut: ceilings and roofs go, walls stay. */
  static readonly MAP_CUT_ABOVE_FLOOR = 2;

  /**
   * A picture of the area's rooms straight down, for the map to lay its
   * floor plan over: only the rooms, all of them (whatever the viewport
   * hides), cut above the floor. Null without the GPU view.
   */
  private async captureRoomsForMap(shot: AreaMapShot, triangles: PathFloorTriangle[]): Promise<AreaMapBackdrop | null> {
    const renderer = this.ui3DRenderer;
    const view = renderer?.gpuView;
    const rooms = this.module?.area?.rooms ?? [];
    if(!renderer || !view || !rooms.length) return null;
    let top = -Infinity, bottom = Infinity;
    for(const t of triangles){
      for(const p of [t.a, t.b, t.c]){
        top = Math.max(top, p.z);
        bottom = Math.min(bottom, p.z);
      }
    }
    const shown: { node: { visible: boolean }; visible: boolean }[] = [];
    const show = (node: { visible: boolean } | undefined | null, visible: boolean) => {
      if(!node || node.visible === visible) return;
      shown.push({ node, visible: node.visible });
      node.visible = visible;
    };
    // Down the line of groups from the scene to the rooms, everything beside it is hidden.
    const roomGroup = renderer.group.rooms;
    const line = new Set<unknown>();
    for(let node: { parent?: unknown } | null | undefined = roomGroup; node; node = node.parent as { parent?: unknown } | null) line.add(node);
    const hideBeside = (parent: { children: { visible: boolean; children: unknown[] }[] }) => {
      for(const child of parent.children){
        if(child === (roomGroup as unknown)) continue;
        if(line.has(child)){
          show(child, true);
          hideBeside(child as unknown as Parameters<typeof hideBeside>[0]);
        }else{
          show(child, false);
        }
      }
    };
    hideBeside(renderer.scene as unknown as Parameters<typeof hideBeside>[0]);
    show(roomGroup, true);
    for(const room of rooms){
      show(room.container, true);
      room.applyEditorWalkmeshVisibility(false);
    }
    try{
      const pixels = await view.captureTopDown({
        center: shot.center,
        right: shot.right,
        up: shot.up,
        widthMetres: shot.widthMetres,
        heightMetres: shot.heightMetres,
        cutZ: top + TabModuleEditorState.MAP_CUT_ABOVE_FLOOR,
        bottomZ: bottom - 20,
        pixelWidth: shot.pixelWidth,
        pixelHeight: shot.pixelHeight,
      });
      return pixels ? { width: shot.pixelWidth, height: shot.pixelHeight, rgba: pixels } : null;
    }catch(e){
      console.warn("Couldn't take the rooms' picture for the map", e);
      return null;
    }finally{
      for(let i = shown.length - 1; i >= 0; i--) shown[i].node.visible = shown[i].visible;
      for(const room of rooms) room.applyEditorWalkmeshVisibility();
      renderer.noteInteraction?.();
    }
  }

  async generateAreaMapFromWalkmesh(northAxis?: number): Promise<boolean> {
    const area = this.module?.area;
    if(!area) return false;
    const triangles = this.walkableFloorTriangles();
    if(!triangles.length){
      this.mapNotice = 'No room walkmeshes are loaded, so there is no floor to draw.';
      this.processEventListener('onObjectsEdited', []);
      return false;
    }
    // Doors that lead out of the area are marked, as on the shipped maps.
    const markers = (area.doors || [])
      .filter((door) => !!door.linkedTo || !!door.linkedToFlags)
      .map((door) => ({ x: door.position.x, y: door.position.y, angle: door.rotation.z, length: 2.5 }));
    const game = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL ? 'tsl' : 'kotor';
    const shot = areaMapShot(triangles, { game, northAxis, markers });
    const backdrop = shot ? await this.captureRoomsForMap(shot, triangles) : null;
    if(this.module?.area !== area) return false;
    const result = generateAreaMap(triangles, { game, northAxis: shot?.northAxis ?? northAxis, markers, backdrop: backdrop ?? undefined });
    if(!result) return false;
    const map = area.areaMap;
    Object.assign(map, result.calibration);
    if(!map.mapResX) map.setResX(30);
    if(!map.mapZoom) map.mapZoom = 1;
    area.mapImage = encodeTga(result.width, result.height, result.rgba);
    this.updateFile({ label: 'Generate Map' });
    const axis = ['+Y', '−Y', '−X', '+X'][result.calibration.northAxis];
    this.mapNotice = `Drew ${this.areaMapResRef()}.tga from ${backdrop ? 'a picture of the rooms under ' : ''}${triangles.length} floor triangles, ${axis} up${markers.length ? `, with ${markers.length} exit${markers.length === 1 ? '' : 's'} marked` : ''}. Save to write it to the project.`;
    return true;
  }

  /** One node per path point, at the point: the handle the gizmo moves and the marker draws at. */
  syncPathNodes(): void {
    const points = this.module?.area?.path?.points ?? [];
    const group = this.pathOverlayGroup;
    while(group.children.length > points.length){
      group.children[group.children.length - 1].removeFromParent();
    }
    while(group.children.length < points.length){
      const node = new KotOR.Gpu.Node();
      node.userData.pathPoint = true;
      group.add(node);
    }
    points.forEach((point, index) => {
      const node = group.children[index];
      node.name = `pth-point-${index}`;
      node.userData.pathPointIndex = index;
      node.position.set(point.x, point.y, point.z);
      node.updateMatrixWorld(true);
    });
    this.ui3DRenderer?.noteInteraction?.();
  }

  /** Select a path point (-1 for none); the Path tool puts the move handle on it. */
  selectPathPoint(index: number): void {
    const path = this.module?.area?.path;
    this.selectedPathPoint = path && index >= 0 && index < path.points.length ? index : -1;
    const controls = this.ui3DRenderer?.transformControls;
    if(controls && this.controlMode === TabModuleEditorControlMode.PATH_EDIT){
      controls.detach();
      const node = this.pathOverlayGroup.children[this.selectedPathPoint];
      if(node){
        controls.mode = 'translate';
        controls.showX = true;
        controls.showY = true;
        controls.showZ = false;
        controls.attach(node);
      }
    }
    this.processEventListener('onPathChanged', [this.selectedPathPoint]);
  }

  /** The path point drawn within PATH_PICK_RADIUS of a point on the page (nearest first), or -1. */
  pathPointAt(clientX: number, clientY: number): number {
    const points = this.module?.area?.path?.points;
    const canvas = this.ui3DRenderer?.canvas;
    const camera = this.ui3DRenderer?.currentCamera ?? this.ui3DRenderer?.camera;
    if(!points?.length || !canvas || !camera || !this.isSceneLayerVisible('paths')) return -1;
    const rect = canvas.getBoundingClientRect();
    const v = new Vector3();
    let best = -1;
    let bestDistance = TabModuleEditorState.PATH_PICK_RADIUS;
    points.forEach((point, index) => {
      v.set(point.x, point.y, point.z + PATH_POINT_LIFT).project(camera);
      if(v.z < -1 || v.z > 1) return;
      const x = rect.left + (v.x + 1) / 2 * rect.width;
      const y = rect.top + (1 - v.y) / 2 * rect.height;
      const distance = Math.hypot(x - clientX, y - clientY);
      if(distance <= bestDistance){
        bestDistance = distance;
        best = index;
      }
    });
    return best;
  }

  /** Add a point on the floor at `at`, linked to the selected point unless `linked` is false; selects it. */
  addPathPoint(at: Vector3, linked: boolean = true): number {
    const path = this.ensureAreaPath();
    if(!path) return -1;
    const from = linked ? this.selectedPathPoint : -1;
    const index = path.addPoint({ x: at.x, y: at.y, z: at.z }, from >= 0 ? from : undefined);
    this.syncPathNodes();
    this.updateFile({ label: from >= 0 ? 'Add Linked Path Point' : 'Add Path Point' });
    this.selectPathPoint(index);
    return index;
  }

  /** Link two path points, or unlink them when they are linked. */
  togglePathLink(a: number, b: number): void {
    const path = this.module?.area?.path;
    if(!path || a === b || !path.points[a] || !path.points[b]) return;
    const linked = path.isLinked(a, b);
    if(linked) path.unlink(a, b);
    else path.link(a, b);
    this.updateFile({ label: linked ? 'Unlink Path Points' : 'Link Path Points' });
    this.processEventListener('onPathChanged', [this.selectedPathPoint]);
  }

  /** Delete the selected path point and its links; the point before it is selected next. */
  deleteSelectedPathPoint(): void {
    const path = this.module?.area?.path;
    const index = this.selectedPathPoint;
    if(!path || !path.removePoint(index)) return;
    this.syncPathNodes();
    this.updateFile({ label: 'Delete Path Point' });
    this.selectPathPoint(path.points.length ? Math.max(0, index - 1) : -1);
  }

  /** The selected path point follows its node (the gizmo moved it in X and Y), kept on the floor. */
  private syncSelectedPathPointFromNode(): void {
    const point = this.module?.area?.path?.points[this.selectedPathPoint];
    const node = this.pathOverlayGroup.children[this.selectedPathPoint];
    if(!point || !node) return;
    point.x = node.position.x;
    point.y = node.position.y;
    point.z = this.pathFloorZ(point.x, point.y, point.z);
    node.position.z = point.z;
    node.updateMatrixWorld(true);
    this.updateFile({ coalesceKey: 'path-point' });
  }

  /** Path tool, left press: note where, so the release can tell a click from a camera drag. */
  private onPathMouseDown(event: MouseEvent): void {
    const controls = this.ui3DRenderer.transformControls;
    this.#pathPress = { x: event.clientX, y: event.clientY, onGizmo: !!(controls?.object && controls.axis) };
  }

  /**
   * Path tool, left click: a point selects it (Shift links or unlinks it with
   * the selected one); the floor adds a point linked to the selected one
   * (Ctrl adds it on its own); anywhere else clears the selection.
   */
  private onPathMouseUp(event: MouseEvent): void {
    const press = this.#pathPress;
    this.#pathPress = null;
    if(!press || press.onGizmo || event.button !== 0 || event.target !== this.ui3DRenderer.canvas) return;
    if(Math.hypot(event.clientX - press.x, event.clientY - press.y) > 4) return;
    const hit = this.pathPointAt(event.clientX, event.clientY);
    if(hit >= 0){
      if(event.shiftKey && this.selectedPathPoint >= 0 && hit !== this.selectedPathPoint){
        this.togglePathLink(this.selectedPathPoint, hit);
      }else{
        this.selectPathPoint(hit);
      }
      return;
    }
    const floor = this.walkableFloorAt(event.clientX, event.clientY);
    if(floor){
      this.addPathPoint(floor, !event.ctrlKey);
    }else{
      this.selectPathPoint(-1);
    }
  }

  /** The surface material the walkmesh brush paints (a surfacemat.2da row). */
  paintWalkIndex = -1;
  #paintStroke: { changed: boolean } | null = null;
  #paintHover: { room: ForgeRoom; faceIndex: number } | null = null;

  setPaintWalkIndex(walkIndex: number): void {
    this.paintWalkIndex = walkIndex | 0;
    this.processEventListener('onPaintMaterialChange', [this.paintWalkIndex]);
  }

  /** The room walkmesh face under a point on the page, whatever its material, or null. */
  walkmeshFaceAt(clientX: number, clientY: number): { room: ForgeRoom; faceIndex: number } | null {
    const canvas = this.ui3DRenderer?.canvas;
    if(!canvas || !this.module?.area) return null;
    const rect = canvas.getBoundingClientRect();
    if(!rect.width || !rect.height) return null;
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = this.ui3DRenderer.raycaster;
    raycaster.setFromCamera(ndc, this.ui3DRenderer.currentCamera ?? this.ui3DRenderer.camera);
    let best: { room: ForgeRoom; faceIndex: number; distance: number } | null = null;
    for(const room of this.module.area.rooms){
      const hit = room.raycastWalkmesh(raycaster);
      if(!hit || (best && hit.distance >= best.distance)) continue;
      const faceIndex = typeof hit.faceIndex === 'number' ? hit.faceIndex : -1;
      if(faceIndex >= 0) best = { room, faceIndex, distance: hit.distance };
    }
    return best ? { room: best.room, faceIndex: best.faceIndex } : null;
  }

  /** Outline the face the brush is over. */
  private setPaintHover(target: { room: ForgeRoom; faceIndex: number } | null): void {
    const before = this.#paintHover;
    if(before && (before.room !== target?.room || before.faceIndex !== target?.faceIndex)){
      before.room.walkmeshHighlightFace = -1;
    }
    this.#paintHover = target;
    if(target) target.room.walkmeshHighlightFace = target.faceIndex;
  }

  /**
   * Walkmesh brush, left click: paint the face under the cursor; drag paints
   * each face crossed. Ctrl+click takes the material of the face clicked.
   */
  private onPaintMouseDown(event: MouseEvent): void {
    if(event.target !== this.ui3DRenderer.canvas || event.altKey) return;
    const target = this.walkmeshFaceAt(event.clientX, event.clientY);
    if(event.ctrlKey || event.metaKey){
      const face = target?.room.walkmesh?.faces[target.faceIndex];
      if(face) this.setPaintWalkIndex(face.walkIndex);
      return;
    }
    this.#paintStroke = { changed: false };
    if(target) this.paintFace(target);
  }

  private onPaintMouseMove(event: MouseEvent): void {
    const target = event.target === this.ui3DRenderer.canvas ? this.walkmeshFaceAt(event.clientX, event.clientY) : null;
    this.setPaintHover(target);
    if(this.#paintStroke && (event.buttons & 1) && target) this.paintFace(target);
  }

  private paintFace(target: { room: ForgeRoom; faceIndex: number }): void {
    const wok = target.room.walkmesh;
    const face = wok?.faces[target.faceIndex];
    if(!wok || !face || this.paintWalkIndex < 0 || face.walkIndex === this.paintWalkIndex) return;
    wok.setFaceWalkIndex(target.faceIndex, this.paintWalkIndex);
    target.room.walkmeshEdited = true;
    this.module?.area?.invalidateWalkmeshCache();
    if(this.#paintStroke) this.#paintStroke.changed = true;
  }

  /** A stroke that changed something is one undo step. */
  private endPaintStroke(): void {
    const stroke = this.#paintStroke;
    this.#paintStroke = null;
    if(stroke?.changed){
      this.updateFile({ label: 'Paint Walkmesh' });
      this.processEventListener('onWalkmeshPainted', []);
    }
  }

  /** Room models turned here, and those the project holds, by room name. */
  private roomModelBuffers(): ModuleEditorSnapshot['models'] {
    const out: NonNullable<ModuleEditorSnapshot['models']> = {};
    for(const room of this.module?.area?.rooms ?? []){
      const name = String(room.roomName || '').toLowerCase();
      const files = room.modelBuffers();
      if(name && files && !out[name]) out[name] = files;
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** Room walkmeshes painted or moved here, and those the project holds, as written to disk. */
  private roomWalkmeshBuffers(): Record<string, Uint8Array> | undefined {
    const out: Record<string, Uint8Array> = {};
    for(const room of this.module?.area?.rooms ?? []){
      if(!room.walkmesh || !(room.walkmeshEdited || room.walkmeshFromProject)) continue;
      const name = String(room.roomName || '').toLowerCase();
      if(!name || out[name]) continue;
      try{
        const buffer = room.walkmeshBuffer();
        if(buffer) out[name] = buffer;
      }catch(e){
        console.error(`Failed to write the walkmesh ${name}.wok`, e);
      }
    }
    return Object.keys(out).length ? out : undefined;
  }

  /** The walkable floor under a point on the page (walls and other unwalkable faces are looked through), or null. */
  walkableFloorAt(clientX: number, clientY: number): Vector3 | null {
    const canvas = this.ui3DRenderer?.canvas;
    if(!canvas || !this.module?.area) return null;
    const rect = canvas.getBoundingClientRect();
    if(!rect.width || !rect.height) return null;
    const ndc = new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const raycaster = this.ui3DRenderer.raycaster;
    raycaster.setFromCamera(ndc, this.ui3DRenderer.currentCamera ?? this.ui3DRenderer.camera);
    const hit = this.module.area.raycastWalkmeshes(raycaster, (face) => !!face.walk && face.normal.z > 0.3);
    return hit?.point ? hit.point.clone() : null;
  }

  /**
   * Room doorways: green where one opens into the room beyond, red where
   * there is nothing there and it is walled off. All of them while the
   * walkmesh layer is on, else those of the selected rooms.
   */
  private drawRoomDoorways(lines: KotOR.LineBuilder): void {
    const area = this.module?.area;
    const links = area?.roomLinks;
    if(!area || !links?.doorways.length || this.tabMode === ModuleEditorTabMode.PREVIEW) return;
    const all = this.isObjectTypeVisible(ObjectType.WALKMESH);
    const selected = new Set<number>();
    for(const object of this.selectedGameObjects.length ? this.selectedGameObjects : [this.selectedGameObject]){
      if(object instanceof ForgeRoom) selected.add(area.rooms.indexOf(object));
    }
    if(!all && !selected.size) return;
    for(const doorway of links.doorways){
      if(!all && !selected.has(doorway.room)) continue;
      if(!area.rooms[doorway.room]?.walkmesh) continue;
      const color = doorway.joins >= 0 ? DOORWAY_JOINED_COLOR : DOORWAY_OPEN_COLOR;
      const { start: a, end: b } = doorway;
      lines.segment(a.x, a.y, a.z + DOORWAY_LIFT, b.x, b.y, b.z + DOORWAY_LIFT, color);
      lines.segment(a.x, a.y, a.z + 0.02, a.x, a.y, a.z + DOORWAY_LIFT * 3, color);
      lines.segment(b.x, b.y, b.z + 0.02, b.x, b.y, b.z + DOORWAY_LIFT * 3, color);
    }
  }

  /** The path's links as lines, brighter where they touch the selected point. */
  private drawPathLinks(lines: KotOR.LineBuilder): void {
    const path = this.module?.area?.path;
    if(!path?.links.length || !this.pathOverlayGroup.parent || !this.pathOverlayGroup.visible) return;
    const editing = this.controlMode === TabModuleEditorControlMode.PATH_EDIT;
    for(const [a, b] of path.links){
      const p = path.points[a];
      const q = path.points[b];
      if(!p || !q) continue;
      const hot = editing && (a === this.selectedPathPoint || b === this.selectedPathPoint);
      lines.segment(p.x, p.y, p.z + PATH_POINT_LIFT, q.x, q.y, q.z + PATH_POINT_LIFT,
        hot ? PATH_LINK_SELECTED_COLOR : editing ? PATH_LINK_COLOR : PATH_LINK_IDLE_COLOR);
    }
  }

  /** Open the area's.pth in the path editor (creates tab; deep editing stays there). */
  async openAreaPath(): Promise<void> {
    const area = this.module?.area;
    if(!area){
      return;
    }
    const resref = area.getLayoutResRef();
    const filename = `${resref}.pth`;
    const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
    const { TabPTHEditorState } = await import("@apps/forge/states/tabs/TabPTHEditorState");
    const { ForgeState } = await import("@apps/forge/states/ForgeState");
    const { EditorFile } = await import("@apps/forge/EditorFile");
    const { ResourceTypes } = await import("@core/resource/ResourceTypes");

    if(await ProjectFileSystem.exists(filename)){
      const editorFile = await ProjectFileSystem.openEditorFile(filename);
      ForgeState.tabManager.addTab(new TabPTHEditorState({ editorFile }));
      return;
    }

    ForgeState.tabManager.addTab(new TabPTHEditorState({
      editorFile: new EditorFile({ resref, reskey: ResourceTypes.pth }),
    }));
  }

  /** Open a room walkmesh (.wok) for the selected room or first area room. */
  async openAreaWalkmesh(): Promise<void> {
    const area = this.module?.area;
    if (!area) {
      return;
    }
    const room = this.selectedGameObject instanceof ForgeRoom
      ? this.selectedGameObject
      : area.rooms?.[0];
    const resref = (room?.roomName || area.getLayoutResRef() || "").toLowerCase();
    if (!resref) {
      return;
    }
    const filename = `${resref}.wok`;
    const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
    const { TabWOKEditorState } = await import("@apps/forge/states/tabs/TabWOKEditorState");
    const { ForgeState } = await import("@apps/forge/states/ForgeState");
    const { EditorFile } = await import("@apps/forge/EditorFile");
    const { ResourceTypes } = await import("@core/resource/ResourceTypes");

    if (await ProjectFileSystem.exists(filename)) {
      const editorFile = await ProjectFileSystem.openEditorFile(filename);
      ForgeState.tabManager.addTab(new TabWOKEditorState({ editorFile }));
      return;
    }

    ForgeState.tabManager.addTab(new TabWOKEditorState({
      editorFile: new EditorFile({ resref, reskey: ResourceTypes.wok }),
    }));
  }

  /** The module the room browser last added a room from. */
  private lastRoomBrowserModule: string | undefined;

  /** Pick a room from any module (or by its model name) to add to the area. */
  openAddRoomBrowser(): void {
    const area = this.module?.area;
    if(!area) return;
    const byName = () => openResRefBrowser('mdl', (resref) => { void this.addRoom(resref); });
    if(!ForgeState.hasGameData){
      byName();
      return;
    }
    const modal = new ModalRoomBrowserState({
      module: this.lastRoomBrowserModule ?? (area.rooms[0]?.roomName.match(/^[a-z0-9]+?(?=_)/i)?.[0] ?? undefined),
      onSelect: (room) => {
        this.lastRoomBrowserModule = room.module;
        void this.addRoomFromCatalog(room);
      },
      onByName: byName,
    });
    modal.attachToModalManager(ForgeState.modalManager);
    modal.open();
  }

  /**
   * Add a room from another module: placed where that module's layout puts
   * it (where its walkmesh already is), then moved beside this area so it can
   * be dragged into place.
   */
  async addRoomFromCatalog(entry: CatalogRoom): Promise<void> {
    const area = this.module?.area;
    if(!area) return;
    const others = new Box3();
    for(const room of area.rooms) room.expandByWalkmesh(others);
    const room = await this.addRoom(entry.name, entry.position, (room) => {
      const own = new Box3();
      if(others.isEmpty() || !room.expandByWalkmesh(own) || own.isEmpty()) return;
      const ownCenter = own.getCenter(new Vector3());
      const othersCenter = others.getCenter(new Vector3());
      room.position.x += (others.max.x + 4) - own.min.x;
      room.position.y += othersCenter.y - ownCenter.y;
      room.position.z += others.min.z - own.min.z;
    }, entry);
    if(!room) return;
    this.focusSelection();
  }

  /**
   * Rooms copied here, by name, and the room each was copied from: recorded
   * with the project when it is saved (see roomSources).
   */
  private roomCopies = new Map<string, string>();

  /** The prefix the area's room copies are named with: the area's own name. */
  private roomCopyPrefix(): string {
    const area = this.module?.area;
    return String(area?.getLayoutResRef?.() || area?.rooms[0]?.roomName.match(/^[a-z0-9]+?(?=_)/i)?.[0] || 'room').toLowerCase();
  }

  /** A free name for a copy of `source`: not a room in the area, the project or the game. */
  private async nextRoomCopyName(source: string): Promise<string> {
    const taken = await projectRoomModels();
    for(const room of this.module?.area?.rooms ?? []) taken.add(room.roomName.toLowerCase());
    for(const name of this.roomCopies.keys()) taken.add(name);
    return nextRoomName(this.roomCopyPrefix(), source, taken);
  }

  /**
   * Add a copy of a room to the area, under a name of its own so it never
   * stands in for the room it was copied from. `position` is where its
   * layout put it in the area it comes from: its walkmesh is already there,
   * so it goes there first and is moved from there. `sound` is its reverb
   * and ambient volume in that area, when known.
   */
  async addRoom(
    roomName: string,
    position?: { x: number; y: number; z: number },
    place?: (room: ForgeRoom) => void,
    sound?: { envAudio?: number; ambientScale?: number },
  ): Promise<ForgeRoom | undefined> {
    if(!this.module?.area || !roomName){
      return undefined;
    }
    const source = roomName.toLowerCase();
    const room = new ForgeRoom(await this.nextRoomCopyName(source));
    try{
      await room.copyFrom(source);
    }catch(e){
      notifyError(`Couldn't copy ${source}: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
    room.setAmbientScale(sound?.ambientScale ?? 1);
    room.setEnvAudio(sound?.envAudio ?? 0);
    if(position) room.position.set(position.x, position.y, position.z);
    if(!this.module?.area) return undefined;
    this.module.area.attachObject(room);
    this.roomCopies.set(room.roomName.toLowerCase(), source);
    try{
      await room.load();
    }catch(e){
      console.warn('Failed to load room', room.roomName, e);
    }
    place?.(room);
    room.container?.updateMatrixWorld(true);
    this.module.area.ensureLayout();
    this.module.area.syncLayoutAndVisInMemory();
    this.selectGameObject(room);
    this.updateFile({ label: `Add Room ${room.roomName}` });
    return room;
  }

  /** Draw a room with another texture in place of one of its own (`from` → `to`), as a step in history. */
  async retextureRoom(room: ForgeRoom, from: string, to: string): Promise<boolean> {
    if(this.tabMode === ModuleEditorTabMode.PREVIEW) return false;
    try{
      if(!(await room.retextureRoom({ [from]: to }))) return false;
    }catch(e){
      notifyError(`Couldn't reskin ${room.roomName}: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
    this.updateFile({ label: `Reskin ${room.roomName}` });
    return true;
  }

  /**
   * A copy of a room in the area, where it stands: its model as it is here
   * (turned or reskinned) and its walkmesh, under a name of its own.
   */
  private async duplicateRoom(source: ForgeRoom): Promise<ForgeRoom | undefined> {
    const area = this.module?.area;
    if(!area) return undefined;
    const files = await source.currentModelFiles();
    if(!files) return undefined;
    const from = source.copiedFrom ?? source.roomName.toLowerCase();
    const room = new ForgeRoom(await this.nextRoomCopyName(from));
    const wok = source.walkmesh ? source.walkmeshBuffer() : undefined;
    await room.copyFrom(from, { files, walkmesh: wok ? { buffer: wok, origin: source.walkmeshSpot() } : undefined });
    room.setAmbientScale(source.ambientScale);
    room.setEnvAudio(source.envAudio);
    room.position.copy(source.position);
    if(this.module?.area !== area) return undefined;
    area.attachObject(room);
    this.roomCopies.set(room.roomName.toLowerCase(), from);
    await room.load();
    room.container?.updateMatrixWorld(true);
    area.ensureLayout();
    area.syncLayoutAndVisInMemory();
    return room;
  }

  protected captureUndoState(): ModuleEditorSnapshot | undefined {
    // While an undo or redo is still loading, the state is the one it goes to,
    // not the half-loaded module.
    return this.restoringTo ?? this.serializeModuleBuffers();
  }

  /**
   * Edits here are recorded (updateFile) after they are made, so the step to
   * undo back to is the state as of the previous recorded edit, not the
   * current one.
   */
  captureUndoSnapshot(_before?: unknown, label?: string): void {
    super.captureUndoSnapshot(this.undoBaseline, label);
  }

  /** Take the current state as the one the next recorded edit undoes back to. */
  private resetUndoBaseline(): void {
    this.undoBaseline = this.serializeModuleBuffers();
  }

  protected applyUndoState(state: ModuleEditorSnapshot): void {
    this.restoringTo = state;
    this.snapshotRestore = this.snapshotRestore
      .then(() => this.applyModuleSnapshot(state))
      .catch((error) => {
        console.error('Failed to restore module editor snapshot', error);
        notifyError(`The module couldn't be put back as it was: ${error instanceof Error ? error.message : String(error)}`);
      })
      .then(() => { if(this.restoringTo === state) this.restoringTo = undefined; });
  }

  /**
   * Where each selected object sits in its area list, so a selection can be
   * found again after the area is rebuilt from a snapshot (undo/redo).
   */
  private selectionSlots(): { list: typeof AREA_OBJECT_LISTS[number]; index: number }[] {
    return this.objectSlots(this.selectedGameObjects.length
      ? this.selectedGameObjects
      : (this.selectedGameObject ? [this.selectedGameObject] : []));
  }

  /** Where each object sits in the area's lists, to find it again after a rebuild. */
  private objectSlots(objects: Iterable<ForgeGameObject>): { list: typeof AREA_OBJECT_LISTS[number]; index: number }[] {
    const area = this.module?.area;
    if(!area) return [];
    const slots: { list: typeof AREA_OBJECT_LISTS[number]; index: number }[] = [];
    for(const object of objects){
      for(const list of AREA_OBJECT_LISTS){
        const index = (area[list] as ForgeGameObject[]).indexOf(object);
        if(index >= 0){
          slots.push({ list, index });
          break;
        }
      }
    }
    return slots;
  }

  /** Objects of the area, each with where it sits in its list. */
  private objectsWithSlots(objects: Iterable<ForgeGameObject>): { object: ForgeGameObject; slot: { list: typeof AREA_OBJECT_LISTS[number]; index: number } }[] {
    return [...objects].flatMap((object) => this.objectSlots([object]).map((slot) => ({ object, slot })));
  }

  private async applyModuleSnapshot(state: ModuleEditorSnapshot): Promise<void> {
    // Select what was selected in that state (a duplicate's undo selects its
    // originals, its redo the copies), else keep the current selection.
    const selection = (state.selection ?? this.selectionSlots()) as { list: typeof AREA_OBJECT_LISTS[number]; index: number }[];
    // Hidden and locked objects stay so after undo and redo.
    const hidden = this.objectsWithSlots(this.hiddenObjects);
    const locked = this.objectsWithSlots(this.lockedObjects);
    const now = this.serializeModuleBuffers();
    const loaded = this.module?.area && now ? new LoadedObjects(this.module.area, now, state) : undefined;
    this.hiddenObjects.clear();
    this.lockedObjects.clear();
    this.highlightService.clear();
    this.module?.area?.clearAttachedObjects();
    this.selectGameObject(undefined);
    const ifo = new KotOR.GFFObject(state.ifo);
    const are = new KotOR.GFFObject(state.are);
    const git = new KotOR.GFFObject(state.git);
    const module = new ForgeModule(ifo);
    module.area = new ForgeArea(git, are);
    module.area.module = module;
    module.area.layoutOverride = state.lyt;
    module.area.loadedObjects = loaded;
    module.area.beforeRoomLoad = (room) => {
      const name = room.roomName.toLowerCase();
      room.copiedFrom ??= this.roomCopies.get(name);
      const files = state.models?.[name];
      if(files) room.presetModelFiles(files);
    };
    module.areas = [module.area];
    this.module = module;
    this.module.setContext(this.ui3DRenderer);
    await this.module.load();
    module.area.layoutOverride = undefined;
    module.area.beforeRoomLoad = undefined;
    module.area.loadedObjects = undefined;
    if(state.lyt){
      this.module.area.layout = new KotOR.LYTObject(state.lyt);
      if(!this.module.area.layoutPresentOnDisk && !this.module.area.layoutLoadedFromGame){
        this.module.area.layoutEnsuredByEditor = true;
      }
      for(let i = 0; i < this.module.area.layout.rooms.length; i++){
        const layoutRoom = this.module.area.layout.rooms[i];
        const room = this.module.area.rooms.find((candidate) =>
          candidate.roomName.toLowerCase() === layoutRoom.name.toLowerCase()
        );
        room?.position.copy(layoutRoom.position);
      }
    }else{
      this.module.area.layout = undefined;
      this.module.area.layoutEnsuredByEditor = false;
      this.module.area.layoutLoadedFromGame = false;
    }
    if(state.vis){
      this.module.area.visObject = new KotOR.VISObject(state.vis);
      this.module.area.visObject.read();
      this.module.area.visObject.attachArea(this.module.area as any);
    }else{
      this.module.area.visObject = undefined;
    }
    this.rebuildAreaHighlights();
    this.updateEntryMarker();
    this.module.area.path = state.pth ? ForgeAreaPath.fromBuffer(state.pth) : null;
    this.module.area.mapImage = state.map;
    // Models first: loading one hands it the room's walkmesh.
    await Promise.all(this.module.area.rooms.map((room) =>
      room.replaceModel(state.models?.[room.roomName.toLowerCase()]).catch((e) => console.error(e))));
    for(const [name, wok] of Object.entries(state.woks ?? {})){
      const room = this.module.area.rooms.find((candidate) => candidate.roomName.toLowerCase() === name);
      if(!room || (room.walkmeshEdited && sameBytes(room.walkmeshBuffer(), wok))) continue;
      room.replaceWalkmesh(wok, true);
      if(room.copiedFrom) await room.addSourceDoorways();
    }
    // A walkmesh saved to the project after this state goes back to the game's.
    await Promise.all(this.module.area.rooms
      .filter((room) => room.walkmeshFromProject && !state.woks?.[room.roomName.toLowerCase()])
      .map((room) => room.loadWalkmesh(room.roomName, true)));
    this.placePathOnFloor();
    this.syncPathNodes();
    this.selectPathPoint(this.selectedPathPoint < (this.module.area.path?.points.length ?? 0) ? this.selectedPathPoint : -1);
    this.processEventListener('onModuleLoaded', [this.module]);
    const area = this.module.area;
    const objectAt = ({ list, index }: { list: typeof AREA_OBJECT_LISTS[number]; index: number }) =>
      (area[list] as ForgeGameObject[])[index] as ForgeGameObject | undefined;
    // The object itself where it is still in the area, else the one that took its place.
    const nowOf = ({ object, slot }: { object: ForgeGameObject; slot: { list: typeof AREA_OBJECT_LISTS[number]; index: number } }) => {
      if((area[slot.list] as ForgeGameObject[]).includes(object)) return object;
      const there = objectAt(slot);
      return there && !loaded?.has(there) ? there : undefined;
    };
    for(const entry of hidden){
      const object = nowOf(entry);
      if(object){
        this.hiddenObjects.add(object);
        this.applyObjectHidden(object);
      }
    }
    for(const entry of locked){
      const object = nowOf(entry);
      if(object) this.lockedObjects.add(object);
    }
    this.applyRoomVisPreview();
    this.processEventListener('onObjectStateChanged', []);
    selection.forEach((slot, i) => {
      const object = objectAt(slot);
      if(object) this.selectGameObject(object, i > 0);
    });
    this.updateFile({ skipHistory: true });
  }

  /** The selected objects by name, for history steps: "g_door01" or "3 Objects". */
  selectionHistoryName(objects?: ForgeGameObject[]): string {
    const list = objects ?? (this.selectedGameObjects.length
      ? this.selectedGameObjects
      : (this.selectedGameObject ? [this.selectedGameObject] : []));
    return objectsLabel(list.map((object) => object.getEditorName() || object.constructor.name.replace('Forge', '')));
  }

  /**
   * A name for an edit that gave none, from its coalesce key: gizmo drags,
   * the entry marker, and the area, audio and module settings.
   */
  private historyLabelForKey(key?: string): string | undefined {
    if(!key){
      return undefined;
    }
    if(key === 'transform'){
      const verb = this.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL ? 'Rotate' : 'Move';
      return `${verb} ${this.selectionHistoryName()}`;
    }
    if(key === 'path-point'){
      return 'Move Path Point';
    }
    if(key === 'entry-gizmo'){
      return this.controlMode === TabModuleEditorControlMode.ROTATE_CONTROL ? 'Rotate Module Entry' : 'Move Module Entry';
    }
    if(/^vertex-/.test(key)){
      return `Edit Vertex of ${this.selectionHistoryName()}`;
    }
    if(/^spawn-/.test(key)){
      return `Edit Spawn Point of ${this.selectionHistoryName()}`;
    }
    if(/^(prop|multi)-/.test(key)){
      return `Change Property of ${this.selectionHistoryName()}`;
    }
    return `Change ${humanizeKey(key)}`;
  }

  updateFile(options?: UpdateFileOptions): void {
    if(!options?.skipHistory){
      const label = options?.label
        ?? this.historyLabelForKey(options?.coalesceKey)
        ?? (this.selectedGameObject ? `Edit ${this.selectionHistoryName()}` : undefined);
      if(options?.coalesceKey){
        this.captureCoalescedUndo(options.coalesceKey, undefined, label);
      }else{
        this.captureUndoSnapshot(undefined, label);
      }
    }
    this.resetUndoBaseline();
    const unsaved = !sameModuleSnapshot(this.undoBaseline, this.savedState);
    for(const file of [this.file, this.areFile, this.gitFile]){
      if(file instanceof EditorFile) file.unsaved_changes = unsaved;
    }
    this.updateEntryMarker();
    this.editorFileUpdated();
    // Views showing object values (the inspector) refresh after edits made in the viewport.
    this.processEventListener('onObjectsEdited', []);
  }

  /** The module's files whose current state differs from what was last saved. */
  unsavedFileTypes(): string[] {
    const now = this.undoBaseline;
    const saved = this.savedState;
    if(!now || !saved) return ['IFO', 'ARE', 'GIT'];
    const parts: [string, keyof ModuleEditorSnapshot][] = [
      ['IFO', 'ifo'], ['ARE', 'are'], ['GIT', 'git'], ['LYT', 'lyt'], ['VIS', 'vis'], ['PTH', 'pth'], ['Map', 'map'],
    ];
    const changed = parts
      .filter(([, key]) => !sameBytes(now[key] as Uint8Array | undefined, saved[key] as Uint8Array | undefined))
      .map(([label]) => label);
    if(!sameWalkmeshes(now.woks, saved.woks)) changed.push('WOK');
    if(!sameRoomModels(now.models, saved.models)) changed.push('MDL');
    return changed;
  }

  serializeModuleBuffers(): ModuleEditorSnapshot | undefined {
    if(!this.module?.area){
      return undefined;
    }
    const ifo = this.module.exportToIFO();
    const are = this.module.area.exportToARE();
    const git = this.module.area.exportToGIT();
    this.module.ifo = ifo;
    this.module.area.are = are;
    this.module.area.git = git;
    if(this.module.area.layout){
      this.module.area.syncLayoutAndVisInMemory();
    }
    return {
      ifo: ifo.getExportBuffer(),
      are: are.getExportBuffer(),
      git: git.getExportBuffer(),
      lyt: this.module.area.shouldPersistLayout()
        ? this.module.area.layout?.export()
        : undefined,
      vis: this.module.area.shouldPersistLayout()
        ? new TextEncoder().encode(this.module.area.buildVisText())
        : undefined,
      pth: this.module.area.path?.toBuffer(),
      map: this.module.area.mapImage,
      woks: this.roomWalkmeshBuffers(),
      models: this.roomModelBuffers(),
      selection: this.selectionSlots(),
    };
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    const buffers = this.serializeModuleBuffers();
    if(!buffers){
      return super.getExportBuffer(resref, ext);
    }
    const key = String(ext || '').toLowerCase().replace(/^\./, '');
    if(key === 'are'){
      return buffers.are;
    }
    if(key === 'git'){
      return buffers.git;
    }
    return buffers.ifo;
  }

  async save(): Promise<boolean> {
    if(!this.module?.area){
      return super.save();
    }
    const buffers = await buildKeepingText("the module", () => this.serializeModuleBuffers());
    if(!buffers) return false;
    const baseline = this.undoBaseline;
    let ok = true;
    if(this.file instanceof EditorFile){
      ok = (await this.file.writeBuffer(buffers.ifo)) && ok;
    }
    if(this.areFile instanceof EditorFile){
      ok = (await this.areFile.writeBuffer(buffers.are)) && ok;
    }
    if(this.gitFile instanceof EditorFile){
      ok = (await this.gitFile.writeBuffer(buffers.git)) && ok;
    }
    if(this.module.area.shouldPersistLayout()){
      ok = (await this.module.area.flushLayoutAndVis()) && ok;
    }
    // The path is written when it changed (one only read from the game stays there).
    if(buffers.pth && !sameBytes(buffers.pth, this.savedState?.pth)){
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      ok = (await ProjectFileSystem.writeFile(`${this.module.area.getLayoutResRef()}.pth`, buffers.pth).then((written) => written, (e) => {
        console.error('Failed to write the area path', e);
        return false;
      })) && ok;
    }
    // The map image the editor drew, when it changed.
    if(buffers.map && !sameBytes(buffers.map, this.savedState?.map)){
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      ok = (await ProjectFileSystem.writeFile(`${this.areaMapResRef()}.tga`, buffers.map).then((written) => written, (e) => {
        console.error('Failed to write the area map', e);
        return false;
      })) && ok;
    }
    // Painted room walkmeshes, each when it changed.
    for(const [name, wok] of Object.entries(buffers.woks ?? {})){
      if(sameBytes(wok, this.savedState?.woks?.[name])) continue;
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      ok = (await ProjectFileSystem.writeFile(`${name}.wok`, wok).then((written) => written, (e) => {
        console.error(`Failed to write the walkmesh ${name}.wok`, e);
        return false;
      })) && ok;
    }
    // Turned room models, each when it changed.
    for(const [name, model] of Object.entries(buffers.models ?? {})){
      const saved = this.savedState?.models?.[name];
      if(sameBytes(model.mdl, saved?.mdl) && sameBytes(model.mdx, saved?.mdx)) continue;
      const { ProjectFileSystem } = await import("@apps/forge/ProjectFileSystem");
      for(const [ext, bytes] of [['mdl', model.mdl], ['mdx', model.mdx]] as const){
        ok = (await ProjectFileSystem.writeFile(`${name}.${ext}`, bytes).then((written) => written, (e) => {
          console.error(`Failed to write the room model ${name}.${ext}`, e);
          return false;
        })) && ok;
      }
    }
    // Which game room each saved copy came from.
    const copies = [...this.roomCopies].filter(([name]) => buffers.models?.[name]);
    if(copies.length){
      await recordRoomSources(copies).catch((e) => console.error('Failed to record the room copies', e));
    }
    if(ok){
      this.savedState = buffers;
      // Edits made while the files were being written are still unsaved.
      const unsaved = baseline !== this.undoBaseline && !sameModuleSnapshot(this.undoBaseline, buffers);
      for(const file of [this.file, this.areFile, this.gitFile]){
        if(file instanceof EditorFile) file.unsaved_changes = unsaved;
      }
      if(!unsaved) await this.clearRecovery();
    }else{
      // The files that were written cleared their own mark; the module as a whole is not saved.
      if(this.file instanceof EditorFile) this.file.unsaved_changes = true;
      notifyError('Some of the module could not be saved. Check that the project folder can be written to, then save again.');
    }
    return ok;
  }

  setPreviewMode(enabled: boolean): void {
    if(enabled){
      void this.startPlayablePreview();
    }else{
      void this.stopPlayablePreview();
    }
  }

  async startPlayablePreview(): Promise<boolean> {
    const host = this.previewHostElement;
    if(!host){
      notifyError("Preview host is not ready. Open the Module Editor viewport and try again.");
      return false;
    }
    const { ModulePreviewSession } = await import("@apps/forge/module-editor/ModulePreviewSession");
    const result = await ModulePreviewSession.start(this, host);
    if(!result.ok){
      notifyError(result.reason || "Failed to start playable preview.");
      this.tabMode = ModuleEditorTabMode.EDIT;
      this.processEventListener("onPreviewModeChange", [false]);
      return false;
    }
    if(result.skippedNss?.length){
      console.warn("Preview skipped uncompiled NSS (need NCS):", result.skippedNss.join(", "));
      this.processEventListener("onPreviewSkippedNss", [result.skippedNss]);
    }else{
      this.processEventListener("onPreviewSkippedNss", [[]]);
    }
    return true;
  }

  async warmReloadPlayablePreview(): Promise<boolean> {
    const { ModulePreviewSession } = await import("@apps/forge/module-editor/ModulePreviewSession");
    const result = await ModulePreviewSession.warmReload(this);
    if(!result.ok){
      notifyError(result.reason || "Failed to reload preview.");
      return false;
    }
    if(result.skippedNss?.length){
      this.processEventListener("onPreviewSkippedNss", [result.skippedNss]);
    }
    return true;
  }

  async stopPlayablePreview(): Promise<void> {
    const { ModulePreviewSession } = await import("@apps/forge/module-editor/ModulePreviewSession");
    await ModulePreviewSession.stop(this);
    this.previewSpawnOverride = null;
  }

  /**
   * The walkable floor under the cursor, or null off it. Walls and other
   * unwalkable faces are looked through (rooms draw them one-sided, so the
   * floor behind one can be what the cursor shows).
   */
  walkablePointUnderCursor(): Vector3 | null {
    const renderer = this.ui3DRenderer;
    if(!renderer?.canvas || !this.module?.area){
      return null;
    }
    this.mouseVector.x = (KotOR.Mouse.MouseX / renderer.canvas.width) * 2 - 1;
    this.mouseVector.y = -(KotOR.Mouse.MouseY / renderer.canvas.height) * 2 + 1;
    renderer.raycaster.setFromCamera(this.mouseVector, renderer.camera);
    const hit = this.module.area.raycastWalkmeshes(renderer.raycaster, (face) => !!face.walk && face.normal.z > 0.3);
    return hit?.point ? hit.point.clone() : null;
  }

  /** Where the player starts looking from `point`: the way the camera faces, on the floor plane. */
  private spawnFacingCamera(point: Vector3): PreviewSpawnPoint {
    return { x: point.x, y: point.y, z: point.z, ...cameraFacing(this.ui3DRenderer?.camera) };
  }

  /**
   * The start of a preview from the camera: the walkmesh below it, facing
   * the way it looks; the camera itself when there is no walkmesh below.
   */
  cameraSpawnPoint(): PreviewSpawnPoint | null {
    const camera = this.ui3DRenderer?.camera;
    if(!camera){
      return null;
    }
    const { x, y, z } = camera.position;
    const floor = this.castFloorDown(x, y, z);
    return this.spawnFacingCamera(new Vector3(x, y, floor ?? z));
  }

  /** Start (or restart) the playable preview with the player standing at `point`. */
  playFromPoint(point: Vector3): void {
    this.previewSpawnOverride = this.spawnFacingCamera(point);
    if(this.tabMode === ModuleEditorTabMode.PREVIEW){
      void this.warmReloadPlayablePreview();
    }else{
      void this.startPlayablePreview();
    }
  }

  /** Play From Here at the floor below the camera (Shift+P). */
  playFromCamera(): void {
    const spawn = this.cameraSpawnPoint();
    if(!spawn){
      return;
    }
    this.playFromPoint(new Vector3(spawn.x, spawn.y, spawn.z));
  }

  /** What the preview banner calls where the player started. */
  get previewSpawnLabel(): string {
    return this.previewSpawnOverride ? 'from here' : this.previewSpawnMode;
  }

  previewHostElement: HTMLElement | undefined;

  setPreviewHostElement(el: HTMLElement | null | undefined): void {
    this.previewHostElement = el || undefined;
  }

  //This should only be used inside KotOR Forge
  static async FromProject(project: Project): Promise<ForgeModule | undefined> {
    if(!project){
      return undefined;
    }
    const module = new ForgeModule(new KotOR.GFFObject());
    module.transWP = '';
    // KotOR.GameObjectManager.module = module;

    /**
     * Load the IFO file
     */
    const ifoFile = await project.module_ifo?.readFile();
    if(!ifoFile){
      console.error('IFO file not found');
      return undefined;
    }
    const ifo = new KotOR.GFFObject(ifoFile.buffer);
    module.setFromIFO(ifo);
    KotOR.GameState.time = module.timeManager.pauseTime / 1000;

    /**
     * Load the ARE file
     */
    const areFile = await project.module_are?.readFile();
    if(!areFile){
      console.error('ARE file not found');
      return undefined;
    }
    const are = new KotOR.GFFObject(areFile.buffer);

    /**
     * Load the GIT file
     */
    const gitFile = await project.module_git?.readFile();
    if(!gitFile){
      console.error('GIT file not found');
      return undefined;
    }
    const git = new KotOR.GFFObject(gitFile.buffer);

    // Shown empty, the area would be saved over the damaged file.
    const damaged = ([[project.module_ifo, ifo], [project.module_are, are], [project.module_git, git]] as const)
      .find(([, gff]) => gff.error);
    if(damaged){
      notifyError(`The module could not be opened. ${damaged[0]?.getFilename()}: ${damaged[1].error?.message}`);
      return undefined;
    }

    /**
     * Create the area
     */
    module.area = new ForgeArea(git, are);
    module.area.module = module;
    module.areas = [module.area];
    return module;
  }

}