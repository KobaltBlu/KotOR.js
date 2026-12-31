import { isExporting } from "@apps/forge/helpers/runningExports";
import { notifyError, notifyInfo } from "@apps/forge/messages/ForgeMessages";
import { EditorFile } from "@apps/forge/EditorFile";
import { Project } from "@apps/forge/Project";
import { EditorTabManager } from "@apps/forge/managers/EditorTabManager";
import { TabProjectExplorerState } from "@apps/forge/states/tabs/TabProjectExplorerState";
import { TabQuickStartState } from "@apps/forge/states/tabs/TabQuickStartState";
import { TabResourceExplorerState } from "@apps/forge/states/tabs/TabResourceExplorerState";
import { ProjectFileSystem } from "@apps/forge/ProjectFileSystem";
import { ForgeFileSystem, ForgeFileSystemResponse } from "@apps/forge/ForgeFileSystem";
import { pathParse } from "@apps/forge/helpers/PathParse";
import { FileTypeManager } from "@apps/forge/FileTypeManager";
import { TabRecovery } from "@apps/forge/recovery/TabRecovery";
import type { RecoveryCopy } from "@apps/forge/recovery/recoveryStore";
import { TabStoreState } from "@apps/forge/interfaces/TabStoreState";
import { NWScriptParser } from "@core/nwscript/compiler/NWScriptParser";
import { ModalManagerState } from "@apps/forge/states/modal/ModalManagerState";
import { MenuTopState } from "@apps/forge/states/MenuTopState";
import { AudioPlayerState } from "@apps/forge/states/AudioPlayerState";
import { ModalItemBrowserState } from "@apps/forge/states/modal/ModalItemBrowserState";
import { ModalBlueprintBrowserState } from "@apps/forge/states/modal/ModalBlueprintBrowserState";
import { ModalResRefBrowserState } from "@apps/forge/states/modal/ModalResRefBrowserState";
import { ModalScriptBrowserState } from "@apps/forge/states/modal/ModalScriptBrowserState";

import * as KotOR from "@apps/forge/KotOR";
import { ForgeInitializer } from "@apps/forge/ForgeInitializer";
import { NWScriptLanguageService } from "@apps/forge/states/NWScriptLanguageService";
import { clearGameScriptLookups } from "@apps/forge/module-editor/moduleScripts";
import { clearGameModuleTargets } from "@apps/forge/module-editor/moduleTransitions";
import { LYTLanguageService } from "@apps/forge/states/LYTLanguageService";
import { TXILanguageService } from "@apps/forge/states/TXILanguageService";
import { RecentProject } from "@apps/forge/RecentProject";
import {
  isPersistableDirectoryHandle,
  isProjectDirectoryHandle,
} from "@apps/forge/virtual/VirtualProjectFolder";
import {
  boundGameDirectoryLabel,
  clearGameDirectoryBinding,
  isUsableDirectoryHandle,
  persistGameDirectoryBinding,
  persistGameDirectoryHandle,
  resolveRuntimeDirectoryHandle,
  persistGameDirectoryPath,
} from "@core/filesystem/gameDirectoryAccess";
import { checkGameFolder, GameFolderProblem } from "@core/filesystem/gameFolderCheck";
import { PathDirectory } from "@core/filesystem/adapters/PathDirectory";
import { kotorGameFromKey } from "@core/filesystem/gameDetection";
import { getSessionSettings, entriesOfGame, shouldRestoreOpenTabs, withEntriesOfGame } from "@apps/forge/settings/forgeSessionSettings";
import { forgeAudioSettings } from "@apps/forge/settings/forgeEditorsSettings";
import { decodeGameText } from "@apps/forge/helpers/gameText";

/** Recent files kept; older ones drop off. */
const MAX_RECENT_FILES = 20;

export class ForgeState {
  // static MenuTop: MenuTop = new MenuTop
  static project: Project
  // static loader: LoadingScreen = new KotOR.LoadingScreen;
  static modalManager: ModalManagerState = new ModalManagerState();
  static tabManager: EditorTabManager = new EditorTabManager();
  static explorerTabManager: EditorTabManager = new EditorTabManager();
  static projectExplorerTab: TabProjectExplorerState = new TabProjectExplorerState();
  static resourceExplorerTab: TabResourceExplorerState = new TabResourceExplorerState();

  /** Of the game that is running. */
  static recentFiles: EditorFile[] = [];
  /** Until then the kept list must not be replaced by the empty one above. */
  static #recentFilesRead = false;
  static recentProjects: RecentProject[] = [];
  static explorerPaneOpen: boolean = true;
  static hasGameData: boolean = false;
  static #shellInitialized: boolean = false;

  static #persistOpenTabs = (): void => {
    ForgeState.saveOpenTabsState();
    ForgeState.syncProjectOpenFiles();
  };

  /**
   * The project reopens exactly the files open in tabs now: a file the
   * module editor reads or saves without a tab of its own never joins.
   */
  static syncProjectOpenFiles(){
    // Restoring or closing a project opens and closes tabs that say nothing about what the user has open.
    if(!(ForgeState.project instanceof Project) || Project.isOpening || ForgeState.project.isClosing) return;
    const files = ForgeState.tabManager.tabs
      .filter((tab) => tab.type !== 'TabModuleEditorState')
      .map((tab) => tab.file)
      .filter((file): file is EditorFile => file instanceof EditorFile);
    ForgeState.project.setOpenFileList(files);
  }

  static #eventListeners: any = {};

  static nwscript_nss: Uint8Array;
  static nwScriptParser: NWScriptParser;

  static addEventListener<T>(type: T, cb: Function): void {
    if(!Array.isArray(this.#eventListeners[type])){
      this.#eventListeners[type] = [];
    }
    if(Array.isArray(this.#eventListeners[type])){
      let ev = this.#eventListeners[type];
      let index = ev.indexOf(cb);
      if(index == -1){
        ev.push(cb);
      }else{
        console.warn('Event Listener: Already added', type);
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static removeEventListener<T>(type: T, cb: Function): void {
    if(Array.isArray(this.#eventListeners[type])){
      let ev = this.#eventListeners[type];
      let index = ev.indexOf(cb);
      if(index >= 0){
        ev.splice(index, 1);
      }else{
        console.warn('Event Listener: Already removed', type);
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static processEventListener<T>(type: T, args: any[] = []): void {
    if(Array.isArray(this.#eventListeners[type])){
      let ev = this.#eventListeners[type];
      for(let i = 0; i < ev.length; i++){
        const callback = ev[i];
        if(typeof callback === 'function'){
          callback(...args);
        }
      }
    }else{
      console.warn('Event Listener: Unsupported', type);
    }
  }

  static triggerEventListener<T>(type: T, args: any[] = []): void {
    this.processEventListener(type, args);
  }

  static setExplorerPaneOpen(open: boolean): void {
    this.explorerPaneOpen = !!open;
    this.processEventListener('onExplorerPaneToggle', [this.explorerPaneOpen]);
  }

  static toggleExplorerPane(): void {
    this.setExplorerPaneOpen(!this.explorerPaneOpen);
  }

  static setHasGameData(value: boolean): void {
    this.hasGameData = !!value;
    this.processEventListener('onGameDataChanged', [this.hasGameData]);
  }

  static async hasChitinKey(): Promise<boolean> {
    try{
      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        if(!KotOR.ApplicationProfile.directory && !KotOR.ApplicationProfile.profile?.directory){
          return false;
        }
      }else if(!KotOR.ApplicationProfile.directoryHandle){
        return false;
      }
      return await KotOR.GameFileSystem.exists('chitin.key');
    }catch(e){
      console.warn('ForgeState.hasChitinKey', e);
      return false;
    }
  }

  static gameProfileKey(): string {
    return String(KotOR.ApplicationProfile.profile?.key || KotOR.ApplicationProfile.key || "").toLowerCase();
  }

  /** Why the last folder bind was refused. */
  static lastGameFolderProblem: GameFolderProblem | undefined;

  static getBoundGameDirectoryLabel(): string {
    const env = KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON ? "electron" : "browser";
    return boundGameDirectoryLabel({
      directory: KotOR.ApplicationProfile.directory || KotOR.ApplicationProfile.profile?.directory,
      directory_handle: KotOR.ApplicationProfile.directoryHandle || KotOR.ApplicationProfile.profile?.directory_handle,
      directory_name: KotOR.ApplicationProfile.profile?.directory_name,
    }, env);
  }

  static hasBoundGameDirectory(): boolean {
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      return !!(KotOR.ApplicationProfile.directory || KotOR.ApplicationProfile.profile?.directory);
    }
    return !!(KotOR.ApplicationProfile.directoryHandle || KotOR.ApplicationProfile.profile?.directory_handle);
  }

  /**
   * Ask for the install folder and use it. The folder above the install and a
   * Mac .app resolve to the install inside; "invalid" leaves the reason in
   * lastGameFolderProblem.
   */
  static async promptAndBindGameDirectory(): Promise<"ok" | "cancelled" | "invalid"> {
    ForgeState.lastGameFolderProblem = undefined;
    const profileKey = ForgeState.gameProfileKey();
    const game = kotorGameFromKey(profileKey);
    if(!KotOR.ApplicationProfile.profile){
      KotOR.ApplicationProfile.profile = { key: profileKey };
    }

    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      try{
        const dir = await (window as any).dialog?.locateDirectoryDialog?.();
        if(!dir){
          return "cancelled";
        }
        const check = await checkGameFolder(new PathDirectory(dir), game);
        if(check.problem){
          ForgeState.lastGameFolderProblem = check.problem;
          return "invalid";
        }
        KotOR.ApplicationProfile.profile.directory = check.root.path;
        KotOR.ApplicationProfile.directory = check.root.path;
        persistGameDirectoryPath(profileKey, check.root.path);
      }catch(e){
        console.error(e);
        return "cancelled";
      }
    }else{
      // Firefox and Safari only let a page read a folder, and only for this visit.
      const [access] = KotOR.GameFileSystem.availableDirectoryAccess();
      if(!access){
        notifyError("This browser can't give Forge the game's folder. Use Chrome, Edge, Firefox or the desktop app.");
        return "cancelled";
      }
      const picked = await KotOR.GameFileSystem.showRequestDirectoryDialog(access);
      if(!picked){
        return "cancelled";
      }
      const check = await checkGameFolder(picked as any, game);
      if(check.problem){
        ForgeState.lastGameFolderProblem = check.problem;
        return "invalid";
      }
      const handle = check.root as unknown as FileSystemDirectoryHandle;
      if(access === 'readonly'){
        KotOR.GameFileSystem.bindRootDirectory(await resolveRuntimeDirectoryHandle(handle, access, profileKey));
        KotOR.ApplicationProfile.profile.directory_access = access;
        await persistGameDirectoryBinding(profileKey, access, handle, picked.name);
        return "ok";
      }
      KotOR.GameFileSystem.bindRootDirectory(handle);
      KotOR.ApplicationProfile.profile.directory_handle = handle;
      KotOR.ApplicationProfile.profile.directory_name = check.name;
      await persistGameDirectoryHandle(profileKey, handle, check.name);
    }
    return "ok";
  }

  static async unbindGameDirectory(): Promise<void> {
    await clearGameDirectoryBinding(ForgeState.gameProfileKey());
    KotOR.ApplicationProfile.directory = undefined as any;
    KotOR.ApplicationProfile.directoryHandle = undefined as any;
    if(KotOR.ApplicationProfile.profile){
      delete KotOR.ApplicationProfile.profile.directory;
      delete KotOR.ApplicationProfile.profile.directory_handle;
      delete KotOR.ApplicationProfile.profile.directory_name;
    }
    try{
      KotOR.KEYManager.Key = new KotOR.KEYObject();
      KotOR.BIFManager.Clear();
    }catch(e){
      console.warn('ForgeState.unbindGameDirectory: archive reset failed', e);
    }
    try{
      KotOR.TLKManager.TLKStrings = [];
      KotOR.TLKManager.TLKObject = undefined as any;
    }catch(e){
      console.warn('ForgeState.unbindGameDirectory: tlk reset failed', e);
    }
    ForgeState.setHasGameData(false);
    ForgeState.invalidateGameCatalogCaches();
    TabResourceExplorerState.Resources.length = 0;
    ForgeState.resourceExplorerTab?.reload();
    MenuTopState.rebuild();
  }

  static invalidateGameCatalogCaches(): void {
    ModalItemBrowserState.invalidateCache();
    ModalBlueprintBrowserState.invalidateCache();
    ModalResRefBrowserState.invalidateKeyCache();
    ModalScriptBrowserState.invalidateKeyCache();
    clearGameScriptLookups();
    clearGameModuleTargets();
  }

  /**
   * Shows the loading screen
   */
  static loaderShow(message = 'Loading...'): void {
    ForgeState.loaderMessage(message);
    ForgeState.processEventListener('on-loader-show', []);
  }

  /**
   * Hides the loading screen
   */
  static loaderHide(): void {
    ForgeState.processEventListener('on-loader-hide', []);
  }

  /**
   * Sets the loading screen message
   */
  static loaderMessage(message: string): void {
    ForgeState.processEventListener('on-loader-message', [message]);
  }

  static async InitializeApp(): Promise<void>{
    return new Promise( (resolve, reject) => {
      if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
        KotOR.ApplicationProfile.directory = KotOR.ApplicationProfile.profile.directory;
      }else{
        const profileHandle = KotOR.ApplicationProfile.profile?.directory_handle;
        if(isUsableDirectoryHandle(profileHandle)){
          KotOR.ApplicationProfile.directoryHandle = profileHandle;
        }else if(isUsableDirectoryHandle(KotOR.ApplicationProfile.directoryHandle)){
          KotOR.ApplicationProfile.profile.directory_handle = KotOR.ApplicationProfile.directoryHandle;
        }else{
          KotOR.ApplicationProfile.directoryHandle = undefined as any;
        }
      }
      console.log('loading game...')
      ForgeState.loaderShow();
      KotOR.GameState.GameKey = KotOR.ApplicationProfile.GameKey;
      ForgeInitializer.AddEventListener('on-loader-message', (message: string) => {
        ForgeState.loaderMessage(message);
      });

      TabProjectExplorerState.WatchProject();

      const finish = async () => {
        await this.initNWScriptParser();
        KotOR.BootTimeline.mark('nwscript parser');
        try{
          KotOR.AudioEngine.GetAudioEngine();
          KotOR.AudioEngine.GAIN_SFX = 0.75;
          KotOR.AudioEngine.GAIN_VO = 0.75;
          KotOR.AudioEngine.GAIN_MUSIC = 0.75;
          KotOR.AudioEngine.GAIN_MOVIE = 0.75;
          KotOR.AudioEngine.GAIN_GUI = 0.75;
        }catch(e){
          console.warn('AudioEngine init failed', e);
        }
        MenuTopState.rebuild();
        AudioPlayerState.AddEventListener("onFloatingMiniPlayerPrefs", () => {
          MenuTopState.rebuild();
        });

        ForgeState.recentFiles = ForgeState.getRecentFiles();
        ForgeState.#recentFilesRead = true;
        ForgeState.recentProjects = ForgeState.getRecentProjects();
        
        if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
          const { get } = await import('idb-keyval');
          for(const proj of ForgeState.recentProjects){
            if(!proj.handle && proj.name){
              const handleKey = `project_handle_${proj.getIdentifier()}`;
              try {
                const handle = await get(handleKey);
                if(isUsableDirectoryHandle(handle) || isProjectDirectoryHandle(handle)){
                  proj.handle = handle;
                }
              } catch(e) {
                console.warn('Failed to restore handle for project:', proj.getDisplayName(), e);
              }
            }
          }
        }
        
        this.processEventListener('onRecentProjectsUpdated', []);
        this.processEventListener('onRecentFilesUpdated', []);

        let restoreOpenTabs: (() => Promise<void>) | undefined;
        if(!ForgeState.#shellInitialized){
          ForgeState.tabManager.clearAllTabs();
          ForgeState.explorerTabManager.clearAllTabs();

          const session = getSessionSettings();
          ForgeState.setExplorerPaneOpen(session.explorerOpenOnLaunch);
          AudioPlayerState.volume = forgeAudioSettings.get().volume;
          AudioPlayerState.loop = forgeAudioSettings.get().loop;
          if (session.showFloatingMiniPlayer) {
            AudioPlayerState.showFloatingMiniPlayer();
          }

          // Reopened once the loading screen is down: every restored tab reads
          // its file straight away, and those reads would hold up the startup ones.
          restoreOpenTabs = async () => {
            const { restored, others } = await ForgeState.recovery.offer();
            const isOf = (t: TabStoreState) => (copy: RecoveryCopy) => copy.id === t.copy
              || (!!copy.file.path && copy.file.path === t.file?.path && copy.tabType === t.type);
            const tabStates: TabStoreState[] = entriesOfGame<TabStoreState>(KotOR.ConfigClient.get('open_tabs', []), KotOR.ApplicationProfile.GameKey)
              // Module editor is project-scoped and must not be restored without a project.
              .filter((t) => t?.type !== 'TabModuleEditorState')
              // Nor are project files: no project is open at launch, so they would open empty.
              .filter((t) => !t?.file?.useProjectFileSystem)
              // Those come back with their changes.
              .filter((t) => !restored.some(isOf(t)))
              // Changes that were turned down don't come back with the tab.
              .filter((t) => !others.some(isOf(t)) || EditorFile.dropStoredEdits(t.file));
            if(shouldRestoreOpenTabs(session.restoreOpenTabs, tabStates)){
              const needsGame = (t: TabStoreState) => !ForgeState.hasGameData && !!t.file?.useGameFileSystem;
              ForgeState.#tabsAwaitingGame = tabStates.filter(needsGame);
              ForgeState.#reopenTabs(tabStates.filter((t) => !needsGame(t)));
            }
            ForgeState.reopenCopies(restored);
            if(!ForgeState.tabManager.tabs.length){
              ForgeState.tabManager.addTab(new TabQuickStartState());
            }
            ForgeState.recovery.projectsWithCopies().then((names) => {
              if(names.length) notifyInfo(`Unsaved changes were kept for ${names.join(', ')}. Open the project to restore them.`);
            });

            const persistOpenTabs = ForgeState.#persistOpenTabs;
            ForgeState.tabManager.removeEventListener('onTabAdded', persistOpenTabs);
            ForgeState.tabManager.removeEventListener('onTabRemoved', persistOpenTabs);
            ForgeState.tabManager.removeEventListener('onTabsReordered', persistOpenTabs);
            ForgeState.tabManager.addEventListener('onTabAdded', persistOpenTabs);
            ForgeState.tabManager.addEventListener('onTabRemoved', persistOpenTabs);
            ForgeState.tabManager.addEventListener('onTabsReordered', persistOpenTabs);

            ForgeState.#tabsRestored = true;
            ForgeState.saveOpenTabsState();
          };

          ForgeState.explorerTabManager.addTab(ForgeState.resourceExplorerTab);
          ForgeState.explorerTabManager.addTab(ForgeState.projectExplorerTab);
          ForgeState.resourceExplorerTab.show();
          ForgeState.#shellInitialized = true;
        }

        if(ForgeState.hasGameData){
          try{
            await TabResourceExplorerState.GenerateResourceList(ForgeState.resourceExplorerTab);
          }catch(e){
            console.warn('GenerateResourceList failed', e);
          }
          KotOR.BootTimeline.mark('resource explorer');
        }else{
          TabResourceExplorerState.Resources.length = 0;
          ForgeState.resourceExplorerTab.reload();
        }
        KotOR.BootTimeline.finish('forge ready');
        ForgeState.loaderHide();
        // Not waited for: it may ask about recovered changes, over the finished window.
        restoreOpenTabs?.().catch((e) => console.error('Failed to restore open tabs', e));
        if(ForgeState.hasGameData){
          ForgeInitializer.StartStreamAudioIndexing();
          ForgeInitializer.ScheduleDeferredData();
        }
        if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.BROWSER){
          ForgeState.listenForLaunchedFiles();
        }
        const perfMonitor = (KotOR.GameState as any)?.PerformanceMonitor;
        if(perfMonitor && typeof perfMonitor.toString === 'function'){
          console.log(perfMonitor.toString());
        }
        resolve();
      };

      ForgeState.hasChitinKey().then(async (hasKey) => {
        const loaded = await ForgeInitializer.Init(KotOR.ApplicationProfile.GameKey, { loadGameData: hasKey });
        ForgeState.setHasGameData(!!loaded);
        await finish();
      }).catch(async (e) => {
        console.error(e);
        await ForgeInitializer.Init(KotOR.ApplicationProfile.GameKey, { loadGameData: false });
        ForgeState.setHasGameData(false);
        await finish();
      });
    });
  }

  static async attachGameData(): Promise<boolean> {
    ForgeState.loaderShow();
    ForgeState.loaderMessage('Loading game data...');
    try{
      const loaded = await ForgeInitializer.LoadGameData();
      ForgeState.setHasGameData(!!loaded);
      if(loaded){
        ForgeState.invalidateGameCatalogCaches();
        await this.initNWScriptParser();
        try{
          await TabResourceExplorerState.GenerateResourceList(ForgeState.resourceExplorerTab);
        }catch(e){
          console.warn('GenerateResourceList failed', e);
        }
        MenuTopState.rebuild();
        ForgeInitializer.StartStreamAudioIndexing();
        ForgeInitializer.ScheduleDeferredData();
        ForgeState.#reopenTabs(ForgeState.#tabsAwaitingGame.splice(0));
        if(ForgeState.#tabsRestored) ForgeState.saveOpenTabsState();
      }
      return !!loaded;
    }catch(e){
      console.error('ForgeState.attachGameData', e);
      ForgeState.setHasGameData(false);
      return false;
    }finally{
      ForgeState.loaderHide();
    }
  }

  static async VerifyGameDirectory(onVerified: Function, onError: Function){
    if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
      if(await ForgeState.hasChitinKey()){
        onVerified();
      }else{
        onError();
      }
    }else{
      if(KotOR.ApplicationProfile.directoryHandle){
        let validated = await KotOR.GameFileSystem.validateDirectoryHandle(KotOR.ApplicationProfile.directoryHandle);
        if(validated && await ForgeState.hasChitinKey()){
          onVerified();
        }else{
          onError();
        }
      }else{
        onError();
      }
    }
  }

  static InitManagers(){
    // ForgeState.tabManager = new EditorTabManager;
    // ForgeState.explorerTabManager = new EditorTabManager;
    // ForgeState.projectExplorerTab = new ProjectExplorerTab;
    // ForgeState.resourceExplorerTab = new ResourceExplorerTab;
  }

  static initNWScriptParser(){
    return new Promise<void>( (resolve) => {
      const registerLanguages = () => {
        try{
          NWScriptLanguageService.initNWScriptLanguage();
          LYTLanguageService.initLYTLanguage();
          TXILanguageService.initTXILanguage();
        }catch(e){
          console.warn('language service init failed', e);
        }
        // Later than the game's own files: whoever lists its constants reads them again.
        this.processEventListener('onScriptNamesReady', []);
        resolve();
      };
      KotOR.ResourceLoader.loadResource(KotOR.ResourceTypes.nss, 'nwscript').then(
        (nss: Uint8Array) => {
          this.nwscript_nss = nss;
          this.nwScriptParser = new NWScriptParser(decodeGameText(this.nwscript_nss));
          registerLanguages();
        }
      ).catch( (e) => {
        console.warn('nwscript.nss not available; script editing continues without engine completions', e);
        this.nwscript_nss = this.nwscript_nss ?? new Uint8Array(0);
        if(!this.nwScriptParser){
          this.nwScriptParser = new NWScriptParser('');
        }
        registerLanguages();
      });
    });
  }

  static getRecentProjects(): RecentProject[] {
    if(Array.isArray(KotOR.ConfigClient.options.recent_projects)){
      // Convert stored objects to RecentProject instances
      KotOR.ConfigClient.options.recent_projects = KotOR.ConfigClient.options.recent_projects
        .filter((proj: any) => proj && (proj.path || proj.handle || proj.name))
        .map((proj: any) => RecentProject.From(proj))
        .slice(0, 10);
    }else{
      KotOR.ConfigClient.options.recent_projects = [];
    }
    return KotOR.ConfigClient.options.recent_projects as RecentProject[];
  }

  static getRecentFiles(): EditorFile[] {
    return entriesOfGame<any>(KotOR.ConfigClient.options.recent_files, KotOR.ApplicationProfile.GameKey)
      .slice(0, MAX_RECENT_FILES)
      // Entries saved by earlier versions hold whole files; toRecentEntry drops them.
      .map((file) => EditorFile.revive({ ...file, trackRecent: false }).toRecentEntry());
  }

  /** The list as it is kept, with the other game's. Both games have files of the same names. */
  static #storeRecentFiles(): void {
    KotOR.ConfigClient.options.recent_files = withEntriesOfGame(
      KotOR.ConfigClient.options.recent_files,
      ForgeState.recentFiles.map((file) => file.toStored()),
      KotOR.ApplicationProfile.GameKey,
    );
  }

  static addRecentFile(file: EditorFile){
    try{
      let file_path = file.toReferenceURI();
      if(file_path){
        // Move it to the front: drop any earlier entry for the same file.
        const index = ForgeState.recentFiles.findIndex((f: EditorFile) => f.toReferenceURI() == file_path);
        if(index >= 0){
          ForgeState.recentFiles.splice(index, 1);
        }

        //Append this file to the beginning of the list
        ForgeState.recentFiles.unshift(file.toRecentEntry());
        ForgeState.recentFiles.splice(MAX_RECENT_FILES);

        this.saveState();

        // A tab saved under a new name reopens under it.
        ForgeState.syncProjectOpenFiles();
        this.processEventListener('onRecentFilesUpdated', [file]);
      }
    }catch(e){
      console.error(e);
    }
  }

  /** Open a recent file as it is on disk now. Says so when it is gone rather than opening it empty. */
  static async openRecentFile(entry: EditorFile): Promise<void> {
    const file = EditorFile.revive({ ...entry.toStored(), trackRecent: false });
    try{
      if(file.useProjectFileSystem && !(ProjectFileSystem.hasRoot() && await ProjectFileSystem.exists(file.path))){
        throw new Error(ProjectFileSystem.hasRoot()
          ? 'It is not in the project that is open.'
          : 'It belongs to a project. Open that project first.');
      }
      await file.readFile();
    }catch(e: any){
      console.error('ForgeState.openRecentFile', e);
      notifyError(`${file.getFilename()} could not be opened. ${e?.message || e}`);
      return;
    }
    file.trackRecent = true;
    FileTypeManager.onOpenResource(file);
  }

  static clearRecentFiles(){
    ForgeState.recentFiles.splice(0, ForgeState.recentFiles.length);
    this.processEventListener('onRecentFilesUpdated', []);
    this.saveState();
  }

  static async clearRecentProjects(){
    ForgeState.recentProjects.splice(0, ForgeState.recentProjects.length);
    KotOR.ConfigClient.options.recent_projects = ForgeState.recentProjects;
    this.processEventListener('onRecentProjectsUpdated', []);
    this.saveState();
  }

  static removeRecentFile(file: EditorFile){
    if(!file) return;
    let file_path = file.toReferenceURI();
    if(file_path){
      const index = ForgeState.recentFiles.findIndex( (f: EditorFile) => {
        return f.toReferenceURI() == file_path;
      })
      if (index >= 0) {
        ForgeState.recentFiles.splice(index, 1);
      }
    }
    this.processEventListener('onRecentFilesUpdated', [file]);
    this.saveState();
  }

  static async addRecentProject(projectPathOrHandle: string | FileSystemDirectoryHandle, handle?: FileSystemDirectoryHandle){
    try{
      let project: RecentProject | null = null;
      const asHandle = isProjectDirectoryHandle(projectPathOrHandle)
        ? projectPathOrHandle
        : (isProjectDirectoryHandle(handle) ? handle : undefined);

      if(asHandle){
        project = new RecentProject({
          handle: asHandle,
          name: asHandle.name,
          virtual: ProjectFileSystem.isVirtual,
        });
      } else if(typeof projectPathOrHandle === 'string' && projectPathOrHandle){
        if(KotOR.ApplicationProfile.ENV == KotOR.ApplicationEnvironment.ELECTRON){
          const normalizedPath = projectPathOrHandle.replace(/\\/g, '/');
          project = new RecentProject({ path: normalizedPath });
        } else {
          project = new RecentProject({
            name: projectPathOrHandle,
            virtual: ProjectFileSystem.isVirtual,
          });
        }
      }

      if(!project) return;

      // Remove if already exists (by identifier)
      await this.removeRecentProject(project);

      // Add to beginning of list
      ForgeState.recentProjects.unshift(project);

      // Limit to 10 most recent
      if(ForgeState.recentProjects.length > 10){
        ForgeState.recentProjects = ForgeState.recentProjects.slice(0, 10);
      }

      const { set } = await import('idb-keyval');
      KotOR.ConfigClient.options.recent_projects = ForgeState.recentProjects.map((proj: RecentProject) => {
        const serialized: any = {
          path: proj.path,
          name: proj.name,
          virtual: !!proj.virtual,
        };
        if(isPersistableDirectoryHandle(proj.handle)){
          const handleKey = `project_handle_${proj.getIdentifier()}`;
          set(handleKey, proj.handle).catch((e) => {
            console.warn('Failed to store handle in IndexedDB:', e);
          });
          serialized.handleKey = handleKey;
        }
        return serialized;
      });

      this.saveState();
      this.processEventListener('onRecentProjectsUpdated', [project]);
    }catch(e){
      console.error('Error adding recent project:', e);
    }
  }

  static async removeRecentProject(projectOrIdentifier: RecentProject | string){
    if(!projectOrIdentifier) return;
    
    let index = -1;
    if(projectOrIdentifier instanceof RecentProject){
      const identifier = projectOrIdentifier.getIdentifier();
      index = ForgeState.recentProjects.findIndex((proj: RecentProject) => {
        return proj.getIdentifier() === identifier;
      });
    } else {
      const normalized = typeof projectOrIdentifier === 'string' 
        ? projectOrIdentifier.replace(/\\/g, '/') 
        : '';
      index = ForgeState.recentProjects.findIndex((proj: RecentProject) => {
        return proj.getIdentifier()?.replace(/\\/g, '/') === normalized;
      });
    }
    
    if(index >= 0){
      const removed = ForgeState.recentProjects[index];
      // Clean up stored handle if it exists
      if(removed.handle){
        const handleKey = `project_handle_${removed.getIdentifier()}`;
        const { del } = await import('idb-keyval');
        del(handleKey).catch((e) => {
          console.warn('Failed to delete handle from IndexedDB:', e);
        });
      }
      ForgeState.recentProjects.splice(index, 1);
      const { set } = await import('idb-keyval');
      KotOR.ConfigClient.options.recent_projects = ForgeState.recentProjects.map((proj: RecentProject) => {
        const serialized: any = {
          path: proj.path,
          name: proj.name,
          virtual: !!proj.virtual,
        };
        if(isPersistableDirectoryHandle(proj.handle)){
          const handleKey = `project_handle_${proj.getIdentifier()}`;
          set(handleKey, proj.handle).catch((e) => {
            console.warn('Failed to store handle in IndexedDB:', e);
          });
          serialized.handleKey = handleKey;
        }
        return serialized;
      });
      this.saveState();
      this.processEventListener('onRecentProjectsUpdated', []);
    }
  }

  /**
   * Save every open editor with unsaved changes. Files opened from the game
   * archives have no file to write back to and ask for a location, so they are
   * skipped unless `includeArchiveFiles` is set (Save All, which the user ran).
   */
  static async saveAllEditorTabs(options: { includeArchiveFiles?: boolean } = {}): Promise<void> {
    const tabs = [...(ForgeState.tabManager?.tabs || [])];
    for(let i = 0; i < tabs.length; i++){
      const tab = tabs[i];
      const file = tab?.file;
      if(!file?.unsaved_changes){
        continue;
      }
      if((file.archive_path || file.archive_path2) && !options.includeArchiveFiles){
        continue;
      }
      try{
        await tab.save();
      }catch(e){
        console.error('ForgeState.saveAllEditorTabs', e);
      }
    }
  }

  static #saveTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Save the configuration. Calls in quick succession (a project restoring its
   * tabs and recent files makes dozens) share one write a moment later, since
   * each write stores the whole configuration. `flushState` writes at once.
   */
  static saveState(){
    if(ForgeState.#saveTimer !== undefined){
      return;
    }
    ForgeState.#saveTimer = setTimeout(() => ForgeState.flushState(), 100);
  }

  /** Write the configuration now, including any save still waiting. */
  static flushState(){
    if(ForgeState.#saveTimer !== undefined){
      clearTimeout(ForgeState.#saveTimer);
      ForgeState.#saveTimer = undefined;
    }
    try{
      if(ForgeState.#recentFilesRead) ForgeState.#storeRecentFiles();
      KotOR.ConfigClient.save(null as any, true); //Save the configuration silently
    }catch(e){
      console.error(e);
    }
  }

  static switchGame(profile: any = {}){
    //TODO

    //check if the new profile is different from the current profile

    //check for open unsaved work

    //save the current forge state

    //switch to the new profile

    //give the use back control of the application
  }

  static async openFile(): Promise<void> {
    const response = await ForgeFileSystem.OpenFile({ multiple: true });
    if(response.paths?.length) await ForgeState.openDiskPaths(response.paths);
    if(response.handles?.length) await ForgeState.openFileHandles(response.handles as FileSystemFileHandle[]);
  }

  /** Desktop app only: open files on disk. A model and its .mdx open together. */
  static async openDiskPaths(paths: string[]): Promise<void> {
    const uri = (path: string) => EditorFile.diskPathToFileURI(path) || path.replace(/\\/g, '/');
    const opened = new Set<string>();
    for(const path of paths){
      const ext = pathParse(path).ext.toLowerCase();
      let main = path;
      let mdx: string | undefined;
      if(ext === 'mdl' || ext === 'mdx'){
        const stem = path.slice(0, -4);
        const other = `${stem}.${ext === 'mdl' ? 'mdx' : 'mdl'}`;
        const pair = paths.find((item) => item.toLowerCase() === other.toLowerCase())
          ?? (await ForgeFileSystem.pathExists(other) ? other : undefined);
        if(pair) [main, mdx] = ext === 'mdl' ? [path, pair] : [pair, path];
      }
      if(opened.has(main.toLowerCase())) continue;
      opened.add(main.toLowerCase());
      const parsed = pathParse(main);
      FileTypeManager.onOpenFile({
        path: uri(main),
        ...(mdx ? { path2: uri(mdx) } : {}),
        filename: parsed.base,
        resref: parsed.name,
        ext: parsed.ext,
      });
    }
  }

  /**
   * Open files the browser gave: picked, dropped, or opened with Forge from
   * the desktop. A model needs its .mdx, and the other way round: the one that
   * is missing is asked for, and without it the file opens alone.
   */
  static async openFileHandles(handles: FileSystemFileHandle[]): Promise<void> {
    const byName = new Map(handles.map((h) => [h.name.toLowerCase(), h]));
    const uri = (handle: FileSystemFileHandle) => EditorFile.referenceURIForSystemVirtualName(handle.name);
    for(const handle of handles){
      const parsed = pathParse(handle.name);
      const ext = String(parsed.ext || '').toLowerCase();
      let main = handle;
      let mdx: FileSystemFileHandle | undefined;
      if(ext === 'mdl' || ext === 'mdx'){
        const otherExt = ext === 'mdl' ? 'mdx' : 'mdl';
        let pair = byName.get(`${parsed.name}.${otherExt}`.toLowerCase());
        if(pair && ext === 'mdx') continue;
        if(!pair){
          notifyInfo(`${handle.name} is half of a model. Choose ${parsed.name}.${otherExt} to open it whole.`);
          [pair] = ((await ForgeFileSystem.OpenFile({ ext: [`.${otherExt}`] })).handles || []) as FileSystemFileHandle[];
        }
        if(pair) [main, mdx] = ext === 'mdl' ? [handle, pair] : [pair, handle];
      }
      const name = pathParse(main.name);
      FileTypeManager.onOpenFile({
        path: uri(main),
        handle: main,
        ...(mdx ? { path2: uri(mdx), handle2: mdx } : {}),
        filename: main.name,
        resref: name.name,
        ext: name.ext,
      });
    }
  }

  /**
   * Files the operating system opened Forge with (double-clicking a KotOR
   * file once KotOR.js is installed as an app). Called once the editor shell
   * is ready; the browser holds the files until a consumer is set.
   */
  static #listeningForLaunchedFiles = false;
  static listenForLaunchedFiles(): void{
    if(ForgeState.#listeningForLaunchedFiles) return;
    const launchQueue = (window as any).launchQueue;
    if(!launchQueue || typeof launchQueue.setConsumer !== 'function') return;
    ForgeState.#listeningForLaunchedFiles = true;
    launchQueue.setConsumer((params: { files?: FileSystemHandle[] }) => {
      const files = (params?.files || []).filter((h): h is FileSystemFileHandle => h?.kind === 'file');
      if(!files.length) return;
      ForgeState.openFileHandles(files).catch((e) => console.error('Failed to open launched files', e));
    });
  }

  /** Copies of edited tabs, for when Forge closes before they are saved. */
  static recovery = new TabRecovery({
    tabs: () => ForgeState.tabManager.tabs,
    game: () => KotOR.ApplicationProfile.GameKey,
    project: () => (ProjectFileSystem.hasRoot() ? {
      name: ProjectFileSystem.rootDirectoryPath
        ? pathParse(ProjectFileSystem.rootDirectoryPath).base
        : ProjectFileSystem.rootDirectoryHandle?.name || 'the project',
      path: ProjectFileSystem.rootDirectoryPath || undefined,
      handle: ProjectFileSystem.rootDirectoryHandle || undefined,
    } : undefined),
  });

  /** Open recovery copies, each still kept until its tab is saved or closed. */
  static reopenCopies(copies: RecoveryCopy[]): void{
    for(const copy of copies){
      try{
        const tab = ForgeState.tabManager.restoreCopy(copy);
        if(tab) ForgeState.recovery.adopt(tab, copy);
      }catch(e){
        console.error('ForgeState.reopenCopies', copy.name, e);
        notifyError(`The unsaved changes to ${copy.name} could not be restored. They are kept for the next start.`);
      }
    }
    if(copies.length) ForgeState.saveOpenTabsState();
  }

  /** Until then the remembered tabs are not on screen yet, so what is there must not replace them. */
  static #tabsRestored = false;

  /**
   * Remembered tabs of game files, while the game folder is not connected (a
   * browser asks for it again after a restart). They open once it is.
   */
  static #tabsAwaitingGame: TabStoreState[] = [];

  static #reopenTabs(states: TabStoreState[]): void{
    let sideTab: ReturnType<typeof ForgeState.tabManager.restoreTabState>;
    for(const state of states){
      const tab = ForgeState.tabManager.restoreTabState(state);
      if(state.side) sideTab = tab;
    }
    if(sideTab) ForgeState.tabManager.splitWith(sideTab);
  }

  static saveOpenTabsState(){
    if(!ForgeState.#tabsRestored) return;
    try{
      const states: TabStoreState[] = ForgeState.tabManager.tabs
        // Module editor is recreated with the project; do not persist it across reloads.
        .filter((state) => state.type !== 'TabModuleEditorState')
        .map( (state): TabStoreState => {
        const f = state.file as EditorFile;
        return {
          type: state.type,
          file: f?.toStored?.({ keepEdits: true }) as unknown as EditorFile,
          side: state === ForgeState.tabManager.sideTab || undefined,
          copy: ForgeState.recovery.idOf(state),
        };
      }).concat(ForgeState.#tabsAwaitingGame);
      KotOR.ConfigClient.options.open_tabs = withEntriesOfGame(KotOR.ConfigClient.options.open_tabs, states, KotOR.ApplicationProfile.GameKey);
      ForgeState.saveState();
    }catch(e){
      console.error(e);
    }
  }

}
(window as any).ForgeState = ForgeState;
(window as any).ProjectFileSystem = ProjectFileSystem;

EditorFile.onChanged = (file) => {
  ForgeState.recovery.fileChanged(file);
  // A remembered tab may hold older edits than the ones just saved.
  if(!file.unsaved_changes && ForgeState.tabManager.tabs.some((tab) => tab.file === file)) ForgeState.saveOpenTabsState();
};
ForgeState.tabManager.addEventListener('onTabRemoved', () => ForgeState.recovery.tabsChanged());
// The last moment a window is sure to get before it is closed or put away.
document.addEventListener('visibilitychange', () => {
  if(document.visibilityState === 'hidden') ForgeState.recovery.flush();
});

// A save still waiting when the page goes away is written straight away.
window.addEventListener('pagehide', () => ForgeState.flushState());

window.addEventListener('beforeunload', (event) => { 
  console.log('Saving Editor Config');
  ForgeState.recovery.flush();
  ForgeState.saveOpenTabsState();
  ForgeState.flushState();
  const dirty = getSessionSettings().confirmCloseUnsaved
    && ForgeState.tabManager.tabs.some((tab) => tab.isClosable && tab.file?.unsaved_changes);
  // An export cut off here leaves a missing or half-filled result behind, so this always asks.
  if (dirty || isExporting()) {
    event.preventDefault();
    event.returnValue = "";
  }
});
