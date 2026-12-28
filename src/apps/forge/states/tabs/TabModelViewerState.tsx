import { advanceModelClip, isModelClipAtEnd } from "@apps/forge/helpers/advanceModelClip";
import type { ModalExtractionProgressState } from "@apps/forge/states/modal/ModalExtractionProgressState";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabState, TabStateEventListenerTypes, TabStateEventListeners } from "@apps/forge/states/tabs";
import * as KotOR from "@apps/forge/KotOR";
import { Color, Vector3 } from "@math";
import React from "react";
import { TabModelViewer } from "@apps/forge/components/tabs/tab-model-viewer/TabModelViewer";
import { UI3DRenderer, UI3DRendererEventListenerTypes } from "@apps/forge/UI3DRenderer";
import { EditorFile } from "@apps/forge/EditorFile";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { BinaryReader } from "@core/binary/BinaryReader";
import { missingMdxBytes } from "@apps/forge/helpers/missingMdx";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { SceneGraphNode } from "@apps/forge/SceneGraphNode";
import { UI3DOverlayComponent } from "@apps/forge/components/UI3DOverlayComponent";
import {
  promptForDirectory,
  collectModelAssets,
  collectTxiReferencedTextures,
  exportCollectedAssets,
  fetchModelBuffers,
  showExtractionResults,
  createProgressModal,
} from "@apps/forge/helpers/AssetExtraction";
import { OdysseyModelNodeType } from "@core/enums/odyssey/OdysseyModelNodeType";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import { isNonEmptyEditorBuffer } from "@apps/forge/helpers/editorFileBuffer";
import { DEFAULT_VIEWPORT_LAYERS, forgeViewportSettings } from "@apps/forge/settings/forgeEditorsSettings";

declare const dialog: any;

export type ModelViewerLayerKey =
  | 'lights'
  | 'emitters'
  | 'walkmeshes'
  | 'trimesh'
  | 'skin'
  | 'dangly'
  | 'saber'
  | 'childModels'
  | 'layout'
  | 'ground'
  | 'hiddenMeshes'
  | 'bones'
  | 'cameraHook';

export type ModelViewerLayerVisibility = Record<ModelViewerLayerKey, boolean>;

export type ModelViewerTrackFilterScope = 'all' | 'selectedNode' | 'cameraHook';

export interface ModelViewerEditableTrack {
  id: string;
  nodeName: string;
  nodeType: number;
  controllerType: number;
  label: string;
  isCameraHook: boolean;
  controller: KotOR.OdysseyController;
  keys: KotOR.IOdysseyControllerFrameGeneric[];
}

export interface ModelViewerEditableKeySelection {
  trackId: string;
  keyIndex: number;
}

/** A step of the editor's history: the whole model, as a binary MDL and MDX, and what was in view. */
interface ModelViewerUndoSnapshot {
  mdl: Uint8Array;
  mdx: Uint8Array;
  view: ModelViewerViewState;
}

/** What the editor shows, kept when the model is rebuilt (undo, rename). */
interface ModelViewerViewState {
  animationName?: string;
  elapsed: number;
  nodeName?: string;
  trackId?: string;
  keyIndex?: number;
}

/**
 * What the move and rotate tools edit: where nodes rest in the model, or the
 * keys of the current animation.
 */
export type ModelTransformTarget = 'model' | 'animation';

export enum TabModelViewerControlMode {
  SELECT = 0,
  TRANSLATE = 1,
  ROTATE = 2,
}

export const DEFAULT_MODEL_VIEWER_LAYER_VISIBILITY: ModelViewerLayerVisibility = {
  ...DEFAULT_VIEWPORT_LAYERS,
};

export type TabModelViewerStateEventListenerTypes =
TabStateEventListenerTypes |
  ''|'onModelLoaded'|'onPlay'|'onPause'|'onStop'|'onAudioLoad'|'onHeadChange'|
  'onHeadLoad'|'onKeyFrameSelect'|'onKeyFrameTrackZoomIn'|'onKeyFrameTrackZoomOut'|
  'onAnimate'|'onKeyFramesChange'|'onDurationChange'|'onAnimationChange'|'onLoopChange'|
  'onNodeSelect'|'onCameraChange'|'onModelViewerLayersChange'|'onKeyframeEditorChange'|
  'onTrackSelectionChange'|'onKeySelectionChange'|'onControlModeChange'|'onTransformTargetChange'|'onModelEdited';

export interface TabModelViewerStateEventListeners extends TabStateEventListeners {
  onModelLoaded: Function[],
  onPlay: Function[],
  onPause: Function[],
  onStop: Function[],
  onAudioLoad: Function[],
  onHeadChange: Function[],
  onHeadLoad: Function[],
  onKeyFrameSelect: Function[],
  onKeyFrameTrackZoomIn: Function[],
  onKeyFrameTrackZoomOut: Function[],
  onAnimate: Function[],
  onKeyFramesChange: Function[],
  onDurationChange: Function[],
  onAnimationChange: Function[],
  onLoopChange: Function[],
  onNodeSelect: Function[],
  onCameraChange: Function[],
  onModelViewerLayersChange: Function[],
  onKeyframeEditorChange: Function[],
  onTrackSelectionChange: Function[],
  onKeySelectionChange: Function[],
  onControlModeChange: Function[],
  onTransformTargetChange: Function[],
  onModelEdited: Function[],
}

export class TabModelViewerState extends TabState {

  tabName: string = `Model Viewer`;

  model: KotOR.GpuOdysseyModel;
  /** Applies edits to the MDL onto the drawn model. */
  editorSync: KotOR.GpuOdysseyModelEditorSync | undefined;
  odysseyModel: KotOR.OdysseyModel;

  mdl: Uint8Array;
  mdx: Uint8Array;

  ui3DRenderer: UI3DRenderer;

  selectedNode: KotOR.GpuOdysseyNode | undefined;
  selectedModelNode: KotOR.OdysseyModelNode | undefined;

  selectedAnimationIndex: number = -1;
  animations: KotOR.OdysseyModelAnimation[] = [];
  currentAnimation: KotOR.OdysseyModelAnimation;

  timelineOffset: number = 200;
  timelineZoom: number = 250;
  seeking: boolean = false;
  playing: boolean = false;
  /** Whether a clip starts over at its end. The clip itself always plays as looping: see advanceModelClip. */
  looping: boolean = false;
  min_timeline_zoom: any = 50;
  max_timeline_zoom: any = 1000;

  dragging_frame: any;
  selected_frame: any;
  controlMode: TabModelViewerControlMode = TabModelViewerControlMode.SELECT;
  /** What the move and rotate tools edit. */
  transformTarget: ModelTransformTarget = 'model';
  /** The format the model's file is in, and saves in. */
  modelFormat: 'binary' | 'ascii' = 'binary';
  /** The camera hung on the model's camera hook. */
  private hookCamera: KotOR.Gpu.PerspectiveCamera | undefined;
  keyframeEditorEnabled: boolean = false;
  trackFilterScope: ModelViewerTrackFilterScope = 'all';
  selectedTrack: ModelViewerEditableTrack | undefined;
  selectedKey: ModelViewerEditableKeySelection | undefined;
  followCameraHook: boolean = false;
  groundColor: Color;
  /** The ground grid, drawn as editor lines while visible. */
  groundMesh: KotOR.Gpu.Node;

  //layout
  layout_group: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  selectedLayoutIndex: number = -1;
  layoutSceneGraphNode: SceneGraphNode;
  layout: KotOR.LYTObject;
  /** The full run state the animation manager advances (events, cursors) — not just elapsed. */
  currentAnimationState: any = {
    loop: false,
    cFrame: 0,
    elapsed: 0,
    elapsedCount: 0,
    lastTime: 0,
    delta: 0,
    lastEvent: -1,
    events: [],
    frameCursors: new Map(),
  };
  scrubbing: boolean = false;
  scrubbingTimeout: NodeJS.Timeout;
  paused: boolean = false;
  private transformControlsBound: boolean = false;
  private transformControlsChangeHandler = this.onTransformControlsChange.bind(this);
  private transformControlsMouseDownHandler = this.onTransformControlsMouseDown.bind(this);
  private allowNonSelectModeSelection: boolean = false;

  /** When a full rebuild from the MDL swaps the model, rebind viewer state and the Forge registry. */
  private readonly onOdysseyInstanceReplaced = (event: { type: string; target?: unknown; next?: KotOR.GpuOdysseyModel; previous?: KotOR.GpuOdysseyModel }): void => {
    const next = event.next;
    const prev = event.previous;
    if (!next) return;
    if (prev) {
      prev.removeEventListener('odysseyInstanceReplaced', this.onOdysseyInstanceReplaced as any);
    }
    this.model = next;
    next.addEventListener('odysseyInstanceReplaced', this.onOdysseyInstanceReplaced as any);
    this.ui3DRenderer.replaceOdysseyModelInRegistry(prev ?? (event.target as KotOR.GpuOdysseyModel), next);

    this.animations = this.model.odysseyAnimations.slice(0).sort((a, b) => a.name.localeCompare(b.name));
    if (this.animations.length) {
      this.selectedAnimationIndex = Math.min(this.selectedAnimationIndex, this.animations.length - 1);
      this.currentAnimation = this.animations[this.selectedAnimationIndex];
      this.model.animationManager.currentAnimation = this.currentAnimation;
      this.model.animationManager.currentAnimationState = this.currentAnimationState;
    }


    this.ui3DRenderer.sceneGraphManager.rebuild();
    TabModelViewerState.applyModelViewerLayers(this.model, this.modelViewerLayerVisibility, {
      layoutGroup: this.layout_group,
      groundMesh: this.groundMesh,
      lightHelpers: this.ui3DRenderer.group.light_helpers,
    });
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  };

  modelViewerLayerVisibility: ModelViewerLayerVisibility = { ...forgeViewportSettings.get().layers };

  constructor(options: BaseTabStateOptions = {}){
    super(options);
    // this.singleInstance = true;
    this.isClosable = true;
    // Keys and rest poses are edited in place here, while they play.
    KotOR.OdysseyModelAnimationManager.keysMayChange = true;

    if(this.file){
      this.tabName = this.file.getFilename();
    }

    // Geometry
    this.groundColor = new Color(0.5, 0.5, 0.5);
    this.groundMesh = new KotOR.Gpu.Node();
    this.groundMesh.name = 'model-viewer-ground';
    this.groundMesh.userData.excludeFromCameraFocus = true;
    // this.unselectable.add(this.groundMesh);

    this.ui3DRenderer = new UI3DRenderer();
    // Lightning / P2P emitters aim at the reference gizmo, overriding the MDL omenref (e.g. v_coldray_dur).
    this.ui3DRenderer.emittersTargetReference = true;
    this.ui3DRenderer.windowPower = forgeViewportSettings.get().windPower;
    this.bindTransformControlsEvents();
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', () => this.bindTransformControlsEvents());
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onBeforeRender', this.animate.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onSelect', (object: KotOR.Gpu.Node | undefined) => {
      if (this.controlMode !== TabModelViewerControlMode.SELECT && !this.allowNonSelectModeSelection) {
        return;
      }
      const odysseyNode = TabModelViewerState.findOdysseyNode(object);
      this.applySelectedOdysseyNode(odysseyNode);
    });
    this.ui3DRenderer.scene.add(this.groundMesh);
    this.ui3DRenderer.gpuLines.set('ground', (lines) => {
      if(this.groundMesh.visible) lines.grid(2500, 100, this.groundColor.getHex('srgb-linear'));
    });
    this.ui3DRenderer.scene.add(this.layout_group);

    this.layoutSceneGraphNode = new SceneGraphNode({
      name: 'Layout'
    });

    this.ui3DRenderer.sceneGraphManager.sceneNode.addChildNode(this.layoutSceneGraphNode);

    this.setContentView(<TabModelViewer tab={this}></TabModelViewer>);
    this.openFile().catch((err) => {
      console.warn('TabModelViewerState.openFile failed', err);
    });
  }

  protected captureUndoState(): ModelViewerUndoSnapshot | undefined {
    if (!this.odysseyModel) return undefined;
    try {
      const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(this.odysseyModel, { preferSourceMdl: false, game: this.binaryGame });
      return { mdl, mdx, view: this.viewState() };
    } catch (e) {
      console.error('TabModelViewerState: the model could not be kept for undo', e);
      return undefined;
    }
  }

  protected applyUndoState(snapshot: ModelViewerUndoSnapshot): void {
    if (!snapshot?.mdl?.length) return;
    const odysseyModel = KotOR.OdysseyModel.FromBuffers(snapshot.mdl, snapshot.mdx);
    void this.showModel(odysseyModel, snapshot.view);
    this.markModelChanged();
  }

  /** Undo keys are handled whenever a model is open (without writing it out to ask). */
  protected shouldHandleUndoKeyboard(_e: KeyboardEvent): boolean {
    return !!this.odysseyModel || this.undoStack.length > 0 || this.redoStack.length > 0;
  }

  /** The game a binary model is written for: the one Forge is set to. */
  get binaryGame(): OdysseyModelEngine {
    return KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL ? OdysseyModelEngine.K2 : OdysseyModelEngine.K1;
  }

  /** The model has edits its file doesn't have yet. */
  markModelChanged(): void {
    if (this.file) this.file.unsaved_changes = true;
  }

  private viewState(): ModelViewerViewState {
    return {
      animationName: this.currentAnimation?.name,
      elapsed: this.getCurrentAnimationElapsed(),
      nodeName: this.selectedModelNode?.name,
      trackId: this.selectedTrack?.id,
      keyIndex: this.selectedKey?.keyIndex,
    };
  }

  /**
   * Draw `odysseyModel` in place of the model shown now: on open, and when
   * undo or a rename puts a new one in its place. `view` restores the
   * animation, time and selection that were in view.
   */
  private async showModel(odysseyModel: KotOR.OdysseyModel, view?: ModelViewerViewState): Promise<KotOR.GpuOdysseyModel | undefined> {
    // The tab advances the model itself (scrubbing, pause) in animate().
    const model = await this.ui3DRenderer.createModel(odysseyModel, { animatedByOwner: true, hiddenMeshes: true, bones: true });
    if (!model) return undefined;
    this.releaseModel();
    this.odysseyModel = odysseyModel;
    this.model = model;
    this.editorSync = new KotOR.GpuOdysseyModelEditorSync(model);
    model.addEventListener('odysseyInstanceReplaced', this.onOdysseyInstanceReplaced as any);
    this.ui3DRenderer.attachObject(this.model, true);

    this.animations = this.model.odysseyAnimations.slice(0).sort( (a, b) => {
      return a.name.localeCompare(b.name);
    });
    const index = view?.animationName ? this.animations.findIndex((a) => a.name === view.animationName) : -1;
    this.selectedAnimationIndex = Math.max(0, index);
    this.currentAnimation = this.animations[this.selectedAnimationIndex];
    this.currentAnimationState.elapsed = view?.elapsed ?? 0;
    this.paused = true;
    if (this.transformTarget === 'model') {
      this.model.stopAnimation();
      this.showRestPose();
    }

    if(model.camerahook){
      const camera = new KotOR.Gpu.PerspectiveCamera( 75, window.innerWidth / window.innerHeight, 0.1, 1000 );
      camera.name = model.name;
      model.camerahook.add(camera);
      this.ui3DRenderer.attachCamera(camera);
      this.hookCamera = camera;
    }
    this.ui3DRenderer.sceneGraphManager.rebuild();

    TabModelViewerState.applyModelViewerLayers(this.model, this.modelViewerLayerVisibility, {
      layoutGroup: this.layout_group,
      groundMesh: this.groundMesh,
      lightHelpers: this.ui3DRenderer.group.light_helpers,
    });

    const selected = view?.nodeName ? this.model.nodes.get(view.nodeName.toLowerCase()) : undefined;
    this.applySelectedOdysseyNode(selected);
    if (view?.trackId && typeof view.keyIndex === 'number') {
      this.selectKey(view.trackId, view.keyIndex);
    }

    this.processEventListener('onEditorFileLoad', [this]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onAnimationChange', [this]);
    void this.loadAnimationSources();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
    return model;
  }

  /** Take the drawn model (and its camera hook's camera) out of the scene. */
  private releaseModel(): void {
    this.selectedKeys.clear();
    this.selectedTrack = undefined;
    this.selectedKey = undefined;
    this.applySelectedOdysseyNode(undefined);
    if (this.hookCamera) {
      if (this.ui3DRenderer.currentCamera === this.hookCamera) this.setCamera(this.ui3DRenderer.camera);
      this.ui3DRenderer.detachCamera(this.hookCamera);
      this.hookCamera.removeFromParent();
      this.hookCamera = undefined;
    }
    this.editorSync?.dispose();
    this.editorSync = undefined;
    if (this.model) {
      this.model.removeEventListener('odysseyInstanceReplaced', this.onOdysseyInstanceReplaced as any);
      this.ui3DRenderer.detachObject(this.model);
      this.model.dispose();
      this.model = undefined as any;
    }
  }

  /** Put every node of the model where it rests, out of any animation's pose. */
  private showRestPose(): void {
    if (!this.model) return;
    for (const node of this.model.nodes.values()) {
      if (node.odysseyModelNode) this.model.syncNodeTransform(node);
    }
  }

  /**
   * Choose what the move and rotate tools edit. Editing the model shows it at
   * rest, out of any animation; animating shows the current animation.
   */
  setTransformTarget(target: ModelTransformTarget): void {
    if (this.transformTarget === target) return;
    this.transformTarget = target;
    if (this.model) {
      if (target === 'model') {
        this.paused = true;
        this.model.stopAnimation();
        this.showRestPose();
        this.processEventListener('onPause');
      } else if (this.currentAnimation) {
        this.model.playAnimation(this.currentAnimation, true);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onTransformTargetChange', [target]);
  }

  /** The node `modelNode` is in the model this tab edits (not a supermodel, head or attachment). */
  isOwnNode(modelNode: KotOR.OdysseyModelNode | undefined): boolean {
    const name = modelNode?.name?.toLowerCase();
    return !!name && this.odysseyModel?.nodes.get(name) === modelNode;
  }
  /**
   * Make one edit to the model as an undo step. Edits under the same `key`
   * close together (typing, scrubbing a value) are one step. `redraw` is what
   * the view needs afterwards: the node drawn again ('look'), moved
   * ('place'), the whole model drawn again ('model'), or nothing. Returns why
   * the edit was refused, if it was.
   */
  editModel(
    key: string,
    label: string,
    edit: () => void,
    redraw: 'look' | 'place' | 'model' | 'none',
    node?: KotOR.OdysseyModelNode,
  ): string | undefined {
    if (!this.odysseyModel) return 'No model is open.';
    const before = this.undoStack.length;
    this.captureCoalescedUndo(key, 800, label);
    try {
      edit();
    } catch (e) {
      if (this.undoStack.length > before) {
        this.undoStack.pop();
        this.undoCoalesceKey = null;
        this.processEventListener('onHistoryChanged', []);
      }
      return e instanceof Error ? e.message : String(e);
    }
    if (redraw === 'look' && node) this.odysseyModel.markNodeMaterialChanged(node.uuid);
    else if (redraw === 'place' && node) this.odysseyModel.markNodeTransformChanged(node.uuid);
    else if (redraw === 'model') void this.showModel(this.odysseyModel, this.viewState());
    else this.odysseyModel.markMetaChanged(key);
    this.markModelChanged();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onModelEdited', [this]);
    return undefined;
  }

  /** Rename one of the model's nodes; it stays selected under its new name. */
  renameNode(node: KotOR.OdysseyModelNode, name: string): string | undefined {
    const view = this.viewState();
    const error = this.editModel(`rename:${node.uuid}`, 'Rename node', () => KotOR.renameNode(this.odysseyModel, node, name), 'none');
    // Node names key the drawn model: draw it again under the new name.
    if (!error) void this.showModel(this.odysseyModel, { ...view, nodeName: node.name });
    return error;
  }

  /** Nodes copied in any model tab, to paste in this one or another. */
  static nodeClipboard: { mdl: Uint8Array; mdx: Uint8Array; name: string } | undefined;

  /**
   * Change the model's node tree as one undo step, then draw the model again
   * with `select` (the node the change made or moved) selected.
   */
  private editTree(label: string, edit: () => KotOR.OdysseyModelNode | undefined): string | undefined {
    const view = this.viewState();
    let selected: KotOR.OdysseyModelNode | undefined;
    const error = this.editModel(`tree:${++this.treeEdits}`, label, () => { selected = edit(); }, 'none');
    if (!error) void this.showModel(this.odysseyModel, { ...view, nodeName: selected?.name ?? view.nodeName });
    return error;
  }
  private treeEdits = 0;

  addNode(parent: KotOR.OdysseyModelNode, kind: KotOR.NewNodeKind): string | undefined {
    return this.editTree(`Add ${kind}`, () => KotOR.addNode(this.odysseyModel, parent, kind));
  }

  deleteNode(node: KotOR.OdysseyModelNode): string | undefined {
    const parent = node.parent;
    return this.editTree('Delete node', () => { KotOR.deleteNode(this.odysseyModel, node); return parent; });
  }

  duplicateNode(node: KotOR.OdysseyModelNode): string | undefined {
    return this.editTree('Duplicate node', () => KotOR.duplicateNode(this.odysseyModel, node));
  }

  /** Move `node` under `parent`, at `index` among its children (the end when left out). */
  reparentNode(node: KotOR.OdysseyModelNode, parent: KotOR.OdysseyModelNode, index?: number): string | undefined {
    if (node.parent === parent && index === undefined) return undefined;
    return this.editTree('Move node', () => { KotOR.reparentNode(this.odysseyModel, node, parent, index); return node; });
  }

  copyNode(node: KotOR.OdysseyModelNode): string | undefined {
    try {
      const copy = KotOR.copyNodeTree(this.odysseyModel, node);
      const written = KotOR.OdysseyModelBinaryWriter.write(copy, { preferSourceMdl: false, game: copy.engine });
      TabModelViewerState.nodeClipboard = { mdl: written.mdl, mdx: written.mdx, name: node.name };
      return undefined;
    } catch (e) {
      return e instanceof Error ? e.message : String(e);
    }
  }

  cutNode(node: KotOR.OdysseyModelNode): string | undefined {
    return this.copyNode(node) ?? this.deleteNode(node);
  }

  /** Paste the copied nodes under `parent`. */
  pasteNode(parent: KotOR.OdysseyModelNode): string | undefined {
    const clip = TabModelViewerState.nodeClipboard;
    if (!clip) return 'Nothing has been copied.';
    return this.editTree('Paste node', () => {
      const copy = KotOR.OdysseyModel.FromBuffers(clip.mdl, clip.mdx, { preserveSourceBinary: false });
      return KotOR.pasteNodeTree(this.odysseyModel, parent, copy, clip.name);
    });
  }

  // ---------------------------------------------------------------------------
  // Animations: the model's own, which it saves, and those it takes from its
  // supermodels, which are only shown. Only the model's own can be edited.
  // ---------------------------------------------------------------------------

  /** For each animation taken from a supermodel, the supermodel it's from. */
  animationSources = new Map<string, KotOR.OdysseyModel>();

  /** The model's own animation the drawn `animation` plays, if it's one of the model's own. */
  ownAnimation(animation: KotOR.OdysseyModelAnimation | undefined): KotOR.OdysseyModelAnimation | undefined {
    if (!animation || !this.odysseyModel) return undefined;
    const name = String(animation.name ?? '').toLowerCase();
    return this.odysseyModel.animations.find((a) => a.nodes === animation.nodes)
      ?? this.odysseyModel.animations.find((a) => String(a.name ?? '').toLowerCase() === name);
  }

  isOwnAnimation(animation: KotOR.OdysseyModelAnimation | undefined): boolean {
    return !!this.ownAnimation(animation);
  }

  /** The supermodel an animation is taken from, by name. */
  animationSourceName(animation: KotOR.OdysseyModelAnimation | undefined): string | undefined {
    if (!animation || this.isOwnAnimation(animation)) return undefined;
    const source = this.animationSources.get(String(animation.name ?? '').toLowerCase());
    return source ? KotOR.modelName(source) : undefined;
  }

  /** Which animations the timeline's list shows. */
  animationFilter: 'all' | 'own' | 'inherited' = 'all';

  /** Select a node of the drawn model by name (from the timeline). */
  selectNodeByName(name: string): void {
    const sceneNode = this.findSceneNodeByName(name);
    if (!sceneNode) return;
    this.allowNonSelectModeSelection = true;
    this.applySelectedOdysseyNode(sceneNode);
    this.allowNonSelectModeSelection = false;
    if (this.trackFilterScope === 'selectedNode') {
      this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
    }
  }

  /** The current animation can be edited: it's one of the model's own. */
  /** The animation edits apply to: the one an edit is about to show, else the one shown. */
  get editingAnimation(): KotOR.OdysseyModelAnimation | undefined {
    const pending = this.pendingAnimationName?.toLowerCase();
    return (pending && this.odysseyModel?.animations.find((a) => String(a.name).toLowerCase() === pending)) || this.currentAnimation;
  }

  get canEditAnimation(): boolean {
    return this.isOwnAnimation(this.currentAnimation);
  }

  /** Find which supermodel each animation the model doesn't have comes from. */
  private async loadAnimationSources(): Promise<void> {
    const sources = new Map<string, KotOR.OdysseyModel>();
    const own = new Set((this.odysseyModel?.animations ?? []).map((a) => String(a.name ?? '').toLowerCase()));
    let name = String(this.odysseyModel?.modelHeader?.superModelName ?? '').toLowerCase();
    for (let depth = 0; name && name.indexOf('null') === -1 && depth < 8; depth++) {
      const superModel: KotOR.OdysseyModel | undefined = await KotOR.MDLLoader.loader.load(name).catch((): undefined => undefined);
      if (!superModel) break;
      for (const animation of superModel.animations ?? []) {
        const n = String(animation.name ?? '').toLowerCase();
        if (!own.has(n) && !sources.has(n)) sources.set(n, superModel);
      }
      name = String(superModel.modelHeader?.superModelName ?? '').toLowerCase();
    }
    this.animationSources = sources;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onAnimationChange', [this]);
  }

  /**
   * Change the model's animations as one undo step, then draw the model
   * again showing the animation named `select` returns.
   */
  /** The animation an edit still being shown will open, so a quick second edit keeps it. */
  private pendingAnimationName: string | undefined;

  private editAnimations(label: string, edit: () => string | undefined): string | undefined {
    const view = this.viewState();
    if (this.pendingAnimationName) view.animationName = this.pendingAnimationName;
    let show: string | undefined;
    const error = this.editModel(`anim:${++this.treeEdits}`, label, () => { show = edit(); }, 'none');
    if (!error) {
      const animationName = show ?? view.animationName;
      this.pendingAnimationName = animationName;
      void this.showModel(this.odysseyModel, { ...view, animationName, trackId: undefined, keyIndex: undefined })
        .then(() => {
          if (this.pendingAnimationName === animationName) this.pendingAnimationName = undefined;
          if (this.transformTarget !== 'animation') this.setTransformTarget('animation');
          else if (this.currentAnimation) this.model.playAnimation(this.currentAnimation, true);
        });
    }
    return error;
  }

  newAnimation(name: string, length = 1): string | undefined {
    return this.editAnimations('New animation', () => KotOR.newAnimation(this.odysseyModel, name, length).name);
  }

  /** Copy an animation, the model's own or a supermodel's, into the model. A supermodel's keeps its name, so the copy plays in its place. */
  copyAnimationIntoModel(animation: KotOR.OdysseyModelAnimation, name?: string): string | undefined {
    const own = this.ownAnimation(animation);
    const source = own ? this.odysseyModel : this.animationSources.get(String(animation.name).toLowerCase());
    if (!source) return `Where "${animation.name}" comes from isn't known yet.`;
    const target = name ?? (own ? KotOR.freeAnimationName(this.odysseyModel, `${animation.name}`) : animation.name);
    return this.editAnimations(own ? 'Duplicate animation' : 'Copy animation into model',
      () => KotOR.copyAnimation(this.odysseyModel, source, animation.name, target).name);
  }

  renameAnimation(animation: KotOR.OdysseyModelAnimation, name: string): string | undefined {
    const own = this.ownAnimation(animation);
    if (!own) return 'Animations from a supermodel can\'t be renamed. Copy it into the model first.';
    return this.editAnimations('Rename animation', () => { KotOR.renameAnimation(this.odysseyModel, own, name); return own.name; });
  }

  deleteAnimation(animation: KotOR.OdysseyModelAnimation): string | undefined {
    const own = this.ownAnimation(animation);
    if (!own) return 'Animations from a supermodel aren\'t the model\'s to delete.';
    return this.editAnimations('Delete animation', () => { KotOR.deleteAnimation(this.odysseyModel, own); return undefined; });
  }

  setAnimationTiming(timing: { length?: number; transition?: number; animRoot?: string }): string | undefined {
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return 'Animations from a supermodel can\'t be changed. Copy it into the model first.';
    return this.editAnimations('Animation timing', () => { KotOR.setAnimationTiming(own, timing); return own.name; });
  }

  /** Add (no index) or change an event of the current animation. */
  setAnimationEvent(index: number | undefined, event: { time: number; name: string }): string | undefined {
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return 'Animations from a supermodel can\'t be changed. Copy it into the model first.';
    return this.editAnimations(index === undefined ? 'Add event' : 'Change event', () => { KotOR.setAnimationEvent(own, index, event); return own.name; });
  }

  deleteAnimationEvent(index: number): string | undefined {
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return 'Animations from a supermodel can\'t be changed.';
    return this.editAnimations('Delete event', () => { KotOR.deleteAnimationEvent(own, index); return own.name; });
  }

  /** Give a node of the current animation a track of keys of a kind. */
  addTrack(nodeName: string, type: number): string | undefined {
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return 'Animations from a supermodel can\'t be changed. Copy it into the model first.';
    return this.editAnimations('Add track', () => { KotOR.addTrack(this.odysseyModel, own, nodeName, type, this.getCurrentAnimationElapsed()); return own.name; });
  }

  deleteTrack(nodeName: string, type: number): string | undefined {
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return 'Animations from a supermodel can\'t be changed.';
    return this.editAnimations('Delete track', () => { KotOR.deleteTrack(own, nodeName, type); return own.name; });
  }

  // ---------------------------------------------------------------------------
  // Keys: several can be selected, moved, copied and deleted together.
  // ---------------------------------------------------------------------------

  /** The selected keys, each with the track it's on. */
  selectedKeys = new Map<KotOR.IOdysseyControllerFrameGeneric, string>();
  /** Keys copied, as times after the first of them, by track. */
  static keyClipboard: { trackId: string; offset: number; key: KotOR.IOdysseyControllerFrameGeneric }[] | undefined;
  /** Keys being dragged, and the times they started at. */
  private keyDragStart: Map<KotOR.IOdysseyControllerFrameGeneric, number> | undefined;
  private keyDragCaptured = false;
  /** One frame of the game's 30 per second, which dragged keys snap to. */
  static readonly FRAME = 1 / 30;

  /** Select keys: in place of the selection, added to it, or toggled in it. */
  selectKeys(keys: { trackId: string; key: KotOR.IOdysseyControllerFrameGeneric }[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
    if (mode === 'replace') this.selectedKeys.clear();
    for (const { trackId, key } of keys) {
      if (mode === 'toggle' && this.selectedKeys.has(key)) this.selectedKeys.delete(key);
      else this.selectedKeys.set(key, trackId);
    }
    // The last key picked is the one the inspector shows.
    const last = keys[keys.length - 1];
    if (last && this.selectedKeys.has(last.key)) {
      const track = this.getTrackById(last.trackId, false);
      const index = track ? track.keys.indexOf(last.key) : -1;
      if (track && index >= 0) {
        this.selectedTrack = track;
        this.selectedKey = { trackId: last.trackId, keyIndex: index };
        this.selected_frame = last.key;
      }
    } else if (!this.selectedKeys.size) {
      this.selectedKey = undefined;
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeySelectionChange', [this.selectedKey, this.selectedTrack]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  /** Tell the drawn model which nodes' keys changed. */
  private keysChanged(trackIds: Iterable<string>): void {
    const names = new Set<string>();
    for (const id of trackIds) names.add(id.split('::')[0]);
    for (const name of names) {
      const node = this.odysseyModel?.nodes.get(name);
      if (node) this.odysseyModel.markControllerKeyframesChanged(node.uuid, this.currentAnimation?.name);
    }
    this.markModelChanged();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  /** Start dragging the selected keys (one undo step for the whole drag). */
  beginKeyDrag(): boolean {
    if (!this.canEditAnimation || !this.selectedKeys.size) return false;
    // The undo step is taken on the first move, so a click that moves nothing leaves none.
    this.keyDragCaptured = false;
    this.keyDragStart = new Map([...this.selectedKeys.keys()].map((key) => [key, key.time]));
    return true;
  }

  /** Move the dragged keys `delta` seconds from where they started, on whole frames unless `free`. */
  dragKeys(delta: number, free = false): void {
    if (!this.keyDragStart) return;
    const length = this.getCurrentAnimationLength();
    const starts = [...this.keyDragStart.values()];
    // The keys move together, stopping where the first or last meets an end.
    let d = Math.max(-Math.min(...starts), Math.min(length - Math.max(...starts), delta));
    if (!free) d = Math.round(d / TabModelViewerState.FRAME) * TabModelViewerState.FRAME;
    if (!this.keyDragCaptured) {
      if (Math.abs(d) < 1e-9) return;
      this.captureUndoSnapshot();
      this.keyDragCaptured = true;
    }
    for (const [key, start] of this.keyDragStart) key.time = Math.max(0, Math.min(length, start + d));
    const tracks = new Set(this.selectedKeys.values());
    for (const id of tracks) this.getTrackById(id, false)?.controller.data.sort((a, b) => a.time - b.time);
    this.keysChanged(tracks);
  }

  endKeyDrag(): void {
    this.keyDragStart = undefined;
    if (this.selectedKey) this.selectKeys([...this.selectedKeys].map(([key, trackId]) => ({ trackId, key })), 'replace');
  }

  deleteSelectedKeys(): void {
    if (!this.canEditAnimation || !this.selectedKeys.size) return;
    this.captureUndoSnapshot();
    const tracks = new Set(this.selectedKeys.values());
    for (const id of tracks) {
      const track = this.getTrackById(id, false);
      if (track) track.controller.data = track.controller.data.filter((key) => !this.selectedKeys.has(key));
      if (track) track.controller.frameCount = track.controller.data.length;
    }
    this.selectedKeys.clear();
    this.selectedKey = undefined;
    this.keysChanged(tracks);
  }

  copySelectedKeys(): void {
    if (!this.selectedKeys.size) return;
    const first = Math.min(...[...this.selectedKeys.keys()].map((k) => k.time));
    TabModelViewerState.keyClipboard = [...this.selectedKeys].map(([key, trackId]) => ({ trackId, offset: key.time - first, key: { ...key } }));
  }

  /** Paste copied keys from the playhead on, onto the same nodes and kinds of track. */
  pasteKeys(): string | undefined {
    const clip = TabModelViewerState.keyClipboard;
    if (!clip?.length) return 'No keys have been copied.';
    if (!this.canEditAnimation) return 'Animations from a supermodel can\'t be changed. Copy it into the model first.';
    this.captureUndoSnapshot();
    const at = this.getCurrentAnimationElapsed();
    const length = this.getCurrentAnimationLength();
    const pasted: { trackId: string; key: KotOR.IOdysseyControllerFrameGeneric }[] = [];
    for (const entry of clip) {
      const [nodeName, type] = entry.trackId.split('::');
      const track = this.ensureTrackForNodeController(nodeName, Number(type));
      if (!track) continue;
      const time = Math.min(length, at + entry.offset);
      const data = track.controller.data;
      const existing = data.findIndex((k) => Math.abs(k.time - time) < 1e-4);
      const key = { ...entry.key, time };
      if (existing >= 0) data[existing] = key; else data.push(key);
      data.sort((a, b) => a.time - b.time);
      track.controller.frameCount = data.length;
      pasted.push({ trackId: track.id, key });
    }
    this.keysChanged(pasted.map((p) => p.trackId));
    this.selectKeys(pasted);
    return undefined;
  }

  /** Set a key's time and values (the inspector). */
  setKeyValues(trackId: string, key: KotOR.IOdysseyControllerFrameGeneric, patch: Partial<KotOR.IOdysseyControllerFrameGeneric>): void {
    if (!this.canEditAnimation) return;
    this.captureCoalescedUndo(`key:${trackId}`, 800, 'Set key');
    Object.assign(key, patch);
    key.time = Math.max(0, Math.min(this.getCurrentAnimationLength(), key.time));
    const track = this.getTrackById(trackId, false);
    track?.controller.data.sort((a, b) => a.time - b.time);
    if (track) this.selectKeys([{ trackId, key }]);
    this.keysChanged([trackId]);
  }

  /** Key where the selected node is and how it's turned, at the playhead. */
  keySelectedNode(): string | undefined {
    if (!this.canEditAnimation) return 'Animations from a supermodel can\'t be changed. Copy it into the model first.';
    const node = this.selectedNode;
    const modelNode = this.selectedModelNode;
    if (!node || !modelNode?.name) return 'Select a node to key.';
    this.captureUndoSnapshot();
    this.upsertNodeControllerKeyAtCurrentTime(modelNode.name, KotOR.OdysseyModelControllerType.Position, this.positionKeyFor(modelNode, node.position));
    this.upsertNodeControllerKeyAtCurrentTime(modelNode.name, KotOR.OdysseyModelControllerType.Orientation, {
      x: node.quaternion.x, y: node.quaternion.y, z: node.quaternion.z, w: node.quaternion.w,
    });
    return undefined;
  }

  /** A position key holds where a node is relative to where it rests. */
  private positionKeyFor(modelNode: KotOR.OdysseyModelNode, position: { x: number; y: number; z: number }): { x: number; y: number; z: number } {
    const own = this.odysseyModel?.nodes.get(String(modelNode.name).toLowerCase()) ?? modelNode;
    const rest = own.controllers.get(KotOR.OdysseyModelControllerType.Position)?.data?.[0] ?? own.position;
    return { x: position.x - (rest.x ?? 0), y: position.y - (rest.y ?? 0), z: position.z - (rest.z ?? 0) };
  }


  public openFile(file?: EditorFile){
    return new Promise<KotOR.GpuOdysseyModel>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }

      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;
        this.tabName = this.file.getFilename();

        this.loadEditorFile(file, undefined, (response) => {
          if(!isNonEmptyEditorBuffer(response?.buffer)){
            console.warn('TabModelViewerState: empty MDL buffer', this.file?.getFilename());
            this.processEventListener('onEditorFileLoad', [this]);
            resolve(this.model);
            return;
          }
          this.mdl = response.buffer;
          this.mdx = (response.buffer2 as Buffer) ?? new Uint8Array(0);
          const head = new TextDecoder("utf-8", { fatal: false }).decode(
            this.mdl.subarray(0, Math.min(512, this.mdl.length)),
          );
          const asciiMdl = /\b(beginmodelgeom|newmodel|# MODEL ASCII)\b/i.test(head);
          // A compiled model starts with four zero bytes.
          if(!asciiMdl && (this.mdl.length < 12 || this.mdl.subarray(0, 4).some((byte) => byte !== 0))){
            throw new Error('It is damaged, or not a model.');
          }
          this.modelFormat = asciiMdl ? 'ascii' : 'binary';
          if(!asciiMdl && missingMdxBytes(this.mdl, this.mdx)){
            const name = file!.resref || this.tabName;
            notifyError(`${name}.mdx is missing or incomplete, so the meshes of ${name}.mdl are empty. Put it next to the .mdl and open the model again. Saving now would lose them.`);
          }
          const odysseyModel = asciiMdl
            ? KotOR.parseOdysseyModelAscii(new TextDecoder("utf-8").decode(this.mdl))
            : new KotOR.OdysseyModel(
              new BinaryReader(response.buffer),
              new BinaryReader((response.buffer2 as Buffer) ?? new Uint8Array(0)),
            );
          this.clearUndoHistory();
          this.showModel(odysseyModel).then((model) => {
            resolve(model ?? this.model);
          }).catch((err) => {
            console.warn('TabModelViewerState: model build failed', err);
            this.processEventListener('onEditorFileLoad', [this]);
            resolve(this.model);
          });
        }).catch((err) => {
          console.warn('TabModelViewerState: readFile failed', err);
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.model);
        });
      }
    });
  }

  show(): void {
    super.show();
    this.ui3DRenderer.enabled = true;
    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }

  animate(delta: number = 0){
    if(this.model){
      if(this.transformTarget === 'animation' && this.currentAnimation != this.model.animationManager.currentAnimation){
        this.model.animationManager.currentAnimation = this.currentAnimation;
        this.model.animationManager.currentAnimationState = this.currentAnimationState;
      }
      const manager = this.model.animationManager;
      if (manager.currentAnimation) {
        const ended = advanceModelClip(
          manager.currentAnimationState, delta,
          { length: manager.currentAnimation.length, paused: this.paused, looping: this.looping },
          (step) => this.model.update(step),
        );
        this.currentAnimationState = manager.currentAnimationState;
        if (ended) this.pause();
      } else {
        this.model.update(delta);
      }

      if (this.keyframeEditorEnabled && this.followCameraHook && this.ui3DRenderer.cameras.length) {
        const hookCam = this.ui3DRenderer.cameras[0];
        if (hookCam && this.ui3DRenderer.currentCamera !== hookCam) {
          this.setCamera(hookCam);
        }
      }
    }
    this.processEventListener('onAnimate', [delta]);
  }



  keyframeTrackZoomIn(){
    this.timelineZoom += 25;

    if(this.timelineZoom > this.max_timeline_zoom){
      this.timelineZoom = this.max_timeline_zoom;
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFrameTrackZoomIn', [this]);
  }

  keyframeTrackZoomOut(){
    this.timelineZoom -= 25;

    if(this.timelineZoom < this.min_timeline_zoom){
      this.timelineZoom = this.min_timeline_zoom;
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFrameTrackZoomOut', [this]);
  }

  setAnimationByIndex(index: number = 0){
    this.selectedAnimationIndex = index;
    const animation = this.animations[index];
    if(animation){
      this.transformTarget = 'animation';
      this.processEventListener<TabModelViewerStateEventListenerTypes>('onTransformTargetChange', ['animation']);
      this.model.playAnimation(animation, true);
      this.currentAnimation = animation;
    }else{
      this.selectedAnimationIndex = 0;
      this.currentAnimation = this.animations[0];
    }
    this.selectedTrack = undefined;
    this.selectedKey = undefined;
    this.selectedKeys.clear();
    this.dragging_frame = undefined;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onAnimationChange', [this]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  getCurrentAnimationLength(){
    if(!this.currentAnimation) return 0;
    return this.currentAnimation.length;
  }

  getCurrentAnimationElapsed(){
    if(!this.currentAnimationState) return 0;
    return this.currentAnimationState.elapsed;
  }

  playAnimation(){
    // if(!this.currentAnimation){
    // this.pause;
    // return;
    // }
    // if(this.currentAnimation != this.model.animationManager.currentAnimation){
    // this.model.playAnimation(this.currentAnimation, this.looping);
    // }else{
    // this.stopAnimation;
    // }
    // this.play;
  }

  stopAnimation(){
    this.model.stopAnimation();
    this.pause();
  }

  play(){
    if(!this.currentAnimation) return;
    this.setTransformTarget('animation');

    if(this.currentAnimation != this.model.animationManager.currentAnimation){
      this.model.playAnimation(this.currentAnimation, true);
    }else if(!this.looping && isModelClipAtEnd(this.getCurrentAnimationElapsed(), this.getCurrentAnimationLength())){
      this.restartClip();
    }
    this.paused = false;
    this.processEventListener('onPlay');
  }

  /** Back to the clip's start, with its events due again. */
  private restartClip(): void {
    Object.assign(this.currentAnimationState, { elapsed: 0, lastTime: 0, lastEvent: -1 });
    this.currentAnimationState.events.length = 0;
  }

  pause(){
    this.paused = true;
    this.processEventListener('onPause');
  }

  stop(){
    this.paused = true;
    this.stopAnimation();
  }

  seek(time: number = 0){
    if(this.currentAnimation && this.currentAnimationState){
      if(time < 0) time = 0;
      if(time > this.currentAnimation.length) time = this.currentAnimation.length;
      this.currentAnimationState.elapsed = time;
    }
  }

  setLooping(loop: boolean = false){
    this.looping = loop;
    this.processEventListener('onLoopChange', [this.looping]);
  }

  destroy(): void {
    if (this.model) {
      this.model.removeEventListener('odysseyInstanceReplaced', this.onOdysseyInstanceReplaced as any);
    }
    this.editorSync?.dispose();
    this.editorSync = undefined;
    if (this.transformControlsBound && this.ui3DRenderer.transformControls) {
      this.ui3DRenderer.transformControls.removeEventListener('change', this.transformControlsChangeHandler);
      this.ui3DRenderer.transformControls.removeEventListener('mouseDown', this.transformControlsMouseDownHandler);
      this.transformControlsBound = false;
    }
    this.ui3DRenderer.destroy();
    this.disposeLayout();
    super.destroy();
  }

  loadLayout(key?: KotOR.IKEYEntry){
    this.disposeLayout();
    if(key) {
      // this.layoutSceneGraphNode
      return new Promise<void>( async (resolve, reject) => {
        const data = await KotOR.KEYManager.Key.getFileBuffer(key);
        // this.tab.tabLoader.SetMessage(`Loading: Layout...`);
        // this.tab.tabLoader.Show;
        const lyt = new KotOR.LYTObject(data);
        this.layout = lyt;
        for(let i = 0, len = this.layout.rooms.length; i < len; i++){
          let room = this.layout.rooms[i];
          // this.tabLoader.SetMessage(`Loading: ${room.name}`);
          let mdl = await KotOR.MDLLoader.loader.load(room.name);
          if(mdl){
            let model = await this.ui3DRenderer.createModel(mdl, { static: true, receiveShadow: true });
            if(model){
              model.position.copy( room.position )
              this.layout_group.add(model);
            }
          }
          this.layoutSceneGraphNode.addChildNode(
            new SceneGraphNode({
              name: room.name,
            })
          )
        }
        this.ui3DRenderer.sceneGraphManager.rebuild();
        KotOR.TextureLoader.LoadQueue().then(() => {
          resolve();
        });
      });
    }
  }



  disposeLayout(){
    this.layoutSceneGraphNode.setNodes([]);
    this.ui3DRenderer.sceneGraphManager.rebuild();
    try{
      if(this.layout_group.children.length){
        let modelIndex = this.layout_group.children.length - 1;
        while(modelIndex >= 0){
          let model = this.layout_group.children[modelIndex] as KotOR.GpuOdysseyModel;
          if(model){
            model.dispose();
            this.layout_group.remove(model);
          }
          modelIndex--;
        }
      }
      // this.modelViewSideBarComponent.buildNodeTree;
    }catch(e){
      console.error(e);
    }
    // this.layout = undefined;
  }

  setRandomReferencePosition(spread: number = 1){
    this.ui3DRenderer.referenceNode.position.set(
      (Math.random()-0.5*2) * spread,
      (Math.random()-0.5*2) * spread,
      (Math.random()-0.5*2) * spread
    );
  }

  getAvailableCameras(): { name: string; camera: KotOR.Gpu.PerspectiveCamera; isMain: boolean }[] {
    const result: { name: string; camera: KotOR.Gpu.PerspectiveCamera; isMain: boolean }[] = [];
    result.push({ name: 'Main', camera: this.ui3DRenderer.camera, isMain: true });
    for (const cam of this.ui3DRenderer.cameras) {
      result.push({ name: cam.name || 'Camera Hook', camera: cam, isMain: false });
    }
    return result;
  }

  setCamera(camera: KotOR.Gpu.PerspectiveCamera) {
    const isMain = camera === this.ui3DRenderer.camera;
    this.ui3DRenderer.currentCamera = camera;

    if (this.ui3DRenderer.orbitControls) {
      this.ui3DRenderer.orbitControls.enabled = isMain;
    }

    camera.aspect = this.ui3DRenderer.width / this.ui3DRenderer.height;
    camera.updateProjectionMatrix();

    this.processEventListener<TabModelViewerStateEventListenerTypes>('onCameraChange', [camera]);
  }

  setCameraFov(camera: KotOR.Gpu.PerspectiveCamera, fov: number) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onCameraChange', [camera]);
  }

  setControlMode(mode: TabModelViewerControlMode): void {
    if (this.controlMode === mode) return;
    this.controlMode = mode;
    if (this.ui3DRenderer.transformControls) {
      if (mode === TabModelViewerControlMode.TRANSLATE) {
        this.ui3DRenderer.transformControls.mode = 'translate';
      } else if (mode === TabModelViewerControlMode.ROTATE) {
        this.ui3DRenderer.transformControls.mode = 'rotate';
      }
    }
    this.ui3DRenderer.disableSelection = this.controlMode !== TabModelViewerControlMode.SELECT;
    this.syncTransformControlAttachment();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onControlModeChange', [mode]);
  }

  private applySelectedOdysseyNode(odysseyNode: KotOR.GpuOdysseyNode | undefined): void {
    if (odysseyNode) {
      this.selectedNode = odysseyNode;
      this.selectedModelNode = odysseyNode.odysseyModelNode;
    } else {
      this.selectedNode = undefined;
      this.selectedModelNode = undefined;
    }
    this.model?.selectEditorBone(this.selectedModelNode);
    this.syncTransformControlAttachment();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onNodeSelect', [this.selectedNode, this.selectedModelNode]);
  }

  private findSceneNodeByName(nodeName: string): KotOR.GpuOdysseyNode | undefined {
    if (!this.model || !nodeName) return undefined;
    const normalized = nodeName.toLowerCase().trim();
    const roots: KotOR.GpuOdysseyModel[] = [this.model, ...this.model.attachments];
    if (this.model.head) roots.push(this.model.head);
    for (let i = 0; i < roots.length; i++) {
      const node = roots[i].nodes.get(normalized);
      if (node) return node;
    }
    return undefined;
  }

  private bindTransformControlsEvents(): void {
    const controls = this.ui3DRenderer.transformControls;
    if (!controls || this.transformControlsBound) return;
    controls.addEventListener('change', this.transformControlsChangeHandler);
    controls.addEventListener('mouseDown', this.transformControlsMouseDownHandler);
    this.transformControlsBound = true;
  }

  private onTransformControlsMouseDown(): void {
    this.captureUndoSnapshot();
  }

  private syncTransformControlAttachment(): void {
    const controls = this.ui3DRenderer.transformControls;
    if (!controls) return;
    if (!this.selectedNode || this.controlMode === TabModelViewerControlMode.SELECT) {
      controls.detach();
      (controls as any).visible = false;
      return;
    }
    (controls as any).visible = true;
    controls.attach(this.selectedNode);
  }

  private onTransformControlsChange(): void {
    // TransformControls emits change events on hover/axis highlight; only write keys during active drags.
    if (!this.ui3DRenderer.transformControlsDragging) return;
    if (!this.selectedNode || !this.selectedModelNode) return;
    if (this.controlMode !== TabModelViewerControlMode.TRANSLATE && this.controlMode !== TabModelViewerControlMode.ROTATE) return;

    if (this.transformTarget === 'model') {
      // Where the node rests: its own nodes only, not a supermodel's or an attachment's.
      if (!this.isOwnNode(this.selectedModelNode)) return;
      if (this.controlMode === TabModelViewerControlMode.TRANSLATE) {
        KotOR.setNodeRestPosition(this.selectedModelNode, this.selectedNode.position);
      } else {
        KotOR.setNodeRestOrientation(this.selectedModelNode, this.selectedNode.quaternion);
      }
      this.odysseyModel.markNodeTransformChanged(this.selectedModelNode.uuid);
      this.markModelChanged();
      return;
    }
    // A supermodel's animations are only shown: the drag moves nothing that's kept.
    if (!this.canEditAnimation) return;

    const nodeName = this.selectedModelNode.name;
    if (!nodeName) return;

    if (this.controlMode === TabModelViewerControlMode.TRANSLATE) {
      this.upsertNodeControllerKeyAtCurrentTime(nodeName, KotOR.OdysseyModelControllerType.Position,
        this.positionKeyFor(this.selectedModelNode, this.selectedNode.position));
      return;
    }

    if (this.controlMode === TabModelViewerControlMode.ROTATE) {
      this.upsertNodeControllerKeyAtCurrentTime(nodeName, KotOR.OdysseyModelControllerType.Orientation, {
        x: this.selectedNode.quaternion.x,
        y: this.selectedNode.quaternion.y,
        z: this.selectedNode.quaternion.z,
        w: this.selectedNode.quaternion.w,
      });
    }
  }

  private upsertNodeControllerKeyAtCurrentTime(
    nodeName: string,
    controllerType: number,
    patch: Partial<KotOR.IOdysseyControllerFrameGeneric>,
  ): void {
    const track = this.ensureTrackForNodeController(nodeName, controllerType);
    if (!track) return;
    const trackId = track.id;
    const t = this.getCurrentAnimationElapsed();
    const epsilon = 1 / 120;
    const keyIndex = track.keys.findIndex((k) => Math.abs((k.time ?? 0) - t) <= epsilon);
    if (keyIndex >= 0) {
      this.updateKey(trackId, keyIndex, patch, { captureUndo: false });
      return;
    }
    this.addKeyAtCurrentTime(trackId, { captureUndo: false });
    const selectedIndex = this.selectedKey?.trackId === trackId ? this.selectedKey.keyIndex : -1;
    if (selectedIndex >= 0) {
      this.updateKey(trackId, selectedIndex, patch, { captureUndo: false });
    }
  }

  private ensureTrackForNodeController(nodeName: string, controllerType: number): ModelViewerEditableTrack | undefined {
    const trackId = TabModelViewerState.getTrackId(nodeName, controllerType);
    let track = this.getTrackById(trackId, false);
    if (track) return track;
    const own = this.ownAnimation(this.editingAnimation);
    if (!own) return undefined;

    const normalized = nodeName.toLowerCase().trim();
    let animNode: KotOR.OdysseyModelAnimationNode;
    try {
      // A node the animation doesn't key yet gets a node in it.
      animNode = KotOR.animationNodeFor(this.odysseyModel, own, normalized);
    } catch {
      return undefined;
    }

    const newController = KotOR.trackController(controllerType, this.odysseyModel.nodes.get(normalized)?.nodeType ?? animNode.nodeType);
    animNode.controllers.set(controllerType, newController);
    if (this.odysseyModel) {
      const sourceNode = this.odysseyModel.nodes.get(normalized);
      if (sourceNode) {
        this.odysseyModel.markControllerKeyframesChanged(sourceNode.uuid, this.currentAnimation?.name);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
    track = this.getTrackById(trackId, false);
    return track;
  }

  setKeyframeEditorEnabled(enabled: boolean): void {
    if (this.keyframeEditorEnabled === enabled) return;
    this.keyframeEditorEnabled = enabled;
    if (!enabled) {
      this.selectedTrack = undefined;
      this.selectedKey = undefined;
      this.dragging_frame = undefined;
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  setTrackFilterScope(scope: ModelViewerTrackFilterScope): void {
    if (this.trackFilterScope === scope) return;
    this.trackFilterScope = scope;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  setFollowCameraHook(enabled: boolean): void {
    if (this.followCameraHook === enabled) return;
    this.followCameraHook = enabled;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  private static getTrackId(nodeName: string, controllerType: number): string {
    return `${nodeName.toLowerCase().trim()}::${controllerType}`;
  }

  private static isCameraHookNodeName(name: string): boolean {
    const n = name.toLowerCase().trim();
    return n === 'camerahook' || n.endsWith('camerahook');
  }

  private buildEditableTracks(respectFilter: boolean): ModelViewerEditableTrack[] {
    if (!this.currentAnimation) return [];
    const tracks: ModelViewerEditableTrack[] = [];
    const selectedNodeName = this.selectedModelNode?.name?.toLowerCase().trim();
    for (let i = 0; i < this.currentAnimation.nodes.length; i++) {
      const node = this.currentAnimation.nodes[i];
      const isCameraHook = TabModelViewerState.isCameraHookNodeName(node.name);
      if (respectFilter && this.trackFilterScope === 'selectedNode' && selectedNodeName && node.name.toLowerCase().trim() !== selectedNodeName) {
        continue;
      }
      if (respectFilter && this.trackFilterScope === 'cameraHook' && !isCameraHook) {
        continue;
      }
      for (const [controllerType, controller] of node.controllers.entries()) {
        if (!(controller instanceof KotOR.OdysseyController)) continue;
        tracks.push({
          id: TabModelViewerState.getTrackId(node.name, controllerType),
          nodeName: node.name,
          nodeType: node.nodeType,
          controllerType,
          label: `${node.name} / ${KotOR.OdysseyModelControllerType[controllerType] ?? controllerType}`,
          isCameraHook,
          controller,
          keys: controller.data,
        });
      }
    }
    return tracks;
  }

  getEditableTracks(): ModelViewerEditableTrack[] {
    return this.buildEditableTracks(true);
  }

  private getTrackById(trackId: string, respectFilter: boolean = true): ModelViewerEditableTrack | undefined {
    return this.buildEditableTracks(respectFilter).find((t) => t.id === trackId);
  }

  getCameraHookTrackIds(): string[] {
    return this.getEditableTracks().filter((t) => t.isCameraHook).map((t) => t.id);
  }

  selectCameraHookByNodeName(name: string): void {
    if (!this.currentAnimation) return;
    const n = name.toLowerCase().trim();
    const node = this.currentAnimation.nodes.find((entry) => entry.name.toLowerCase().trim() === n);
    if (!node) return;
    this.selectedModelNode = node;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onNodeSelect', [this.selectedNode, this.selectedModelNode]);
    if (this.trackFilterScope === 'selectedNode') {
      this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
    }
  }

  selectTrack(trackId: string | undefined): void {
    this.selectedTrack = this.getTrackById(trackId || '', true);
    if (!this.selectedTrack) {
      this.selectedKey = undefined;
    } else if (this.selectedKey && this.selectedKey.trackId !== this.selectedTrack.id) {
      this.selectedKey = undefined;
    }
    if (this.selectedTrack) {
      this.setTransformTarget('animation');
      const sceneNode = this.findSceneNodeByName(this.selectedTrack.nodeName);
      if (sceneNode) {
        this.allowNonSelectModeSelection = true;
        this.applySelectedOdysseyNode(sceneNode);
        this.allowNonSelectModeSelection = false;
      }
      if (this.selectedTrack.controllerType === KotOR.OdysseyModelControllerType.Position) {
        this.setControlMode(TabModelViewerControlMode.TRANSLATE);
      } else if (this.selectedTrack.controllerType === KotOR.OdysseyModelControllerType.Orientation) {
        this.setControlMode(TabModelViewerControlMode.ROTATE);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onTrackSelectionChange', [this.selectedTrack]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  selectKey(trackId: string, keyIndex: number): void {
    const track = this.getTrackById(trackId, false);
    if (!track) return;
    if (keyIndex < 0 || keyIndex >= track.keys.length) return;
    this.selectedTrack = track;
    this.selectedKey = { trackId, keyIndex };
    this.selected_frame = track.keys[keyIndex];
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFrameSelect', [this.selected_frame]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeySelectionChange', [this.selectedKey, this.selectedTrack]);
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  addKeyAtCurrentTime(trackId: string, options: { captureUndo?: boolean } = {}): void {
    if (!this.canEditAnimation) return;
    if (options.captureUndo !== false) this.captureUndoSnapshot();
    const track = this.getTrackById(trackId, false);
    if (!track) return;
    const time = this.getCurrentAnimationElapsed();
    const copyFrom = track.keys.length ? track.keys[Math.max(0, track.keys.length - 1)] : undefined;
    const frame: KotOR.IOdysseyControllerFrameGeneric = {
      ...(copyFrom ? { ...copyFrom } : {}),
      time,
      x: copyFrom?.x ?? 0,
      y: copyFrom?.y ?? 0,
      z: copyFrom?.z ?? 0,
      w: copyFrom?.w ?? 1,
      value: copyFrom?.value ?? 0,
      a: copyFrom?.a ?? new Vector3(),
      b: copyFrom?.b ?? new Vector3(),
      c: copyFrom?.c ?? new Vector3(),
      isBezier: copyFrom?.isBezier ?? false,
      lastFrame: false,
    };
    track.controller.data.push(frame);
    track.controller.data.sort((a, b) => a.time - b.time);
    const newIndex = track.controller.data.indexOf(frame);
    this.selectKey(trackId, newIndex);
    if (this.file) this.file.unsaved_changes = true;
    if (this.odysseyModel) {
      const sourceNode = this.odysseyModel.nodes.get(track.nodeName.toLowerCase().trim());
      if (sourceNode) {
        this.odysseyModel.markControllerKeyframesChanged(sourceNode.uuid, this.currentAnimation?.name);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  updateKey(trackId: string, keyIndex: number, patch: Partial<KotOR.IOdysseyControllerFrameGeneric>, options: { captureUndo?: boolean } = {}): void {
    if (!this.canEditAnimation) return;
    if (options.captureUndo !== false) this.captureUndoSnapshot();
    const track = this.getTrackById(trackId, false);
    if (!track) return;
    const key = track.keys[keyIndex];
    if (!key) return;
    Object.assign(key, patch);
    if (typeof key.time === 'number') {
      key.time = Math.max(0, Math.min(this.getCurrentAnimationLength(), key.time));
    }
    track.controller.data.sort((a, b) => a.time - b.time);
    const newIndex = track.controller.data.indexOf(key);
    this.selectedKey = { trackId, keyIndex: newIndex };
    if (this.file) this.file.unsaved_changes = true;
    if (this.odysseyModel) {
      const sourceNode = this.odysseyModel.nodes.get(track.nodeName.toLowerCase().trim());
      if (sourceNode) {
        this.odysseyModel.markControllerKeyframesChanged(sourceNode.uuid, this.currentAnimation?.name);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  deleteKey(trackId: string, keyIndex: number, options: { captureUndo?: boolean } = {}): void {
    if (!this.canEditAnimation) return;
    if (options.captureUndo !== false) this.captureUndoSnapshot();
    const track = this.getTrackById(trackId, false);
    if (!track) return;
    if (keyIndex < 0 || keyIndex >= track.keys.length) return;
    track.controller.data.splice(keyIndex, 1);
    if (this.selectedKey?.trackId === trackId) {
      if (track.controller.data.length) {
        this.selectedKey = { trackId, keyIndex: Math.max(0, keyIndex - 1) };
      } else {
        this.selectedKey = undefined;
      }
    }
    if (this.file) this.file.unsaved_changes = true;
    if (this.odysseyModel) {
      const sourceNode = this.odysseyModel.nodes.get(track.nodeName.toLowerCase().trim());
      if (sourceNode) {
        this.odysseyModel.markControllerKeyframesChanged(sourceNode.uuid, this.currentAnimation?.name);
      }
    }
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyFramesChange');
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onKeyframeEditorChange', [this]);
  }

  static applyModelViewerLayers(
    model: KotOR.GpuOdysseyModel | undefined,
    layers: ModelViewerLayerVisibility,
    sceneExtras?: { layoutGroup?: KotOR.Gpu.Node; groundMesh?: KotOR.Gpu.Node; lightHelpers?: KotOR.Gpu.Node },
  ): void {
    if (sceneExtras?.layoutGroup) {
      sceneExtras.layoutGroup.visible = layers.layout;
    }
    if (sceneExtras?.groundMesh) {
      sceneExtras.groundMesh.visible = layers.ground;
    }
    if (sceneExtras?.lightHelpers) {
      sceneExtras.lightHelpers.visible = layers.lights;
    }
    if (!model) return;

    // Models hung on this one (equipment, a head) show with the child-model layer.
    for (const child of model.attachments) child.visible = layers.childModels;
    if (model.head) model.head.visible = layers.childModels;

    model.traverse((obj) => {
      if (obj.userData?.editorBone) {
        obj.visible = layers.bones;
        return;
      }
      // The camera hung on the camerahook draws its view as lines.
      const frustum = obj.userData?.frustumHelper as { visible: boolean } | undefined;
      if (frustum) {
        frustum.visible = layers.cameraHook;
        return;
      }
      if ((obj as { isLight?: boolean }).isLight) {
        obj.visible = layers.lights;
        return;
      }
      const odysseyNode = (obj as { odysseyModelNode?: KotOR.OdysseyModelNode }).odysseyModelNode;
      if (odysseyNode) {
        const nt = odysseyNode.nodeType;
        if ((nt & OdysseyModelNodeType.Emitter) === OdysseyModelNodeType.Emitter) {
          obj.visible = layers.emitters;
          return;
        }
        if ((nt & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB) {
          obj.visible = layers.walkmeshes;
        }
        // The node's own mesh, leaving its child nodes to their own layers.
        const meshVisible = TabModelViewerState.meshLayerVisible(nt, layers);
        const ownMesh = obj instanceof KotOR.GpuOdysseyNode ? obj.mesh : undefined;
        if (meshVisible !== undefined && ownMesh) ownMesh.visible = ownMesh.userData.editorHiddenMesh ? layers.hiddenMeshes : meshVisible;
      }
    });
  }

  /** Whether a node's mesh shows under the layers, by its most specific mesh type; undefined for meshless nodes. */
  static meshLayerVisible(nodeType: number, layers: ModelViewerLayerVisibility): boolean | undefined {
    if ((nodeType & OdysseyModelNodeType.AABB) === OdysseyModelNodeType.AABB) return layers.walkmeshes;
    if ((nodeType & OdysseyModelNodeType.Saber) === OdysseyModelNodeType.Saber) return layers.saber;
    if ((nodeType & OdysseyModelNodeType.Skin) === OdysseyModelNodeType.Skin) return layers.skin;
    if ((nodeType & OdysseyModelNodeType.Dangly) === OdysseyModelNodeType.Dangly) return layers.dangly;
    if ((nodeType & OdysseyModelNodeType.Mesh) === OdysseyModelNodeType.Mesh) return layers.trimesh;
    return undefined;
  }

  refreshModelViewerLayers(): void {
    TabModelViewerState.applyModelViewerLayers(this.model, this.modelViewerLayerVisibility, {
      layoutGroup: this.layout_group,
      groundMesh: this.groundMesh,
      lightHelpers: this.ui3DRenderer.group.light_helpers,
    });
    this.ui3DRenderer.render();
  }

  setLayerVisibility(key: ModelViewerLayerKey, visible: boolean): void {
    if (this.modelViewerLayerVisibility[key] === visible) return;
    this.modelViewerLayerVisibility[key] = visible;
    this.refreshModelViewerLayers();
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onModelViewerLayersChange', [this]);
  }

  toggleLayerVisibility(key: ModelViewerLayerKey): void {
    this.setLayerVisibility(key, !this.modelViewerLayerVisibility[key]);
  }

  /** Preview dangly wind for model viewer (0 / 1 / 2); ARE WindPower when not using Forge preview context. */
  setWindPower(power: 0 | 1 | 2): void {
    if (this.ui3DRenderer.windowPower === power) return;
    this.ui3DRenderer.windowPower = power;
    this.processEventListener<TabModelViewerStateEventListenerTypes>('onModelViewerLayersChange', [this]);
  }

  /** The model node `object` is, or hangs under (a mesh's node). */
  static findOdysseyNode(object: KotOR.Gpu.Node | undefined): KotOR.GpuOdysseyNode | undefined {
    let current: KotOR.Gpu.Node | null = object ?? null;
    while (current) {
      if (current instanceof KotOR.GpuOdysseyNode && current.odysseyModelNode) {
        return current;
      }
      current = current.parent;
    }
    return undefined;
  }

  async swapTexture(node: KotOR.GpuOdysseyNode, newResRef: string): Promise<void> {
    if (!node) return;
    const modelNode = node.odysseyModelNode as KotOR.OdysseyModelNodeMesh | undefined;
    const view = this.ui3DRenderer.gpuView;
    if (!modelNode || !view) return;
    await view.swapTexture(this.model, modelNode, newResRef);
  }

  async extractModelAssets(): Promise<void> {
    if (!this.odysseyModel) return;

    const modelName = this.odysseyModel.geometryHeader.modelName?.toLowerCase().trim();
    if (!modelName) return;

    const target = await promptForDirectory(modelName);
    if (!target) return;

    const progress = createProgressModal();

    const visited = new Set<string>();
    const allModels = new Set<string>();
    const allTextures = new Set<string>();

    progress.setProgress(0, 0, `Collecting model assets: ${modelName}`);
    await collectModelAssets(modelName, visited, allModels, allTextures, this.mdl, this.mdx, this.odysseyModel);
    progress.setProgress(0, 0, 'Resolving TXI texture references...');
    await collectTxiReferencedTextures(allTextures);

    const primaryName = modelName;
    const mdl = this.mdl;
    const mdx = this.mdx;
    const overrideFetch = async (resref: string) => {
      if (resref === primaryName && mdl) {
        return { mdl, mdx: mdx && mdx.length ? mdx : new Uint8Array(0) };
      }
      return fetchModelBuffers(resref);
    };

    const run = async (shown: ModalExtractionProgressState, replace?: ReadonlySet<string>): Promise<void> => {
      const written = await exportCollectedAssets(
        allModels, allTextures, target, overrideFetch,
        (cur, tot, msg) => shown.setProgress(cur, tot, msg),
        replace,
      );
      showExtractionResults({
        modelName,
        modelCount: allModels.size,
        textureCount: allTextures.size,
        ...written,
        replaceSkipped: () => run(createProgressModal(), new Set(written.skippedFiles)),
      }, shown);
    };
    await run(progress);
  }

  /** The model as its file holds it: ASCII text, or a binary MDL and its MDX. */
  private writeModelFiles(): { mdl: Uint8Array; mdx?: Uint8Array } {
    if (this.modelFormat === 'ascii') {
      return { mdl: new TextEncoder().encode(KotOR.exportOdysseyModelAscii(this.odysseyModel)) };
    }
    return KotOR.OdysseyModelBinaryWriter.write(this.odysseyModel, { preferSourceMdl: false, game: this.binaryGame });
  }

  async getUnsavedFiles(): Promise<Record<string, Uint8Array>> {
    // The game reads binary models only; a text one is not part of a build.
    if (!this.odysseyModel || this.modelFormat === 'ascii') return {};
    const files = this.writeModelFiles();
    return { mdl: files.mdl, ...(files.mdx ? { mdx: files.mdx } : {}) };
  }

  async getRecoveryFiles(): Promise<{ buffer?: Uint8Array; buffer2?: Uint8Array }> {
    if (!this.odysseyModel) return {};
    const files = this.writeModelFiles();
    return { buffer: files.mdl, buffer2: files.mdx };
  }

  /**
   * Give the model the name of the file it's saved as (its root node and the
   * nodes named after it follow), so the two never disagree. A filename no
   * model could be named for leaves the name as it is.
   */
  private async followFilename(filename: string): Promise<void> {
    const name = KotOR.modelFileStem(filename).toLowerCase();
    if (!this.odysseyModel || KotOR.modelName(this.odysseyModel) === name) return;
    if (!KotOR.isResRef(name)) {
      console.warn(`TabModelViewerState: "${name}" can't be a model name; the model keeps its own.`);
      return;
    }
    this.captureUndoSnapshot(undefined, 'Rename model');
    KotOR.renameModel(this.odysseyModel, name);
    // Node names key the drawn model: draw it again under the new ones.
    await this.showModel(this.odysseyModel, { ...this.viewState(), nodeName: undefined });
  }

  /** Save the model over its file, in the format it was opened in (an MDX beside a binary MDL). */
  async save(): Promise<boolean> {
    const file = this.getFile();
    if (!this.odysseyModel || !file) return false;
    if (!file.hasPlace()) return this.saveWithoutPlace();
    const answer = await this.mayOverwrite([file], { elsewhere: true });
    if (answer === 'elsewhere') return this.saveAs();
    if (answer === 'cancel') return false;
    try {
      await this.followFilename(file.getFilename());
      const files = this.writeModelFiles();
      if (!(await file.writeBuffer(files.mdl))) {
        this.reportNotSaved();
        return false;
      }
      if (files.mdx && !(await this.writeMdxBeside(file, files.mdx))) {
        file.unsaved_changes = true;
        return false;
      }
      this.mdl = files.mdl;
      this.mdx = files.mdx ?? new Uint8Array(0);
      return true;
    } catch (e) {
      console.error('TabModelViewerState.save', e);
      this.reportNotSaved(` ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  /** Write the MDX beside the saved MDL; in a browser without a handle for it, ask where. */
  private async writeMdxBeside(file: EditorFile, mdx: Uint8Array): Promise<boolean> {
    if (await file.writeBuffer2(mdx)) return true;
    if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) return false;
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: `${KotOR.modelFileStem(file.getFilename())}.mdx`,
        types: [{ description: 'Binary MDX', accept: { 'application/octet-stream': ['.mdx'] } }],
      });
      await TabModelViewerState.writeHandle(handle, mdx);
      file.handle2 = handle;
      file.buffer2 = mdx;
      return true;
    } catch (e: any) {
      if (e?.name !== 'AbortError') console.error('TabModelViewerState: MDX save failed', e);
      return false;
    }
  }

  /**
   * Save the model under a new name, in the format it was opened in. The
   * model takes the new file's name.
   */
  async saveAs(): Promise<boolean> {
    const file = this.getFile();
    if (!this.odysseyModel || !file) return false;
    const ascii = this.modelFormat === 'ascii';
    const ext = ascii ? 'mdl.ascii' : 'mdl';
    const baseName = KotOR.modelFileStem(file.getFilename()) || KotOR.modelName(this.odysseyModel) || 'model';
    try {
      if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
        const result = await dialog.showSaveDialog({
          title: 'Save Model As',
          defaultPath: `${baseName}.${ext}`,
          properties: ['createDirectory'],
          filters: ascii
            ? [{ name: 'MDL ASCII', extensions: ['mdl.ascii', 'mdl'] }]
            : [{ name: 'Binary MDL', extensions: ['mdl'] }],
        });
        if (result?.canceled || typeof result?.filePath !== 'string') return false;
        const mdlPath = result.filePath.replace(/\\/g, '/');
        await this.followFilename(mdlPath);
        const files = this.writeModelFiles();
        const edits = file.edits;
        await writeFileSafely(mdlPath, files.mdl);
        let mdxPath: string | undefined;
        if (files.mdx) {
          mdxPath = mdlPath.replace(/\.mdl$/i, '') + '.mdx';
          await writeFileSafely(mdxPath, files.mdx);
        }
        this.adoptSavedFile(file, { path: mdlPath, path2: mdxPath, files, edits });
        return true;
      }

      // The browser saves one file per picker: the MDL, then its MDX.
      const handle = await window.showSaveFilePicker({
        suggestedName: `${baseName}.${ext}`,
        types: [ascii
          ? { description: 'MDL ASCII', accept: { 'text/plain': ['.ascii', '.mdl'] } }
          : { description: 'Binary MDL', accept: { 'application/octet-stream': ['.mdl'] } }],
      });
      await this.followFilename(handle.name);
      const files = this.writeModelFiles();
      const edits = file.edits;
      await TabModelViewerState.writeHandle(handle, files.mdl);
      let handle2: FileSystemFileHandle | undefined;
      if (files.mdx) {
        handle2 = await window.showSaveFilePicker({
          suggestedName: `${KotOR.modelFileStem(handle.name)}.mdx`,
          types: [{ description: 'Binary MDX', accept: { 'application/octet-stream': ['.mdx'] } }],
        });
        await TabModelViewerState.writeHandle(handle2, files.mdx);
      }
      this.adoptSavedFile(file, { path: EditorFile.referenceURIForSystemVirtualName(handle.name), handle, handle2, files, edits });
      return true;
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        console.error('TabModelViewerState.saveAs', e);
        notifyError(`"${this.tabName}" was not saved: ${e?.message || e}`);
      }
      return false;
    }
  }

  private static async writeHandle(handle: FileSystemFileHandle, data: Uint8Array): Promise<void> {
    const ws = await handle.createWritable();
    await ws.write(data as BufferSource);
    await ws.close();
  }

  /** Point the tab's file at where the model was just saved. */
  private adoptSavedFile(
    file: EditorFile,
    saved: { path: string; path2?: string; handle?: FileSystemFileHandle; handle2?: FileSystemFileHandle; files: { mdl: Uint8Array; mdx?: Uint8Array }; edits: number },
  ): void {
    if (file.getPath()) ForgeState.addRecentFile(file);
    file.retarget({
      path: saved.path,
      path2: saved.path2,
      handle: saved.handle,
      handle2: saved.handle2,
      buffer: saved.files.mdl,
      buffer2: saved.files.mdx,
      edits: saved.edits,
    });
    this.mdl = saved.files.mdl;
    this.mdx = saved.files.mdx ?? new Uint8Array(0);
    this.tabName = file.getFilename();
    this.editorFileUpdated();
  }

  async exportOdysseyModelAscii(): Promise<void> {
    if (!this.odysseyModel) return;

    const baseName =
      (this.odysseyModel.geometryHeader.modelName || this.file?.getFilename() || "model")
        .replace(/\.(mdl\.ascii|mdl|mdx)$/i, "")
        .trim() || "model";
    const suggestedName = `${baseName}.mdl.ascii`;
    const text = KotOR.exportOdysseyModelAscii(this.odysseyModel);
    const payload = new TextEncoder().encode(text);

    if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
      const savePath = await dialog.showSaveDialog({
        title: "Export MDL as ASCII",
        defaultPath: suggestedName,
        properties: ["createDirectory"],
        filters: [{ name: "MDL ASCII", extensions: ["mdl.ascii", "mdl"] }],
      });
      if (!savePath?.canceled && typeof savePath?.filePath === "string") {
        await writeFileSafely(savePath.filePath, payload);
      }
      return;
    }

    try {
      const newHandle = await window.showSaveFilePicker({
        suggestedName,
        types: [
          {
            description: "MDL ASCII",
            accept: { "text/plain": [".mdl.ascii", ".mdl"] },
          },
        ],
      });
      const ws = await newHandle.createWritable();
      await ws.write(payload as BufferSource);
      await ws.close();
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      console.error("exportOdysseyModelAscii", e);
    }
  }


  /**
   * Save the model as a binary MDL and its MDX, written from the model as it
   * now stands (edits included). A model imported from ASCII is written for
   * the game Forge is set to.
   */
  async exportOdysseyModelBinary(): Promise<void> {
    if (!this.odysseyModel) return;

    const baseName =
      (this.odysseyModel.geometryHeader.modelName || this.file?.getFilename() || "model")
        .replace(/\.(mdl\.ascii|mdl|mdx)$/i, "")
        .trim() || "model";
    const game = KotOR.ApplicationProfile.GameKey === KotOR.GameEngineType.TSL
      ? OdysseyModelEngine.K2
      : OdysseyModelEngine.K1;

    let buffers: { mdl: Uint8Array; mdx: Uint8Array };
    try {
      buffers = KotOR.OdysseyModelBinaryWriter.write(this.odysseyModel, { preferSourceMdl: false, game });
    } catch (e) {
      console.error("exportOdysseyModelBinary", e);
      return;
    }

    if (KotOR.ApplicationProfile.ENV === KotOR.ApplicationEnvironment.ELECTRON) {
      const savePath = await dialog.showSaveDialog({
        title: "Export MDL/MDX",
        defaultPath: `${baseName}.mdl`,
        properties: ["createDirectory"],
        filters: [{ name: "Binary MDL", extensions: ["mdl"] }],
      });
      if (!savePath?.canceled && typeof savePath?.filePath === "string") {
        const mdlPath = savePath.filePath;
        const mdxPath = mdlPath.replace(/\.mdl$/i, "") + ".mdx";
        await writeFileSafely(mdlPath, buffers.mdl);
        await writeFileSafely(mdxPath, buffers.mdx);
      }
      return;
    }

    // The browser saves one file per picker: the MDL, then its MDX.
    try {
      for (const [ext, data] of [["mdl", buffers.mdl], ["mdx", buffers.mdx]] as const) {
        const handle = await window.showSaveFilePicker({
          suggestedName: `${baseName}.${ext}`,
          types: [{ description: `Binary ${ext.toUpperCase()}`, accept: { "application/octet-stream": [`.${ext}`] } }],
        });
        const ws = await handle.createWritable();
        await ws.write(data as BufferSource);
        await ws.close();
      }
    } catch (e: any) {
      if (e?.name === "AbortError") return;
      console.error("exportOdysseyModelBinary", e);
    }
  }

}