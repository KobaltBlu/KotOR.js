import React from "react";
import { TabState, UpdateFileOptions } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import * as KotOR from "@apps/forge/KotOR";
import { snapshotGff } from "@apps/forge/helpers/gffUndoSnapshot";
import { beginUtxFileUpdate, finishUtxUndoApply } from "@apps/forge/helpers/utxFieldHandlers";
import { Box3, Vector3 } from "@math";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabUTDEditor } from "@apps/forge/components/tabs/tab-utd-editor/TabUTDEditor";
import { UI3DRenderer } from "@apps/forge/UI3DRenderer";
import { UI3DRendererView } from "@apps/forge/components/UI3DRendererView";
import { ForgeDoor } from "@apps/forge/module-editor/ForgeDoor";
import {
  attachUtxModelPreview,
  bindUtxPreviewOnGameData,
  utxShouldShow3DPreview,
} from "@apps/forge/helpers/utxPreview3D";

export class TabUTDEditorState extends TabState {
  tabName: string = `UTD`;
  door: ForgeDoor = new ForgeDoor();
  
  get blueprint(): KotOR.GFFObject {
    return this.door.blueprint;
  }

  ui3DRenderer: UI3DRenderer;

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    this.ui3DRenderer = new UI3DRenderer();
    this.ui3DRenderer.addEventListener('onBeforeRender', this.animate.bind(this));
    bindUtxPreviewOnGameData(this);

    this.setContentView(<TabUTDEditor tab={this}></TabUTDEditor>);
    this.openFile();
    this.saveTypes = [
      {
        description: 'Odyssey Door File',
        accept: {
          'application/octet-stream': ['.utd']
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
        this.file.isBlueprint = true;
        this.tabName = this.file.getFilename();
  
        this.readEditorFile(file, 'gff').then( async (response) => {
          this.door = new ForgeDoor(response.buffer, file.resref);
          await this.attachPreview();
          this.clearUndoHistory();
          this.processEventListener('onEditorFileLoad', [this]);
          resolve(this.blueprint);
        });
      }
    });
  }

  async attachPreview(): Promise<void> {
    await attachUtxModelPreview(this.ui3DRenderer, this.door);
    // The model builds once the viewport is up, after the tab first showed: frame it now.
    this.updateCameraFocus();
  }

  box3: Box3 = new Box3();
  center: Vector3 = new Vector3();
  size: Vector3 = new Vector3();
  origin: Vector3 = new Vector3();

  updateCameraFocus(){
    if(!this.door.model) return;

    this.door.model.position.set(0, 0, 0);
    this.box3.setFromObject(this.door.model);
    this.box3.getCenter(this.center);
    this.box3.getSize(this.size);

    //Center the object to 0
    this.door.model.position.set(-this.center.x, -this.center.y, -this.center.z);
    this.ui3DRenderer.camera.position.z = 0;
    this.ui3DRenderer.camera.position.y = this.size.x + this.size.y;
    this.ui3DRenderer.camera.lookAt(this.origin);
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

  animate(delta: number = 0){
    if(this.door.model){
      // The viewport animates the model; turn it on the spot.
      this.door.model.rotation.z += delta;
    }
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    if(!!resref && ext == 'utd'){
      this.door.templateResRef = resref;
      this.updateFile({ skipHistory: true });
      return this.door.blueprint.getExportBuffer();
    }
    return super.getExportBuffer(resref, ext);
  }

  updateFile(options?: UpdateFileOptions){
    beginUtxFileUpdate(this, options);
    this.door.exportToBlueprint();
  }

  protected captureUndoState(): Uint8Array | undefined {
    return snapshotGff(this.blueprint);
  }

  protected applyUndoState(state: Uint8Array): void {
    this.door = new ForgeDoor(state, this.file?.resref);
    finishUtxUndoApply(this, () => this.attachPreview());
  }
}
