import { gameFolderIsReadOnly } from "@apps/forge/helpers/browserFiles";
import { writeFileSafely } from "@core/filesystem/writeFileSafely";
import { whileExporting } from "@apps/forge/helpers/runningExports";
import { askConfirm, askSaveChanges, notifyError, notifySuccess } from "@apps/forge/messages/ForgeMessages";
import { EditorFile } from "@apps/forge/EditorFile";
import {
  editorFileProjectRelativePath,
  remapProjectRelativeAfterRename,
} from "@apps/forge/helpers/editorFileProjectPath";
import { DeepObject } from "@core/utility/DeepObject";
import { ForgeState } from "@apps/forge/states/ForgeState";
import { TabModuleEditorState, TabProjectExplorerState, TabQuickStartState } from "@apps/forge/states/tabs";
import { RecentProject } from "@apps/forge/RecentProject";
import { resolveProjectGame } from "@apps/forge/helpers/projectCreateOptions";

import * as KotOR from "@apps/forge/KotOR";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { openImportModuleWizard } from "@apps/forge/helpers/openImportModuleWizard";
import { describeModulePackProblems, packProjectModule, type PackProjectModuleResult } from "@apps/forge/helpers/exportProjectModule";
import {
  compileAllNssBeforeModulePack,
  formatBulkNssCompileFailure,
} from "@apps/forge/helpers/ForgeNWScriptCompile";
import { packProjectZip } from "@apps/forge/helpers/projectZip";
import { ModalBulkNSSCompileResultsState } from "@apps/forge/states/modal/ModalBulkNSSCompileResultsState";
declare const dialog: any;
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeFileSystem } from "@apps/forge/ForgeFileSystem";
import { ProjectSettings } from "@apps/forge/interfaces/ProjectSettings";
import {
  DEFAULT_NWSCRIPT_COMPILE_TARGET,
  normalizeNWScriptCompileTarget,
  type NWScriptCompileTarget,
} from "@core/nwscript/compiler/NWScriptCompileTarget";
import { ModuleRecovery } from "@apps/forge/module-editor/recovery/ModuleRecovery";
import { ForgeArea } from "@apps/forge/module-editor/ForgeArea";
import { ForgeModule } from "@apps/forge/module-editor/ForgeModule";
import { ForgeRoom } from "@apps/forge/module-editor/ForgeRoom";
import { ForgeInitializer } from "@apps/forge/ForgeInitializer";
import { forgetDeleted } from "@apps/forge/helpers/projectFileActions";
import {
  isProjectDirectoryHandle,
  listStoredVirtualProjectFolders,
  sanitizeVirtualProjectName,
} from "@apps/forge/virtual/VirtualProjectFolder";

const DIR_FORGE = '.forge';

/** What came of opening a project; 'stopped' is the user's own choice, not a failure. */
export type ProjectOpenOutcome = 'opened' | 'stopped' | 'failed';

export class Project {

  static base_dir: string = 'forge';
  static project_assets_dir: string = 'assets';

  /** True while {@link close} is tearing down tabs; skips clearing module_editor.open. */
  #closing = false;
  dir: string = '';

  className: string;
  files: any[];
  settings: ProjectSettings = {} as ProjectSettings;
  moduleEditor: TabModuleEditorState | undefined;
  module: ForgeModule | undefined;

  module_ifo: EditorFile | undefined;
  module_are: EditorFile | undefined;
  module_git: EditorFile | undefined;
  module_lyt: EditorFile | undefined;
  module_vis: EditorFile | undefined;

  static Types: any;

  constructor(){
    console.log("Project Class");
    this.className = "Project";
    this.files = [];
    this.settings = freshDefaults();
  }
  
  /**
   * Close the open project, if there is one, before another takes its folder:
   * its tabs would otherwise save into the new one. False when the user keeps
   * their unsaved files.
   */
  static async closeCurrent(): Promise<boolean> {
    return ForgeState.project instanceof Project ? ForgeState.project.close() : true;
  }

  private static detachRoot(): void {
    ProjectFileSystem.clearDirectoryCache();
    ProjectFileSystem.isVirtual = false;
    ProjectFileSystem.rootDirectoryPath = undefined as any;
    ProjectFileSystem.rootDirectoryHandle = undefined as any;
  }

  static async attachRootAndOpen(options: {
    path?: string;
    handle?: FileSystemDirectoryHandle;
    virtual?: boolean;
  }): Promise<ProjectOpenOutcome> {
    // Before the open project closes, and before settings are written into a folder that is gone.
    await ProjectFileSystem.checkFolder(options);
    if(!(await Project.closeCurrent())){
      return 'stopped';
    }
    ProjectFileSystem.clearDirectoryCache();
    ProjectFileSystem.isVirtual = !!options.virtual;
    ProjectFileSystem.rootDirectoryPath = (options.path || undefined) as any;
    ProjectFileSystem.rootDirectoryHandle = (options.handle || undefined) as any;
    if(!ProjectFileSystem.hasRoot()){
      return 'failed';
    }
    const project = new Project();
    try{
      if(!(await project.open())){
        return 'stopped';
      }
      if(ForgeState.project instanceof Project){
        await ProjectFileSystem.initializeProjectExplorer();
        return 'opened';
      }
      return 'failed';
    }finally{
      if(!(ForgeState.project instanceof Project)) Project.detachRoot();
    }
  }
  
  static OpenByDirectory() {
    ForgeFileSystem.OpenDirectory().then( async (response) => {
      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        if(response.paths && response.paths.length){
          await Project.openPicked({ path: response.paths[0], virtual: false });
        }
      }else if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
        if(response.handles && response.handles.length){
          const handle = response.handles[0] as FileSystemDirectoryHandle;
          console.log('ProjectFileSystem.rootDirectoryHandle', handle);
          await Project.openPicked({ handle, virtual: false });
        }
      }
    });
  }

  private static async openPicked(options: { path?: string; handle?: FileSystemDirectoryHandle; virtual: boolean }): Promise<void> {
    try{
      ForgeState.loaderShow('Opening the project...');
      await Project.attachRootAndOpen(options);
    }catch(e: any){
      console.error('Project.openPicked:', e);
      notifyError(`The project could not be opened. ${e?.message || e}`);
    }finally{
      ForgeState.loaderHide();
    }
  }

  /**
   * Open a project from the recent list. When that fails it stays on the list,
   * since a drive may only be unplugged: the message offers to take it off.
   */
  static async OpenRecent(recentProject: RecentProject): Promise<boolean> {
    if(!recentProject){
      return false;
    }
    try{
      ForgeState.loaderShow('Opening the project...');
      const root = await Project.recentRoot(recentProject);
      if(!root){
        Project.OpenByDirectory();
        return false;
      }
      return await Project.attachRootAndOpen(root) === 'opened';
    }catch(e: any){
      console.error('Error opening recent project:', e);
      notifyError(`${recentProject.getDisplayName()} could not be opened. ${e?.message || e}`, {
        label: 'Remove from Recent',
        run: () => { void ForgeState.removeRecentProject(recentProject); },
      });
      return false;
    }finally{
      ForgeState.loaderHide();
    }
  }

  /** The folder of a recent project; undefined when the browser no longer knows it and it has to be picked again. */
  private static async recentRoot(recentProject: RecentProject): Promise<{ path?: string; handle?: FileSystemDirectoryHandle; virtual: boolean } | undefined> {
    const virtual = !!recentProject.virtual;
    if(!virtual && KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      if(!recentProject.path){
        throw new Error('Its folder is not known.');
      }
      return { path: recentProject.path, virtual };
    }
    let handle = isProjectDirectoryHandle(recentProject.handle) ? recentProject.handle : undefined;
    if(!handle && recentProject.name){
      try {
        const { get } = await import('idb-keyval');
        const kept = await get(`project_handle_${recentProject.getIdentifier()}`);
        if(isProjectDirectoryHandle(kept)) handle = kept;
      } catch(e) {
        console.warn('Failed to restore handle from IndexedDB:', e);
      }
    }
    if(virtual){
      if(!handle){
        const name = sanitizeVirtualProjectName(recentProject.name || '');
        handle = (await listStoredVirtualProjectFolders()).find((entry) => entry.name === name)?.handle;
      }
      if(!handle){
        throw new Error('It is no longer kept in this browser.');
      }
      return { handle, virtual };
    }
    if(!handle) return undefined;
    const access = handle as any;
    if(typeof access.queryPermission === 'function'
      && await access.queryPermission({ mode: 'readwrite' }) !== 'granted'
      && await access.requestPermission({ mode: 'readwrite' }) !== 'granted'){
      throw new Error('The browser was not given access to its folder.');
    }
    return { handle, virtual };
  }

  /** Copy the project into a folder of the user's choice and carry on working there. */
  static async SaveToFolder(): Promise<boolean> {
    if(!ProjectFileSystem.hasRoot()){
      return false;
    }
    const response = await ForgeFileSystem.showOpenDirectoryDialog({
      title: 'Save Project To Folder',
    });
    if(response.cancelled){
      return false;
    }
    const picked = response as { path?: string; handle?: FileSystemDirectoryHandle };
    const handle = isProjectDirectoryHandle(picked.handle) ? picked.handle : undefined;
    const path = handle ? undefined : picked.path;
    if(!path && !handle){
      return false;
    }
    const name = handle?.name || String(path).split(/[\\/]/).filter(Boolean).pop() || String(path);
    let copied = 0;
    try{
      if(await ProjectFileSystem.isRoot({ path, handle })){
        notifyError(`The project is already in ${name}. Choose another folder.`);
        return false;
      }
      const there = await ProjectFileSystem.alreadyIn({ path, handle });
      if(there.length){
        const names = there.length > 8 ? `${there.slice(0, 8).join('\n')}\nand ${there.length - 8} more` : there.join('\n');
        const other = there.some((file) => file.toLowerCase() === `${DIR_FORGE}/settings.json`);
        const ok = await askConfirm({
          title: other ? `Overwrite the project in ${name}?` : `Overwrite ${there.length === 1 ? '1 file' : `${there.length} files`} in ${name}?`,
          message: `These are already there and are replaced by the ones of this project:\n\n${names}`,
          confirmLabel: 'Overwrite',
          danger: true,
        });
        if(!ok) return false;
      }
      ForgeState.loaderShow('Copying the project...');
      copied = await whileExporting(() => ProjectFileSystem.copyToDirectory({ path, handle }));
    }catch(e: any){
      console.error('Project.SaveToFolder: copy failed', e);
      notifyError(`The project was not saved to ${name}, and stays open where it was. ${e?.message || e}`);
      return false;
    }finally{
      ForgeState.loaderHide();
    }
    ProjectFileSystem.clearDirectoryCache();
    ProjectFileSystem.isVirtual = false;
    ProjectFileSystem.rootDirectoryHandle = handle as any;
    ProjectFileSystem.rootDirectoryPath = path as any;
    await ForgeState.addRecentProject((handle ?? path)!);
    await ProjectFileSystem.initializeProjectExplorer();
    const unsaved = (ForgeState.tabManager?.tabs || []).some((tab) => tab.file?.unsaved_changes);
    notifySuccess(`Copied ${copied === 1 ? '1 file' : `${copied} files`} to ${name}. The project is now open from there.${unsaved ? ' Changes you have not saved are not in the copy yet.' : ''}`);
    return true;
  }

  // Save project settings and dirty editor tabs (not a module export).
  async save(){
    await this.saveSettings();
    const tabs = [...(ForgeState.tabManager?.tabs || [])];
    for(let i = 0; i < tabs.length; i++){
      const tab = tabs[i];
      if(tab?.file?.unsaved_changes){
        try{
          await tab.save();
        }catch(e){
          console.error('Project.save: tab save failed', e);
        }
      }
    }
  }

  /** Projects still restoring their tabs: their open list is not rewritten meanwhile. */
  static #opening = 0;

  /** True while a project is restoring its tabs. */
  static get isOpening(): boolean {
    return Project.#opening > 0;
  }

  get isClosing(): boolean {
    return this.#closing;
  }

  async close(): Promise<boolean> {
    const tabs = [...(ForgeState.tabManager?.tabs || [])];
    const dirty = tabs.filter((tab) => tab.isClosable && tab.file?.unsaved_changes);
    if(dirty.length){
      const names = dirty.slice(0, 8).map((tab) => tab.tabName).join("\n");
      const answer = await askSaveChanges({
        title: `Save ${dirty.length === 1 ? "1 file" : `${dirty.length} files`} before closing the project?`,
        message: `${names}${dirty.length > 8 ? `\nand ${dirty.length - 8} more` : ""}\n\nUnsaved changes are lost if you don't save them.`,
        saveLabel: dirty.length === 1 ? "Save" : "Save All",
      });
      if(answer === "cancel"){
        return false;
      }
      if(answer === "save"){
        await ForgeState.saveAllEditorTabs({ includeArchiveFiles: true });
        // One that was cancelled or could not be written keeps the project open.
        if(dirty.some((tab) => tab.file?.unsaved_changes)){
          return false;
        }
      }
    }
    this.#closing = true;
    try{
      for(let i = 0; i < tabs.length; i++){
        const tab = tabs[i];
        if(tab?.isClosable){
          tab.remove({ skipUnsavedConfirm: true });
        }
      }
      // Before the folder changes: an autosave still running must not land in the next project.
      if(this.moduleEditor instanceof TabModuleEditorState && this.moduleEditor.ownsRecovery){
        await ModuleRecovery.clear();
      }
      await ModuleRecovery.idle();
      this.moduleEditor = undefined;
      this.module = undefined;
      ForgeState.project = undefined as any;
      // Their names would open files of the next project.
      ForgeState.tabManager?.forgetClosed((file) => !!file.useProjectFileSystem || String(file.path || '').includes('//project.dir/'));
      Project.detachRoot();
      forgetDeleted();
      TabProjectExplorerState.Resources.splice(0, TabProjectExplorerState.Resources.length);
      ForgeState.projectExplorerTab.reload();
      const hasStart = ForgeState.tabManager.tabs.some((tab) => tab instanceof TabQuickStartState);
      if(!hasStart){
        ForgeState.tabManager.addTab(new TabQuickStartState());
      }
      return true;
    }finally{
      this.#closing = false;
    }
  }

  async load(): Promise<boolean> {
    await this.initDirectoryStructure();
    const loaded = await this.loadSettings();
    if(!loaded){
      return false;
    }

    try{
      await this.initModule();
    }catch(e: any){
      // The project still opens, so the damaged file can be replaced.
      console.error('Project.load: the module could not be read', e);
      this.module_ifo = this.module_are = this.module_git = undefined;
      notifyError(`The project's module could not be read, so the module editor is not available. ${e?.message || e}`);
    }

    return true;
  }

  async initModule(): Promise<boolean> {
    this.module_ifo = undefined;
    this.module_are = undefined;
    this.module_git = undefined;
    this.module_lyt = undefined;
    this.module_vis = undefined;
    //check if the module.ifo file exists
    if ( !await ProjectFileSystem.exists('module.ifo') ) {
      return false;
    }

    //
    this.module_ifo = await ProjectFileSystem.openEditorFile('module.ifo', { trackRecent: false });
    if(!this.module_ifo){ return false; }

    //load the ifo file
    if(this.module_ifo){
      await this.module_ifo.readFile();
    }

    const ifo = new KotOR.GFFObject(this.module_ifo.buffer);
    if(ifo.error){ throw new Error(`module.ifo: ${ifo.error.message}`); }
    if(!ifo.RootNode.hasField('Mod_Area_list')){
      return false;
    }

    const area_struct = ifo.RootNode.getFieldByLabel('Mod_Area_list')?.getChildStructs()[0];
    if(!area_struct){ return false; }

    const area_name = area_struct.getFieldByLabel('Area_Name')?.getValue();
    if(!area_name){ return false; }

    this.module_are = await ProjectFileSystem.openEditorFile(`${area_name}.are`, { trackRecent: false });
    const are_response = await this.module_are.readFile();

    this.module_git = await ProjectFileSystem.openEditorFile(`${area_name}.git`, { trackRecent: false });
    const git_response = await this.module_git.readFile();

    return true;
  }

  async loadSettings(): Promise<boolean> {
    if(!await ProjectFileSystem.exists(`${DIR_FORGE}`)){
      await ProjectFileSystem.mkdir(`${DIR_FORGE}`, { recursive: false });
    }

    if ( !await ProjectFileSystem.exists(`${DIR_FORGE}/settings.json`) ) {
      console.warn('Project.loadSettings', `creating default settings file: ${DIR_FORGE}/settings.json`);
      this.settings = freshDefaults();
      ProjectFileSystem.writeFile(`${DIR_FORGE}/settings.json`, new TextEncoder().encode(JSON.stringify(this.settings, null, "\t")));
      return true;
    }

    let raw: Uint8Array | undefined;
    try{
      raw = await ProjectFileSystem.readFile(`${DIR_FORGE}/settings.json`);
      const parsed = JSON.parse(new TextDecoder('utf8').decode(raw));
      if(!parsed || typeof parsed !== 'object' || Array.isArray(parsed)){
        throw new Error('It does not hold project settings.');
      }
      this.settings = parsed;

      this.settings = DeepObject.Merge(freshDefaults(), this.settings);
      // The game is the engine's name for it; older projects saved a number.
      this.settings.game = resolveProjectGame(this.settings.game);
      this.settings.script_compile_target = normalizeNWScriptCompileTarget(this.settings.script_compile_target);

      const rawOpen = Array.isArray(this.settings.open_files)
        ? (this.settings.open_files as unknown[]).filter((entry) => typeof entry === 'string') as string[]
        : [];
      const sanitized = this.sanitizePersistedOpenFilesReferences(rawOpen);
      if(JSON.stringify(sanitized) !== JSON.stringify(rawOpen)){
        this.settings.open_files = sanitized;
        await this.saveSettings();
      }

      return true;
    }catch(e){
      console.error('Project.loadSettings: Failed to load settings file', e);
      this.settings = freshDefaults();
      return this.replaceBrokenSettings(raw, e);
    }
  }

  /**
   * The settings file can't be read. Saving defaults over it would lose what
   * can still be repaired by hand, so it is only replaced when the user says
   * so, and the old one is kept beside it.
   */
  private async replaceBrokenSettings(raw: Uint8Array | undefined, reason: any): Promise<boolean> {
    const file = `${DIR_FORGE}/settings.json`;
    if(!raw){
      notifyError(`The project was not opened: its settings (${file}) could not be read. ${reason?.message || reason}`);
      return false;
    }
    let kept = `${DIR_FORGE}/settings.broken.json`;
    for(let i = 2; await ProjectFileSystem.exists(kept); i++){
      kept = `${DIR_FORGE}/settings.broken${i}.json`;
    }
    const replace = await askConfirm({
      title: "Open the project with default settings?",
      message: `The project's settings (${file}) are damaged: ${reason?.message || reason}\n\n`
        + `The damaged file is kept as ${kept}. Cancel leaves everything as it is.`,
      confirmLabel: "Use Defaults",
    });
    if(!replace){
      return false;
    }
    let copied = false;
    try{
      copied = await ProjectFileSystem.writeFile(kept, raw);
    }catch(e){
      console.error('Project.replaceBrokenSettings', e);
    }
    if(!copied){
      notifyError(`The project was not opened: ${kept} could not be written.`);
      return false;
    }
    await this.saveSettings();
    return true;
  }

  /** Asks first when the project is for the game Forge doesn't have open. */
  async #confirmGame(): Promise<boolean> {
    const open = KotOR.ApplicationProfile.GameKey;
    if(!open || open === this.settings.game){
      return true;
    }
    const name = (game: KotOR.GameEngineType) => game === KotOR.GameEngineType.TSL ? 'KotOR II' : 'KotOR I';
    return askConfirm({
      title: `This is a ${name(this.settings.game)} project`,
      message: `Forge has ${name(open)} open, so rooms, models and texts from ${name(this.settings.game)} would be missing. To work on this project, choose File > Change Game first, then open it.`,
      confirmLabel: 'Open Anyway',
    });
  }

  /** Opens a project from its location. False when its settings can't be used and the user left it closed. */
  async open(deferInit = false): Promise<boolean> {
    //load project.json
    if(!(await this.load()) || !(await this.#confirmGame())){
      Project.detachRoot();
      return false;
    }
    Project.#opening++;
    try{
      console.log('project', this.settings);

      const quickStart = ForgeState.tabManager.getTabByType(TabQuickStartState.name);
      if(quickStart){
        console.log(quickStart);
        ForgeState.tabManager.removeTab(quickStart);
      }

      // The game whose files are loaded, which the user may have kept for a project of the other one.
      await ForgeInitializer.Ensure(KotOR.ApplicationProfile.GameKey ?? this.settings.game);
      if(!deferInit){
        await this.initializeProject();
      }

      ForgeState.project = this;
      
      if(ProjectFileSystem.isVirtual && isProjectDirectoryHandle(ProjectFileSystem.rootDirectoryHandle)){
        await ForgeState.addRecentProject(ProjectFileSystem.rootDirectoryHandle);
      } else if(ProjectFileSystem.rootDirectoryPath){
        await ForgeState.addRecentProject(ProjectFileSystem.rootDirectoryPath);
      } else if(isProjectDirectoryHandle(ProjectFileSystem.rootDirectoryHandle)){
        await ForgeState.addRecentProject(ProjectFileSystem.rootDirectoryHandle);
      }
    }catch(e){
      console.error(e);
      notifyError(`The project could not be opened. ${(e as any)?.message || e}`);
    }finally{
      Project.#opening--;
    }
    return true;

  }

  hasModule(): boolean {
    return !!this.module_ifo;
  }

  async initializeProject(){
    if(this.hasModule() && this.settings.module_editor?.open){
      await this.initEditor();
    }
    console.log('Project Init');

    // Opening each one rewrites the list from the tabs, so work from a copy.
    const openFiles = [...this.settings.open_files];
    // Files with recovered changes first, so they are not opened again as saved.
    ForgeState.reopenCopies((await ForgeState.recovery.offer()).restored);
    for(let i = 0, len = openFiles.length; i < len; i++){
      const uri = String(openFiles[i] ?? '').trim();
      if(!uri.length){ continue }
      if(!EditorFile.isValidForgePersistedReference(uri)){
        console.warn('Project.initializeProject: skipping invalid open_files entry', uri);
        continue;
      }
      FileTypeManager.onOpenResource(uri);
    }

  }

  /**
   * Compile NSS, apply live module-editor overrides, and pack a playable.mod buffer.
   * Shared by save-as export and install-to-game.
   */
  async buildModuleExportBuffer(): Promise<PackProjectModuleResult & { cancelled?: boolean }> {
    let overrides: Record<string, Uint8Array> | undefined;
    if(this.moduleEditor instanceof TabModuleEditorState && this.moduleEditor.file?.unsaved_changes){
      const saveFirst = await askConfirm({
        title: "Save the module before exporting?",
        message: "The module editor has unsaved changes. They are exported either way.",
        confirmLabel: "Save and Export",
        cancelLabel: "Export Without Saving",
      });
      if(saveFirst){
        const saved = await this.moduleEditor.save();
        if(!saved){
          return { ok: false, reason: "Save cancelled.", filename: "module.mod", resourceCount: 0, cancelled: true };
        }
      }
    }
    if(this.moduleEditor instanceof TabModuleEditorState){
      const buffers = this.moduleEditor.serializeModuleBuffers();
      const areaResRef = this.moduleEditor.module?.area?.getLayoutResRef();
      if(buffers && areaResRef){
        overrides = {
          "module.ifo": buffers.ifo,
          [`${areaResRef}.are`]: buffers.are,
          [`${areaResRef}.git`]: buffers.git,
        };
        if(buffers.lyt) overrides[`${areaResRef}.lyt`] = buffers.lyt;
        if(buffers.vis) overrides[`${areaResRef}.vis`] = buffers.vis;
        if(buffers.pth) overrides[`${areaResRef}.pth`] = buffers.pth;
        if(buffers.map) overrides[`${this.moduleEditor.areaMapResRef()}.tga`] = buffers.map;
        for(const [name, wok] of Object.entries(buffers.woks ?? {})) overrides[`${name}.wok`] = wok;
        for(const [name, model] of Object.entries(buffers.models ?? {})){
          overrides[`${name}.mdl`] = model.mdl;
          overrides[`${name}.mdx`] = model.mdx;
        }
      }
      // Problems the game would trip over are shown before anything is built.
      const report = await this.moduleEditor.validateModule();
      if(report.errorCount){
        const errors = report.issues.filter((issue) => issue.severity === "error");
        const list = errors.slice(0, 8).map((issue) => `• ${issue.message}`).join("\n");
        const more = errors.length > 8 ? `\n…and ${errors.length - 8} more (see Validate).` : "";
        const build = await askConfirm({
          title: `Build with ${errors.length} error${errors.length === 1 ? "" : "s"}?`,
          message: `Validate found:\n\n${list}${more}`,
          confirmLabel: "Build Anyway",
          danger: true,
        });
        if(!build){
          return { ok: false, reason: "Build stopped: the module has errors.", filename: "module.mod", resourceCount: 0, cancelled: true };
        }
      }
    }

    const compile = await compileAllNssBeforeModulePack();
    if(!compile.ok){
      const { outcome } = compile;
      const withoutThem = !outcome.abortedReason && await askConfirm({
        title: `Build without ${outcome.failed === 1 ? "the script that didn't" : `the ${outcome.failed} scripts that didn't`} compile?`,
        message: `${formatBulkNssCompileFailure(outcome)}\n\nThe game uses the last version that did compile, if the project has one.`,
        confirmLabel: "Build Anyway",
        cancelLabel: "Show Problems",
        danger: true,
      });
      if(!withoutThem){
        const modal = new ModalBulkNSSCompileResultsState(outcome);
        modal.attachToModalManager(ForgeState.modalManager);
        modal.open();
        return { ok: false, reason: "Some scripts didn't compile.", filename: "module.mod", resourceCount: 0, cancelled: true };
      }
    }

    const files = await ProjectFileSystem.readdir("", { recursive: true });
    const packed = await packProjectModule({
      files,
      readFile: (rel) => ProjectFileSystem.readFile(rel),
      moduleTag: this.moduleEditor?.module?.tag || this.settings.name,
      projectName: this.settings.name,
      overrides: { ...compile.overrides, ...overrides },
    });
    if(packed.ok && packed.problems?.length){
      const count = packed.problems.length;
      const build = await askConfirm({
        title: `Build with ${count} file problem${count === 1 ? "" : "s"}?`,
        message: `Not everything in the project can go into the module as it is:\n\n${describeModulePackProblems(packed.problems)}`,
        confirmLabel: "Build Anyway",
        danger: true,
      });
      if(!build){
        return { ok: false, reason: "Build stopped: some files need a look.", filename: packed.filename, resourceCount: 0, cancelled: true };
      }
    }
    return packed;
  }

  //Exports the finished project to a.mod file
  export(): Promise<boolean> {
    return whileExporting(() => this.#export());
  }

  async #export(): Promise<boolean> {
    if(!ProjectFileSystem.hasRoot()){
      return false;
    }
    ForgeState.loaderShow('Exporting the module...');
    try{
      const result = await this.buildModuleExportBuffer();
      if(result.cancelled){
        return false;
      }
      if(!result.ok || !result.buffer){
        notifyError(result.reason || "Export failed.");
        return false;
      }

      return await this.#saveExport("Export Module", result.filename, result.buffer, {
        description: "Module", extension: "mod", mime: "application/octet-stream",
      });
    }catch(e: any){
      console.error("Project.export", e);
      notifyError(`The export failed: ${e?.message || e}`);
      return false;
    }finally{
      ForgeState.loaderHide();
    }
  }

  /** Ask where an export goes and write it there. False when the user cancels; throws when it can't be written. */
  async #saveExport(
    title: string,
    filename: string,
    buffer: Uint8Array,
    type: { description: string; extension: string; mime: `${string}/${string}` },
  ): Promise<boolean> {
    let place: string;
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      const savePath = await dialog.showSaveDialog({
        title,
        defaultPath: filename,
        filters: [{ name: type.description, extensions: [type.extension] }],
      });
      if(!savePath || savePath.canceled || !savePath.filePath) return false;
      await writeFileSafely(savePath.filePath, buffer);
      place = savePath.filePath;
    }else{
      let handle: FileSystemFileHandle;
      try{
        handle = await window.showSaveFilePicker({
          suggestedName: filename,
          types: [{ description: type.description, accept: { [type.mime]: [`.${type.extension}`] } }],
        });
      }catch(e: any){
        // Closing the browser's picker is a cancel, not a failure.
        if(e?.name === "AbortError") return false;
        throw e;
      }
      const ws = await handle.createWritable();
      await ws.write(buffer as any);
      await ws.close();
      place = handle.name;
    }
    notifySuccess(`Exported to ${place}.`);
    return true;
  }

  /** Pack the project module and write it into the bound game's modules folder. */
  exportToGameModules(): Promise<boolean> {
    return whileExporting(() => this.#exportToGameModules());
  }

  async #exportToGameModules(): Promise<boolean> {
    if(!ProjectFileSystem.hasRoot()){
      return false;
    }
    if(!ForgeState.hasBoundGameDirectory()){
      notifyError("Locate a game install directory before exporting to Modules.");
      return false;
    }

    ForgeState.loaderShow('Exporting the module...');
    try{
      const result = await this.buildModuleExportBuffer();
      if(result.cancelled){
        return false;
      }
      if(!result.ok || !result.buffer){
        notifyError(result.reason || "Export failed.");
        return false;
      }

      const relPath = `modules/${result.filename}`;
      if(await KotOR.GameFileSystem.exists(relPath)){
        const overwrite = await askConfirm({
          title: `Overwrite ${result.filename}?`,
          message: "It already exists in the game's Modules folder.",
          confirmLabel: "Overwrite",
          danger: true,
        });
        if(!overwrite){
          return false;
        }
      }

      const written = await KotOR.GameFileSystem.writeFile(relPath, result.buffer);
      if(!written){
        notifyError(`Failed to write ${relPath}.`);
        return false;
      }

      try{
        const mod = new KotOR.ERFObject(relPath);
        await mod.load();
        mod.group = "Module";
        const resRef = result.filename.replace(/\.[^.]+$/, "");
        KotOR.ERFManager.addERF(resRef, mod);
      }catch(e){
        console.warn("Project.exportToGameModules: wrote file but failed to refresh ERFManager", e);
      }

      notifySuccess(gameFolderIsReadOnly()
        ? `Exported ${result.filename} for the game played in this browser. Your own game folder can't be written to from here.`
        : `Exported ${result.filename} to the game Modules folder.`);
      return true;
    }catch(e: any){
      console.error("Project.exportToGameModules", e);
      notifyError(`The export failed: ${e?.message || e}`);
      return false;
    }finally{
      ForgeState.loaderHide();
    }
  }

  /** Export the full project tree (including.forge and source) as a ZIP. */
  exportAsZip(): Promise<boolean> {
    return whileExporting(() => this.#exportAsZip());
  }

  async #exportAsZip(): Promise<boolean> {
    if(!ProjectFileSystem.hasRoot()){
      return false;
    }
    ForgeState.loaderShow('Exporting the project...');
    try{
      const files = await ProjectFileSystem.readdir("", { recursive: true });
      const result = await packProjectZip({
        files,
        readFile: (rel) => ProjectFileSystem.readFile(rel),
        projectName: this.settings.name,
      });
      if(!result.ok || !result.buffer){
        notifyError(result.reason || "ZIP export failed.");
        return false;
      }

      return await this.#saveExport("Export Project as ZIP", result.filename, result.buffer, {
        description: "ZIP Archive", extension: "zip", mime: "application/zip",
      });
    }catch(e: any){
      console.error("Project.exportAsZip", e);
      notifyError(`The export failed: ${e?.message || e}`);
      return false;
    }finally{
      ForgeState.loaderHide();
    }
  }

  /** Persist whether the module editor should reopen with this project. */
  setModuleEditorOpen(open: boolean): void {
    if(!this.settings.module_editor){
      this.settings.module_editor = { open: false };
    }
    if(this.settings.module_editor.open === open){
      return;
    }
    this.settings.module_editor.open = open;
    void this.saveSettings();
  }

  /**
   * Creates a new GPU engine and initializes the scene
   */
  async initEditor() {
    if(!(this.moduleEditor instanceof TabModuleEditorState)){
      this.moduleEditor = new TabModuleEditorState({ editorFile: this.module_ifo });
    }
    this.moduleEditor.bindProjectFiles(this);
    ForgeState.tabManager.addTab(this.moduleEditor);
    this.setModuleEditorOpen(true);
    await this.moduleEditor.loadFromProject(this);
  }

  openModuleEditor(){
    if(this.moduleEditor instanceof TabModuleEditorState){
      ForgeState.tabManager.addTab(this.moduleEditor);
      this.moduleEditor.show();
      this.setModuleEditorOpen(true);
      return;
    }
    if(this.hasModule()){
      void this.initEditor();
      return;
    }
    openImportModuleWizard();
  }

  /** Called when the user closes the module editor tab (not when closing the project). */
  onModuleEditorClosed(tab: TabModuleEditorState): void {
    if(this.#closing){
      return;
    }
    if(this.moduleEditor === tab){
      this.moduleEditor = undefined;
    }
    this.setModuleEditorOpen(false);
  }

  getTemplatesByType ( restype = '' ) {
    let files: any[] = [];

    for(let i = 0; i < this.files.length; i++){
      if(this.files[i].ext == restype)
        files.push(this.files[i]);
    }

    return files;
  }

  /** Keep only canonical Forge references; persists when the sanitized list differs from disk. */
  private sanitizePersistedOpenFilesReferences(entries: string[]): string[]{
    const seen = new Set<string>();
    const out: string[] = [];
    for(let i = 0; i < entries.length; i++){
      const t = String(entries[i] ?? '').trim();
      if(!t.length){
        continue;
      }
      if(!EditorFile.isValidForgePersistedReference(t)){
        console.warn(`Project.settings: dropping invalid open_files entry (${t}).`);
        continue;
      }
      if(seen.has(t)){
        continue;
      }
      seen.add(t);
      out.push(t);
    }
    return out;
  }

  /** Reopen these files with the project, in this order, and no others. */
  setOpenFileList(files: EditorFile[]){
    const refs = this.sanitizePersistedOpenFilesReferences(
      files.map((file) => file.toReferenceURI() || '').filter((ref) => EditorFile.isValidForgePersistedReference(ref)),
    );
    if(JSON.stringify(refs) === JSON.stringify(this.settings.open_files)) return;
    this.settings.open_files = refs as typeof this.settings.open_files;
    this.saveSettings();
  }

  /** Rewrite persisted `open_files` URIs after a project-tree rename. */
  retargetOpenFilesAfterRename(fromRel: string, toRel: string): void {
    const beforeJson = JSON.stringify(this.settings.open_files);
    const seen = new Set<string>();
    const next: string[] = [];
    for (let i = 0; i < this.settings.open_files.length; i++) {
      const entry = String(this.settings.open_files[i] ?? "").trim();
      if (!entry.length) {
        continue;
      }
      const rel = editorFileProjectRelativePath({
        useProjectFileSystem: true,
        path: entry,
      });
      const mapped = rel ? remapProjectRelativeAfterRename(rel, fromRel, toRel) : undefined;
      const uri = mapped ? EditorFile.referenceURIForProjectRelative(mapped) : entry;
      if (seen.has(uri)) {
        continue;
      }
      seen.add(uri);
      next.push(uri);
    }
    this.settings.open_files = next;
    if (JSON.stringify(this.settings.open_files) !== beforeJson) {
      this.saveSettings();
    }
  }

  async buildModuleAndArea(name: string, areaName: string = 'm01aa', rooms: { roomName: string, envAudio: number, ambientScale: number }[] = []){
    const mod = new ForgeModule();
    mod.name.addSubString(name, 0); // Male English (StringID 0 = language 0, gender 0)
    
    /**
     * Build the entry area
     */
    const area = new ForgeArea();
    area.name.addSubString(areaName, 0); // Male English (StringID 0 = language 0, gender 0)
    for(let i = 0, len = rooms.length; i < len; i++){
      const room = new ForgeRoom(rooms[i].roomName);
      room.setArea(area);
      room.setEnvAudio(rooms[i].envAudio);
      room.setAmbientScale(rooms[i].ambientScale);
      area.rooms.push(room);
    }
    mod.areas = [area];
    mod.entryArea = areaName;

    const ifo = mod.exportToIFO();
    const are = area.exportToARE();
    const git = area.exportToGIT();
    await ProjectFileSystem.writeFile(`module.ifo`, ifo.getExportBuffer());
    await ProjectFileSystem.writeFile(`${areaName}.are`, are.getExportBuffer());
    await ProjectFileSystem.writeFile(`${areaName}.git`, git.getExportBuffer());

    return { ifo, are, git };
  }

  /** Asset folders are created when files are added. `.forge/` is ensured by save/loadSettings. */
  async initDirectoryStructure(){
    return;
  }

  /** NWScript compile target used by the script editor and bulk compile. */
  get scriptCompileTarget(): NWScriptCompileTarget {
    return normalizeNWScriptCompileTarget(this.settings?.script_compile_target);
  }

  async setScriptCompileTarget(target: NWScriptCompileTarget): Promise<void> {
    const next = normalizeNWScriptCompileTarget(target);
    if(this.settings.script_compile_target === next) return;
    this.settings.script_compile_target = next;
    await this.saveSettings();
  }

  async saveSettings(){
    if(!await ProjectFileSystem.exists(`${DIR_FORGE}`)){
      await ProjectFileSystem.mkdir(`${DIR_FORGE}`, { recursive: false });
    }
    try{
      const encoder = new TextEncoder();
      const saved = await ProjectFileSystem.writeFile(
        `${DIR_FORGE}/settings.json`, encoder.encode( JSON.stringify(this.settings, null, "\t") )
      );
      if(!saved){
        console.error('Project.saveSettings');
        return;
      }
    }catch(e){
      console.error('Project.saveSettings', e);
    }
  }

}

/** A new object each time: projects change their settings, and must not share them. */
const freshDefaults = (): any => ({
  name: '',
  game: KotOR.ApplicationProfile.GameKey ?? KotOR.GameEngineType.KOTOR,
  type: 1,
  module_editor: {
    open: false
  },
  open_files: [],
  script_compile_target: DEFAULT_NWSCRIPT_COMPILE_TARGET,
});
