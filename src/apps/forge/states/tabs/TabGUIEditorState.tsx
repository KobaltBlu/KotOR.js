/**
 * Forge GUI (.gui) editor tab state — preview, selection, and GFF mutations.
 *
 * @file TabGUIEditorState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import { TabState, TabStateEventListenerTypes, TabStateEventListeners } from "@apps/forge/states/tabs";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabGUIEditor } from "@apps/forge/components/tabs/tab-gui-editor/TabGUIEditor";
import { UI3DRenderer, UI3DRendererEventListenerTypes } from "@apps/forge/UI3DRenderer";
import {
  commitGuiTransform,
  ensureGuiTypeNests,
  flushGuiMatrices,
  GameState,
  isTslGuiGame,
} from "@apps/forge/KotOR";
import { GUIControlType } from "@core/enums/gui/GUIControlType";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { snapshotGff, gffFromSnapshot } from "@apps/forge/helpers/gffUndoSnapshot";
import {
  GUI_ROOT_PATH,
  buildGuiOutline,
  canvasToGuiUiPoint,
  createDefaultGuiControlStruct,
  ensureGuiControlsList,
  ensureNestedStruct,
  findGuiOutlineNode,
  findGuiOutlinePathByStruct,
  getGuiControlsList,
  getNestedStruct,
  getScalarFieldValue,
  getVectorFieldRgb,
  guiControlTypeLabel,
  nextGuiControlId,
  nextUniqueGuiTag,
  readGuiControlType,
  readGuiParentTag,
  readGuiTag,
  setScalarField,
  setVectorFieldRgb,
  type GUIOutlineNode,
} from "@apps/forge/gui/guiOutline";
import {
  copyGuiBranch,
  getGuiClipboard,
  GUI_HANDLE_SIZE,
  guiBranchStructs,
  guiHandleAt,
  guiHandles,
  pasteGuiBranch,
  readGuiExtent,
  resizeGuiExtent,
  setGuiClipboard,
  writeGuiExtent,
  type GuiClipboard,
  type GuiEdge,
  type GuiExtent,
} from "@apps/forge/gui/guiCanvasEdit";
import { Vector2 } from "@math";

/** How far the mouse moves, in pixels, before a press on a control is a drag. */
const DRAG_START = 3;

const EDGE_CURSORS: Record<GuiEdge, string> = {
  n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
};

export type TabGUIEditorStateEventListenerTypes =
  TabStateEventListenerTypes |
  "" | "onEditorFileLoad" | "onEditorFileChange" | "onNodeSelected" | "onNodeAdded" | "onNodeRemoved" | "onAnimate" | "onUndoApplied" | "onRedoApplied" | "onHistoryChanged";

export interface TabGUIEditorStateEventListeners extends TabStateEventListeners {
  onEditorFileLoad: Function[];
  onEditorFileChange: Function[];
  onNodeSelected: Function[];
  onNodeAdded: Function[];
  onNodeRemoved: Function[];
  onAnimate: Function[];
  onUndoApplied: Function[];
  onRedoApplied: Function[];
  onHistoryChanged: Function[];
}

export class TabGUIEditorState extends TabState {
  tabName: string = `GUI`;
  gff: KotOR.GFFObject;
  menu: KotOR.GameMenu;

  background: string = "";
  backgrounds: string[] = [];

  ui3DRenderer: UI3DRenderer;

  selectedPath: string = GUI_ROOT_PATH;
  selectedNode: KotOR.GFFStruct | undefined;
  /** Nested edit target under the selected control (e.g. ListBox PROTOITEM / SCROLLBAR). */
  inspectorSubPath: string | null = null;
  canvasScale: number = 1;
  /**
   * The control being renamed and the controls under it. They are remembered
   * from before the first letter, as a half-typed name can be another control's.
   */
  private renaming: { struct: KotOR.GFFStruct; children: KotOR.GFFStruct[] } | undefined;
  /** Editor-only outline drawn around the selected control in the preview. */
  private selectionRect: KotOR.GUINode | undefined;
  /** The squares around it that resize the control. */
  private handleNodes: KotOR.GUINode[] = [];
  /** A drag in the preview: where it began, and what it moves as it was then. */
  private drag: { edge?: GuiEdge; x: number; y: number; moved: boolean; start: { struct: KotOR.GFFStruct; extent: GuiExtent }[] } | undefined;

  constructor(options: BaseTabStateOptions = {}) {
    super(options);
    this.setContentView(<TabGUIEditor tab={this}></TabGUIEditor>);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.guiMode = true;
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>("onBeforeRender", this.animate.bind(this));
    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>("onCanvasAttached", () => {
      if (this.ui3DRenderer.orbitControls) {
        this.ui3DRenderer.orbitControls.enabled = false;
      }
    });

    this.openFile();
    this.saveTypes = [
      {
        description: "GUI File Format (GUI)",
        accept: {
          "application/octet-stream": [".gui"],
        },
      },
    ];
  }

  show(): void {
    super.show();
    this.ui3DRenderer.enabled = true;
    if (this.ui3DRenderer.orbitControls) {
      this.ui3DRenderer.orbitControls.enabled = false;
    }
    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }

  destroy(): void {
    this.disposeSelectionRect();
    this.menu?.menuGroup?.removeFromParent();
    if (this.menu?.tGuiPanel?.widget) {
      this.menu.tGuiPanel.widget.removeFromParent();
    }
    this.ui3DRenderer?.destroy?.();
    super.destroy();
  }

  animate(delta: number = 0) {
    this.menu?.update(delta);
    this.updateSelectionRect();
    flushGuiMatrices();
    this.processEventListener("onAnimate", [delta]);
  }

  getOutline(): GUIOutlineNode | undefined {
    return buildGuiOutline(this.gff);
  }

  getSelectedOutlineNode(): GUIOutlineNode | undefined {
    return findGuiOutlineNode(this.getOutline(), this.selectedPath);
  }

  selectPath(path: string | undefined): void {
    const outline = this.getOutline();
    const node = findGuiOutlineNode(outline, path || GUI_ROOT_PATH) ?? outline;
    this.selectedPath = node?.path ?? GUI_ROOT_PATH;
    this.selectedNode = node?.struct;
    if (this.renaming?.struct !== this.selectedNode) this.renaming = undefined;
    this.inspectorSubPath = null;
    this.applySelectionHighlight();
    this.processEventListener("onNodeSelected", [this.selectedNode]);
  }

  setInspectorSubPath(subPath: string | null): void {
    this.inspectorSubPath = subPath;
    this.processEventListener("onNodeSelected", [this.selectedNode]);
  }

  /** Struct currently targeted by the inspector (selected control or nested PROTOITEM/SCROLLBAR). */
  getActiveStruct(): KotOR.GFFStruct | undefined {
    if (!this.selectedNode) {
      return undefined;
    }
    if (!this.inspectorSubPath) {
      return this.selectedNode;
    }
    return getNestedStruct(this.selectedNode, this.inspectorSubPath) ?? this.selectedNode;
  }

  selectLiveControl(control: KotOR.GUIControl | undefined): void {
    if (!control) {
      this.selectPath(GUI_ROOT_PATH);
      return;
    }
    const path = findGuiOutlinePathByStruct(this.getOutline(), control.control);
    this.selectPath(path ?? GUI_ROOT_PATH);
  }

  /**
   * Convert canvas-buffer mouse coords to GUI UI space and pick the deepest control.
   * Uses the same axis-aligned boxes as `GUIControl.getActiveControls`.
   */
  pickControlAtCanvas(mouseX: number, mouseY: number): KotOR.GUIControl | undefined {
    const canvas = this.ui3DRenderer?.canvas;
    const root = this.menu?.tGuiPanel;
    if (!canvas || !root) {
      return undefined;
    }
    const ui = canvasToGuiUiPoint(mouseX, mouseY, canvas.width, canvas.height);
    const point = new Vector2(ui.x, ui.y);
    return this.pickControlAtUiPoint(point);
  }

  pickControlAtUiPoint(point: Vector2): KotOR.GUIControl | undefined {
    const root = this.menu?.tGuiPanel;
    if (!root) {
      return undefined;
    }

    let best: KotOR.GUIControl | undefined;
    const walk = (control: KotOR.GUIControl, isRoot: boolean) => {
      if (!control.widget?.visible) {
        return;
      }
      try {
        control.updateBounds();
      } catch {
        return;
      }
      if (!control.box || !control.box.containsPoint(point)) {
        return;
      }
      if (!isRoot) {
        best = control;
      } else if (!best) {
        best = control;
      }
      const children = control.children || [];
      for (let i = 0; i < children.length; i++) {
        walk(children[i], false);
      }
    };
    walk(root, true);
    return best;
  }

  /** Left-click pick in the preview canvas. Returns true if selection changed. */
  pickAtCanvas(mouseX: number, mouseY: number): boolean {
    const hit = this.pickControlAtCanvas(mouseX, mouseY);
    const path = hit
      ? findGuiOutlinePathByStruct(this.getOutline(), hit.control) ?? GUI_ROOT_PATH
      : GUI_ROOT_PATH;
    if (path === this.selectedPath) {
      this.applySelectionHighlight();
      return false;
    }
    this.selectPath(path);
    return true;
  }

  /** Hover feedback for the preview canvas (pointer cursor). */
  hoverAtCanvas(mouseX: number, mouseY: number): KotOR.GUIControl | undefined {
    const hit = this.pickControlAtCanvas(mouseX, mouseY);
    const canvas = this.ui3DRenderer?.canvas;
    if (canvas) {
      const edge = this.handleAtCanvas(mouseX, mouseY);
      canvas.style.cursor = edge
        ? EDGE_CURSORS[edge]
        : !hit || hit === this.menu?.tGuiPanel ? "default" : hit.control === this.selectedNode ? "move" : "pointer";
    }
    return hit;
  }

  private handleAtCanvas(mouseX: number, mouseY: number): GuiEdge | undefined {
    const canvas = this.ui3DRenderer?.canvas;
    const box = this.selectedPath === GUI_ROOT_PATH ? undefined : this.selectedBox();
    return canvas && box
      ? guiHandleAt(box, canvasToGuiUiPoint(mouseX, mouseY, canvas.width, canvas.height))
      : undefined;
  }

  /** The mouse went down in the preview: take hold of a handle, or select what is there and take hold of that. */
  beginCanvasDrag(mouseX: number, mouseY: number): boolean {
    this.drag = undefined;
    const edge = this.handleAtCanvas(mouseX, mouseY);
    const changed = edge ? false : this.pickAtCanvas(mouseX, mouseY);
    const node = this.getSelectedOutlineNode();
    if (node && !node.isRoot && readGuiExtent(node.struct)) {
      this.drag = { edge, x: mouseX, y: mouseY, moved: false, start: this.extentsOf(edge ? [node.struct] : guiBranchStructs(node)) };
    }
    return changed;
  }

  get isDragging(): boolean {
    return !!this.drag;
  }

  dragCanvas(mouseX: number, mouseY: number): void {
    const drag = this.drag;
    if (!drag) {
      return;
    }
    const [x, y] = [mouseX - drag.x, mouseY - drag.y];
    if (!drag.moved) {
      if (Math.hypot(x, y) < DRAG_START) {
        return;
      }
      drag.moved = true;
      this.captureUndoSnapshot(undefined, `${drag.edge ? "Resize" : "Move"} ${readGuiTag(this.selectedNode)}`);
    }
    const [dx, dy] = [Math.round(x / this.canvasScale), Math.round(y / this.canvasScale)];
    const { edge } = drag;
    this.writeExtents(drag.start.map(({ struct, extent }) => ({
      struct,
      extent: edge ? resizeGuiExtent(extent, edge, dx, dy) : { ...extent, left: extent.left + dx, top: extent.top + dy },
    })));
  }

  endCanvasDrag(): void {
    const drag = this.drag;
    this.drag = undefined;
    // What is inside a control of another size is only laid out when it is built.
    if (drag?.moved && drag.edge) {
      void this.refreshPreview();
    }
  }

  /** Move the selected control, and what is under it, by whole units. */
  nudgeSelected(dx: number, dy: number): void {
    const node = this.getSelectedOutlineNode();
    if (!node || node.isRoot || !readGuiExtent(node.struct)) {
      return;
    }
    this.captureCoalescedUndo(`nudge:${node.path}`, undefined, `Move ${node.tag}`);
    this.writeExtents(this.extentsOf(guiBranchStructs(node)).map(({ struct, extent }) => ({
      struct,
      extent: { ...extent, left: extent.left + dx, top: extent.top + dy },
    })));
  }

  private extentsOf(structs: KotOR.GFFStruct[]): { struct: KotOR.GFFStruct; extent: GuiExtent }[] {
    return structs.flatMap((struct) => {
      const extent = readGuiExtent(struct);
      return extent ? [{ struct, extent }] : [];
    });
  }

  private writeExtents(extents: { struct: KotOR.GFFStruct; extent: GuiExtent }[]): void {
    for (const { struct, extent } of extents) {
      writeGuiExtent(struct, extent);
      this.findLiveControl(struct)?.syncFromGFFPartial();
    }
    this.applySelectionHighlight();
    this.markDirty();
  }

  /** Whether a control is selected that can be copied: the panel itself can't. */
  get canCopy(): boolean {
    return !!this.gff && !!this.selectedNode && this.selectedPath !== GUI_ROOT_PATH;
  }

  get canPaste(): boolean {
    return !!this.gff && !!getGuiClipboard();
  }

  copySelected(): boolean {
    const node = this.canCopy ? this.getSelectedOutlineNode() : undefined;
    if (!node) {
      return false;
    }
    setGuiClipboard(copyGuiBranch(node, this));
    this.processEventListener("onNodeSelected", [this.selectedNode]);
    return true;
  }

  cutSelected(): void {
    if (this.copySelected()) {
      this.removeSelectedControl();
    }
  }

  paste(): void {
    const copied = getGuiClipboard();
    if (copied) {
      this.pasteCopy(copied, "Paste");
    }
  }

  /** What was copied before stays on the clipboard. */
  duplicateSelected(): void {
    const node = this.canCopy ? this.getSelectedOutlineNode() : undefined;
    if (node) {
      this.pasteCopy(copyGuiBranch(node, this), "Duplicate");
    }
  }

  private pasteCopy(copied: GuiClipboard, action: string): void {
    if (!this.gff?.RootNode) {
      return;
    }
    this.captureUndoSnapshot(undefined, `${action} ${readGuiTag(copied.controls[0])}`);
    const index = pasteGuiBranch(this.gff, copied, this);
    const added = getGuiControlsList(this.gff.RootNode)[index];
    this.markDirty();
    void this.refreshPreview(`controls/${index}`).then(() => this.processEventListener("onNodeAdded", [added]));
  }

  findLiveControl(struct?: KotOR.GFFStruct): KotOR.GUIControl | undefined {
    if (!this.menu?.tGuiPanel || !struct) {
      return undefined;
    }
    const walk = (control: KotOR.GUIControl): KotOR.GUIControl | undefined => {
      if (control.control === struct) {
        return control;
      }
      for (const child of control.children || []) {
        const found = walk(child);
        if (found) {
          return found;
        }
      }
      return undefined;
    };
    return walk(this.menu.tGuiPanel);
  }

  applySelectionHighlight(): void {
    if (!this.menu?.tGuiPanel) {
      this.hideSelectionRect();
      return;
    }
    const selected = this.selectedNode;
    const walk = (control: KotOR.GUIControl) => {
      control.selected = control.control === selected;
      for (const child of control.children || []) {
        walk(child);
      }
    };
    walk(this.menu.tGuiPanel);
    this.updateSelectionRect();
  }

  private ensureSelectionRect(): KotOR.GUINode {
    if (this.selectionRect) {
      return this.selectionRect;
    }
    this.selectionRect = new KotOR.GUINode();
    this.selectionRect.name = "GUIEditorSelectionRect";
    this.selectionRect.renderOrder = 9999;
    this.selectionRect.visible = false;
    this.selectionRect.userData.guiSolid = {
      color: { r: 0x4f / 255, g: 0xc3 / 255, b: 0xf7 / 255 }, opacity: 0.95,
      minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5, outline: 1,
    } satisfies KotOR.GUISolidQuad;
    this.ui3DRenderer.scene.add(this.selectionRect);
    return this.selectionRect;
  }

  private hideSelectionRect(): void {
    if (this.selectionRect) {
      this.selectionRect.visible = false;
    }
    this.handleNodes.forEach((node) => { node.visible = false; });
  }

  private disposeSelectionRect(): void {
    if (this.selectionRect) {
      this.selectionRect.removeFromParent();
      this.selectionRect = undefined;
    }
    this.handleNodes.forEach((node) => node.removeFromParent());
    this.handleNodes = [];
  }

  /** The selected control's box in the preview, when it is shown there. */
  private selectedBox() {
    const live = this.findLiveControl(this.selectedNode);
    if (!live?.widget?.visible || !this.menu?.tGuiPanel) {
      return undefined;
    }
    try {
      live.updateBounds();
    } catch {
      return undefined;
    }
    return live.box;
  }

  private placeHandles(box: { min: Vector2; max: Vector2 }): void {
    const handles = this.selectedPath === GUI_ROOT_PATH ? [] : guiHandles(box);
    while (this.handleNodes.length < handles.length) {
      const node = new KotOR.GUINode();
      node.name = "GUIEditorHandle";
      node.renderOrder = 10000;
      node.userData.guiSolid = {
        color: { r: 1, g: 1, b: 1 }, opacity: 1, minX: -0.5, maxX: 0.5, minY: -0.5, maxY: 0.5,
      } satisfies KotOR.GUISolidQuad;
      this.ui3DRenderer.scene.add(node);
      this.handleNodes.push(node);
    }
    this.handleNodes.forEach((node, i) => {
      const handle = handles[i];
      node.visible = !!handle;
      if (!handle) return;
      node.position.set(handle.x, handle.y, 51);
      node.scale.set(GUI_HANDLE_SIZE, GUI_HANDLE_SIZE, 1);
      commitGuiTransform(node);
    });
  }

  /** Position the editor selection outline from the live control hit box. */
  updateSelectionRect(): void {
    const box = this.selectedBox();
    if (!box) {
      this.hideSelectionRect();
      return;
    }
    const width = box.max.x - box.min.x;
    const height = box.max.y - box.min.y;
    if (!(width > 0) || !(height > 0)) {
      this.hideSelectionRect();
      return;
    }
    const rect = this.ensureSelectionRect();
    rect.position.set((box.min.x + box.max.x) * 0.5, (box.min.y + box.max.y) * 0.5, 50);
    rect.scale.set(width, height, 1);
    commitGuiTransform(rect);
    rect.visible = true;
    this.placeHandles(box);
  }

  markDirty(): void {
    if (this.file) {
      this.file.unsaved_changes = true;
    }
    this.editorFileUpdated();
    this.processEventListener("onEditorFileChange", [this]);
  }

  mutateSelected(
    mutator: (struct: KotOR.GFFStruct) => void,
    options?: { rebuild?: boolean; coalesceKey?: string; nestPath?: string | null },
  ): void {
    if (!this.selectedNode || !this.gff) {
      return;
    }
    if (options?.coalesceKey) {
      this.captureCoalescedUndo(options.coalesceKey);
    } else {
      this.captureUndoSnapshot();
    }
    let struct: KotOR.GFFStruct | undefined;
    if (options?.nestPath) {
      struct = getNestedStruct(this.selectedNode, options.nestPath);
      if (!struct) {
        ensureGuiTypeNests(this.selectedNode, readGuiControlType(this.selectedNode), {
          includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
        });
        struct = getNestedStruct(this.selectedNode, options.nestPath);
      }
    } else {
      struct = this.getActiveStruct();
    }
    if (!struct) {
      return;
    }
    mutator(struct);
    const rebuild = !!options?.rebuild || !!this.inspectorSubPath || !!options?.nestPath;
    if (rebuild) {
      void this.refreshPreview(this.selectedPath);
    } else {
      const live = this.findLiveControl(this.selectedNode);
      live?.syncFromGFFPartial();
      this.applySelectionHighlight();
    }
    this.markDirty();
  }

  setSelectedScalar(
    label: string,
    type: GFFDataType,
    value: number | string,
    coalesceKey?: string,
    nestPath?: string | null,
  ): void {
    const renames = label === "TAG" && !nestPath && !this.inspectorSubPath;
    if (!renames) {
      this.renaming = undefined;
    } else if (this.selectedNode && this.renaming?.struct !== this.selectedNode) {
      const tag = readGuiTag(this.selectedNode).toLowerCase();
      this.renaming = {
        struct: this.selectedNode,
        children: (this.getSelectedOutlineNode()?.children ?? [])
          .map((child) => child.struct)
          .filter((child) => !!tag && readGuiParentTag(child).toLowerCase() === tag),
      };
    }
    this.mutateSelected((struct) => {
      if (label === "CONTROLTYPE" && typeof value === "number") {
        setScalarField(struct, label, type, value);
        ensureGuiTypeNests(struct, value, {
          includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
        });
        return;
      }
      if (renames) {
        for (const child of this.renaming?.children ?? []) {
          setScalarField(child, "Obj_Parent", GFFDataType.CEXOSTRING, value);
        }
      }
      setScalarField(struct, label, type, value);
    }, {
      coalesceKey,
      nestPath,
      rebuild:
        label === "CONTROLTYPE" ||
        label === "TAG" ||
        label === "Obj_Parent" ||
        label === "Obj_ParentID" ||
        label === "LEFTSCROLLBAR" ||
        label === "STARTFROMLEFT" ||
        label === "CURVALUE" ||
        label === "MAXVALUE",
    });
  }

  setSelectedNestedScalar(
    group: string,
    label: string,
    type: GFFDataType,
    value: number | string,
    coalesceKey?: string,
    nestPath?: string | null,
  ): void {
    const typeNest =
      group === "THUMB" ||
      group === "DIR" ||
      group === "SELECTED" ||
      group === "HILIGHTSELECTED" ||
      group === "PROGRESS" ||
      group === "CARET" ||
      group === "LISTBORDER";
    this.mutateSelected((struct) => {
      const nested = ensureNestedStruct(struct, group);
      setScalarField(nested, label, type, value);
    }, { coalesceKey, nestPath, rebuild: typeNest || !!nestPath });
  }

  setSelectedNestedColor(
    group: string,
    label: string,
    rgb: { r: number; g: number; b: number },
    coalesceKey?: string,
    nestPath?: string | null,
  ): void {
    const typeNest =
      group === "SELECTED" ||
      group === "HILIGHTSELECTED" ||
      group === "PROGRESS" ||
      group === "CARET" ||
      group === "LISTBORDER";
    this.mutateSelected((struct) => {
      const nested = ensureNestedStruct(struct, group);
      setVectorFieldRgb(nested, label, rgb);
    }, { coalesceKey, nestPath, rebuild: typeNest || !!nestPath });
  }

  resolveInspectorStruct(nestPath?: string | null): KotOR.GFFStruct | undefined {
    if (!this.selectedNode) {
      return undefined;
    }
    if (nestPath) {
      return getNestedStruct(this.selectedNode, nestPath);
    }
    return this.getActiveStruct();
  }

  readSelectedScalar(label: string, fallback: number | string = 0, nestPath?: string | null): number | string {
    return getScalarFieldValue(this.resolveInspectorStruct(nestPath), label, fallback);
  }

  readSelectedNestedScalar(
    group: string,
    label: string,
    fallback: number | string = 0,
    nestPath?: string | null,
  ): number | string {
    return getScalarFieldValue(getNestedStruct(this.resolveInspectorStruct(nestPath), group), label, fallback);
  }

  readSelectedNestedColor(
    group: string,
    label: string,
    nestPath?: string | null,
  ): { r: number; g: number; b: number } {
    return getVectorFieldRgb(getNestedStruct(this.resolveInspectorStruct(nestPath), group), label);
  }

  /** Ensure ListBox PROTOITEM / SCROLLBAR nests exist on the selected control. */
  ensureSelectedTypeNests(): void {
    if (!this.selectedNode) {
      return;
    }
    const beforeProto = !!getNestedStruct(this.selectedNode, "PROTOITEM");
    const beforeScroll = !!getNestedStruct(this.selectedNode, "SCROLLBAR");
    if (beforeProto && beforeScroll) {
      return;
    }
    this.captureUndoSnapshot();
    ensureGuiTypeNests(this.selectedNode, readGuiControlType(this.selectedNode), {
      includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
    });
    this.markDirty();
    void this.refreshPreview(this.selectedPath);
    this.processEventListener("onNodeSelected", [this.selectedNode]);
  }

  addControl(type: number = GUIControlType.Button): void {
    if (!this.gff?.RootNode) {
      return;
    }
    this.captureUndoSnapshot();
    const parentNode = this.getSelectedOutlineNode() ?? this.getOutline();
    const parentTag = parentNode?.tag || readGuiTag(this.gff.RootNode) || "ROOT";
    let parentId = -1;
    if (parentNode?.struct?.hasField("ID")) {
      const raw = parentNode.struct.getFieldByLabel("ID")?.getValue();
      if (typeof raw === "number") {
        parentId = raw;
      }
    }
    const typeLabel = guiControlTypeLabel(type).toUpperCase().replace(/\s+/g, "");
    const tag = nextUniqueGuiTag(this.gff, typeLabel.slice(0, 8));
    const control = createDefaultGuiControlStruct({
      type,
      tag,
      parentTag,
      parentId,
      id: nextGuiControlId(this.gff),
      width: type === GUIControlType.Panel || type === GUIControlType.DropDown ? 200 : 100,
      height: type === GUIControlType.Panel ? 120 : type === GUIControlType.DropDown ? 28 : 25,
      includeInnerOffsetY: isTslGuiGame(GameState.GameKey),
    });
    ensureGuiControlsList(this.gff.RootNode).addChildStruct(control);
    const controls = getGuiControlsList(this.gff.RootNode);
    const path = `controls/${controls.length - 1}`;
    this.markDirty();
    void this.refreshPreview(path).then(() => this.processEventListener("onNodeAdded", [control]));
  }

  removeSelectedControl(): void {
    if (!this.gff?.RootNode || !this.selectedNode || this.selectedPath === GUI_ROOT_PATH) {
      return;
    }
    const selectedTag = readGuiTag(this.selectedNode);
    const list = ensureGuiControlsList(this.gff.RootNode);
    const controls = list.getChildStructs();
    const index = controls.indexOf(this.selectedNode);
    if (index < 0) {
      return;
    }

    this.captureUndoSnapshot();

    const removeTags = new Set<string>();
    if (selectedTag) {
      removeTags.add(selectedTag.toLowerCase());
    }
    let grew = true;
    while (grew) {
      grew = false;
      for (const struct of controls) {
        const tag = readGuiTag(struct);
        const parent = readGuiParentTag(struct).toLowerCase();
        if (tag && removeTags.has(parent) && !removeTags.has(tag.toLowerCase())) {
          removeTags.add(tag.toLowerCase());
          grew = true;
        }
      }
    }

    const keep: KotOR.GFFStruct[] = [];
    for (const struct of controls) {
      const tag = readGuiTag(struct).toLowerCase();
      if (tag && removeTags.has(tag)) {
        continue;
      }
      if (struct === this.selectedNode) {
        continue;
      }
      keep.push(struct);
    }
    list.childStructs = keep;

    this.markDirty();
    void this.refreshPreview(GUI_ROOT_PATH).then(() => this.processEventListener("onNodeRemoved", [selectedTag]));
  }

  resetZoom(): void {
    this.setCanvasScale(1);
  }

  setCanvasScale(scale: number): void {
    this.canvasScale = scale;
    if (this.menu) {
      // Keep menu.scale + widget scale in sync so hit boxes match the preview zoom.
      this.menu.setScale(scale);
    }
  }

  public openFile(file?: EditorFile) {
    return new Promise<KotOR.GFFObject>((resolve, reject) => {
      if (!file && this.file instanceof EditorFile) {
        file = this.file;
      }

      if (file instanceof EditorFile) {
        if (this.file != file) this.file = file;
        this.tabName = this.file.getFilename();

        this.loadEditorFile(file, 'gff', async (response) => {
          this.clearUndoHistory();
          this.gff = new KotOR.GFFObject(response.buffer);
          if (!String(this.gff.FileType || "").trim()) {
            this.gff.FileType = "GUI ";
          }
          await this.refreshPreview(GUI_ROOT_PATH);
          this.processEventListener("onEditorFileLoad", [this]);
          resolve(this.gff);
        }).catch(reject);
      }
    });
  }

  /** Draw the layout again. Without a preview it can still be edited from the tree. */
  private async refreshPreview(selectPath?: string): Promise<void> {
    try {
      await this.rebuildMenu(selectPath);
    } catch (e) {
      console.warn("TabGUIEditorState: no preview", e);
      this.selectPath(selectPath ?? this.selectedPath);
    }
  }

  /** Without `selectPath`, what is selected by the time it is done stays selected. */
  async rebuildMenu(selectPath?: string): Promise<void> {
    if (!this.gff) {
      return;
    }

    const preservedSub = this.inspectorSubPath;

    this.menu?.menuGroup?.removeFromParent();
    if (this.menu?.tGuiPanel?.widget) {
      this.menu.tGuiPanel.widget.removeFromParent();
    }

    const menu = this.menu = new KotOR.GameMenu();
    // The editor shows the layout on the viewport's own background, not the in-game menu void.
    this.menu.voidFill = false;
    this.menu.bVisible = true;
    this.menu.context = this.ui3DRenderer;
    await menu.loadBackground();
    if (this.menu !== menu) return;
    await menu.buildMenu(this.gff);
    // A later edit has started its own rebuild, which draws this one's change too.
    if (this.menu !== menu) return;
    // menuGroup holds the background sprite (if any) and the root panel widget
    this.ui3DRenderer.scene.add(this.menu.menuGroup);
    if (this.canvasScale !== 1) {
      this.setCanvasScale(this.canvasScale);
    }
    this.selectPath(selectPath ?? this.selectedPath);
    if (preservedSub && getNestedStruct(this.selectedNode, preservedSub)) {
      this.inspectorSubPath = preservedSub;
    }
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if (this.gff) {
      return this.gff.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.gff);
  }

  protected applyUndoState(state: Uint8Array): void {
    const selected = this.selectedPath;
    this.drag = undefined;
    this.gff = gffFromSnapshot(state);
    this.markDirty();
    void this.refreshPreview(selected).then(() => this.processEventListener("onEditorFileChange", [this]));
  }
}
