import type { ModalExtractionProgressState } from "@apps/forge/states/modal/ModalExtractionProgressState";
import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import { CameraFocusMode, UI3DRenderer, UI3DRendererEventListenerTypes } from "@apps/forge/UI3DRenderer";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { hasLytErrors } from "@apps/forge/helpers/lytProblems";
import { LYTLanguageService } from "@apps/forge/states/LYTLanguageService";
import * as KotOR from "@apps/forge/KotOR";
import * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";
import { TabLYTEditor } from "@apps/forge/components/tabs/tab-lyt-editor/TabLYTEditor";
import type { ILayoutRoom } from "@core/interface/resource/ILayoutRoom";
import {
  ModelViewerLayerKey,
  ModelViewerLayerVisibility,
  TabModelViewerState,
} from "@apps/forge/states/tabs/TabModelViewerState";
import { moveRoomInLayout } from "@apps/forge/helpers/lytRoomLine";
import { utxShouldShow3DPreview } from "@apps/forge/helpers/utxPreview3D";
import { forgeViewportSettings } from "@apps/forge/settings/forgeEditorsSettings";
import {
  promptForDirectory,
  collectModelAssets,
  collectTxiReferencedTextures,
  exportCollectedAssets,
  fileExists,
  writeFile,
  showExtractionResults,
  createProgressModal,
} from "@apps/forge/helpers/AssetExtraction";
import { whileExporting } from "@apps/forge/helpers/runningExports";

export interface LYTRoomEntry {
  lytRoom: ILayoutRoom;
  model?: KotOR.GpuOdysseyModel;
}

export class TabLYTEditorState extends TabState {
  tabName: string = `LYT`;

  ui3DRenderer: UI3DRenderer;
  lyt: KotOR.LYTObject;
  code: string = '';
  roomEntries: LYTRoomEntry[] = [];
  selectedRoomIndex: number = -1;
  modelViewerLayerVisibility: ModelViewerLayerVisibility = { ...forgeViewportSettings.get().layers };
  /** The ground grids, drawn as editor lines while visible. */
  groundGridGroup: KotOR.Gpu.Group = new KotOR.Gpu.Group();

  editor: monacoEditor.editor.IStandaloneCodeEditor;
  monaco: typeof monacoEditor;

  private _syncTimeout: any;
  private _suppressTextSync: boolean = false;
  private _isDragging: boolean = false;
  private _sidebarUndoStopPushed: boolean = false;
  private _sidebarUndoTimeout: any;
  private _textChangeOccurred: boolean = false;
  private _textUndoTimeout: any;

  constructor(options: BaseTabStateOptions = {}) {
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.windowPower = forgeViewportSettings.get().windPower;
    this.ui3DRenderer.setCameraFocusMode(CameraFocusMode.SELECTABLE);
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    this.groundGridGroup.name = 'lyt-ground-grid';
    this.groundGridGroup.userData.excludeFromCameraFocus = true;
    this.ui3DRenderer.scene.add(this.groundGridGroup);
    // The ground grids: 26 green divisions with red centre lines.
    this.ui3DRenderer.gpuLines.set('lyt', (lines) => {
      if (!this.groundGridGroup.visible) return;
      lines.grid(250, 26, 0x888888, null, 0x00ff00);
      lines.grid(250, 2, 0x888888, null, 0xff0000);
    });
    this.ui3DRenderer.group.light_helpers.visible = false;

    this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onSelect', this.onSelect.bind(this));

    if (this.ui3DRenderer.transformControls) {
      this.attachTransformControlListeners(this.ui3DRenderer.transformControls);
    } else {
      this.ui3DRenderer.addEventListener<UI3DRendererEventListenerTypes>('onCanvasAttached', () => {
        if (this.ui3DRenderer.transformControls) {
          this.attachTransformControlListeners(this.ui3DRenderer.transformControls);
        }
      });
    }

    this.addEventListener('onKeyUp', (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        this.selectRoom(-1);
        this.ui3DRenderer.selectObject(undefined);
      }
    });

    this.setContentView(<TabLYTEditor tab={this} />);
    this.openFile();

    this.saveTypes = [
      {
        description: 'Odyssey Layout File',
        accept: { 'text/plain': ['.lyt'] },
      },
    ];
  }

  private attachTransformControlListeners(tc: any): void {
    // 'change' also fires for selecting a room and pointing at the handles.
    tc.addEventListener('objectChange', this.onTransformControlsChange.bind(this));
    tc.addEventListener('dragging-changed', this.onDraggingChanged.bind(this));
  }

  private onDraggingChanged(event: any): void {
    const dragging = event.value === true;
    if (dragging && !this._isDragging) {
      this._isDragging = true;
      this.captureUndoSnapshot();
    } else if (!dragging && this._isDragging) {
      this._isDragging = false;
    }
  }

  protected override captureUndoState(): string {
    return this.code;
  }

  protected override applyUndoState(code: string): void {
    this._suppressTextSync = true;
    this.code = code;

    if (this.editor) {
      const model = this.editor.getModel();
      if (model) {
        model.setValue(code);
      }
    }
    this.processEventListener('onCodeChanged', [this.code]);
    this._suppressTextSync = false;

    this.syncLYTFromText();

    if (this.file) {
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }
  }

  protected override shouldHandleUndoKeyboard(_e: KeyboardEvent): boolean {
    return !this.editor?.hasTextFocus();
  }

  public openFile(file?: EditorFile) {
    return new Promise<void>((resolve, reject) => {
      if (!file && this.file instanceof EditorFile) {
        file = this.file;
      }

      if (file instanceof EditorFile) {
        if (this.file !== file) this.file = file;
        this.tabName = this.file.getFilename();

        this.loadEditorFile(file, undefined, async (response) => {
          const decoder = new TextDecoder('utf8');
          this.code = decoder.decode(response.buffer);
          this.lyt = new KotOR.LYTObject(response.buffer);
          this.clearUndoHistory();

          try {
            await this.loadRoomModels();
          } catch (e) {
            console.warn('TabLYTEditorState: room models not shown', e);
          }

          this.processEventListener('onEditorFileLoad', [this]);
          resolve();
        });
      }
    });
  }

  /** Goes up with each load, so one that was overtaken adds nothing more. */
  private _roomLoad: number = 0;

  private async loadRoomModels(): Promise<void> {
    const load = ++this._roomLoad;
    this.disposeRooms();

    if (!this.lyt || !this.lyt.rooms.length) return;

    if (!utxShouldShow3DPreview()) {
      for (let i = 0; i < this.lyt.rooms.length; i++) {
        this.roomEntries.push({ lytRoom: this.lyt.rooms[i] });
      }
      this.refreshModelViewerLayers();
      this.processEventListener('onRoomsLoaded', [this.roomEntries]);
      return;
    }

    for (let i = 0; i < this.lyt.rooms.length; i++) {
      const room = this.lyt.rooms[i];
      const entry: LYTRoomEntry = { lytRoom: room };

      try {
        const mdl = await KotOR.MDLLoader.loader.load(room.name);
        if (load !== this._roomLoad) return;
        if (mdl) {
          const model = await this.ui3DRenderer.createModel(mdl, { static: true, receiveShadow: true });
          if (load !== this._roomLoad) {
            model?.dispose();
            return;
          }
          if (model) {
            model.position.copy(room.position);
            model.userData.roomIndex = i;
            this.ui3DRenderer.selectable.add(model);
            entry.model = model;
          }
        }
      } catch (e) {
        console.warn(`TabLYTEditorState: could not load room model '${room.name}'`, e);
        if (load !== this._roomLoad) return;
      }

      this.roomEntries.push(entry);
    }

    try {
      await KotOR.TextureLoader.LoadQueue();
    } catch (e) {
      console.warn('TabLYTEditorState: texture queue failed', e);
    }
    if (load !== this._roomLoad) return;

    this.refreshModelViewerLayers();
    this.ui3DRenderer.fitCameraToScene();
    this.processEventListener('onRoomsLoaded', [this.roomEntries]);
  }

  refreshModelViewerLayers(): void {
    TabModelViewerState.applyModelViewerLayers(undefined, this.modelViewerLayerVisibility, {
      groundMesh: this.groundGridGroup,
      lightHelpers: this.ui3DRenderer.group.light_helpers,
    });

    for (let i = 0; i < this.roomEntries.length; i++) {
      const model = this.roomEntries[i].model;
      if (!model) continue;
      TabModelViewerState.applyModelViewerLayers(model, this.modelViewerLayerVisibility);
      model.visible = this.modelViewerLayerVisibility.layout;
    }

    this.ui3DRenderer.render();
  }

  setLayerVisibility(key: ModelViewerLayerKey, visible: boolean): void {
    if (this.modelViewerLayerVisibility[key] === visible) return;
    this.modelViewerLayerVisibility[key] = visible;
    this.refreshModelViewerLayers();
    this.processEventListener('onModelViewerLayersChange', [this]);
  }

  toggleLayerVisibility(key: ModelViewerLayerKey): void {
    this.setLayerVisibility(key, !this.modelViewerLayerVisibility[key]);
  }

  setWindPower(power: 0 | 1 | 2): void {
    if (this.ui3DRenderer.windowPower === power) return;
    this.ui3DRenderer.windowPower = power;
    this.processEventListener('onModelViewerLayersChange', [this]);
  }

  private disposeRooms(): void {
    for (const entry of this.roomEntries) {
      if (entry.model) {
        entry.model.dispose();
        this.ui3DRenderer.selectable.remove(entry.model);
      }
    }
    this.roomEntries = [];
    this.selectRoom(-1);
  }

  private findRoomIndexFromObject(object: KotOR.Gpu.Node): number {
    let current: KotOR.Gpu.Node | null = object;
    while (current) {
      if (current.userData.roomIndex !== undefined) {
        return current.userData.roomIndex as number;
      }
      current = current.parent;
    }
    return -1;
  }

  private onSelect(object: KotOR.Gpu.Node | undefined): void {
    this.ui3DRenderer.selectionBox.visible = false;
    if (object) {
      const roomIndex = this.findRoomIndexFromObject(object);
      this.selectRoom(roomIndex);
    } else {
      this.selectRoom(-1);
    }
  }

  selectRoom(index: number): void {
    // A tab restored in the background loads before its canvas, and its transform controls, exist.
    this.ui3DRenderer.transformControls?.detach();
    this.selectedRoomIndex = index;

    const entry = this.roomEntries[index];
    if (entry?.model) {
      this.ui3DRenderer.transformControls?.attach(entry.model);
    }

    this.processEventListener('onRoomSelected', [index]);
  }

  private onTransformControlsChange(): void {
    if (this.selectedRoomIndex < 0 || this.selectedRoomIndex >= this.roomEntries.length) return;

    const entry = this.roomEntries[this.selectedRoomIndex];
    if (!entry?.model) return;

    setLytPosition(entry.lytRoom.position, entry.model.position);

    this.rebuildCodeFromLYT(this.selectedRoomIndex);

    if (this.file) {
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }

    this.processEventListener('onRoomPositionChanged', [this.selectedRoomIndex]);
  }

  private rebuildCodeFromLYT(movedRoom: number): void {
    if (!this.lyt) return;
    this.code = moveRoomInLayout(this.code, movedRoom, this.lyt.rooms[movedRoom])
      ?? new TextDecoder('utf8').decode(this.lyt.export());
    this._suppressTextSync = true;
    this.processEventListener('onCodeChanged', [this.code]);
    this._suppressTextSync = false;
  }

  setCode(code: string): void {
    const changed = code !== this.code;
    if (this._suppressTextSync) {
      this.code = code;
      return;
    }
    if (!changed) return;

    if (!this._textChangeOccurred && !this.suppressUndoCapture) {
      this.captureUndoSnapshot();
      this._textChangeOccurred = true;
    }

    this.code = code;
    if (this.file) {
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }

    clearTimeout(this._textUndoTimeout);
    this._textUndoTimeout = setTimeout(() => {
      this._textChangeOccurred = false;
    }, 1000);

    clearTimeout(this._syncTimeout);
    this._syncTimeout = setTimeout(() => {
      this.syncLYTFromText();
    }, 300);
  }

  /** Mark what is wrong in the text, and say it in the editor. */
  private markProblems(): void {
    const model = this.editor?.getModel();
    if (!model || !this.monaco) return;
    this.monaco.editor.setModelMarkers(model, 'lyt', LYTLanguageService.validateLYT(this.code));
  }

  private syncLYTFromText(): void {
    this.markProblems();
    // A half-typed number would put the room somewhere else.
    if (hasLytErrors(this.code)) return;
    try {
      const encoder = new TextEncoder();
      const newLyt = new KotOR.LYTObject(encoder.encode(this.code));

      for (let i = 0; i < newLyt.rooms.length && i < this.roomEntries.length; i++) {
        const entry = this.roomEntries[i];
        const newRoom = newLyt.rooms[i];
        entry.lytRoom = newRoom;
        if (entry.model) {
          entry.model.position.copy(newRoom.position);
        }
      }

      const roomCountChanged =
        newLyt.rooms.length !== this.roomEntries.length ||
        newLyt.rooms.some((r, i) => i >= this.lyt.rooms.length || r.name !== this.lyt.rooms[i].name);

      if (roomCountChanged) {
        this.lyt = newLyt;
        this.loadRoomModels();
      } else {
        this.lyt = newLyt;
      }

      this.processEventListener('onRoomPositionChanged', [-1]);
    } catch (e) {
      // Invalid LYT text - ignore until the user fixes it
    }
  }

  setEditor(editor: monacoEditor.editor.IStandaloneCodeEditor): void {
    this.editor = editor;
  }

  setMonaco(monaco: typeof monacoEditor): void {
    this.monaco = monaco;
    this.setupEditorKeybindings();
    this.markProblems();
  }

  private setupEditorKeybindings(): void {
    if (!this.editor || !this.monaco) return;
    const km = this.monaco.KeyMod;
    const kc = this.monaco.KeyCode;
    this.editor.addCommand(km.CtrlCmd | kc.KeyZ, () => this.undo());
    this.editor.addCommand(km.CtrlCmd | kc.KeyY, () => this.redo());
    this.editor.addCommand(km.CtrlCmd | km.Shift | kc.KeyZ, () => this.redo());
  }

  updateRoomPosition(index: number, x: number, y: number, z: number): void {
    const entry = this.roomEntries[index];
    if (!entry) return;

    if (!this._sidebarUndoStopPushed) {
      this.captureUndoSnapshot();
      this._sidebarUndoStopPushed = true;
    }

    setLytPosition(entry.lytRoom.position, { x, y, z });
    if (entry.model) {
      entry.model.position.set(x, y, z);
    }

    this.rebuildCodeFromLYT(index);

    clearTimeout(this._sidebarUndoTimeout);
    this._sidebarUndoTimeout = setTimeout(() => {
      this._sidebarUndoStopPushed = false;
    }, 500);

    if (this.file) {
      this.file.unsaved_changes = true;
      this.editorFileUpdated();
    }

    this.processEventListener('onRoomPositionChanged', [index]);
  }

  animate(delta: number = 0): void {
    if (this.selectedRoomIndex >= 0) {
      const entry = this.roomEntries[this.selectedRoomIndex];
      if (entry?.model && this.ui3DRenderer.transformControls?.object === entry.model) {
        const p = entry.lytRoom.position, m = entry.model.position;
        if (p.x !== m.x || p.y !== m.y || p.z !== m.z) {
          setLytPosition(p, m);
        }
      }
    }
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

  destroy(): void {
    this._roomLoad++;
    clearTimeout(this._syncTimeout);
    this.disposeRooms();
    this.ui3DRenderer.destroy();
    super.destroy();
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    // The text as written, comments and all; both games need CR LF line ends.
    return new TextEncoder().encode(this.code.replace(/\r?\n/g, "\r\n"));
  }

  async extractLayoutAssets(): Promise<void> {
    if (!this.lyt || !this.lyt.rooms.length) return;

    const lytName = (this.file?.getFilename() || 'layout.lyt').toLowerCase();
    const target = await promptForDirectory(lytName.replace(/\.lyt$/i, ''));
    if (!target) return;

    const progress = createProgressModal();

    const visited = new Set<string>();
    const allModels = new Set<string>();
    const allTextures = new Set<string>();

    for (let i = 0; i < this.lyt.rooms.length; i++) {
      const room = this.lyt.rooms[i];
      const roomName = room.name?.toLowerCase().trim();
      if (roomName) {
        progress.setProgress(i + 1, this.lyt.rooms.length, `Collecting room assets: ${roomName}`);
        await collectModelAssets(roomName, visited, allModels, allTextures);
      }
    }

    progress.setProgress(0, 0, 'Resolving TXI texture references...');
    await collectTxiReferencedTextures(allTextures);

    const lytBuffer = this.lyt.export();
    const run = async (shown: ModalExtractionProgressState, replace?: ReadonlySet<string>): Promise<void> => {
      const results = await whileExporting(async () => {
        const written = await exportCollectedAssets(
          allModels, allTextures, target, undefined,
          (cur, tot, msg) => shown.setProgress(cur, tot, msg),
          replace,
        );
        const { exportedFiles, skippedFiles, failedFiles } = written;
        if (replace && !replace.has(lytName)) return written;

        shown.setProgress(0, 0, 'Writing LYT file...');
        if (!replace && await fileExists(lytName, target)) {
          skippedFiles.push(lytName);
        } else {
          try {
            await writeFile(lytName, lytBuffer, target);
            exportedFiles.unshift(lytName);
          } catch (e) {
            failedFiles.push(lytName);
            console.error('extractLayoutAssets: error exporting LYT', e);
          }
        }
        return written;
      });
      showExtractionResults({
        modelName: lytName,
        modelCount: allModels.size,
        textureCount: allTextures.size,
        ...results,
        replaceSkipped: () => run(createProgressModal(), new Set(results.skippedFiles)),
      }, shown);
    };
    await run(progress);
  }
}

/** LYT positions are plain {x, y, z} records: copy the fields across. */
function setLytPosition(target: { x: number; y: number; z: number }, source: { x: number; y: number; z: number }): void {
  target.x = source.x;
  target.y = source.y;
  target.z = source.z;
}
