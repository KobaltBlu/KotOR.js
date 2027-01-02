import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import { OdysseyModelEngine } from "@core/enums/odyssey/OdysseyModelEngine";
import * as KotOR from "@apps/forge/KotOR";
import { EditorFile, type EditorFileReadResponse } from "@apps/forge/EditorFile";
import { missingMdxBytes } from "@apps/forge/helpers/missingMdx";
import { notifyError } from "@apps/forge/messages/ForgeMessages";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabState } from "@apps/forge/states/tabs/TabState";

declare const dialog: any;

/** What an editor of a model shows, kept when undo or a rename puts another model in its place. */
export interface ModelView {
  nodeName?: string;
}

/** A step of the editor's history: the whole model, as a binary MDL and MDX, and what was in view. */
interface ModelSnapshot<View> {
  mdl: Uint8Array;
  mdx: Uint8Array;
  view: View;
}

/** What has to be drawn again after an edit: the node's look, its place, the whole model, or nothing. */
export type ModelRedraw = 'look' | 'place' | 'model' | 'none';

/** A tab whose document is a model: opening, undo and saving. How it is shown is up to the tab. */
export abstract class ModelFileTabState<View extends ModelView = ModelView> extends TabState {
  odysseyModel: KotOR.OdysseyModel;
  /** The model's files as they were opened or last saved. */
  mdl: Uint8Array;
  mdx: Uint8Array;
  /** The format the model's file is in, and saves in. */
  modelFormat: 'binary' | 'ascii' = 'binary';

  protected abstract viewState(): View;
  /** Take `model` as the one edited and show it. */
  protected abstract showModel(model: KotOR.OdysseyModel, view?: View): Promise<unknown>;
  /** An edit was made: show it. */
  protected abstract modelEdited(key: string, redraw: ModelRedraw, node?: KotOR.OdysseyModelNode): void;

  /** The model in a file that was read, whose format it is saved in from now on. */
  protected async readModelFiles(file: EditorFile, { buffer, buffer2 }: EditorFileReadResponse): Promise<KotOR.OdysseyModel> {
    this.mdl = buffer;
    this.mdx = buffer2 ?? new Uint8Array(0);
    const isText = KotOR.isTextModel(this.mdl);
    // A compiled model starts with four zero bytes.
    if(!isText && (this.mdl.length < 12 || this.mdl.subarray(0, 4).some((byte) => byte !== 0))){
      throw new Error('It is damaged, or not a model.');
    }
    this.modelFormat = isText ? 'ascii' : 'binary';
    if(isText){
      const model = KotOR.parseOdysseyModelAscii(new TextDecoder('utf-8').decode(this.mdl));
      // Text has no node numbers, and a supermodel's clips move nodes by them.
      KotOR.numberNodes(model, await this.loadSupermodel(model));
      return model;
    }
    if(missingMdxBytes(this.mdl, this.mdx)){
      const name = file.resref || this.tabName;
      notifyError(`${name}.mdx is missing or incomplete, so the meshes of ${name}.mdl are empty. Put it next to the .mdl and open the model again. Saving now would lose them.`);
    }
    return new KotOR.OdysseyModel(new KotOR.BinaryReader(this.mdl), new KotOR.BinaryReader(this.mdx));
  }

  /** The model this one takes animations from, if it names one that is found. */
  private async loadSupermodel(model: KotOR.OdysseyModel): Promise<KotOR.OdysseyModel | undefined> {
    if(!KotOR.hasSupermodel(model)) return undefined;
    return KotOR.MDLLoader.loader.load(String(model.modelHeader.superModelName).toLowerCase()).catch((): undefined => undefined);
  }

  /** Take animations from another model ('' for none), numbering the nodes to match its own. */
  async setSupermodel(name: string): Promise<string | undefined> {
    const model = this.odysseyModel;
    const supermodel = name ? await KotOR.MDLLoader.loader.load(name).catch((): undefined => undefined) : undefined;
    if(!model || model !== this.odysseyModel) return undefined;
    return this.editModel('model:superModelName', 'Supermodel', () => {
      model.modelHeader.superModelName = name || 'NULL';
      // One that isn't found can't be matched, so the numbers stay as they are.
      if(!name || supermodel) KotOR.numberNodes(model, supermodel);
    }, 'model');
  }

  protected captureUndoState(): ModelSnapshot<View> | undefined {
    if (!this.odysseyModel) return undefined;
    try {
      const { mdl, mdx } = KotOR.OdysseyModelBinaryWriter.write(this.odysseyModel, { preferSourceMdl: false, game: this.binaryGame });
      return { mdl, mdx, view: this.viewState() };
    } catch (e) {
      console.error('ModelFileTabState: the model could not be kept for undo', e);
      return undefined;
    }
  }

  protected applyUndoState(snapshot: ModelSnapshot<View>): void {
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
    redraw: ModelRedraw,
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
    this.markModelChanged();
    this.modelEdited(key, redraw, node);
    return undefined;
  }

  /** The model as its file holds it: ASCII text, or a binary MDL and its MDX. */
  protected writeModelFiles(): { mdl: Uint8Array; mdx?: Uint8Array } {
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
      console.warn(`ModelFileTabState: "${name}" can't be a model name; the model keeps its own.`);
      return;
    }
    this.captureUndoSnapshot(undefined, 'Rename model');
    this.renameModel(name);
    // Node names key the drawn model: draw it again under the new ones.
    await this.showModel(this.odysseyModel, { ...this.viewState(), nodeName: undefined });
  }

  /** Call the model something else, and the nodes that are named after it. */
  protected renameModel(name: string): void {
    KotOR.renameModel(this.odysseyModel, name);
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
      console.error('ModelFileTabState.save', e);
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
      await ModelFileTabState.writeHandle(handle, mdx);
      file.handle2 = handle;
      file.buffer2 = mdx;
      return true;
    } catch (e: any) {
      if (e?.name !== 'AbortError') console.error('ModelFileTabState: MDX save failed', e);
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
      await ModelFileTabState.writeHandle(handle, files.mdl);
      let handle2: FileSystemFileHandle | undefined;
      if (files.mdx) {
        handle2 = await window.showSaveFilePicker({
          suggestedName: `${KotOR.modelFileStem(handle.name)}.mdx`,
          types: [{ description: 'Binary MDX', accept: { 'application/octet-stream': ['.mdx'] } }],
        });
        await ModelFileTabState.writeHandle(handle2, files.mdx);
      }
      this.adoptSavedFile(file, { path: EditorFile.referenceURIForSystemVirtualName(handle.name), handle, handle2, files, edits });
      return true;
    } catch (e: any) {
      if (e?.name !== 'AbortError') {
        console.error('ModelFileTabState.saveAs', e);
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
}
