import { ModelPreview } from "@apps/forge/helpers/ModelPreview";
import React from "react";
import { TabState, UpdateFileOptions } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { beginUtxFileUpdate, finishUtxUndoApply } from "@apps/forge/helpers/utxFieldHandlers";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabUTPEditor } from "@apps/forge/components/tabs/tab-utp-editor/TabUTPEditor";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { ForgePlaceable } from "@apps/forge/module-editor/ForgePlaceable";
import {
  attachUtxModelPreview,
  bindUtxPreviewOnGameData,
  utxShouldShow3DPreview,
} from "@apps/forge/helpers/utxPreview3D";

export class TabUTPEditorState extends TabState {
  tabName: string = `UTP`;
  placeable: ForgePlaceable = new ForgePlaceable();
  
  get blueprint(): KotOR.GFFObject {
    return this.placeable.blueprint;
  }

  ui3DRenderer: UI3DRenderer;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    bindUtxPreviewOnGameData(this);

    this.setContentView(<TabUTPEditor tab={this}></TabUTPEditor>);
    this.openFile();
    this.saveTypes = [
      {
        description: 'Odyssey Placeable File',
        accept: {
          'application/octet-stream': ['.utp']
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
          this.placeable = new ForgePlaceable(response.buffer, file.resref);
          await this.attachPreview();
          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.blueprint);
        });
      }
    });
  }

  async attachPreview(): Promise<void> {
    await attachUtxModelPreview(this.ui3DRenderer, this.placeable);
  }

  readonly preview = new ModelPreview();
  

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
    this.preview.update(this.ui3DRenderer, this.placeable?.model, delta);
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!!resref && ext == 'utp'){
      this.placeable.templateResRef = resref;
      this.updateFile({ skipHistory: true });
      return this.placeable.blueprint.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  updateFile(options?: UpdateFileOptions){
    beginUtxFileUpdate(this, options);
    this.placeable.exportToBlueprint();
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.blueprint);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.placeable = new ForgePlaceable(state, this.file?.resref);
    finishUtxUndoApply(this, () => this.attachPreview());
  }
}
