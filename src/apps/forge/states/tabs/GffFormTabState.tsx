/**
 * An editor made of a form over a GFF file: loading, undo and saving.
 *
 * @file GffFormTabState.tsx
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */

import React from "react";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { GffFormEditor } from "@apps/forge/components/gff-form/GffFormEditor";
import { gffFromSnapshot, snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { GffFormField, GffFormSection, writeGffField } from "@apps/forge/helpers/gffForm";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabGFFEditorState } from "@apps/forge/states/tabs/TabGFFEditorState";

export interface GffFormOptions {
  ext: string;
  tabName: string;
  sections: GffFormSection[];
}

export class GffFormTabState extends TabState {
  gff: KotOR.GFFObject = new KotOR.GFFObject();
  readonly sections: GffFormSection[];
  readonly ext: string;

  constructor(form: GffFormOptions, options: BaseTabStateOptions = {}) {
    super(options);
    this.tabName = form.tabName;
    this.sections = form.sections;
    this.ext = form.ext;
    this.gff.FileType = `${form.ext.toUpperCase()} `;
    this.setContentView(<GffFormEditor tab={this} />);
    void this.openFile();
  }

  async openFile(file: EditorFile | undefined = this.file): Promise<void> {
    if (!(file instanceof EditorFile)) return;
    this.file = file;
    this.tabName = file.getFilename();
    await this.loadEditorFile(file, "gff", (response) => {
      this.gff = new KotOR.GFFObject(response.buffer || new Uint8Array());
      if (!String(this.gff.FileType || "").trim()) {
        this.gff.FileType = `${this.ext.toUpperCase()} `;
      }
      this.clearUndoHistory();
      this.processEventListener("onEditorFileLoad", [this]);
    });
  }

  /** Change one field; typing in it undoes in one step. */
  change(root: KotOR.GFFStruct, field: GffFormField, value: string | number | boolean | KotOR.CExoLocString, key: string): void {
    this.captureCoalescedUndo(key, undefined, `Change ${field.label}`);
    writeGffField(root, field, value);
    this.edited();
  }

  private edited(): void {
    if (this.file) {
      this.file.buffer = this.gff.getExportBuffer();
      this.file.unsaved_changes = true;
    }
    this.editorFileUpdated();
    this.processEventListener("onFormChanged", [this]);
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    return !ext || ext === this.ext ? this.gff.getExportBuffer() : super.getExportBuffer(resref, ext);
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.gff);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.gff = gffFromSnapshot(state);
    this.edited();
  }

  openAsRawGff(): void {
    if (this.file) ForgeState.tabManager.addTab(new TabGFFEditorState({ editorFile: this.file }));
  }
}
