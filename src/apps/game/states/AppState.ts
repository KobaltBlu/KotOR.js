import * as KotOR from "@apps/game/KotOR";
import { Launcher } from "@apps/launcher/context/Launcher";
import { ApplicationEnvironment } from "@core/enums/ApplicationEnvironment";
import { isDesktopShell } from "@core/utility/DesktopShell";
import { GameInitializer } from "@apps/game/GameInitializer";
import { applyProfileSeo } from "@apps/common/seo/applyProfileSeo";
import { buildProfileSeo } from "@apps/common/seo/profileSeo";
import {
  clearGameDirectoryBinding, getGameDirectoryAccess, isUsableDirectoryHandle, persistGameDirectoryBinding, persistGameDirectoryPath,
  resolveRuntimeDirectoryHandle, restoreGameDirectoryHandlesToProfiles,
} from "@core/filesystem/gameDirectoryAccess";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { GameDirectoryAccess, isVirtualGameHandle } from "@core/filesystem/handles/GameHandles";
import { PathDirectory } from "@core/filesystem/adapters/PathDirectory";
import { requestPersistentStorage } from "@core/filesystem/adapters/opfsRuntimeStorage";
import { checkGameFolder, GameFolderProblem, problemForDetection, problemForFolderName } from "@core/filesystem/gameFolderCheck";
import { detectGameFromKey, KotorGame, kotorGameFromKey } from "@core/filesystem/gameDetection";
import { WebAppWindow } from "@core/utility/WebAppWindow";
import { hasUrlFlag, removeUrlFlag } from "@apps/common/url/urlFlag";
import { EULA_VERSION } from "@apps/game/eula";
import { CompatReport, formatCompatReport, runCompatibilityCheck } from "@apps/common/compat/browserCompatibility";

/** `?forget-folder`: forget this game's saved folder and ask for it again. */
const FORGET_FOLDER_FLAG = 'forget-folder';
const STATS_MODE_KEY = 'kotor.statsMode';

/** A folder holding the other game, to be saved under that game before opening it. */
export interface PendingGameSwitch {
  game: KotorGame;
  access: GameDirectoryAccess;
  /** Browser: the install's handle. */
  handle?: FileSystemDirectoryHandle;
  /** Desktop: the install's path. */
  path?: string;
  /** What to call the install, when its folder's own name says little. */
  name?: string;
  /** The folder was saved under this page's game by mistake; forget it here when switching. */
  clearHere?: boolean;
}

/** One of the modals a player may pass through before the game loads. */
export type StartupStep = 'notice' | 'compatibility' | 'folder' | 'begin';

export class AppState {
  /** The startup modals this visit needs, in order; shown as steps in their headers. */
  static startupSteps: StartupStep[] = [];
  static eulaAccepted: boolean = false;
  static directoryLocated: boolean = false;
  /** Startup compatibility check; the compatibility modal shows unless it's "ready". */
  static compatReport: CompatReport | undefined;
  /** The player chose to continue past a "slow" (software WebGPU) result. */
  static compatAcknowledged: boolean = false;
  /** Set once the player pressed BEGIN, which resumes the game's audio. */
  static audioUnlocked: boolean = false;
  /** Why the remembered game folder couldn't be used at startup; the grant modal shows it. */
  static folderProblem: GameFolderProblem | undefined;
  /** The other game's install the player picked (or had saved here), ready to open in that game. */
  static pendingGameSwitch: PendingGameSwitch | undefined;
  static gameKey: KotOR.GameEngineType = KotOR.GameEngineType.KOTOR;
  static appProfile: any;
  static env: ApplicationEnvironment;
  static statsMode: number|undefined = undefined;

  /**
   * getProfile
   * Seeds Profiles.* from built-in launcher definitions when IndexedDB has never seen the launcher
   * (direct navigation to game.html?key=kotor, etc.).
   */
  static async getProfile(){
    const query = new URLSearchParams(window.location.search);
    await KotOR.ConfigClient.Init(KotOR.configClientDefaults);
    await Launcher.InitProfiles();
    // Dedicated IDB keys survive profile merges; Forge already restores these.
    await restoreGameDirectoryHandlesToProfiles();
    const rawKey = query.get("key");
    const gameKeys = ['kotor', 'tsl'];
    const key =
      rawKey && gameKeys.includes(rawKey) ? rawKey : "kotor";
    return Launcher.GetProfileByKey(key);
  }

  /**
   * Handles `?forget-folder`. Runs before the profile is mounted, so the folder
   * is never opened. Only the saved choice goes: the folder, and saves kept in
   * this browser, are left alone.
   */
  static async forgetFolderIfAsked(){
    if(!hasUrlFlag(FORGET_FOLDER_FLAG)) return;
    const profile = AppState.appProfile;
    await clearGameDirectoryBinding(profile.key);
    delete profile.directory;
    delete profile.directory_handle;
    delete profile.directory_access;
    delete profile.directory_name;
    // Finish the write first, so a reload can't bring the folder back. The engine
    // bundle has its own ConfigClient: reload it, or its next save would restore the folder.
    await ConfigClient.save();
    await KotOR.ConfigClient.Init(KotOR.configClientDefaults);
    removeUrlFlag(FORGET_FOLDER_FLAG);
  }

  static #forwardingLoaderEvents = false;

  /**
   * Passes the initializer's loading screen updates on to the loading screen.
   * Runs once at startup so messages sent before the game begins loading still show.
   */
  static forwardLoaderEvents(){
    if(AppState.#forwardingLoaderEvents) return;
    AppState.#forwardingLoaderEvents = true;
    GameInitializer.AddEventListener('on-loader-message', (message: string) => {
      AppState.loaderMessage(message);
    });
    GameInitializer.AddEventListener('on-loader-progress', (progress: number) => {
      AppState.loaderProgress(progress);
    });
    GameInitializer.AddEventListener('on-loader-show', () => {
      AppState.loaderShow();
    });
    GameInitializer.AddEventListener('on-loader-hide', () => {
      AppState.loaderHide();
    });
  }

  /**
   * initApp
   */
  static async initApp(){
    AppState.forwardLoaderEvents();
    if(isDesktopShell()){
      AppState.env = ApplicationEnvironment.ELECTRON;
    }else{
      AppState.env = ApplicationEnvironment.BROWSER;
    }

    AppState.appProfile = await AppState.getProfile();
    if (!AppState.appProfile) {
      throw new Error('Failed to load game profile');
    }
    await AppState.forgetFolderIfAsked();
    KotOR.ApplicationProfile.SetProfile(AppState.appProfile);
    KotOR.ApplicationProfile.InitEnvironment();
    if(AppState.env == ApplicationEnvironment.BROWSER){
      await AppState.mountBrowserDirectory();
    }

    applyProfileSeo(buildProfileSeo(AppState.appProfile, {
      appPath: '/game/',
      profileKey: AppState.appProfile.key || 'kotor',
    }));

    AppState.gameKey = KotOR.ApplicationProfile.GameKey;

    const eulaState: any = Object.assign({}, JSON.parse(window.localStorage.getItem('acceptEULA') as string));
    const gameEULAConfig = Object.assign({
      key: AppState.gameKey,
      version: null,
      date: null,
      accepted: false
    }, eulaState[AppState.gameKey]);
    eulaState[AppState.gameKey] = gameEULAConfig;
    // An older notice version counts as not accepted, so a revised notice is shown again.
    AppState.eulaAccepted = !!gameEULAConfig.accepted && gameEULAConfig.version === EULA_VERSION;
    window.localStorage.setItem('acceptEULA', JSON.stringify(eulaState));

    // Keep the loader up behind the startup modals.
    AppState.loaderShow();

    console.log('gameEULAConfig', gameEULAConfig);
    console.log('eulaState', eulaState);
    const [directoryLocated] = await Promise.all([
      AppState.checkGameDirectory(),
      AppState.runCompatibilityCheck(),
    ]);
    AppState.directoryLocated = directoryLocated;
    AppState.startupSteps = AppState.planStartupSteps();
    AppState.processEventListener('on-ready', [AppState.eulaAccepted]);
    if(AppState.eulaAccepted && !AppState.needsCompatModal() && !AppState.shouldDeferForAudioUnlock()){
      await AppState.loadGameDirectory();
    }
  }

  /**
   * The startup modals this visit will show, in order. BEGIN only counts when
   * nothing comes before it: any earlier modal's button is the click that
   * unlocks audio.
   */
  static planStartupSteps(): StartupStep[] {
    const steps: StartupStep[] = [];
    if(!AppState.eulaAccepted) steps.push('notice');
    if(AppState.needsCompatModal()) steps.push('compatibility');
    if(!AppState.directoryLocated) steps.push('folder');
    if(!steps.length && AppState.shouldDeferForAudioUnlock()) steps.push('begin');
    return steps;
  }

  /**
   * Where a startup modal sits in this visit's steps. A modal that wasn't
   * planned (a browser that still wants a click after the notice) joins the end.
   */
  static startupStepPosition(step: StartupStep): { steps: StartupStep[]; index: number } {
    if(!AppState.startupSteps.includes(step)){
      AppState.startupSteps = [...AppState.startupSteps, step];
    }
    return { steps: AppState.startupSteps, index: AppState.startupSteps.indexOf(step) };
  }

  /**
   * Run the browser compatibility check and log its report for bug reports.
   */
  static async runCompatibilityCheck(){
    try{
      AppState.compatReport = await runCompatibilityCheck({
        desktopApp: AppState.env == ApplicationEnvironment.ELECTRON,
        appVersion: (KotOR as any).VERSION || process.env.VERSION,
        gameKey: String(AppState.gameKey),
      });
      const log = AppState.compatReport.verdict === 'ready' ? console.info : console.warn;
      log(formatCompatReport(AppState.compatReport));
    }catch(e){
      // A broken check must never stop the game from starting.
      console.error('Compatibility check failed', e);
      AppState.compatReport = undefined;
    }
  }

  /**
   * True while a compatibility problem is waiting for the player to see it.
   */
  static needsCompatModal(): boolean {
    const report = AppState.compatReport;
    if(!report || AppState.compatAcknowledged) return false;
    return report.verdict !== 'ready' || AppState.needsGpuWarning();
  }

  /** localStorage key for the GPUs the player chose to keep using. */
  static readonly GPU_DISMISSED_KEY = 'compatGpuDismissed';

  /** What identifies this GPU for the once-per-GPU warning. */
  static gpuDismissKey(): string | undefined {
    const gpu = AppState.compatReport?.gpu;
    return gpu?.renderer || gpu?.model || [gpu?.vendor, gpu?.architecture].filter(Boolean).join(' ') || undefined;
  }

  /**
   * The game is on integrated graphics and the player hasn't said to keep
   * using this GPU. A different GPU later warns again.
   */
  static needsGpuWarning(): boolean {
    if(!AppState.compatReport?.integratedGpu) return false;
    const key = AppState.gpuDismissKey();
    if(!key) return true;
    try{
      const dismissed: string[] = JSON.parse(window.localStorage.getItem(AppState.GPU_DISMISSED_KEY) || '[]');
      return !dismissed.includes(key);
    }catch{
      return true;
    }
  }

  /**
   * The player chose to continue past a "slow" result or the integrated-GPU
   * warning. Continuing past the GPU warning silences it for this GPU.
   */
  static async acknowledgeCompat(){
    if(AppState.compatReport?.verdict === 'unsupported') return;
    AppState.compatAcknowledged = true;
    const key = AppState.gpuDismissKey();
    if(AppState.compatReport?.integratedGpu && key){
      try{
        const dismissed: string[] = JSON.parse(window.localStorage.getItem(AppState.GPU_DISMISSED_KEY) || '[]');
        if(!dismissed.includes(key)) dismissed.push(key);
        window.localStorage.setItem(AppState.GPU_DISMISSED_KEY, JSON.stringify(dismissed));
      }catch{ /* storage blocked: the warning just shows again next time */ }
    }
    if(AppState.shouldDeferForAudioUnlock()){
      AppState.processEventListener('on-preload', []);
      return;
    }
    await AppState.loadGameDirectory();
    AppState.processEventListener('on-preload', []);
  }

  /**
   * Returns true when the browser needs a user gesture before loading can start.
   */
  static shouldDeferForAudioUnlock(): boolean {
    return AppState.directoryLocated && AppState.needsBrowserAudioUnlock();
  }

  /**
   * Probe whether the browser will block audio until the user interacts.
   */
  static needsBrowserAudioUnlock(): boolean {
    if(AppState.env !== ApplicationEnvironment.BROWSER){
      return false;
    }
    // Firefox reports every new AudioContext as suspended, even after a click,
    // so the probe below would ask again forever once BEGIN was pressed.
    if(AppState.audioUnlocked){
      return false;
    }
    try {
      const AudioContextCtor = window.AudioContext || (window as any).webkitAudioContext;
      if(!AudioContextCtor){
        return false;
      }
      const probe = new AudioContextCtor();
      const suspended = probe.state === 'suspended';
      void probe.close();
      return suspended;
    }catch{
      return false;
    }
  }

  /**
   * acceptEULA
   */
  static async acceptEULA(){
    AppState.eulaAccepted = true;
    if(AppState.needsCompatModal() || AppState.shouldDeferForAudioUnlock()){
      AppState.processEventListener('on-preload', []);
      return;
    }
    await AppState.loadGameDirectory();
    AppState.processEventListener('on-preload', []);
  }

  /**
   * beginAfterAudioUnlock
   */
  static async beginAfterAudioUnlock(){
    AppState.audioUnlocked = true;
    await AppState.unlockBrowserAudio();
    await AppState.loadGameDirectory();
    AppState.processEventListener('on-preload', []);
  }

  static async unlockBrowserAudio(){
    if(AppState.env !== ApplicationEnvironment.BROWSER){
      return;
    }
    const audioCtx = KotOR.AudioEngine.GetAudioEngine().audioCtx;
    if(audioCtx.state === 'suspended'){
      await audioCtx.resume();
    }
  }

  /**
   * loadGameDirectory
   * - Used for Electron and Browser
   */
  static async loadGameDirectory(){
    AppState.loaderShow();
    GameInitializer.SetLoadingMessage('Locating Game Directory...');
  
    if(AppState.env == ApplicationEnvironment.ELECTRON){
      // Nothing bound yet (first run): fall through to the grant modal quietly.
      if(KotOR.ApplicationProfile.directory){
        if(await KotOR.GameFileSystem.exists('chitin.key')){
          if(!(await AppState.boundFolderIsThisGame())){
            AppState.directoryLocated = false;
            AppState.processEventListener('on-preload', []);
            return;
          }
          AppState.directoryLocated = true;
          AppState.processEventListener('on-preload', []);
          AppState.beginGame();
          return;
        }
        // Shown in the grant modal instead of an alert.
        AppState.folderProblem = { kind: 'unavailable', folder: String(KotOR.ApplicationProfile.directory).split(/[\\/]/).filter(Boolean).pop() };
      }
    }else{
      if(KotOR.ApplicationProfile.directoryHandle){
        const validated = await AppState.validateDirectoryHandle(KotOR.ApplicationProfile.directoryHandle);
        if(validated && await KotOR.GameFileSystem.exists('chitin.key')){
          if(!(await AppState.boundFolderIsThisGame())){
            AppState.directoryLocated = false;
            AppState.processEventListener('on-preload', []);
            return;
          }
          AppState.directoryLocated = true;
          AppState.processEventListener('on-preload', []);
          AppState.beginGame();
          return;
        }
        // Without permission (lapsed since last visit) the grant modal offers to reconnect.
        // With permission, the folder was moved, deleted or emptied since last time.
        if(validated){
          AppState.folderProblem = {
            kind: 'unavailable',
            folder: AppState.appProfile?.directory_name || KotOR.ApplicationProfile.directoryHandle?.name,
          };
        }
      }
    }
    AppState.directoryLocated = false;
    AppState.processEventListener('on-preload', []);
  }

  /**
   * checkGameDirectory
   * - Used for Electron and Browser
   */
  static async checkGameDirectory(){
    if(AppState.env == ApplicationEnvironment.ELECTRON){
      if(await KotOR.GameFileSystem.exists('chitin.key')){
        return AppState.boundFolderIsThisGame();
      }
    }else{
      if(KotOR.ApplicationProfile.directoryHandle){
        const validated = await AppState.validateDirectoryHandle(KotOR.ApplicationProfile.directoryHandle);
        if(validated && await KotOR.GameFileSystem.exists('chitin.key')){
          return AppState.boundFolderIsThisGame();
        }
      }
    }
    return false;
  }

  /** This page's game: 'kotor' or 'tsl'. */
  static pageGame(): KotorGame {
    return kotorGameFromKey(AppState.appProfile?.key);
  }

  /**
   * Whether the saved folder (already bound) holds this page's game. If not,
   * the grant modal gets the reason, and for the other game a way to open it
   * there. Folders saved before detection existed are caught here.
   */
  static async boundFolderIsThisGame(): Promise<boolean> {
    let bytes: Uint8Array;
    try{
      bytes = await KotOR.GameFileSystem.readFile('chitin.key');
    }catch(e){
      console.warn('AppState: could not read chitin.key to check the game', e);
      return true;
    }
    const detection = detectGameFromKey(bytes);
    const desktop = AppState.env == ApplicationEnvironment.ELECTRON;
    const folder = desktop
      ? String(KotOR.ApplicationProfile.directory || '').split(/[\\/]/).filter(Boolean).pop() || ''
      : String(AppState.appProfile?.directory_name || KotOR.ApplicationProfile.directoryHandle?.name || '');
    const problem = problemForDetection(detection, AppState.pageGame(), folder);
    if(!problem) return true;
    console.warn(`AppState: the saved game folder "${folder}" doesn't hold this game (${detection.game})`);
    AppState.folderProblem = problem;
    if(problem.kind === 'other-game'){
      AppState.pendingGameSwitch = desktop
        ? { game: problem.game, access: 'readwrite', path: KotOR.ApplicationProfile.directory, clearHere: true }
        : isUsableDirectoryHandle(AppState.appProfile?.directory_handle)
          ? { game: problem.game, access: AppState.directoryAccess(), handle: AppState.appProfile.directory_handle, name: folder, clearHere: true }
          : undefined;
    }
    return false;
  }

  /**
   * Save the pending folder under the other game and open that game. The
   * engine fixes its game at boot, so this reloads the page with the other key.
   */
  static async switchToOtherGame(){
    const target = AppState.pendingGameSwitch;
    if(!target) return;
    KotOR.EventManager.FireEvent('grant-access.switch-game');
    if(target.clearHere){
      await clearGameDirectoryBinding(AppState.appProfile.key);
    }
    if(target.path){
      persistGameDirectoryPath(target.game, target.path);
    }else if(target.handle){
      await persistGameDirectoryBinding(target.game, target.access, target.handle, target.name);
    }
    // The settings write is async; finish it before the page goes away. Not through
    // KotOR.ConfigClient: that is the engine bundle's own copy, without this change.
    await ConfigClient.save();
    const url = new URL(window.location.href);
    url.searchParams.set('key', target.game);
    window.location.assign(url.toString());
  }

  /**
   * Sets how far the loading screen's progress ring is filled (0 to 1),
   * or null while the amount of work left isn't known.
   */
  static loaderProgress(progress: number|null): void {
    AppState.processEventListener('on-loader-progress', [progress]);
  }

  /**
   * Shows the loading screen
   */
  static loaderShow(){
    AppState.processEventListener('on-loader-show', []);
  }

  /**
   * Hides the loading screen
   */
  static loaderHide(){
    AppState.processEventListener('on-loader-hide', []);
  }

  /**
   * Sets the loading screen message
   */
  static loaderMessage(message: string): void {
    AppState.processEventListener('on-loader-message', [message]);
  }

  /**
   * beginGame
   */
  static async beginGame(){
    KotOR.ApplicationProfile.ENV = AppState.env;
    if(AppState.env == ApplicationEnvironment.ELECTRON){
      KotOR.ApplicationProfile.directory = AppState.appProfile.directory;
    }else{
      if(!isUsableDirectoryHandle(KotOR.ApplicationProfile.directoryHandle)){
        await AppState.mountBrowserDirectory();
      }
      if(AppState.directoryAccess() === 'readonly' && !(await AppState.acquireRuntimeLock())){
        AppState.loaderHide();
        alert('KotOR.js is already running in another tab. Close it there, then reload this tab.');
        return;
      }
    }
    KotOR.BootTimeline.reset();
    KotOR.BootTimeline.mark('loading game');
    console.log('loading game...');
    AppState.loaderShow();
    KotOR.GameState.GameKey = AppState.gameKey;
    KotOR.TextureLoader.GameKey = KotOR.GameState.GameKey;
    await GameInitializer.Init(AppState.gameKey);

    console.log('loaded')
    KotOR.GameState.setDOMElement(document.getElementById('renderer-container') as HTMLElement);

    window.addEventListener('blur', (e) => {
      KotOR.AudioEngine.OnWindowFocusChange(false);
      KotOR.onWindowFocusChange(false);
    });

    window.addEventListener('focus', (e) => {
      KotOR.AudioEngine.OnWindowFocusChange(true);
      KotOR.onWindowFocusChange(true);
    });

    AppState.processEventListener('on-game-loaded', []);
    
    GameInitializer.SetLoadingMessage('Initializing Game State', 'game-state');
    // Resolves once the intro movies are playing; the data loads behind them.
    await KotOR.GameState.Init(() => GameInitializer.LoadGameData());
    // Things the main menu doesn't need: load them once boot has settled.
    KotOR.GameState.bootReady.then(() => GameInitializer.ScheduleDeferredData());
    document.body.append(KotOR.GameState.stats.domElement);
    AppState.statsMode = AppState.loadStatsMode();
    AppState.applyStatsMode();
    console.log('init complete');
    AppState.loaderHide();
  }

  /**
   * attachDirectoryPath
   * - Used for Electron
   */
  static async attachDirectoryPath(path: string): Promise<GameFolderProblem | undefined> {
    if(!path) return problemForFolderName('');
    // Checked before saving, and searched like a browser pick: the folder above
    // the install and a Mac .app both work.
    const check = await checkGameFolder(new PathDirectory(path), AppState.pageGame());
    if(check.problem){
      AppState.pendingGameSwitch = check.problem.kind === 'other-game' && check.otherGameRoot
        ? { game: check.problem.game, access: 'readwrite', path: check.otherGameRoot.path }
        : undefined;
      return check.problem;
    }
    const root = check.root.path;
    KotOR.ApplicationProfile.directory = root;
    AppState.pendingGameSwitch = undefined;
    persistGameDirectoryPath(AppState.appProfile.key, root);
    AppState.appProfile.directory = root;
    AppState.directoryLocated = true;
    AppState.folderProblem = undefined;
    await AppState.loadGameDirectory();
    return undefined;
  }

  /**
   * attachDirectoryHandle
   * - Used for Browser
   * Returns what's wrong with the folder, or undefined once it is in use.
   */
  static async attachDirectoryHandle(picked: FileSystemDirectoryHandle, access: GameDirectoryAccess = 'readwrite'): Promise<GameFolderProblem | undefined> {
    // Check for chitin.key before saving, so a wrong folder is never persisted.
    // A pick above the install, or a Mac .app, resolves to the install inside it.
    // A folder holding both games resolves to this page's game; the other game's install can be opened there.
    const check = await checkGameFolder(picked as any, AppState.pageGame());
    AppState.pendingGameSwitch = check.problem?.kind === 'other-game' && check.otherGameRoot
      ? { game: check.problem.game, access, handle: check.otherGameRoot as unknown as FileSystemDirectoryHandle, name: isVirtualGameHandle(picked) ? picked.name : check.otherGameName }
      : undefined;
    if(check.problem) return check.problem;
    const handle = check.root as unknown as FileSystemDirectoryHandle;
    // Firefox and Safari ask for the folder again each session, so remember the one that was picked.
    const name = isVirtualGameHandle(picked) ? picked.name : check.name;
    const previous = KotOR.ApplicationProfile.directoryHandle;
    let runtime: FileSystemDirectoryHandle | undefined;
    try{
      runtime = await resolveRuntimeDirectoryHandle(handle, access, AppState.appProfile.key);
    }catch(e){
      console.error(e);
      return { kind: 'storage' };
    }
    KotOR.GameFileSystem.bindRootDirectory(runtime);
    if(!(await KotOR.GameFileSystem.exists('chitin.key'))){
      KotOR.GameFileSystem.bindRootDirectory(previous);
      return problemForFolderName(handle.name);
    }
    AppState.folderProblem = undefined;
    AppState.appProfile.directory_access = access;
    AppState.appProfile.directory_name = name;
    if(isVirtualGameHandle(handle)){
      delete AppState.appProfile.directory_handle;
    }else{
      AppState.appProfile.directory_handle = handle;
    }
    await persistGameDirectoryBinding(AppState.appProfile.key, access, handle, name);
    if(access === 'readonly'){
      // Saves live in site storage in this mode; ask the browser to keep it.
      void requestPersistentStorage();
    }
    AppState.directoryLocated = true;
    if(AppState.shouldDeferForAudioUnlock()){
      AppState.processEventListener('on-preload', []);
      return undefined;
    }
    await AppState.loadGameDirectory();
    return undefined;
  }

  /**
   * validateDirectoryHandle
   * - Used for Browser
   * Queries before requesting: requestPermission needs a user gesture, so on
   * page load it only succeeds when access is already granted.
   */
  static async validateDirectoryHandle(handle: FileSystemDirectoryHandle){
    return KotOR.GameFileSystem.validateDirectoryHandle(handle);
  }

  /** How this profile uses its game folder: read-write, or read-only with saves in site storage. */
  static directoryAccess(): GameDirectoryAccess {
    return getGameDirectoryAccess(AppState.appProfile);
  }

  /**
   * Bind the game file system to the profile's stored folder. In read-only
   * mode the folder is wrapped so writes land in site storage. A Firefox or
   * Safari pick isn't stored, so after a reload nothing is bound and the grant
   * modal asks for the folder again.
   */
  static async mountBrowserDirectory(handle: FileSystemDirectoryHandle | undefined = AppState.appProfile?.directory_handle){
    let runtime: FileSystemDirectoryHandle | undefined;
    try{
      runtime = await resolveRuntimeDirectoryHandle(handle, AppState.directoryAccess(), AppState.appProfile?.key);
    }catch(e){
      console.error('AppState.mountBrowserDirectory', e);
      runtime = undefined;
    }
    KotOR.GameFileSystem.bindRootDirectory(runtime);
    return runtime;
  }

  /**
   * Read-only mode keeps one `gameinprogress/` in site storage per game, so two
   * tabs would overwrite each other's state. Hold a lock for the tab's lifetime.
   */
  static async acquireRuntimeLock(): Promise<boolean> {
    const locks = (navigator as any)?.locks;
    if(!locks?.request) return true;
    const name = `kotorjs-runtime-${String(AppState.appProfile?.key || 'kotor').toLowerCase()}`;
    return await new Promise<boolean>((resolve) => {
      locks.request(name, { ifAvailable: true }, (lock: unknown) => {
        if(!lock){
          resolve(false);
          return;
        }
        resolve(true);
        // Never settles: the lock is held until the tab closes.
        return new Promise(() => {});
      }).catch(() => resolve(true));
    });
  }

  /**
   * quit
   * window.close() only works in Electron or in a tab opened by script, so the
   * browser falls back to the launcher.
   */
  static quit(){
    if(AppState.env == ApplicationEnvironment.BROWSER){
      if(!WebAppWindow.exit()) WebAppWindow.returnToLauncher();
      return;
    }
    window.close();
  }

  static consoleCommand(command: string){
    console.log('consoleCommand', command);
    KotOR.GameState.CheatConsoleManager.processCommand(command);
  }

  static loadStatsMode(): number|undefined {
    try{
      const v = localStorage.getItem(STATS_MODE_KEY);
      if(v === null || v === ''){ return undefined; }
      const n = parseInt(v, 10);
      if(n === 0 || n === 1 || n === 2){ return n; }
    }catch{ /* ignore */ }
    return undefined;
  }

  static saveStatsMode(mode: number|undefined){
    try{
      if(mode === undefined){
        localStorage.removeItem(STATS_MODE_KEY);
      }else{
        localStorage.setItem(STATS_MODE_KEY, String(mode));
      }
    }catch{ /* ignore */ }
  }

  static applyStatsMode(){
    if(!KotOR.GameState.stats){ return; }
    KotOR.GameState.stats.showPanel(AppState.statsMode as any);
  }

  static togglePerformanceMonitor(){
    let mode: number|undefined = AppState.statsMode;
    if(mode == undefined){
      mode = 0;
    }else{
      mode++;
    }
    if(mode > 2){
      mode = undefined;
    }
    AppState.statsMode = mode;
    AppState.saveStatsMode(mode);
    AppState.applyStatsMode();
  }

  static toggleDebugger(){
    KotOR.GameState.Debugger.toggle();
  }

  static reloadLastSave(){
    KotOR.SaveGame.lastLoaded()?.load();
  }

  /**
   * Event Listeners
   */

  static #eventListeners: any = {};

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

}
