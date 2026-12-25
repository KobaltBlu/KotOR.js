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
import { compileNssSource, getForgeScriptCompileTarget, resolveIncludesForNss } from "@apps/forge/helpers/ForgeNWScriptCompile";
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

/** What the NWScript parser throws on a syntax error. */
interface NSSParseError {
  name?: string;
  message?: string;
  lineNumber?: number;
  columnNumber?: number;
  hash?: { loc: { first_line: number; first_column: number; last_line: number; last_column: number } };
}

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

  resolvedIncludes: Map<string, string> = new Map();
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

    
    this.#tabErrorLogState = new TabScriptErrorLogState( { parentTab: this } );
    this.#tabCompileLogState = new TabScriptCompileLogState( { parentTab: this } );
    this.#tabScriptInspectorState = new TabScriptInspectorState( { parentTab: this } );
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
            this.encoding = (file?.ext || '').toLowerCase() === 'json' ? 'utf-8' : textEncodingOf(response.buffer);
            this.code = decodeGameText(response.buffer);
            this.triggerLinterTimeout();
            
            this.processEventListener('onEditorFileLoad');
            resolve();
          });
        }
      }
    });

  }

  destroy() {
    this.unbindMonacoHistory();
    super.destroy();
  }

  getSouthTabManager(){
    return this.#southTabManager;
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
    this.code = modifiedText;
    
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
      this.resolveIncludes(this.code, this.resolvedIncludes).then( (resolvedIncludes) => {
        this.resolvedIncludes = resolvedIncludes;
        try{
          this.nwScriptParser.target = getForgeScriptCompileTarget();
          this.nwScriptParser.parseScript( [ [...this.resolvedIncludes.values()].join("\n"), this.code ].join("\n") );
          
          // Update local functions in the tokenizer for syntax highlighting
          const localFunctions = (this.nwScriptParser.program?.functions || []).map((f: SemanticFunctionNode) => f.name);
          NWScriptLanguageService.updateLocalFunctions(localFunctions);
          
          console.log(this.nwScriptParser.errors);
          const markers: any[] = [ ];
          for(let i = 0; i < this.nwScriptParser.errors.length; i++){
            const error = this.nwScriptParser.errors[i];
            if(error && error.offender && error.offender.source){
              markers.push({
                severity: this.monaco.MarkerSeverity.Error,
                startLineNumber: error.offender.source.first_line,
                startColumn: error.offender.source.first_column + 1,
                endLineNumber: error.offender.source.last_line,
                endColumn: error.offender.source.last_column + 1,
                message: error.message
              });
            }else{
              markers.push({
                severity: this.monaco.MarkerSeverity.Warning,
                startLineNumber: 0,
                startColumn: 0,
                endLineNumber: 0,
                endColumn: 0,
                message: error.message
              });
            }
          }
          this.#tabErrorLogState.setErrors(markers);
          if(this.editor) this.monaco.editor.setModelMarkers(this.editor.getModel() as monacoEditor.editor.ITextModel, 'nwscript', markers);
        }catch(caught){
          console.log(caught);
          // The NWScript parser throws its position in `hash.loc`.
          const e = caught as NSSParseError;
          if(e?.hash){
            console.log('err', e.lineNumber, e.columnNumber, e.name, e.message, e.hash);
            console.log(JSON.stringify(e));
            const markers = [{
              severity: this.monaco.MarkerSeverity.Error,
              startLineNumber: e.hash.loc.first_line,
              startColumn: e.hash.loc.first_column + 1,
              endLineNumber: e.hash.loc.last_line,
              endColumn: e.hash.loc.last_column + 1,
              message: e.message
            }];
            this.#tabErrorLogState.setErrors(markers);
    
            if(this.editor) this.monaco.editor.setModelMarkers(this.editor.getModel() as monacoEditor.editor.ITextModel, 'nwscript', markers);
          }else{
            if(this.editor) this.monaco.editor.setModelMarkers(this.editor.getModel() as monacoEditor.editor.ITextModel, 'nwscript', []);
            this.#tabErrorLogState.setErrors([]);
          }
        }
      });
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

  resolveIncludes(
    code: string = ``,
    includeMap: Map<string, string> = new Map(),
    _includeOrder: string[] = []
  ) {
    return resolveIncludesForNss(code, includeMap);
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

  private async writeNcsToGameOverride(ncsBytes: Uint8Array): Promise<boolean> {
    const outRel = compiledNcsOverrideRelativePath(this.file?.resref);
    try {
      const mk = await KotOR.GameFileSystem.mkdir(GAME_OVERRIDE_DIR, { recursive: true });
      if(mk === false){
        console.error('Compile: could not create', GAME_OVERRIDE_DIR);
        return false;
      }
      const ok = await KotOR.GameFileSystem.writeFile(outRel, ncsBytes);
      if(ok){
        console.log('Compile: wrote', outRel, '(game Override)');
        return true;
      }
      console.error('Compile: failed writing', outRel);
      return false;
    } catch (e) {
      console.error('Compile: failed writing', outRel, e);
      return false;
    }
  }

  private async promptSaveCompiledNcs(ncsBytes: Uint8Array, ncsFileName: string): Promise<boolean> {
    if(KotOR.ApplicationProfile.ENV != KotOR.ApplicationEnvironment.BROWSER){
      return false;
    }
    try{
      const h = await window.showSaveFilePicker({
        suggestedName: ncsFileName,
        types: [{
          description: 'Compiled NWScript (.ncs)',
          accept: { 'application/octet-stream': ['.ncs'] },
        }],
      });
      const w = await h.createWritable();
      await w.write(new Uint8Array(ncsBytes));
      await w.close();
      console.log('Compile: wrote', h.name);
      return true;
    }catch(e: any){
      if(e?.name !== 'AbortError') console.error('Compile: save failed', e);
      return false;
    }
  }

  private async writeCompiledNcsToDisk(ncsBytes: Uint8Array): Promise<void> {
    const ncsFileName = this.nwscriptCompiledNcsFileName();
    const f = this.file;

    // KEY/BIF (and other archives) have no sibling folder — dump into game Override,
    // same as the original tools when compiling a packed script.
    if(f?.archive_path){
      if(await this.writeNcsToGameOverride(ncsBytes)) return;
      await this.promptSaveCompiledNcs(ncsBytes, ncsFileName);
      return;
    }

    if(!f?.path && !f?.handle){
      if(await this.writeNcsToGameOverride(ncsBytes)) return;
      console.warn('Compile: save or open this NSS from disk or your project folder to emit a .ncs next to it');
      await this.promptSaveCompiledNcs(ncsBytes, ncsFileName);
      return;
    }

    const rawPath = typeof f.path === 'string' ? f.path : '';
    const norm = rawPath.replace(/\\/g, '/');

    try {
      if(f.useGameFileSystem || f.useProjectFileSystem){
        if(!rawPath){
          if(await this.writeNcsToGameOverride(ncsBytes)) return;
          console.warn('Compile: missing path for NSS on disk/virtual tree — .ncs not written');
          return;
        }
        const dir = path.posix.dirname(norm);
        const outRel = dir === '.' || dir === '' ? ncsFileName : path.posix.join(dir, ncsFileName);
        if(f.useProjectFileSystem){
          const ok = await ProjectFileSystem.writeFile(outRel, ncsBytes);
          if(ok) console.log('Compile: wrote', outRel, '(project)');
          else console.error('Compile: failed writing', outRel);
        }else{
          await KotOR.GameFileSystem.writeFile(outRel, ncsBytes);
          console.log('Compile: wrote', outRel, '(game data)');
        }
        return;
      }

      if(
        KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON &&
        f.protocol === EditorFileProtocol.FILE &&
        rawPath &&
        !f.useSystemFileSystem
      ){
        const outAbs = path.join(path.dirname(rawPath), ncsFileName);
        await ForgeFileSystem.writeUint8ArrayToPath(outAbs, ncsBytes);
        console.log('Compile: wrote', outAbs);
        return;
      }

      if(await this.writeNcsToGameOverride(ncsBytes)) return;

      if(
        KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER &&
        f.handle &&
        f.useSystemFileSystem
      ){
        console.warn('Compile: browser cannot write next to the opened file — choose where to save the .ncs.');
        await this.promptSaveCompiledNcs(ncsBytes, ncsFileName);
        return;
      }

      console.warn('Compile: .ncs not written — open the NSS from a normal file path or project resource.');
    }catch(e){
      console.error('Compile: failed writing .ncs', e);
    }
  }

  async compile(): Promise<void> {
    console.log('compile', 'parsing...');
    const result = await compileNssSource(this.code, this.resolvedIncludes);
    this.resolvedIncludes = result.includeMap;
    console.log(result.mergedCode);
    if (result.ok && result.ncs) {
      console.log('AST', ForgeState.nwScriptParser.toJSON());
      console.log('compile', 'compiling...');
      this.ncs = result.ncs;
      this.nwScript = new KotOR.NWScript(this.ncs, { game: KotOR.ApplicationProfile.GameKey });
      if (this.file?.getFilename) {
        this.nwScript.name = this.file.getFilename().split('.')[0] || this.nwScript.name;
      }
      console.log('compile', 'success');
      console.log(this.ncs);
      await this.writeCompiledNcsToDisk(result.ncs);
      this.processEventListener('onCompile');
    } else if (!result.ok) {
      if (ForgeState.nwScriptParser.errors.length) {
        console.error(`compile Failed with (${ForgeState.nwScriptParser.errors.length}) error!`);
        for(let i = 0; i < ForgeState.nwScriptParser.errors.length; i++){
          const error = ForgeState.nwScriptParser.errors[i];
          console.error(`Error ${i}:`, error.message, error.offender?.source?.first_line, error.offender?.source?.first_column);
        }
      } else {
        console.warn('compile', 'failed: no buffer returned');
      }
    }
  }

  
}
