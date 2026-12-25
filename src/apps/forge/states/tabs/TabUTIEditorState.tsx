import React from "react";
import { TabState, UpdateFileOptions } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { beginUtxFileUpdate, finishUtxUndoApply } from "@apps/forge/helpers/utxFieldHandlers";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabUTIEditor } from "@apps/forge/components/tabs/tab-uti-editor/TabUTIEditor";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { Box3, Vector3 } from "@math";
import { ForgeItem, ItemPropertyEntry } from "@apps/forge/module-editor/ForgeItem";
import {
  attachUtxModelPreview,
  bindUtxPreviewOnGameData,
  utxShouldShow3DPreview,
} from "@apps/forge/helpers/utxPreview3D";

export type { ItemPropertyEntry };

export class TabUTIEditorState extends TabState {
  tabName: string = `UTI`;
  item: ForgeItem = new ForgeItem();
  
  get blueprint(): KotOR.GFFObject {
    return this.item.blueprint;
  }

  get properties() {
    return this.item.properties;
  }

  set properties(value) {
    this.item.properties = value;
  }

  ui3DRenderer: UI3DRenderer;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    bindUtxPreviewOnGameData(this);
    this.setContentView(<TabUTIEditor tab={this}></TabUTIEditor>);
    this.openFile();
    this.saveTypes = [
      {
        description: 'Odyssey Item Blueprint',
        accept: {
          'application/octet-stream': ['.uti']
        }
      }
    ];
    
    this.item.addEventListener('onPropertyChange', (property: string, newValue: any, oldValue: any) => {
      if(property === 'baseItem' || property === 'modelVariation'){
        this.processEventListener('onModelChange', [this]);
      }
    });
  }

  public openFile(file?: EditorFile){
    return new Promise<KotOR.GFFObject>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }
  
      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;
        this.file.isBlueprint = true;
        this.tabName = this.file.getFilename();
  
        this.readEditorFile(file, 'gff').then( async (response) => {
          this.item = new ForgeItem(response.buffer, file.resref);
          await this.attachPreview();
          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.blueprint);
        });
      }
    });
  }

  async attachPreview(): Promise<void> {
    await attachUtxModelPreview(this.ui3DRenderer, this.item);
    // The model builds once the viewport is up, after the tab first showed: frame it now.
    this.updateCameraFocus();
  }

  box3: Box3 = new Box3();
  center: Vector3 = new Vector3();
  size: Vector3 = new Vector3();
  origin: Vector3 = new Vector3();

  updateCameraFocus(){
    if(!this.item.model) return;

    this.item.model.position.set(0, 0, 0);
    this.box3.setFromObject(this.item.model);

    this.box3.getCenter(this.center);
    this.box3.getSize(this.size);

    //Center the object to 0
    this.item.model.position.set(-this.center.x, -this.center.y, -this.center.z);
    this.ui3DRenderer.camera.position.z = 0;
    this.ui3DRenderer.camera.position.y = this.size.x + this.size.y;
    this.ui3DRenderer.camera.lookAt(this.origin)
  }

  animate(delta: number){
    if(this.item.model){
      // The viewport animates the model; turn it on the spot.
      this.item.model.rotation.z += delta;
    }
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!!resref && ext == 'uti'){
      this.item.templateResRef = resref;
      this.updateFile({ skipHistory: true });
      return this.item.blueprint.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  show(): void {
    super.show();
    if (!utxShouldShow3DPreview()) return;
    this.ui3DRenderer.enabled = true;
    this.updateCameraFocus();
    this.ui3DRenderer.render();
  }

  hide(): void {
    super.hide();
    this.ui3DRenderer.enabled = false;
  }
  
  updateFile(options?: UpdateFileOptions){
    beginUtxFileUpdate(this, options);
    this.item.exportToBlueprint();
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.blueprint);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.item = new ForgeItem(state, this.file?.resref);
    finishUtxUndoApply(this, () => this.attachPreview());
  }
}

