import React from "react";
import { TabTextEditor } from "@apps/forge/components/tabs/tab-text-editor/TabTextEditor";
import BaseTabStateOptions from "@apps/forge/interfaces/BaseTabStateOptions";
import { TabState } from "@apps/forge/states/tabs/TabState";
import { EditorFile } from "@apps/forge/EditorFile";
import { EditorTabManager } from "@apps/forge/managers/EditorTabManager";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { NWScriptParser } from "@core/nwscript/compiler/NWScriptParser";
import { TabScriptCompileLogState, TabScriptErrorLogState, TabScriptInspectorState } from "@apps/forge/states/tabs";
import * as monacoEditor from "monaco-editor/esm/vs/editor/editor.api";

import * as KotOR from "@apps/forge/KotOR";
import { ForgeFileSystem } from "@apps/forge/ForgeFileSystem";
import * as path from "path";
import { EditorFileProtocol } from "@apps/forge/enum/EditorFileProtocol";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { NWScriptLanguageService } from "@apps/forge/states/NWScriptLanguageService";
import { LYTLanguageService } from "@apps/forge/states/LYTLanguageService";
import { TXILanguageService } from "@apps/forge/states/TXILanguageService";
import type { SemanticFunctionNode } from "@core/nwscript/compiler/ASTSemanticTypes";
import { decodeGameText, encodeGameText, textEncodingOf, type TextEncodingName } from "@apps/forge/helpers/gameText";
import { compileNssSource, getForgeScriptCompileTarget, NssIncludeCache, resolveIncludesForNss } from "@apps/forge/helpers/ForgeNWScriptCompile";
import { describeNssProblem, includeLineOf, locateNssProblems, mergeNssSource, type NssProblem } from "@apps/forge/helpers/nssSource";
import { askOverwrite } from "@apps/forge/helpers/askOverwrite";
import { notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { compiledNcsOverrideRelativePath, GAME_OVERRIDE_DIR } from "@apps/forge/helpers/forgeNcsCompilePaths";
import { decompileScriptWithLineMap } from "@core/nwscript/inspect/decompileScriptWithLineMap";
import {
  codeOffsetForNssLine,
  createEmptyNssCodeLineMap,
  type NSSCodeLineMap,
} from "@core/nwscript/inspect/nssCodeLineMap";
import { getMonacoThemeForLanguage } from "@apps/forge/settings/forgeTheme";
import { getEditorSettings, setEditorSettings, toMonacoEditorOptions, toMonacoModelOptions, type ForgeEditorTabSize } from "@apps/forge/settings/forgeCodeEditorSettings";

/** Monaco's text model keeps its undo history; its public typings leave these out. */
type ModelWithHistory = monacoEditor.editor.ITextModel & { canUndo(): boolean; canRedo(): boolean };

/** Where a compiled script went, or why it went nowhere. */
type CompiledPlace = { place: string } | { error: string } | "cancelled";

export class TabTextEditorState extends TabState {

  tabName: string = `TEXT`;
  code: string = ``;
  /** The encoding the file came in, which it is saved in again. */
  encoding: TextEncodingName = "windows-1252";

  nwScriptParser: NWScriptParser;
  ncs: Uint8Array = new Uint8Array(0);
  nwScript: KotOR.NWScript;
  nssLineMap: NSSCodeLineMap = createEmptyNssCodeLineMap();
  recoveredFunctions: Array<{ codeOffset: number; name: string }> = [];
  revealNcsCodeOffset?: number;

  #southTabManager = new EditorTabManager();
  #tabErrorLogState: TabScriptErrorLogState;
  #tabCompileLogState: TabScriptCompileLogState;
  #tabScriptInspectorState: TabScriptInspectorState;
  editor: monacoEditor.editor.IStandaloneCodeEditor;
  diffEditor: monacoEditor.editor.IStandaloneDiffEditor | null = null;
  monaco: typeof monacoEditor;

  isDiffMode: boolean = false;
  originalText: string = ``;
  originalModel: monacoEditor.editor.ITextModel | null = null;
  modifiedModel: monacoEditor.editor.ITextModel | null = null;

  /** Sources of the includes this script uses, read again when a file changes. */
  readonly includes = new NssIncludeCache();
  private stopWatchingIncludes: Array<() => void> = [];
  /** The check now running; an older one that finishes late is dropped. */
  private lintRun: number = 0;
  /** The compiled script this tab may replace in Override without asking again. */
  private confirmedOverride?: string;
  tabSize: number = getEditorSettings().tabSize;
  manualLanguageId: string | null = null; // Override for manual language selection

  isNcsFile(): boolean {
    return (this.file?.ext || '').toLowerCase() === 'ncs';
  }

  get canCompile(): boolean {
    return (this.file?.ext || '').toLowerCase() === 'nss';
  }

  get canUndo(): boolean {
    return (this.getActiveTextModel() as ModelWithHistory | null)?.canUndo() ?? false;
  }

  get canRedo(): boolean {
    return (this.getActiveTextModel() as ModelWithHistory | null)?.canRedo() ?? false;
  }

  private historyDisposables: monacoEditor.IDisposable[] = [];
  private lastCanUndo: boolean = false;
  private lastCanRedo: boolean = false;

  getActiveMonacoEditor(): monacoEditor.editor.IStandaloneCodeEditor | undefined {
    if (this.isDiffMode && this.diffEditor) {
      return this.diffEditor.getModifiedEditor();
    }
    return this.editor;
  }

  private getActiveTextModel(): monacoEditor.editor.ITextModel | null {
    const editor = this.getActiveMonacoEditor();
    return editor?.getModel() ?? null;
  }

  protected override shouldHandleUndoKeyboard(e: KeyboardEvent): boolean {
    const editor = this.getActiveMonacoEditor();
    if (!editor) {
      return false;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".monaco-editor")) {
      return false;
    }
    if (target instanceof HTMLElement) {
      const tag = target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable) {
        return false;
      }
    }
    return true;
  }

  undo(): void {
    const editor = this.getActiveMonacoEditor();
    if (!editor) {
      return;
    }
    editor.focus();
    editor.trigger("keyboard", "undo", null);
    this.processEventListener("onUndoApplied", []);
    this.notifyHistoryChangedIfNeeded();
  }

  redo(): void {
    const editor = this.getActiveMonacoEditor();
    if (!editor) {
      return;
    }
    editor.focus();
    editor.trigger("keyboard", "redo", null);
    this.processEventListener("onRedoApplied", []);
    this.notifyHistoryChangedIfNeeded();
  }

  private unbindMonacoHistory(): void {
    for (let i = 0; i < this.historyDisposables.length; i++) {
      this.historyDisposables[i].dispose();
    }
    this.historyDisposables = [];
  }

  private bindMonacoHistory(): void {
    this.unbindMonacoHistory();
    const editor = this.getActiveMonacoEditor();
    if (!editor) {
      this.lastCanUndo = false;
      this.lastCanRedo = false;
      return;
    }
    this.historyDisposables.push(editor.onDidChangeModelContent(() => {
      this.notifyHistoryChangedIfNeeded();
    }));
    this.historyDisposables.push(editor.onDidChangeModel(() => {
      this.notifyHistoryChangedIfNeeded();
    }));
    this.notifyHistoryChangedIfNeeded(true);
  }

  private notifyHistoryChangedIfNeeded(force = false): void {
    const canUndo = this.canUndo;
    const canRedo = this.canRedo;
    if (!force && canUndo === this.lastCanUndo && canRedo === this.lastCanRedo) {
      return;
    }
    this.lastCanUndo = canUndo;
    this.lastCanRedo = canRedo;
    this.processEventListener("onHistoryChanged", []);
  }

  applyDecompile(script: KotOR.NWScript): void {
    const result = decompileScriptWithLineMap(script);
    this.code = result.nss;
    this.nssLineMap = result.lineMap;
    this.recoveredFunctions = result.functions;
  }

  revealNssLine(line: number): void {
    this.processEventListener('onRevealNss', [line]);
  }

  revealNcsForLine(line: number): void {
    const offset = codeOffsetForNssLine(this.nssLineMap, line);
    if (offset == null) {
      return;
    }
    this.revealNcsCodeOffset = offset;
    if (!this.isNcsFile()) {
      this.getSouthTabManager().getTabByType('TabScriptInspectorState')?.show();
    }
    this.processEventListener('onRevealNcs', [offset]);
  }

  getLanguageId(): string {
    // Use manual override if set
    if(this.manualLanguageId) {
      return this.manualLanguageId;
    }
    
    // Otherwise, detect from file extension
    if(!this.file) return 'plaintext';
    const ext = this.file.ext?.toLowerCase();
    switch(ext){
      case 'lyt':
        return 'lyt';
      case 'txi':
        return 'txi';
      case 'nss':
      case 'ncs':
        return 'nwscript';
      case 'json':
      case 'combat':
      case 'spell':
      case 'shape':
      case 'hero':
        // `json` is registered via MonacoWebpackPlugin in webpack/Forge.js;
        // `txi` / `lyt` / `nwscript` are registered at runtime in ForgeState.initNWScriptParser / language services.
        return 'json';
      default:
        return 'plaintext';
    }
  }

  setLanguageId(languageId: string | null): void {
    this.manualLanguageId = languageId;
    
    const finalLanguageId = this.getLanguageId();
    const finalTheme = this.getTheme();
    
    // Update editor model language if editor exists
    if(this.editor && this.monaco) {
      const model = this.editor.getModel();
      if(model) {
        this.monaco.editor.setModelLanguage(model, finalLanguageId);
      }
      // Update theme
      this.monaco.editor.setTheme(finalTheme);
    }
    
    // Update diff editor models if in diff mode
    if(this.isDiffMode && this.originalModel && this.modifiedModel && this.monaco) {
      this.monaco.editor.setModelLanguage(this.originalModel, finalLanguageId);
      this.monaco.editor.setModelLanguage(this.modifiedModel, finalLanguageId);
      this.monaco.editor.setTheme(finalTheme);
    }
    
    // Trigger linter with new language
    this.triggerLinterTimeout();
  }

  getTheme(): string {
    return getMonacoThemeForLanguage(this.getLanguageId());
  }

  constructor(options: BaseTabStateOptions = {}){
    super(options);

    if(this.file){
      this.tabName = this.file.getFilename();
    }

    
    this.#tabErrorLogState = new TabScriptErrorLogState( { parentTab: this, closeable: false } );
    this.#tabCompileLogState = new TabScriptCompileLogState( { parentTab: this, closeable: false } );
    this.#tabScriptInspectorState = new TabScriptInspectorState( { parentTab: this, closeable: false } );
    this.#southTabManager.addTab( this.#tabErrorLogState );
    this.#southTabManager.addTab( this.#tabCompileLogState );
    // An NCS tab owns an inspector drawer beside Monaco. The south inspector is
    // reserved for compiled NSS files so the same bytecode is never shown twice.
    if(!this.isNcsFile()){
      this.#southTabManager.addTab( this.#tabScriptInspectorState );
    }
    // Adding a tab opens it; the problems are what belongs in view.
    this.#tabErrorLogState.show();

    this.setContentView(<TabTextEditor tab={this}></TabTextEditor>);
    this.nwScriptParser = new NWScriptParser(decodeGameText(ForgeState.nwscript_nss));
    this.openFile();
    const onFileChanged = () => {
      this.includes.clear();
      if(this.visible) this.triggerLinterTimeout();
    };
    this.stopWatchingIncludes = [ProjectFileSystem.onChanged(onFileChanged), EditorFile.onWritten(onFileChanged)];

    this.saveTypes = [
      {
        description: 'Plain Text File',
        accept: {
          'text/plain': ['.txt']
        }
      },
      {
        description: 'NWScript File',
        accept: {
          'text/plain': ['.nss']
        }
      }/*,
      {
        description: 'NWScript Compiled File',
        accept: {
          'application/octet-stream': ['.ncs']
        }
      }*/
    ];
  }

  openFile(file?: EditorFile){
    return new Promise<void>( (resolve, reject) => {
      if(!file && this.file instanceof EditorFile){
        file = this.file;
      }
      if(file instanceof EditorFile){
        if(this.file != file) this.file = file;

        if((file.ext || '').toLowerCase() === 'ncs'){
          this.loadEditorFile(file, undefined, (response) => {
            const bytes = response.buffer;
            // Own copy so later edits / tooling do not mutate the file buffer backing store.
            this.ncs = new Uint8Array(bytes);
            this.nwScript = new KotOR.NWScript(this.ncs, { game: KotOR.ApplicationProfile.GameKey });
            this.nwScript.name = file?.getFilename().split('.')[0] || '';
            this.applyDecompile(this.nwScript);
            this.triggerLinterTimeout();
            this.processEventListener('onEditorFileLoad');
            resolve();
          });
        }else{
          this.loadEditorFile(file, undefined, (response) => {
            this.encoding = ['json', 'combat', 'hero', 'spell', 'shape'].includes((file?.ext || '').toLowerCase()) ? 'utf-8' : textEncodingOf(response.buffer);
            this.code = decodeGameText(response.buffer);
            this.triggerLinterTimeout();
            
            this.processEventListener('onEditorFileLoad');
            resolve();
          });
        }
      }
    });

  }

  show(){
    super.show();
    // An include may have been edited meanwhile, here or in another program.
    this.includes.clear();
    this.triggerLinterTimeout();
  }

  destroy() {
    clearTimeout(this._linter_timeout);
    this.lintRun++;
    this.stopWatchingIncludes.forEach((stop) => stop());
    this.stopWatchingIncludes = [];
    this.unbindMonacoHistory();
    this.originalModel?.dispose();
    this.modifiedModel?.dispose();
    this.originalModel = null;
    this.modifiedModel = null;
    super.destroy();
  }

  getSouthTabManager(){
    return this.#southTabManager;
  }

  /** Show the file as something else in Forge has just written it. */
  showWritten(bytes: Uint8Array): void {
    if(this.file) this.file.buffer = bytes;
    const view = this.editor?.saveViewState();
    this.code = decodeGameText(bytes);
    this.triggerLinterTimeout();
    this.processEventListener('onEditorFileLoad');
    // Loading a file puts the cursor at its top.
    if(view) setTimeout(() => this.editor?.restoreViewState(view), 0);
  }

  setCode(code: string = ``){
    const changed = this.code !== code;
    this.code = code;
    // Update diff editor modified model if in diff mode
    if(this.isDiffMode && this.modifiedModel && this.modifiedModel.getValue() !== code) {
      this.modifiedModel.setValue(code);
    }
    this.triggerLinterTimeout();
    if(changed){
      this.updateFile();
    }
  }

  setEditor(editor: monacoEditor.editor.IStandaloneCodeEditor){
    this.editor = editor;
    this.applyEditorSettings();
    this.bindMonacoHistory();
  }

  setTabSize(size: ForgeEditorTabSize): void {
    setEditorSettings({ tabSize: size });
    this.applyEditorSettings();
  }

  applyEditorSettings(): void {
    const settings = getEditorSettings();
    this.tabSize = settings.tabSize;
    const editorOptions = toMonacoEditorOptions(settings);
    if(this.editor) {
      this.editor.updateOptions(editorOptions);
    }
    if(this.diffEditor) {
      this.diffEditor.updateOptions(editorOptions);
      this.diffEditor.getOriginalEditor().updateOptions(editorOptions);
      this.diffEditor.getModifiedEditor().updateOptions(editorOptions);
    }
    this.updateTabSize();
  }

  updateTabSize(): void {
    const modelOptions = toMonacoModelOptions();
    // Update regular editor model (tabSize is a model option, not editor option)
    if(this.editor) {
      const model = this.editor.getModel();
      if(model) {
        model.updateOptions(modelOptions);
      }
    }
    
    // Update diff editor models
    if(this.diffEditor) {
      const originalEditor = this.diffEditor.getOriginalEditor();
      const modifiedEditor = this.diffEditor.getModifiedEditor();
      const originalModel = originalEditor.getModel();
      const modifiedModel = modifiedEditor.getModel();
      
      if(originalModel) {
        originalModel.updateOptions(modelOptions);
      }
      if(modifiedModel) {
        modifiedModel.updateOptions(modelOptions);
      }
    }
    
    // Update standalone models if they exist
    if(this.originalModel) {
      this.originalModel.updateOptions(modelOptions);
    }
    if(this.modifiedModel) {
      this.modifiedModel.updateOptions(modelOptions);
    }
  }

  setMonaco(monaco: typeof monacoEditor){
    this.monaco = monaco;
  }

  setDiffEditor(diffEditor: monacoEditor.editor.IStandaloneDiffEditor){
    this.diffEditor = diffEditor;
    this.applyEditorSettings();
    this.bindMonacoHistory();
  }

  switchToDiffMode(): void {
    if(!this.monaco || !this.editor) return;
    
    // Capture current text as original (left side)
    this.originalText = this.code;
    
    // Create models for original and modified text
    const langId = this.getLanguageId();
    this.originalModel = this.monaco.editor.createModel(this.originalText, langId);
    this.modifiedModel = this.monaco.editor.createModel(this.code, langId);
    
    // Apply indent settings to models
    const modelOptions = toMonacoModelOptions();
    this.originalModel.updateOptions(modelOptions);
    this.modifiedModel.updateOptions(modelOptions);
    
    this.isDiffMode = true;
    this.processEventListener('onDiffModeChanged');
  }

  switchToRegularMode(): void {
    if(!this.diffEditor) return;
    
    // Get the current modified text from the diff editor
    const modifiedEditor = this.diffEditor.getModifiedEditor();
    const modifiedText = modifiedEditor.getValue();
    this.setCode(modifiedText);
    
    // Dispose models
    if(this.originalModel) {
      this.originalModel.dispose();
      this.originalModel = null;
    }
    if(this.modifiedModel) {
      this.modifiedModel.dispose();
      this.modifiedModel = null;
    }
    
    // Dispose diff editor
    this.diffEditor.dispose();
    this.diffEditor = null;
    
    this.isDiffMode = false;
    this.originalText = ``;
    this.unbindMonacoHistory();
    this.processEventListener('onDiffModeChanged');
  }

  updateDiffModifiedText(): void {
    if(this.isDiffMode && this.modifiedModel) {
      this.modifiedModel.setValue(this.code);
    }
  }

  _linter_timeout: any;

  triggerLinterTimeout(){
    clearTimeout(this._linter_timeout);
    this._linter_timeout = undefined;
    this._linter_timeout = setTimeout( () => {
      this.triggerLinter();
    }, 100);
  }

  triggerLinter(){
    if(!this.editor || !this.monaco) return;
    
    const langId = this.getLanguageId();
    
    // Handle LYT files
    if(langId === 'lyt'){
      try{
        const markers = LYTLanguageService.validateLYT(this.code);
        this.#tabErrorLogState.setErrors(markers);
        if(this.editor) {
          const model = this.editor.getModel() as monacoEditor.editor.ITextModel;
          if(model) {
            this.monaco.editor.setModelMarkers(model, 'lyt', markers);
          }
        }
      }catch(e){
        console.error('LYT linting error:', e);
        if(this.editor) {
          const model = this.editor.getModel() as monacoEditor.editor.ITextModel;
          if(model) {
            this.monaco.editor.setModelMarkers(model, 'lyt', []);
          }
        }
        this.#tabErrorLogState.setErrors([]);
      }
      return;
    }
    
    // Handle NWScript files
    if(langId === 'nwscript'){
      void this.lintScript();
      return;
    }
    
    // For other file types, clear markers
    if(this.editor) {
      const model = this.editor.getModel() as monacoEditor.editor.ITextModel;
      if(model) {
        this.monaco.editor.setModelMarkers(model, 'plaintext', []);
      }
    }
    this.#tabErrorLogState.setErrors([]);
  }

  private async lintScript(): Promise<void> {
    const run = ++this.lintRun;
    const code = this.code;
    const includes = await resolveIncludesForNss(code, this.includes);
    if(run !== this.lintRun || !this.editor || !this.monaco) return;

    const merged = mergeNssSource(includes, code);
    this.nwScriptParser.target = getForgeScriptCompileTarget();
    this.nwScriptParser.parseScript(merged.code);

    // Update local functions in the tokenizer for syntax highlighting
    const localFunctions = (this.nwScriptParser.program?.functions || []).map((f: SemanticFunctionNode) => f.name);
    NWScriptLanguageService.updateLocalFunctions(localFunctions);

    const markers = locateNssProblems(merged, this.nwScriptParser.errors).map((problem) => this.markerFor(problem, code));
    this.#tabErrorLogState.setErrors(markers);
    const model = this.editor.getModel();
    if(model) this.monaco.editor.setModelMarkers(model, 'nwscript', markers);
  }

  /** A problem inside an include is shown on the line that brings it in. */
  private markerFor(problem: NssProblem, code: string): monacoEditor.editor.IMarkerData {
    const inScript = !problem.include && !!problem.line;
    const line = inScript ? problem.line! : problem.include ? includeLineOf(code, problem.include) : 1;
    return {
      severity: this.monaco.MarkerSeverity.Error,
      startLineNumber: line,
      startColumn: inScript ? problem.column! : 1,
      endLineNumber: inScript ? problem.endLine! : line,
      endColumn: inScript ? problem.endColumn! : (code.split('\n')[line - 1] ?? '').trimEnd().length + 1,
      message: problem.include ? describeNssProblem(problem) : problem.message,
    };
  }

  /** Go to where a problem is, opening the include it is in. */
  revealProblem(problem: NssProblem): void {
    if(problem.include){
      FileTypeManager.onOpenFile({ resref: problem.include, reskey: KotOR.ResourceTypes.nss });
      return;
    }
    if(!problem.line || !this.editor) return;
    this.editor.setPosition({ lineNumber: problem.line, column: problem.column ?? 1 });
    this.editor.revealLineInCenter(problem.line);
    this.editor.focus();
  }

  getSaveSuggestedName(): string {
    const file = this.getFile();
    if(this.isNcsFile()){
      const base = (typeof file?.resref === 'string' && file.resref.length)
        ? file.resref
        : (file?.getFilename() || 'untitled').replace(/\.[^.]+$/, '') || 'untitled';
      return `${base}.nss`;
    }
    return file?.getFilename() ?? 'untitled.nss';
  }

  async getExportBuffer(resref?: string, ext?: string): Promise<Uint8Array> {
    const destExt = (ext || '').replace(/^\./, '').toLowerCase();
    // Save/Save As from an.ncs tab always writes decompiled NSS. Compiled bytecode
    // is only emitted by Compile (sibling.ncs), never by overwriting the opened file.
    if (destExt === 'ncs' && !this.isNcsFile()) {
      return this.ncs?.length ? this.ncs : new Uint8Array(0);
    }
    return this.encoded();
  }

  async getRecoveryFiles(): Promise<{ buffer?: Uint8Array }> {
    return { buffer: this.encoded() };
  }

  private encoded(): Uint8Array {
    return encodeGameText(this.code ?? '', this.encoding);
  }

  updateFile(): void {
    super.updateFile();
    if(this.file && !this.isNcsFile()){
      this.file.buffer = this.encoded();
      this.file.unsaved_changes = true;
    }
  }

  async save(): Promise<boolean> {
    if(this.isNcsFile()){
      return this.saveAs();
    }
    return super.save();
  }

  private nwscriptCompiledNcsFileName(): string {
    const ref = this.file?.resref;
    const base = typeof ref === 'string' && ref.length ? ref : 'untitled';
    return `${base}.ncs`;
  }

  private async writeNcsToGameOverride(ncsBytes: Uint8Array): Promise<CompiledPlace> {
    const outRel = compiledNcsOverrideRelativePath(this.file?.resref);
    const name = path.posix.basename(outRel);
    if(this.confirmedOverride !== outRel && await KotOR.GameFileSystem.exists(outRel).catch(() => false)){
      if(await askOverwrite([name], 1, "the game's Override folder") === 'cancel') return 'cancelled';
    }
    const made = await KotOR.GameFileSystem.mkdir(GAME_OVERRIDE_DIR, { recursive: true });
    if(made === false || !(await KotOR.GameFileSystem.writeFile(outRel, ncsBytes))){
      return { error: "The game's Override folder could not be written to." };
    }
    this.confirmedOverride = outRel;
    return { place: outRel };
  }

  private async promptSaveCompiledNcs(ncsBytes: Uint8Array): Promise<CompiledPlace> {
    try{
      const h = await window.showSaveFilePicker({
        suggestedName: this.nwscriptCompiledNcsFileName(),
        types: [{
          description: 'Compiled NWScript (.ncs)',
          accept: { 'application/octet-stream': ['.ncs'] },
        }],
      });
      const w = await h.createWritable();
      await w.write(new Uint8Array(ncsBytes));
      await w.close();
      return { place: h.name };
    }catch(e: any){
      if(e?.name === 'AbortError') return 'cancelled';
      throw e;
    }
  }

  /** Beside the script when it has a folder to write to; otherwise the game's Override, or wherever the user says. */
  private async writeCompiledNcsToDisk(ncsBytes: Uint8Array): Promise<CompiledPlace> {
    const f = this.file;
    const rawPath = !f?.archive_path && typeof f?.path === 'string' ? f.path : '';

    if(rawPath && (f.useGameFileSystem || f.useProjectFileSystem)){
      const outRel = path.posix.join(path.posix.dirname(rawPath.replace(/\\/g, '/')), this.nwscriptCompiledNcsFileName());
      const files = f.useProjectFileSystem ? ProjectFileSystem : KotOR.GameFileSystem;
      return await files.writeFile(outRel, ncsBytes) ? { place: outRel } : { error: `${outRel} could not be written.` };
    }

    const isDesktop = KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON;
    if(rawPath && isDesktop && f.protocol === EditorFileProtocol.FILE && !f.useSystemFileSystem){
      const outAbs = path.join(path.dirname(rawPath), this.nwscriptCompiledNcsFileName());
      await ForgeFileSystem.writeUint8ArrayToPath(outAbs, ncsBytes);
      return { place: outAbs };
    }

    const inOverride = await this.writeNcsToGameOverride(ncsBytes).catch((e: any): CompiledPlace => ({ error: e?.message ?? String(e) }));
    if(isDesktop || inOverride === 'cancelled' || 'place' in inOverride) return inOverride;
    return this.promptSaveCompiledNcs(ncsBytes);
  }

  async compile(): Promise<void> {
    const name = this.file?.getFilename() ?? this.nwscriptCompiledNcsFileName();
    this.includes.clear();
    const result = await compileNssSource(this.code, { includes: this.includes });
    if(!result.ok || !result.ncs){
      const problems = result.problems;
      this.#tabCompileLogState.add({ ok: false, message: `${name} was not compiled.`, problems });
      this.#tabCompileLogState.show();
      const first = describeNssProblem(problems[0]);
      notifyError(
        problems.length > 1 ? `${name} was not compiled: ${problems.length} problems. The first is ${first}` : `${name} was not compiled. ${first}`,
        problems[0].line ? { label: "Show", run: () => this.revealProblem(problems[0]) } : undefined,
      );
      return;
    }

    this.ncs = result.ncs;
    this.nwScript = new KotOR.NWScript(this.ncs, { game: KotOR.ApplicationProfile.GameKey });
    this.nwScript.name = name.split('.')[0] || this.nwScript.name;
    this.processEventListener('onCompile');

    const written = await this.writeCompiledNcsToDisk(result.ncs).catch((e: any): CompiledPlace => ({ error: e?.message ?? String(e) }));
    const size = `${result.ncs.length.toLocaleString()} bytes`;
    if(written === 'cancelled'){
      this.#tabCompileLogState.add({ ok: true, message: `${name} compiled (${size}). It was not written anywhere.` });
    }else if('place' in written){
      this.#tabCompileLogState.add({ ok: true, message: `${name} compiled to ${written.place} (${size}).` });
      notifySuccess(`Compiled to ${written.place}.`);
    }else{
      this.#tabCompileLogState.add({ ok: false, message: `${name} compiled, but was not written: ${written.error}` });
      notifyError(`${name} compiled, but was not written. ${written.error}`);
    }
  }
}
