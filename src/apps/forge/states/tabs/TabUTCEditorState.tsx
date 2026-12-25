import { ModelPreview } from "@apps/forge/helpers/ModelPreview";
import React from "react";
import { TabState, UpdateFileOptions } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { beginUtxFileUpdate, finishUtxUndoApply } from "@apps/forge/helpers/utxFieldHandlers";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabUTCEditor } from "@apps/forge/components/tabs/tab-utc-editor/TabUTCEditor";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { ForgeCreature } from "@apps/forge/module-editor/ForgeCreature";
import {
  attachUtxModelPreview,
  bindUtxPreviewOnGameData,
  utxShouldShow3DPreview,
} from "@apps/forge/helpers/utxPreview3D";

export class TabUTCEditorState extends TabState {
  tabName: string = `UTC`;
  creature: ForgeCreature = new ForgeCreature();
  
  get blueprint(): KotOR.GFFObject {
    return this.creature.blueprint;
  }

  ui3DRenderer: UI3DRenderer;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    bindUtxPreviewOnGameData(this);

    this.setContentView(<TabUTCEditor tab={this}></TabUTCEditor>);
    this.openFile();
    this.saveTypes = [
      {
        description: 'Odyssey Creature File',
        accept: {
          'application/octet-stream': ['.utc']
        }
      }
    ];

  }

  public openFile(file?: EditorFile){
    return new Promise<KotOR.GFFObject>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }
  
      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;
        this.tabName = this.file.getFilename();
  
        this.loadEditorFile(file, 'gff', async (response) => {
          this.creature = new ForgeCreature(response.buffer, file.resref);
          await this.attachPreview();
          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.blueprint);
        });
      }
    });
  }

  readonly preview = new ModelPreview();

  async attachPreview(): Promise<void> {
    await attachUtxModelPreview(this.ui3DRenderer, this.creature);
  }

  show(): void {
    super.show();
    if (!utxShouldShow3DPreview()) return;
    this.ui3DRenderer.enabled = true;
    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }

  destroy(): void {
    this.ui3DRenderer.destroy();
    super.destroy();
  }

  animate(delta: number = 0){
    this.preview.update(this.ui3DRenderer, this.creature?.model, delta);
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!!resref && ext == 'utc'){
      this.creature.templateResRef = resref;
      this.updateFile({ skipHistory: true });
      return this.creature.blueprint.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  updateFile(options?: UpdateFileOptions){
    beginUtxFileUpdate(this, options);
    this.creature.exportToBlueprint();
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.blueprint);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.creature = new ForgeCreature(state, this.file?.resref);
    finishUtxUndoApply(this, () => this.attachPreview());
  }

}
