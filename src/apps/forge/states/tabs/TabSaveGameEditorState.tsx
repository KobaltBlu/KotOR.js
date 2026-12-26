import React from "react";
import { TabState } from "@apps/forge/states/tabs/TabState";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { EditorFile } from "@apps/forge/EditorFile";
import { TabSaveGameEditor } from "@apps/forge/components/tabs/tab-savegame-editor/TabSaveGameEditor";
import {
  SaveGameDocument,
  SaveGameDocumentSnapshot,
} from "@apps/forge/savegame/SaveGameDocument";
import { buildKeepingText, listLostCharacters } from "@apps/forge/helpers/lostCharacters";
import { collectLostCharacters } from "@core/binary/windows1252";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { ResourceTypes } from "@core/resource/ResourceTypes";

export class TabSaveGameEditorState extends TabState {
  tabName: string = "Save Game";
  document: SaveGameDocument;
  generation: number = 0;
  loaded = false;
  loadError = "";

  constructor(options: BaseTabStateOptions = {}) {
    super(options);
    this.setContentView(<TabSaveGameEditor tab={this} />);
    this.openFile();
    this.saveTypes = [
      {
        description: "Save Game Archive",
        accept: {
          "application/octet-stream": [".sav"],
        },
      },
    ];
  }

  notifyView(): void {
    this.generation += 1;
    this.processEventListener("onEditorFileLoad", [this]);
  }

  /** Every save has the same file name, so the tab goes by the save's own. */
  editorFileUpdated(): void {
    const name = this.document?.nfoFields.saveGameName || this.document?.folderName;
    if (name) this.setTabName(name);
    else super.editorFileUpdated();
  }

  protected captureUndoState(): SaveGameDocumentSnapshot | undefined {
    if (!this.document) {
      return undefined;
    }
    return this.document.snapshot();
  }

  protected applyUndoState(state: SaveGameDocumentSnapshot): void {
    if (!this.document || !state) {
      return;
    }
    this.document.restore(state);
    this.editorFileUpdated();
    if (this.file instanceof EditorFile) {
      this.file.unsaved_changes = true;
    }
    this.notifyView();
  }

  markDirty(coalesceKey?: string): void {
    if (coalesceKey) {
      this.captureCoalescedUndo(coalesceKey);
    } else {
      this.captureUndoSnapshot();
    }
    if (this.file instanceof EditorFile) {
      this.file.unsaved_changes = true;
    }
  }

  public async openFile(file?: EditorFile): Promise<SaveGameDocument | undefined> {
    if (!file && this.file instanceof EditorFile) {
      file = this.file;
    }
    if (!(file instanceof EditorFile)) {
      return undefined;
    }
    if (this.file != file) {
      this.file = file;
    }

    this.loaded = false;
    this.loadError = "";
    try {
      this.document = await SaveGameDocument.loadFromEditorFile(file);
      this.editorFileUpdated();
      this.loaded = true;
    } catch (e) {
      console.error("TabSaveGameEditorState.openFile", e);
      this.loadError = e instanceof Error ? e.message : String(e);
      this.loaded = true;
    }
    this.clearUndoHistory();
    this.notifyView();
    return this.document;
  }

  async openPackedModuleGff(moduleResRef: string, resRef: string, ext: string): Promise<void> {
    if (!this.document) {
      return;
    }
    const buffer = await this.document.getPackedResourceBuffer(moduleResRef, resRef, ext);
    if (!buffer?.length) {
      console.warn("TabSaveGameEditorState.openPackedModuleGff: empty buffer", moduleResRef, resRef, ext);
      return;
    }
    const [{ TabGFFEditorState }, { ForgeState }] = await Promise.all([
      import("@apps/forge/states/tabs/TabGFFEditorState"),
      import("@apps/forge/states/ForgeState"),
    ]);
    const editorFile = new EditorFile({
      buffer,
      resref: resRef,
      ext,
      reskey: ResourceTypes[ext],
    });
    const writeBack = async (exported: Uint8Array) => {
      const ok = await this.document.replacePackedResource(moduleResRef, resRef, ext, exported);
      if (ok) {
        this.notifyView();
      }
      return ok;
    };
    class TabPackedModuleGFFEditorState extends TabGFFEditorState {
      async save(): Promise<boolean> {
        const exported = await buildKeepingText(this.file.getFilename(), () => this.getExportBuffer());
        if (!exported) return false;
        const edits = this.file.edits;
        const ok = await writeBack(exported).catch((e): boolean => {
          console.error("TabPackedModuleGFFEditorState.save", e);
          return false;
        });
        if (ok) {
          if (edits === this.file.edits) this.file.buffer = exported;
          this.file.markSaved(edits);
        } else {
          notifyError(`${this.file.getFilename()} was not saved: the savegame it came from could not be written.`);
        }
        return ok;
      }

      // Without the save it came from, it is a file like any other.
      recoveryType(): string {
        return "TabGFFEditorState";
      }
    }
    ForgeState.tabManager.addTab(new TabPackedModuleGFFEditorState({ editorFile }));
  }

  async save(): Promise<boolean> {
    if (!this.document) {
      return false;
    }
    const edits = this.file.edits;
    const { result: ok, lost } = await collectLostCharacters(() => this.document.write().catch((e): boolean => {
      console.error("TabSaveGameEditorState.save", e);
      return false;
    }));
    if (ok) {
      if (lost.length) {
        notifyError(`Saved, but the games' text can't hold these characters, so they became "?": ${listLostCharacters(lost)}`);
      }
      this.file.markSaved(edits);
    } else {
      notifyError(`${this.tabName} was not saved: its files could not all be written. The save's folder may be read-only or open in another program.`);
    }
    return ok;
  }

  /** The save folder's files stay where they are; only what was edited is kept. */
  async getRecoveryFiles(): Promise<{ state?: unknown }> {
    return { state: this.captureUndoState() };
  }

  applyRecoveryState(state: unknown): void {
    if (state) this.applyUndoState(state as SaveGameDocumentSnapshot);
  }

  async getExportBuffer(): Promise<Uint8Array> {
    if (!this.document?.erf) {
      return this.file?.buffer || new Uint8Array(0);
    }
    this.document.applyDecodedToGff();
    await this.document.erf.ensureResourceDataLoaded();
    return this.document.erf.getExportBuffer();
  }
}
