import { buildKeepingText } from "@apps/forge/helpers/lostCharacters";
import { askOverwriteChanged, askSaveChanges, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import type { OverwriteAnswer } from "@apps/forge/messages/ForgeMessages";
import React from "react";
import { DEFAULT_HISTORY_LABEL } from "@apps/forge/helpers/historyLabels";
import { whileExporting } from "@apps/forge/helpers/runningExports";
import { EditorFile, EditorFileReadResponse, EditorFileEventListenerTypes } from "@apps/forge/EditorFile";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { EditorTabManager } from "@apps/forge/managers/EditorTabManager";
import { ForgeState } from "@apps/forge/states/ForgeState";
import type { ForgeMenuItem } from "@apps/forge/components/common/forgeMenuItem";
import { EventListenerModel } from "@apps/forge/EventListenerModel";
import { supportedFileDialogTypes, supportedFilePickerTypes } from "@apps/forge/ForgeFileSystem";

import * as KotOR from "@apps/forge/KotOR";
import { TabStoreState } from "@apps/forge/interfaces/TabStoreState";
import { pathParse } from "@apps/forge/helpers/PathParse";
import { getSessionSettings } from "@apps/forge/settings/forgeSessionSettings";
import {
  ForgeStatusBarItem,
  ForgeStatusBarState,
} from "@apps/forge/states/ForgeStatusBarState";
declare const dialog: any;

export type TabStateEventListenerTypes =
  'onTabDestroyed'|'onTabRemoved'|'onTabShow'|'onTabHide'|'onTabNameChange'|'onEditorFileLoad'|'onEditorFileChange'|'onEditorFileSaved'|'onKeyDown'|'onKeyUp'|'onUndoApplied'|'onRedoApplied'|'onHistoryChanged'|'onCompile'|'onDiffModeChanged'|'onRevealNss'|'onRevealNcs';

export interface TabStateEventListeners {
  onTabDestroyed: Function[],
  onTabRemoved: Function[],
  onTabShow: Function[],
  onTabHide: Function[],
  onTabNameChange: Function[],
  onEditorFileLoad: Function[],
  onEditorFileChange: Function[],
  onEditorFileSaved: Function[],
  onKeyDown: Function[],
  onKeyUp: Function[],
  onUndoApplied: Function[],
  onRedoApplied: Function[],
  onHistoryChanged: Function[],
}

/** How each format's files start. */
const FILE_SIGNATURES = {
  '2da': '2DA V2.b',
  ssf: 'SSF ',
  tlk: 'TLK ',
  wok: 'BWM ',
  lip: 'LIP ',
  bik: 'BIK',
} as const;

export interface UpdateFileOptions {
  skipHistory?: boolean;
  coalesceKey?: string;
  /** What the edit did, for the undo history ("Move g_door01"). */
  label?: string;
}

/** The steps of a tab's undo history, oldest first, and the steps that can be redone, next first. */
export interface UndoHistoryView {
  undo: string[];
  redo: string[];
}

/** Older steps are let go, so a long session doesn't hold a copy of the file for each. */
const MAX_UNDO_STEPS = 200;

export class TabState extends EventListenerModel {
  /** The open editor's own menus, shown in the main menu (see EditorMenu). */
  editorMenu: ForgeMenuItem[] = [];


  id: number;
  type: string = this.constructor.name;

  isDestroyed: boolean;
  isClosable: boolean = true;
  singleInstance: boolean;
  visible: boolean;

  #tabManager: EditorTabManager;
  tabName: string = 'Unnamed Tab';

  file: EditorFile;
  saveTypes: FilePickerAcceptType[] = [];

  /** Status bar item ids published by this tab (`tab:{id}:…`). */
  #statusBarItemIds: string[] = [];
  
  #tabContentView: React.JSX.Element = (<></>);

  #_onSaveStateChanged: (file: EditorFile) => void;
  #_onNameChanged: (file: EditorFile) => void;
  #_onKeyDown: (e: KeyboardEvent) => void;
  #_onKeyUp: (e: KeyboardEvent) => void;

  /** Undo/redo snapshot stacks. Subclasses store whatever type they need. */
  protected undoStack: any[] = [];
  protected redoStack: any[] = [];
  protected suppressUndoCapture: boolean = false;
  protected undoCoalesceKey: string | null = null;
  protected undoCoalesceTimer: ReturnType<typeof setTimeout> | undefined;
  /**
   * The name of the step each snapshot undoes, keyed by the snapshot itself so
   * it follows the snapshot between the undo and redo stacks, however a tab
   * fills them.
   */
  #historyLabels = new WeakMap<object, string>();

  /** Arguments of the last onEditorFileLoad, replayed to views that subscribe later. */
  #lastFileLoadArgs?: any[];

  processEventListener<T>(type: T, args: any[] = []): void {
    if(type === 'onEditorFileLoad'){
      this.#lastFileLoadArgs = args;
    }
    super.processEventListener(type, args);
  }

  /**
   * A view that subscribes to onEditorFileLoad after its file has already loaded
   * (a tab restored at startup whose file reads before the view mounts) is told
   * straight away, so it doesn't sit waiting for an event that already fired.
   */
  addEventListener<T>(type: T, cb: Function): void {
    super.addEventListener(type, cb);
    if(type === 'onEditorFileLoad' && this.#lastFileLoadArgs && typeof cb === 'function'){
      cb(...this.#lastFileLoadArgs);
    }
  }

  /**
   * Push the current state onto the undo stack before making a change.
   * Subclasses must override `captureUndoState` to return the current
   * snapshot. Clears the redo stack on every new change. A tab that records
   * changes after making them passes the state from before instead.
   */
  captureUndoSnapshot(before?: any, label?: string): void {
    this.endCoalescedUndo();
    if (this.suppressUndoCapture) return;
    const state = before !== undefined ? before : this.captureUndoState();
    if (state === undefined) return;
    this.undoStack.push(state);
    if (this.undoStack.length > MAX_UNDO_STEPS) this.undoStack.shift();
    this.setHistoryLabel(state, label);
    this.redoStack = [];
    this.processEventListener('onHistoryChanged', []);
  }

  /**
   * Snapshot once per `key` until `delayMs` elapses. Later edits with the
   * same key (typing, sliders) stay one undo step.
   */
  captureCoalescedUndo(key: string, delayMs: number = 400, label?: string): void {
    if (this.suppressUndoCapture) return;
    if (this.undoCoalesceKey !== key) {
      this.captureUndoSnapshot(undefined, label);
      this.undoCoalesceKey = key;
    }
    if (this.undoCoalesceTimer !== undefined) {
      clearTimeout(this.undoCoalesceTimer);
    }
    this.undoCoalesceTimer = setTimeout(() => {
      this.undoCoalesceKey = null;
      this.undoCoalesceTimer = undefined;
    }, delayMs);
  }

  /** The next edit is a step of its own, even in the field that was just edited. */
  private endCoalescedUndo(): void {
    this.undoCoalesceKey = null;
    if (this.undoCoalesceTimer !== undefined) {
      clearTimeout(this.undoCoalesceTimer);
      this.undoCoalesceTimer = undefined;
    }
  }

  /** Return the current state as a snapshot. Override in subclasses. */
  protected captureUndoState(): any {
    return undefined;
  }

  /** Restore a snapshot produced by `captureUndoState`. Override in subclasses. */
  protected applyUndoState(_state: any): void {
    // subclass responsibility
  }

  undo(): void {
    this.undoSteps(1);
  }

  redo(): void {
    this.redoSteps(1);
  }

  /**
   * Undo `count` steps at once, restoring only the final state (as when
   * picking an earlier step in a history list). Each step can still be redone.
   */
  undoSteps(count: number): void {
    const steps = Math.min(count, this.undoStack.length);
    if (steps <= 0) return;
    this.endCoalescedUndo();
    let current = this.captureUndoState();
    let snapshot: any;
    for (let i = 0; i < steps; i++) {
      snapshot = this.undoStack.pop()!;
      if (current !== undefined) {
        this.redoStack.push(current);
        this.setHistoryLabel(current, this.historyLabel(snapshot));
      }
      current = snapshot;
    }
    this.suppressUndoCapture = true;
    this.applyUndoState(snapshot);
    this.suppressUndoCapture = false;
    this.processEventListener('onUndoApplied', [snapshot]);
    this.processEventListener('onHistoryChanged', []);
  }

  /** Redo `count` steps at once, restoring only the final state. */
  redoSteps(count: number): void {
    const steps = Math.min(count, this.redoStack.length);
    if (steps <= 0) return;
    this.endCoalescedUndo();
    let current = this.captureUndoState();
    let snapshot: any;
    for (let i = 0; i < steps; i++) {
      snapshot = this.redoStack.pop()!;
      if (current !== undefined) {
        this.undoStack.push(current);
        this.setHistoryLabel(current, this.historyLabel(snapshot));
      }
      current = snapshot;
    }
    this.suppressUndoCapture = true;
    this.applyUndoState(snapshot);
    this.suppressUndoCapture = false;
    this.processEventListener('onRedoApplied', [snapshot]);
    this.processEventListener('onHistoryChanged', []);
  }

  /** Name the step that `state` (a snapshot on either stack) undoes or redoes. */
  protected setHistoryLabel(state: any, label?: string): void {
    if (state && typeof state === 'object' && label) {
      this.#historyLabels.set(state, label);
    }
  }

  /** The name of the step a snapshot undoes or redoes, or "Edit". */
  protected historyLabel(state: any): string {
    return (state && typeof state === 'object' && this.#historyLabels.get(state)) || DEFAULT_HISTORY_LABEL;
  }

  /** The undo history by name: steps that can be undone (oldest first) and redone (next first). */
  get undoHistory(): UndoHistoryView {
    return {
      undo: this.undoStack.map((state) => this.historyLabel(state)),
      redo: [...this.redoStack].reverse().map((state) => this.historyLabel(state)),
    };
  }

  /** The step Undo would undo, if any. */
  get nextUndoLabel(): string | undefined {
    return this.undoStack.length ? this.historyLabel(this.undoStack[this.undoStack.length - 1]) : undefined;
  }

  /** The step Redo would redo, if any. */
  get nextRedoLabel(): string | undefined {
    return this.redoStack.length ? this.historyLabel(this.redoStack[this.redoStack.length - 1]) : undefined;
  }

  clearUndoHistory(): void {
    this.endCoalescedUndo();
    this.undoStack = [];
    this.redoStack = [];
    this.processEventListener('onHistoryChanged', []);
  }

  /**
   * Return `true` if the base class should handle Ctrl+Z / Ctrl+Y for this
   * key event. Override to return `false` when another element (e.g. Monaco
   * editor) should handle undo/redo natively for that event.
   * Default: returns `true` only if `captureUndoState` is overridden.
   */
  protected shouldHandleUndoKeyboard(_e: KeyboardEvent): boolean {
    return this.captureUndoState() !== undefined || this.undoStack.length > 0 || this.redoStack.length > 0;
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  get canCompile(): boolean {
    return false;
  }

  constructor(options: BaseTabStateOptions = {}){
    super();
    this.isDestroyed = false;

    options = Object.assign({
      enableLayoutContainers: false,
      closeable: true,
      editorFile: undefined,
      singleInstance: false,
    }, options);

    this.id = EditorTabManager.GetNewTabID();

    if(options.singleInstance){
      this.singleInstance = true;
    }

    if(options.editorFile instanceof EditorFile){
      this.file = options.editorFile;
    }

    this.visible = false;
    
    this.isClosable = options.closeable !== false;

    this.#_onSaveStateChanged = (file: EditorFile) => {
      this.editorFileUpdated();
    }

    this.#_onNameChanged = (file: EditorFile) => {
      this.editorFileUpdated();
    }

    if(this.file instanceof EditorFile){
      this.file.addEventListener<EditorFileEventListenerTypes>('onSaveStateChanged', this.#_onSaveStateChanged);
      this.file.addEventListener<EditorFileEventListenerTypes>('onNameChanged', this.#_onNameChanged);
    }
    
    this.#_onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && this.shouldHandleUndoKeyboard(e)) {
        // Caps Lock (or Shift) makes the key "Z" / "Y".
        const key = e.key.toLowerCase();
        if (key === 'z') {
          e.preventDefault();
          if (e.shiftKey) { this.redo(); } else { this.undo(); }
        } else if (key === 'y') {
          e.preventDefault();
          this.redo();
        }
      }
      this.processEventListener('onKeyDown', [e, this]);
    };
    
    this.#_onKeyUp = (e: KeyboardEvent) => {
      this.processEventListener('onKeyUp', [e, this]);
    };
    
    this.editorFileUpdated();
  }

  getProperty(property: keyof this): any{
    return (this as any)[property];
  }

  setProperty(property: keyof this, value: any){
    const old = (this as any)[property];
    (this as any)[property] = value;
    this.processEventListener('onPropertyChange', [property, value, old]);
    return value;
  }

  attachTabContentView(view: any){
    this.#tabContentView = view;
  }

  editorFileUpdated(){
    if(this.file instanceof EditorFile){
      console.log('editor file updated', this.file.resref, this.file.ext, this.file)
      this.setTabName(`${this.file.resref}.${this.file.ext}`);
    }
  }

  setTabName(name: string){
    this.tabName = name;
    this.processEventListener('onTabNameChange', [this]);
  }

  getContentView(){
    return this.#tabContentView;
  }

  setContentView(tabContentView: React.JSX.Element){
    this.#tabContentView = tabContentView;
  }

  render(){
    if(!this.#tabContentView) return (<></>);
    return this.#tabContentView;
  }

  getResourceID(): any{
    return;
  }

  getFile(): EditorFile {
    return this.file;
  }

  /** Bind or replace the tab's primary EditorFile and its dirty/name listeners. */
  setEditorFile(file?: EditorFile): void {
    if(this.file instanceof EditorFile){
      this.file.removeEventListener<EditorFileEventListenerTypes>('onSaveStateChanged', this.#_onSaveStateChanged);
      this.file.removeEventListener<EditorFileEventListenerTypes>('onNameChanged', this.#_onNameChanged);
    }
    this.file = file as EditorFile;
    if(this.file instanceof EditorFile){
      this.file.addEventListener<EditorFileEventListenerTypes>('onSaveStateChanged', this.#_onSaveStateChanged);
      this.file.addEventListener<EditorFileEventListenerTypes>('onNameChanged', this.#_onNameChanged);
    }
    this.editorFileUpdated();
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    return this.file.buffer ? this.file.buffer : new Uint8Array(0);
  }

  /**
   * Read the file this editor opens and hand it to `show`. If it can't be read,
   * isn't the format it should be, or `show` fails on it, the user is told and
   * the tab closes: left loading or shown empty, one save would wipe the file.
   */
  protected async loadEditorFile<T>(
    file: EditorFile,
    format: 'gff'|keyof typeof FILE_SIGNATURES|undefined,
    show: (response: EditorFileReadResponse) => T|Promise<T>,
  ): Promise<T> {
    try{
      const response = await file.readFile();
      if(format && format !== 'gff' && response.buffer?.length){
        const signature = String.fromCharCode(...response.buffer.subarray(0, 8));
        if(!signature.startsWith(FILE_SIGNATURES[format])){
          throw new Error(`It is damaged, or not a file this editor can read (it starts with "${signature.replace(/[^ -~]/g, '.')}").`);
        }
      }
      if(format === 'gff' && response.buffer?.length){
        const { error } = new KotOR.GFFObject(response.buffer);
        if(error) throw error;
      }
      return await show(response);
    }catch(e: any){
      console.error('TabState.loadEditorFile', e);
      notifyError(`${file.getFilename()} could not be opened. ${e?.message || e}`);
      if(this.#tabManager) this.remove({ skipUnsavedConfirm: true });
      // The tab is gone, so whatever was waiting to show the file never runs.
      return new Promise<T>(() => {});
    }
  }

  /** The files saving this tab would write, by extension, without writing them. */
  async getUnsavedFiles(): Promise<Record<string, Uint8Array>> {
    const { name, ext } = pathParse(this.file.getFilename());
    return { [ext]: await this.getExportBuffer(name, ext) };
  }

  /** What a recovery copy of this tab holds. `state` is for work its file doesn't cover, as plain data. */
  async getRecoveryFiles(): Promise<{ buffer?: Uint8Array; buffer2?: Uint8Array; state?: unknown }> {
    const { name, ext } = pathParse(this.file.getFilename());
    return { buffer: await this.getExportBuffer(name, ext) };
  }

  /** Put back the `state` of a recovery copy, once the file is open. */
  applyRecoveryState(_state: unknown): void { /* most tabs are only their file */ }

  /** The tab a recovery copy opens in. */
  recoveryType(): string {
    return this.type;
  }

  show(){
    this.#tabManager.makeRoomFor(this);
    this.visible = true;

    this.#tabManager.currentTab = this;
    this.#tabManager.triggerEventListener('onTabShow', [this]);
    this.processEventListener('onTabShow', [this]);
    
    this.takeKeys();
  }

  /** Keys go to one tab, also when two are on screen. */
  takeKeys(){
    window.addEventListener('keydown', this.#_onKeyDown);
    window.addEventListener('keyup', this.#_onKeyUp);
  }

  releaseKeys(){
    window.removeEventListener('keydown', this.#_onKeyDown);
    window.removeEventListener('keyup', this.#_onKeyUp);
  }

  /**
   * Contribute items to the Forge status bar. Replaces this tab's previous items.
   * Ids are prefixed with `tab:{this.id}:`. Cleared on hide/destroy unless
   * `keepOnHide` is set (rare — prefer a global `ForgeStatusBarState.setItem`).
   */
  setStatusBarItems(
    items: Array<Omit<ForgeStatusBarItem, "id"> & { id?: string }>,
  ): void {
    this.clearStatusBarItems();
    const nextIds: string[] = [];
    for (const item of items) {
      const raw = String(item.id ?? "item").trim() || "item";
      const id = raw.startsWith(`tab:${this.id}:`) ? raw : `tab:${this.id}:${raw}`;
      ForgeStatusBarState.setItem({
        ...item,
        id,
      });
      nextIds.push(id);
    }
    this.#statusBarItemIds = nextIds;
  }

  clearStatusBarItems(): void {
    if (!this.#statusBarItemIds.length) {
      ForgeStatusBarState.removeByPrefix(`tab:${this.id}:`);
      return;
    }
    for (const id of this.#statusBarItemIds) {
      ForgeStatusBarState.removeItem(id);
    }
    this.#statusBarItemIds = [];
  }

  hide(){
    this.visible = false;
    this.clearStatusBarItems();
    this.#tabManager.triggerEventListener('onTabHide', [this]);
    this.processEventListener('onTabHide', [this]);
    
    this.releaseKeys();
  }

  /**
   * Close the tab, first offering to save what would be lost. Resolves to
   * false when it stays open. With nothing to ask it is gone on return.
   */
  async remove(options?: { skipUnsavedConfirm?: boolean }): Promise<boolean> {
    if(
      !options?.skipUnsavedConfirm
      && this.isClosable
      && this.file?.unsaved_changes
      && getSessionSettings().confirmCloseUnsaved
    ){
      const answer = await askSaveChanges({
        title: `Save ${this.tabName} before closing?`,
        message: "Your changes are lost if you don't save them.",
      });
      if(answer === "cancel" || (answer === "save" && !(await this.save()))){
        return false;
      }
      if(this.isDestroyed) return true;
      // Edited again while it was being saved: closing now would lose that.
      if(answer === "save" && this.file?.unsaved_changes) return false;
    }
    this.visible = false;
    this.clearStatusBarItems();
    this.#tabManager.removeTab(this);
    this.processEventListener('onTabRemoved', [this]);
    this.onRemoved();
    return true;
  }

  /** Runs as the tab closes, before `remove` returns. */
  protected onRemoved(): void {
    // for subclasses
  }

  attach(tabManager: EditorTabManager){
    this.#tabManager = tabManager;
    this.isDestroyed = false;
  }

  getTabManager(){
    return this.#tabManager;
  }

  destroy() {
    this.isDestroyed = true;
    this.clearStatusBarItems();
    
    // Remove keyboard event listeners if tab is still visible
    if(this.visible){
      this.releaseKeys();
    }
    
    this.processEventListener('onTabDestroyed', [this]);
  }

  getExportTypes(){
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      return supportedFileDialogTypes;
    }else{
      return supportedFilePickerTypes;
    }
  }

  getSaveSuggestedName(): string {
    return this.getFile()?.getFilename() ?? 'untitled';
  }


  updateFile(_options?: UpdateFileOptions){
    //stub method to be overridden by subclasses
  }

  #overwriteQuestion?: Promise<OverwriteAnswer>;

  /**
   * Whether saving may go ahead over `files`: asks when any has changed on
   * disk since it was opened. Saving again meanwhile waits for the same answer.
   */
  protected mayOverwrite(files: EditorFile[], options: { elsewhere?: boolean } = {}): Promise<OverwriteAnswer> {
    this.#overwriteQuestion ??= (async (): Promise<OverwriteAnswer> => {
      const changed = [];
      for(const file of files){
        if(await file.changedOnDisk()) changed.push(file.getFilename());
      }
      return changed.length ? askOverwriteChanged(changed, options) : 'overwrite';
    })().finally(() => { this.#overwriteQuestion = undefined; });
    return this.#overwriteQuestion;
  }

  async save(): Promise<boolean> {
    const currentFile = this.getFile();
    if(!currentFile.hasPlace()){
      return this.saveWithoutPlace();
    }
    const answer = await this.mayOverwrite([currentFile], { elsewhere: true });
    if(answer === 'elsewhere') return this.saveAs();
    if(answer === 'cancel') return false;
    let reason = '';
    try{
      const pathInfo = pathParse(this.getSaveSuggestedName());
      let saveBuffer: Uint8Array | undefined;
      try{
        saveBuffer = await buildKeepingText(currentFile.getFilename(), () => this.getExportBuffer(pathInfo.name, pathInfo.ext));
      }catch(e: any){
        // Nothing is wrong with the place, so another one wouldn't help.
        console.error(e);
        notifyError(`${currentFile.getFilename()} was not saved. ${e?.message || e}`);
        return false;
      }
      if(!saveBuffer) return false;
      const ok = await currentFile.writeBuffer(saveBuffer);
      if(ok){
        return true;
      }
    }catch(e: any){
      console.error(e);
      reason = ` ${e?.message || e}`;
    }
    this.reportNotSaved(reason);
    return false;
  }

  /** Say that the file could not be written where it is, and offer another place. */
  protected reportNotSaved(reason: string = ''): void {
    notifyError(
      `${this.getFile().getFilename()} was not saved: it could not be written where it is.${reason} It may be read-only or open in another program.`,
      { label: 'Save As...', run: () => this.saveAs() },
    );
  }

  /**
   * Save a file that can't be written back where it came from: a new one, or
   * one out of an archive. An open project is offered first.
   */
  protected async saveWithoutPlace(): Promise<boolean> {
    const file = this.getFile();
    const { chooseProjectPlace } = await import("@apps/forge/helpers/projectPlace");
    const place = await chooseProjectPlace(file);
    if(!place) return false;
    if(place === 'elsewhere') return this.saveAs();
    if(file.getPath()) ForgeState.addRecentFile(file);
    file.moveToProject(place.path);
    this.editorFileUpdated();
    if(!(await this.save())) return false;
    ForgeState.addRecentFile(file);
    notifySuccess(`Saved to the project as ${place.path}.`);
    return true;
  }

  getSaveTypes(types: FilePickerAcceptType[] = this.saveTypes): any {
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      return types.length ? Object.values(types.map( (type) => {
        return {
          name: type.description,
          extensions: Object.values(type.accept).map( (accepted) => {
            return typeof accepted === 'string' ? accepted.replace('.', '') : accepted.map( (ext) => ext.replace('.', ''));
          }).flat()
        }
      })) : [
        { name: 'All Files', extensions: ['*'] }
      ]
    }else{
      return types.length ? types : undefined
    }
  }

  /** Save under a new name. False when cancelled or the file could not be written: the tab then stays as it was. */
  async saveAs(): Promise<boolean> {
    const saved = await this.writeToChosenPlace({ suggestedName: this.getSaveSuggestedName(), types: this.saveTypes });
    if(!saved) return false;
    this.adoptSavedAs(this.getFile(), saved.path, saved.buffer, saved.edits, saved.handle);
    return true;
  }

  /** Write a copy, in the format `ext`, and go on editing the file as it is. */
  async saveCopy(options: { suggestedName: string; types: FilePickerAcceptType[]; ext: string }): Promise<boolean> {
    const saved = await this.writeToChosenPlace(options);
    if(!saved) return false;
    notifySuccess(`Exported ${(saved.handle?.name ?? saved.path).split(/[\\/]/).pop()}.`);
    return true;
  }

  /** Ask where to write the file and write it there. Undefined when cancelled or it could not be written. */
  private async writeToChosenPlace(options: { suggestedName: string; types: FilePickerAcceptType[]; ext?: string }): Promise<
    { path: string; buffer: Uint8Array; edits: number; handle?: FileSystemFileHandle } | undefined
  > {
    const currentFile = this.getFile();
    const build = async (name: string) => {
      const pathInfo = pathParse(name);
      const buffer = await buildKeepingText(pathInfo.base || name, () => this.getExportBuffer(pathInfo.name, options.ext ?? pathInfo.ext));
      return buffer && { buffer, edits: currentFile.edits };
    };
    try{
      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        const savePath = await dialog.showSaveDialog({
          title: 'Save File As',
          defaultPath: options.suggestedName,
          filters: this.getSaveTypes(options.types)
        });
        if(!savePath || savePath.canceled || !savePath.filePath){
          return undefined;
        }
        const path: string = savePath.filePath;
        return await whileExporting(async () => {
          const built = await build(path);
          if(!built) return undefined;
          await writeFileSafely(path, built.buffer);
          return { path, ...built };
        });
      }

      const handle = await window.showSaveFilePicker({
        suggestedName: options.suggestedName,
        types: this.getSaveTypes(options.types),
      });
      if(!handle){
        return undefined;
      }
      return await whileExporting(async () => {
        const built = await build(handle.name);
        if(!built) return undefined;
        const ws: FileSystemWritableFileStream = await handle.createWritable();
        await ws.write(built.buffer as any || new Uint8Array(0) as any);
        await ws.close();
        return { path: EditorFile.referenceURIForSystemVirtualName(handle.name), handle, ...built };
      });
    }catch(e: any){
      // Closing the browser's picker is a cancel, not a failure.
      if(e?.name !== 'AbortError'){
        console.error(e);
        notifyError(`"${this.tabName}" was not saved: ${e?.message || e}`);
      }
      return undefined;
    }
  }

  /** The tab now edits the file it was just saved as; the original stays in recent files. */
  private adoptSavedAs(file: EditorFile, path: string, buffer: Uint8Array, edits: number, handle?: FileSystemFileHandle): void {
    if(file.getPath()){
      ForgeState.addRecentFile(file);
    }
    file.retarget({ path, handle, buffer, edits });
    this.editorFileUpdated();
  }

  async compile() {
    throw new Error("Method not implemented.");
  }

  storeState(): TabStoreState {
    return {
      type: this.type,
      file: this.file
    };
  }

}