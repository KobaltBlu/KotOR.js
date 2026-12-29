import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { Box3, Color, Line3, Raycaster, Vector2, Vector3 } from "@math";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { CameraFocusMode, UI3DRenderer, UI3DRendererEventListenerTypes } from "@apps/forge/UI3DRenderer";
import { TabWOKEditor } from "@apps/forge/components/tabs/tab-wok-editor/TabWOKEditor";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { forgeViewportSettings } from "@apps/forge/settings/forgeEditorsSettings";

export enum TabWOKEditorControlMode {
  FACE = 0,
  VERTEX = 1,
  EDGE = 2,
  PAINT = 3,
};

/**
 * Get the complementary color of a given hex color
 * @param hexColor
 * @returns
 */
const getComplementaryColor = (hexColor: number) => {
  // Extract RGB components from 0xRRGGBB
  const r = (hexColor >> 16) & 0xff;
  const g = (hexColor >> 8) & 0xff;
  const b = hexColor & 0xff;

  // Invert each channel
  const invertedR = 255 - r;
  const invertedG = 255 - g;
  const invertedB = 255 - b;

  // Combine back into a 0xRRGGBB number
  const complementary = (invertedR << 16) | (invertedG << 8) | invertedB;

  return complementary;
}

export class TabWOKEditorState extends TabState {
  tabName: string = `WOK`;

  ui3DRenderer: UI3DRenderer;
  wok: KotOR.OdysseyWalkMesh;
  selectColor = new Color(0x607D8B);
  /** Drawn opacity of the walkmesh faces (both sides). */
  readonly wokOpacity = 0.75;

  /**
   * Stands in for the walkmesh among the selectable objects: the viewport
   * resolves a walkmesh pick to the selectable node carrying its `wok`.
   */
  readonly wokPick: KotOR.Gpu.Node & { wok?: KotOR.OdysseyWalkMesh } = new KotOR.Gpu.Node();

  /** Vertex handles (boxes); each carries its draw colour in `userData.color`. */
  vertexHelpersGroup: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  vertexHelpers: KotOR.Gpu.Node[] = [];
  vertexHelperSize: number = 0.125;

  /** Edge handles (cylinders along each edge); colour in `userData.color`. */
  edgeHelpersGroup: KotOR.Gpu.Group = new KotOR.Gpu.Group();
  edgeHelpers: KotOR.Gpu.Node[] = [];
  edgeIndexByHelper: Map<KotOR.Gpu.Node, number> = new Map();

  controlMode: TabWOKEditorControlMode = TabWOKEditorControlMode.FACE;

  paintWalkIndex: number = 0;
  wireframeVisible: boolean = forgeViewportSettings.get().wokWireframe;
  edgeNormalHelpersVisible: boolean = true;
  faceNormalHelpersVisible: boolean = false;
  gridVisible: boolean = forgeViewportSettings.get().wokGrid;

  selectedFaceIndex: number = -1;
  selectedVertexIndex: number = -1;
  selectedEdgeIndex: number = -1;

  box3: Box3 = new Box3();
  /** World offset subtracted from the walkmesh for AABB walkmeshes on load (drawn and handled at file-space vertex minus this). */
  walkmeshRootOffset: Vector3 = new Vector3(0, 0, 0);
  private readonly _vertexSyncScratch = new Vector3();
  private readonly _orbitFocusScratch = new Vector3();
  private readonly _wokCrossTmp1 = new Vector3();
  private readonly _wokCrossTmp2 = new Vector3();
  private readonly _pickRaycaster = new Raycaster();

  private _isDragging: boolean = false;
  /** A vertex moved in this drag, so the edge handles no longer lie on their edges. */
  private _vertexMoved: boolean = false;
  private _paintStrokeActive: boolean = false;
  /** The stroke has its undo step: taken when it first changes a face. */
  private _paintStrokeCaptured: boolean = false;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    this.registerGpuViews();
    this.ui3DRenderer.group.light_helpers.visible = false;
    this.ui3DRenderer.setCameraFocusMode(CameraFocusMode.SELECTABLE);
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onSelect', this.onSelect.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseDown', this.onMouseDown.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseUp', this.onMouseUp.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onMouseMove', this.onMouseMove.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', this.syncPaintCursor.bind(this));

    if (this.ui3DRenderer.transformControls) {
      this.ui3DRenderer.transformControls.addEventListener('dragging-changed', this.onDraggingChanged.bind(this));
    } else {
      this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', () => {
        if (this.ui3DRenderer.transformControls) {
          this.ui3DRenderer.transformControls.addEventListener('dragging-changed', this.onDraggingChanged.bind(this));
        }
      });
    }

    this.setContentView(<TabWOKEditor tab={this}></TabWOKEditor>);
    this.openFile();

    this.saveTypes = [
      {
        description: 'Odyssey Walk Mesh File',
        accept: {
          'application/octet-stream': ['.wok']
        }
      },
      {
        description: 'Odyssey Door Walk Mesh File',
        accept: {
          'application/octet-stream': ['.dwk']
        }
      },
      {
        description: 'Odyssey Placeable Walk Mesh File',
        accept: {
          'application/octet-stream': ['.pwk']
        }
      }
    ];

    this.addEventListener('onKeyUp', (e: KeyboardEvent) => {

    });
  }

  private onDraggingChanged(event: any): void {
    const dragging = event.value === true;
    if (dragging && !this._isDragging) {
      this._isDragging = true;
      this.captureUndoSnapshot();
    } else if (!dragging && this._isDragging) {
      this._isDragging = false;
      if (this._vertexMoved) {
        this._vertexMoved = false;
        this.buildEdgeHelpers();
      }
    }
  }

  private markUnsaved(): void {
    if (this.file) {
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }
  }

  /** The walkmesh, its wireframe, normals, handles and the grid for the WebGPU viewport. */
  private registerGpuViews(): void {
    const tab = this;
    const offset = { x: 0, y: 0, z: 0 };
    this.ui3DRenderer.gpuWalkmeshes.set('wok', {
      get wok() { return tab.wok; },
      get position() {
        offset.x = -tab.walkmeshRootOffset.x; offset.y = -tab.walkmeshRootOffset.y; offset.z = -tab.walkmeshRootOffset.z;
        return offset;
      },
      get opacity() { return tab.wokOpacity; },
      get visible() { return !!tab.wok; },
      get highlightFace() { return tab.selectedFaceIndex; },
      get highlightColor() { return tab.selectColor; },
    });
    this.ui3DRenderer.gpuLines.set('wok', (lines) => {
      if(this.gridVisible){
        lines.grid(250, 26, 0x888888, null, 0x00ff00);
        lines.grid(250, 2, 0x888888, null, 0xff0000);
      }
      const wok = this.wok;
      if(!wok) return;
      const o = this.walkmeshRootOffset;
      const at = { x: 0, y: 0, z: 0 };
      if(this.edgeNormalHelpersVisible){
        for(const edge of wok.edges.values()){
          at.x = edge.center_point.x - o.x; at.y = edge.center_point.y - o.y; at.z = edge.center_point.z - o.z;
          lines.arrow(at, edge.normal, 0.5, getComplementaryColor(edge.face.color.getHex()));
        }
      }
      if(this.faceNormalHelpersVisible){
        for(const face of wok.faces){
          at.x = face.centroid.x - o.x; at.y = face.centroid.y - o.y; at.z = face.centroid.z - o.z;
          lines.arrow(at, face.normal, 0.5, getComplementaryColor(face.color.getHex()));
        }
      }
    });
    // Vertex and edge handles: picking one hands back its helper node.
    const vertexShape: KotOR.MarkerShape = { kind: 'box', x: 1, y: 1, z: 1 };
    const edgeShape: KotOR.MarkerShape = { kind: 'cylinder', radius: 0.15, height: 1, segments: 6 };
    const handleMarkers = function*(group: KotOR.Gpu.Group, helpers: readonly KotOR.Gpu.Node[], shape: KotOR.MarkerShape): Generator<KotOR.ForgeMarker> {
      if(!group.visible || !group.parent) return;
      group.updateMatrixWorld(true);
      for(const helper of helpers){
        yield { key: helper, shape, matrix: helper.matrixWorld.elements, color: helper.userData.color ?? 0x000000 };
      }
    };
    this.ui3DRenderer.gpuMarkers.set('wok', function*(){
      yield* handleMarkers(tab.vertexHelpersGroup, tab.vertexHelpers, vertexShape);
      yield* handleMarkers(tab.edgeHelpersGroup, tab.edgeHelpers, edgeShape);
    });
    this.ui3DRenderer.gpuOverlayLines.set('wok', (lines) => {
      const wok = this.wok;
      if(!wok || !this.wireframeVisible) return;
      const o = this.walkmeshRootOffset, v = wok.vertices;
      for(const face of wok.faces){
        const corners = [v[face.a], v[face.b], v[face.c]];
        for(let k = 0; k < 3; k++){
          const a = corners[k], b = corners[(k + 1) % 3];
          if(a && b) lines.segment(a.x - o.x, a.y - o.y, a.z - o.z, b.x - o.x, b.y - o.y, b.z - o.z, 0x000000);
        }
      }
    });
  }

  /**
   * The walkmesh face under the cursor (`ndc`, -1..1), with the hit point in
   * the drawn frame (file space minus the root offset).
   */
  private raycastWok(ndc: { x: number; y: number }): { faceIndex: number; point: Vector3 } | null {
    if (!this.wok) return null;
    const raycaster = this._pickRaycaster;
    raycaster.setFromCamera(new Vector2(ndc.x, ndc.y), this.ui3DRenderer.camera);
    raycaster.ray.origin.add(this.walkmeshRootOffset);
    const hit = this.wok.raycast(raycaster)[0];
    if (!hit || hit.faceIndex == null || hit.faceIndex < 0) return null;
    return { faceIndex: hit.faceIndex, point: hit.point.clone().sub(this.walkmeshRootOffset) };
  }

  /** Point the pick proxy at the current walkmesh. */
  private bindWokPick(): void {
    this.wokPick.wok = this.wok;
  }

  protected override captureUndoState(): Uint8Array | undefined {
    if (!this.wok) return undefined;
    return this.wok.toExportBuffer();
  }

  protected override applyUndoState(buffer: Uint8Array): void {
    if (!buffer || !this.wok) return;
    this.rebuildFromBuffer(buffer);
    this.markUnsaved();
  }

  private rebuildFromBuffer(buffer: Uint8Array): void {
    this.ui3DRenderer.transformControls?.detach();

    this.wok = new KotOR.OdysseyWalkMesh(new KotOR.BinaryReader(buffer));
    this.bindWokPick();
    this.updateRootOffset();

    this.buildVertexHelpers();
    this.buildEdgeHelpers();
    this.selectFace(undefined);
    this.selectVertex(-1);
    this.selectEdge(-1);
    this.setControlMode(this.controlMode);
  }

  /** AABB (room) walkmeshes are centred on their footprint, floor at z 0; others draw in file space. */
  private updateRootOffset(): void {
    this.walkmeshRootOffset.set(0, 0, 0);
    if (this.wok.header.walkMeshType == KotOR.OdysseyWalkMeshType.AABB) {
      this.wok.box.getCenter(this.walkmeshRootOffset);
      this.walkmeshRootOffset.z = this.wok.getMinZ();
    }
  }

  /** Recompute face normals/centroids from vertex positions (matches OdysseyWalkMesh.rebuild face pass). */
  private recomputeAllFaceNormalsAndCentroids(): void {
    if (!this.wok) return;
    const verts = this.wok.vertices;
    for (let i = 0; i < this.wok.faces.length; i++) {
      const face = this.wok.faces[i];
      const v1 = verts[face.a];
      const v2 = verts[face.b];
      const v3 = verts[face.c];
      this._wokCrossTmp1.copy(v3).sub(v2);
      this._wokCrossTmp2.copy(v1).sub(v2);
      this._wokCrossTmp1.cross(this._wokCrossTmp2);
      face.normal.copy(this._wokCrossTmp1).normalize();
      face.centroid.copy(v1).add(v2).add(v3).multiplyScalar(1 / 3);
    }
  }

  /** Keep face and edge normals (drawn as arrows) current while vertices move, without a full rebuild. */
  private syncNormalHelperArrowsFromWalkmesh(): void {
    if (!this.wok) return;
    this.recomputeAllFaceNormalsAndCentroids();
    for (const edge of this.wok.edges.values()) {
      edge.update();
    }
  }

  /** True while the walkmesh waits for the game's surface materials. */
  waitingForGameData: boolean = false;

  /** Every face needs its surface material, which comes from the game's 2DAs. */
  private whenMaterialsLoaded(): Promise<void> {
    const loaded = () => KotOR.OdysseyModelUtility.SURFACEMATERIALS.length > 0;
    if(loaded()) return Promise.resolve();
    this.waitingForGameData = true;
    this.processEventListener('onWaitingForGameData', [this]);
    return new Promise<void>((resolve) => {
      const stop = () => {
        ForgeState.removeEventListener('onGameDataChanged', check);
        this.waitingForGameData = false;
        this.processEventListener('onWaitingForGameData', [this]);
        resolve();
      };
      const check = () => { if(loaded()) stop(); };
      ForgeState.addEventListener('onGameDataChanged', check);
      this.addEventListener('onTabRemoved', stop);
    });
  }

  public openFile(file?: EditorFile){
    return new Promise<KotOR.OdysseyWalkMesh>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }

      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;
        this.tabName = this.file.getFilename();

        this.loadEditorFile(file, 'wok', async (response) => {
          await this.whenMaterialsLoaded();
          if(this.isDestroyed) return;
          const reader = response.buffer instanceof Uint8Array && response.buffer.length
            ? new KotOR.BinaryReader(response.buffer)
            : undefined;
          this.wok = new KotOR.OdysseyWalkMesh(reader);
          this.bindWokPick();
          this.ui3DRenderer.selectable.add(this.wokPick as never);
          this.ui3DRenderer.selectable.add(this.vertexHelpersGroup as never);
          this.ui3DRenderer.selectable.add(this.edgeHelpersGroup as never);
          this.updateRootOffset();

          this.buildVertexHelpers();
          this.buildEdgeHelpers();

          this.setControlMode(this.controlMode);

          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.wok);
        });
      }
    });
  }

  onSelect(object: unknown){
    this.ui3DRenderer.selectionBox.visible = false;

    if(!this.wok) return;

    switch(this.controlMode){
      case TabWOKEditorControlMode.FACE:
        if(object === this.wokPick){
          // The viewport hands back the object; find the face under the cursor.
          const hit = this.raycastWok(KotOR.Mouse.Vector);
          if(hit){
            this.selectFace(this.wok.faces[hit.faceIndex]);
          }else{
            this.selectFace(undefined);
          }
        }else{
          this.selectFace(undefined);
        }
      break;
      case TabWOKEditorControlMode.VERTEX:
        if(object && object !== this.wokPick){
          const helperIndex = this.vertexHelpersGroup.children.indexOf(object as KotOR.Gpu.Node);
          if(helperIndex >= 0) this.selectVertex(helperIndex);
        }else{
          this.selectVertex(-1);
        }
      break;
      case TabWOKEditorControlMode.EDGE:
        if(object === this.wokPick){
          const hit = this.raycastWok(KotOR.Mouse.Vector);
          if(hit){
            const closestEdgeIndex = this.findClosestEdgeToPoint(hit.point, hit.faceIndex);
            if(closestEdgeIndex >= 0) this.selectEdge(closestEdgeIndex);
            else this.selectEdge(-1);
          }else{
            this.selectEdge(-1);
          }
        }else if(object && this.edgeIndexByHelper.has(object as KotOR.Gpu.Node)){
          const edgeIndex = this.edgeIndexByHelper.get(object as KotOR.Gpu.Node)!;
          this.selectEdge(edgeIndex);
        }else{
          this.selectEdge(-1);
        }
      break;
      case TabWOKEditorControlMode.PAINT:
        break;
    }
  }

  setControlMode(mode: TabWOKEditorControlMode = 0) {
    this.controlMode = mode;
    this.ui3DRenderer.disableSelection = mode === TabWOKEditorControlMode.PAINT;
    this.syncPaintCursor();
    if (this.ui3DRenderer.orbitControls) {
      this.ui3DRenderer.orbitControls.enabled = mode !== TabWOKEditorControlMode.PAINT;
    }
    if (this.wok) {
      const sel = this.ui3DRenderer.selectable as unknown as KotOR.Gpu.Node;
      const needsMesh = mode === TabWOKEditorControlMode.FACE || mode === TabWOKEditorControlMode.EDGE || mode === TabWOKEditorControlMode.PAINT;
      const needsVertexHelpers = mode === TabWOKEditorControlMode.VERTEX;
      const needsEdgeHelpers = mode === TabWOKEditorControlMode.EDGE;
      if (needsMesh && !sel.children.includes(this.wokPick)) sel.add(this.wokPick);
      if (!needsMesh && sel.children.includes(this.wokPick)) sel.remove(this.wokPick);
      if (needsVertexHelpers && !sel.children.includes(this.vertexHelpersGroup)) sel.add(this.vertexHelpersGroup);
      if (!needsVertexHelpers && sel.children.includes(this.vertexHelpersGroup)) sel.remove(this.vertexHelpersGroup);
      if (needsEdgeHelpers && !sel.children.includes(this.edgeHelpersGroup)) sel.add(this.edgeHelpersGroup);
      if (!needsEdgeHelpers && sel.children.includes(this.edgeHelpersGroup)) sel.remove(this.edgeHelpersGroup);
    }
    this.processEventListener('onControlModeChange', [mode]);
  }

  private syncPaintCursor(): void {
    if (this.ui3DRenderer.canvas) {
      this.ui3DRenderer.canvas.style.cursor = this.controlMode === TabWOKEditorControlMode.PAINT ? 'crosshair' : 'default';
    }
  }

  setPaintWalkIndex(walkIndex: number) {
    this.paintWalkIndex = walkIndex;
    this.processEventListener('onPaintWalkIndexChange', [walkIndex]);
  }

  setWireframeVisible(visible: boolean) {
    this.wireframeVisible = visible;
    this.processEventListener('onWireframeVisibilityChange', [visible]);
  }

  toggleWireframe() {
    this.setWireframeVisible(!this.wireframeVisible);
  }

  setEdgeNormalHelpersVisible(visible: boolean) {
    this.edgeNormalHelpersVisible = visible;
    this.processEventListener('onEdgeNormalHelpersVisibilityChange', [visible]);
  }

  toggleEdgeNormalHelpers() {
    this.setEdgeNormalHelpersVisible(!this.edgeNormalHelpersVisible);
  }

  setFaceNormalHelpersVisible(visible: boolean) {
    this.faceNormalHelpersVisible = visible;
    this.processEventListener('onFaceNormalHelpersVisibilityChange', [visible]);
  }

  toggleFaceNormalHelpers() {
    this.setFaceNormalHelpersVisible(!this.faceNormalHelpersVisible);
  }

  private findClosestEdgeToPoint(point: Vector3, faceIndex: number): number {
    const tmpLine = new Line3();
    const tmpPoint = new Vector3();
    let bestIndex = -1;
    let bestDist = Infinity;
    for (let side = 0; side < 3; side++) {
      const edgeIndex = faceIndex * 3 + side;
      const edge = this.wok.edges.get(edgeIndex);
      if (!edge) continue;
      tmpLine.start.copy(edge.line.start).sub(this.walkmeshRootOffset);
      tmpLine.end.copy(edge.line.end).sub(this.walkmeshRootOffset);
      tmpLine.closestPointToPoint(point, true, tmpPoint);
      const dist = tmpPoint.distanceTo(point);
      if (dist < bestDist) {
        bestDist = dist;
        bestIndex = edgeIndex;
      }
    }
    return bestIndex;
  }

  private getMouseNDC(event: MouseEvent): { x: number; y: number } | null {
    const canvas = this.ui3DRenderer.canvas;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    return {
      x: (x / canvas.width) * 2 - 1,
      y: -(y / canvas.height) * 2 + 1,
    };
  }

  private paintFaceAtCursor(event: MouseEvent): void {
    if (!this.wok || this.controlMode !== TabWOKEditorControlMode.PAINT) return;
    const ndc = this.getMouseNDC(event);
    if (!ndc) return;
    const hit = this.raycastWok(ndc);
    if (hit && this.wok.faces[hit.faceIndex].walkIndex !== this.paintWalkIndex) {
      if (!this._paintStrokeCaptured) {
        this._paintStrokeCaptured = true;
        this.captureUndoSnapshot();
      }
      // Recolours the face in the view; a selected face keeps its highlight.
      this.wok.setFaceWalkIndex(hit.faceIndex, this.paintWalkIndex);
      this.markUnsaved();
      this.processEventListener('onFacePainted', [this.wok.faces[hit.faceIndex]]);
    }
  }

  onMouseDown(event: MouseEvent): void {
    if (this.controlMode === TabWOKEditorControlMode.PAINT && event.button === 0) {
      if (!this._paintStrokeActive) {
        this._paintStrokeActive = true;
        this._paintStrokeCaptured = false;
      }
      this.paintFaceAtCursor(event);
    }
  }

  onMouseUp(event: MouseEvent): void {
    if (this._paintStrokeActive) {
      this._paintStrokeActive = false;
    }
  }

  onMouseMove(event: MouseEvent): void {
    if (
      this.controlMode === TabWOKEditorControlMode.PAINT &&
      KotOR.Mouse.MouseDown &&
      KotOR.Mouse.ButtonState === KotOR.MouseState.LEFT
    ) {
      this.paintFaceAtCursor(event);
    }
  }

  private updateCameraFocus(): void {
    this.box3 = new Box3();
    if(!this.wok) return;
    this.box3.setFromPoints(this.wok.vertices);
    this.box3.translate(this._orbitFocusScratch.copy(this.walkmeshRootOffset).negate());
    this.box3.getCenter(this._orbitFocusScratch);
    this.ui3DRenderer.orbitControls?.target.copy(this._orbitFocusScratch);
  }

  show(): void {
    super.show();
    this.ui3DRenderer.enabled = true;

    this.updateCameraFocus();

    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
    if (this.ui3DRenderer.canvas) {
      this.ui3DRenderer.canvas.style.cursor = 'default';
    }
  }

  destroy(): void {
    this.ui3DRenderer.destroy();
    super.destroy();
  }

  animate(delta: number = 0){

    this.vertexHelpersGroup.visible = false;
    this.edgeHelpersGroup.visible = false;
    const tcHelper = this.ui3DRenderer.transformControls?.getHelper();
    if(tcHelper) tcHelper.visible = false;

    switch(this.controlMode){
      case TabWOKEditorControlMode.FACE:
        this.selectVertex(-1);


      break;
      case TabWOKEditorControlMode.VERTEX:
        this.selectFace(undefined);
        this.vertexHelpersGroup.visible = true;

        if(tcHelper){
          tcHelper.visible = !!this.ui3DRenderer.transformControls?.object;
        }

        const selectedVertex = this.wok?.vertices[this.selectedVertexIndex];
        if(selectedVertex){
          const selectedVertexHelper = this.vertexHelpers[this.selectedVertexIndex];
          const expectedLocal = this._vertexSyncScratch.copy(selectedVertex).sub(this.walkmeshRootOffset);
          const vertexNeedsUpdate = selectedVertexHelper.position.distanceToSquared(expectedLocal) > 1e-10;
          if(vertexNeedsUpdate){
            selectedVertex.copy(selectedVertexHelper.position).add(this.walkmeshRootOffset);
            this.syncNormalHelperArrowsFromWalkmesh();
            // The view redraws the faces, wireframe and normals from the moved vertex.
            this.wok.renderRevision++;
            if(this._isDragging) this._vertexMoved = true;
            else this.buildEdgeHelpers();
            this.markUnsaved();
          }

        }

      break;
      case TabWOKEditorControlMode.EDGE:
        this.selectVertex(-1);
        this.selectFace(undefined);
        this.edgeHelpersGroup.visible = true;
      break;
      case TabWOKEditorControlMode.PAINT:
        this.selectVertex(-1);
      break;
    }

  }

  buildVertexHelpers(){
    while(this.vertexHelpers.length){
      const helper = this.vertexHelpers.splice(this.vertexHelpers.length - 1, 1)[0];
      helper.removeFromParent();
    }
    for(let i = 0; i < this.wok.vertices.length; i++){
      const helper = new KotOR.Gpu.Node();
      helper.userData.color = 0x000000;
      this.vertexHelpers.push(helper);
      this.vertexHelpersGroup.add(helper);
    }
    this.alignVertexHelpers();
  }

  alignVertexHelpers(){
    for(let i = 0; i < this.wok.vertices.length; i++){
      const vertex = this.wok.vertices[i];
      const helper = this.vertexHelpers[i];
      helper.position.copy(vertex).sub(this.walkmeshRootOffset);
      helper.scale.setScalar(this.vertexHelperSize);
    }
  }

  buildEdgeHelpers(){
    this.edgeIndexByHelper.clear();
    while(this.edgeHelpers.length){
      const helper = this.edgeHelpers.pop()!;
      helper.removeFromParent();
    }
    const dir = new Vector3();
    const up = new Vector3(0, 1, 0);
    this.wok.edges.forEach((edge, edgeIndex) => {
      const length = edge.line.distance();
      if(length < 0.001) return;
      dir.copy(edge.line.end).sub(edge.line.start).normalize();
      const helper = new KotOR.Gpu.Node();
      helper.userData.color = 0x000000;
      helper.scale.set(1, length, 1);
      helper.position.copy(edge.center_point).sub(this.walkmeshRootOffset);
      helper.quaternion.setFromUnitVectors(up, dir);
      helper.userData.edgeIndex = edgeIndex;
      this.edgeHelpers.push(helper);
      this.edgeHelpersGroup.add(helper);
      this.edgeIndexByHelper.set(helper, edgeIndex);
    });
  }

  selectEdge(index: number = -1){
    this.selectedEdgeIndex = index;
    for(let i = 0; i < this.edgeHelpers.length; i++){
      const helper = this.edgeHelpers[i];
      const edgeIdx = this.edgeIndexByHelper.get(helper);
      helper.userData.color = edgeIdx === index ? 0xFFFFFF : 0x000000;
    }
    this.processEventListener('onEdgeSelected', [index >= 0 ? this.wok.edges.get(index) : undefined]);
  }

  setEdgeTransition(edgeIndex: number, transition: number) {
    const edge = this.wok?.edges.get(edgeIndex);
    if (edge && edge.transition !== transition) {
      this.captureCoalescedUndo(`wok-transition:${edgeIndex}`);
      edge.transition = transition;
      this.markUnsaved();
      this.processEventListener('onEdgeTransitionChange', [edge]);
    }
  }

  /** The selected face draws in `selectColor` (the view's highlight face). */
  selectFace(face?: KotOR.OdysseyFace3){
    this.selectedFaceIndex = -1;
    if(face){
      this.selectedFaceIndex = this.wok.faces.indexOf(face);
      this.ui3DRenderer.transformControls?.detach();
    }
    this.processEventListener('onFaceSelected', [face]);
  }

  /**
   * Flip winding of the selected triangle (swap b ↔ c) so the geometric normal inverts.
   * Runs `OdysseyWalkMesh.rebuild` so edge data, AABB tree, and exported normals stay consistent
   * (a negate-only edit would be overwritten the next time `toExportBuffer` runs).
   */
  flipNormalOfSelectedFace(): void {
    if (!this.wok || this.selectedFaceIndex < 0) return;
    const face = this.wok.faces[this.selectedFaceIndex];
    if (!face) return;

    this.captureUndoSnapshot();

    const t = face.b;
    face.b = face.c;
    face.c = t;

    this.wok.rebuild();

    this.buildVertexHelpers();
    this.buildEdgeHelpers();

    const selIdx = this.selectedFaceIndex;
    this.selectFace(this.wok.faces[selIdx]);

    this.markUnsaved();
  }

  selectVertex(index: number = -1){
    this.selectedVertexIndex = index;
    this.ui3DRenderer.transformControls?.detach();
    for(let i = 0; i < this.vertexHelpers.length; i++){
      const helper = this.vertexHelpers[i];
      if(i == index){
        helper.userData.color = 0xFFFFFF;
        const controls = this.ui3DRenderer.transformControls;
        if(controls){
          controls.attach(helper);
        }
      }else{
        helper.userData.color = 0x000000;
      }
    }
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!this.wok) return super.getExportBuffer(resref, ext);
    return this.wok.toExportBuffer();
  }

}
