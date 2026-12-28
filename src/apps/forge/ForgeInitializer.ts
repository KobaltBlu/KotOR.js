import * as path from "path";
import * as KotOR from "@apps/forge/KotOR";
import { CacheScope } from "@core/enums/resource/CacheScope";

/**
 * ForgeInitializer class.
 * 
 * Handles the loading of game archives for use later during runtime
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file ForgeInitializer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class ForgeInitializer {

  static currentGame: KotOR.GameEngineType;

  /**
   * Event listeners
   */
  static #eventListeners: Record<string, Function[]> = {};

  /**
   * Add an event listener
   * @param type 
   * @param cb 
   */
  static AddEventListener<T extends string>(type: T, cb: Function): void {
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

  /**
   * Remove an event listener
   * @param type 
   * @param cb 
   */
  static RemoveEventListener<T extends string>(type: T, cb: Function): void {
    if(!Array.isArray(this.#eventListeners[type])){
      this.#eventListeners[type] = [];
    }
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

  /**
   * Process an event listener
   * @param type 
   * @param args 
   */
  static ProcessEventListener<T extends string>(type: T, args: any[] = []): void {
    if(!Array.isArray(this.#eventListeners[type])){
      this.#eventListeners[type] = [];
    }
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

  static SetLoadingMessage(message: string){
    ForgeInitializer.ProcessEventListener('on-loader-message', [message]);
  }

  static async Init(game: KotOR.GameEngineType, options?: { loadGameData?: boolean }): Promise<boolean> {

    KotOR.GameState.GameKey = game;
    KotOR.ResourceLoader.InitCache();
    KotOR.GameState.PerformanceMonitor = KotOR.PerformanceMonitor;

    /**
     * Initialize Managers
     */
    KotOR.GameState.AppearanceManager = KotOR.AppearanceManager;
    KotOR.GameState.AutoPauseManager = KotOR.AutoPauseManager;
    KotOR.GameState.CameraShakeManager = KotOR.CameraShakeManager;
    KotOR.GameState.CharGenManager = KotOR.CharGenManager;
    KotOR.GameState.LevelUpManager = KotOR.LevelUpManager;
    KotOR.GameState.CheatConsoleManager = KotOR.CheatConsoleManager;
    KotOR.GameState.ConfigManager = KotOR.ConfigManager;
    KotOR.GameState.CursorManager = KotOR.CursorManager;
    KotOR.GameState.DialogMessageManager = KotOR.DialogMessageManager;
    KotOR.GameState.FactionManager = KotOR.FactionManager;
    KotOR.GameState.FadeOverlayManager = KotOR.FadeOverlayManager;
    KotOR.GameState.FeedbackMessageManager = KotOR.FeedbackMessageManager;
    KotOR.GameState.GlobalVariableManager = KotOR.GlobalVariableManager;
    KotOR.GameState.InventoryManager = KotOR.InventoryManager;
    KotOR.GameState.JournalManager = KotOR.JournalManager;
    KotOR.GameState.WindManager = KotOR.WindManager;
    KotOR.GameState.GrassManager = KotOR.GrassManager;
    KotOR.GameState.MenuManager = KotOR.MenuManager;
    KotOR.GameState.GameObjectManager = KotOR.GameObjectManager;
    KotOR.GameState.PartyManager = KotOR.PartyManager;
    KotOR.GameState.ResolutionManager = KotOR.ResolutionManager;
    KotOR.GameState.TLKManager = KotOR.TLKManager;
    KotOR.GameState.TwoDAManager = KotOR.TwoDAManager;
    KotOR.GameState.PazaakManager = KotOR.PazaakManager;
    KotOR.GameState.UINotificationManager = KotOR.UINotificationManager;
    KotOR.GameState.GUITimingBarManager = KotOR.GUITimingBarManager;
    KotOR.GameState.GameOverManager = KotOR.GameOverManager;
    KotOR.GameState.CutsceneManager = KotOR.CutsceneManager;
    KotOR.GameState.VideoManager = KotOR.VideoManager;
    KotOR.GameState.LegalScreenManager = KotOR.LegalScreenManager;

    KotOR.GameState.SWRuleSet = KotOR.SWRuleSet;

    KotOR.GameState.Module = KotOR.Module;
    KotOR.GameState.NWScript = KotOR.NWScript;

    KotOR.GameState.TalentObject = KotOR.TalentObject;
    KotOR.GameState.TalentFeat = KotOR.TalentFeat;
    KotOR.GameState.TalentSkill = KotOR.TalentSkill;
    KotOR.GameState.TalentSpell = KotOR.TalentSpell;

    KotOR.GameState.ActionMenuManager = KotOR.ActionMenuManager;
    KotOR.GameState.ActionFactory = KotOR.ActionFactory;
    KotOR.GameState.GameEffectFactory = KotOR.GameEffectFactory;
    KotOR.GameState.GameEventFactory = KotOR.GameEventFactory;
    KotOR.GameState.VideoEffectManager = KotOR.VideoEffectManager;

    ForgeInitializer.currentGame = game;

    KotOR.PerformanceMonitor.start('configclient');
    await KotOR.ConfigClient.Init(KotOR.configClientDefaults);
    KotOR.PerformanceMonitor.stop('configclient');
    KotOR.BootTimeline.mark('forge config');

    if(options?.loadGameData === false){
      return false;
    }

    return ForgeInitializer.LoadGameData();
  }

  /** The game whose files are loaded, once they all are. */
  static #loadedGame: KotOR.GameEngineType|undefined;

  /**
   * Have the game's files loaded for a project that opens. They stay as they
   * are when they already are; only what the last project left in the caches goes.
   */
  static async Ensure(game: KotOR.GameEngineType): Promise<boolean> {
    if(ForgeInitializer.#loadedGame !== game) return ForgeInitializer.Init(game);
    KotOR.GameFolderLoader.clearKeptListings();
    [CacheScope.OVERRIDE, CacheScope.MODULE, CacheScope.PROJECT].forEach((scope) => KotOR.ResourceLoader.ClearCache(scope));
    return true;
  }

  static async LoadGameData(): Promise<boolean> {
    ForgeInitializer.#loadedGame = undefined;
    KotOR.GameFolderLoader.clearKeptListings();
    ForgeInitializer.#streamAudioStarted = false;

    ForgeInitializer.SetLoadingMessage("Loading Keys");
    KotOR.PerformanceMonitor.start('keys');
    const keysLoaded = await KotOR.KEYManager.Load('chitin.key');
    KotOR.PerformanceMonitor.stop('keys');
    if(!keysLoaded){
      return false;
    }
    await ForgeInitializer.tryStep('patch', () => KotOR.GameFolderLoader.loadPatch());
    KotOR.BootTimeline.mark('keys');

    await ForgeInitializer.tryStep('globalcache', async () => {
      await KotOR.ResourceLoader.InitGlobalCache();
    });
    KotOR.BootTimeline.mark('global cache');

    ForgeInitializer.SetLoadingMessage("Loading Game Resources");
    await ForgeInitializer.tryStep('gameresources', async () => {
      await ForgeInitializer.LoadGameResources();
    });
    KotOR.BootTimeline.mark('game resources');

    // The surface materials and colours every walkmesh needs, from the 2DAs just loaded.
    try{
      KotOR.OdysseyWalkMesh.Init();
    }catch(e){
      console.warn('ForgeInitializer: walkmesh materials init failed', e);
    }

    ForgeInitializer.SetLoadingMessage("Loading TLK File");
    await ForgeInitializer.tryStep('tlk', async () => {
      await KotOR.TLKManager.LoadTalkTable(true);
    });
    KotOR.BootTimeline.mark('tlk');

    ForgeInitializer.SetLoadingMessage("Initializing Controls");
    try{
      KotOR.KeyMapper.Init();
      KotOR.GamePad.Init();
      KotOR.GameState.SWRuleSet.Init();
      KotOR.GameState.AppearanceManager.Init();
    }catch(e){
      console.warn('ForgeInitializer: controls/rules init failed', e);
    }

    ForgeInitializer.SetLoadingMessage("Loading INI File");
    await ForgeInitializer.tryStep('ini', async () => {
      if(KotOR.GameState.GameKey == KotOR.GameEngineType.TSL){
        KotOR.GameState.iniConfig = new KotOR.INIConfig('swkotor2.ini', KotOR.INIConfig.defaultConfigs.swKotOR2);
      }else{
        KotOR.GameState.iniConfig = new KotOR.INIConfig('swkotor.ini', KotOR.INIConfig.defaultConfigs.swKotOR);
      }
      await KotOR.GameState.iniConfig.load();
      KotOR.GameState.SWRuleSet.setIniConfig(KotOR.GameState.iniConfig);
      KotOR.GameState.AutoPauseManager.INIConfig = KotOR.GameState.iniConfig;
      KotOR.GameState.AutoPauseManager.Init();
      KotOR.GameState.GlobalVariableManager.Init();
    });
    KotOR.BootTimeline.mark('rules, ini');

    try{
      KotOR.VideoEffectManager.Init2DA(KotOR.TwoDAManager.datatables.get('videoeffects') as any);
    }catch(e){
      console.warn('ForgeInitializer: videoeffects 2DA init failed', e);
    }

    ForgeInitializer.#loadedGame = KotOR.GameState.GameKey;
    return true;
  }

  static #streamAudioStarted = false;

  /**
   * Index the stream audio folders. They are large, and walking them while the
   * archives load only slows the archives down, so this starts once the shell
   * is up. Voice-over lookups wait for it, and the explorer's stream groups
   * reuse the same walk.
   */
  static StartStreamAudioIndexing(): void {
    if(ForgeInitializer.#streamAudioStarted) return;
    ForgeInitializer.#streamAudioStarted = true;
    Promise.all([
      ForgeInitializer.LoadGameAudioResources('StreamMusic'), 
      ForgeInitializer.LoadGameAudioResources('StreamSounds'), 
      ForgeInitializer.LoadGameAudioResources(KotOR.GameState.GameKey != KotOR.GameEngineType.TSL ? 'StreamWaves' : 'StreamVoice'),
    ]).then(() => KotOR.BootTimeline.mark('stream audio indexed'));
  }

  /**
   * Game state no editor reads at startup: the journal, the galaxy map and the
   * save list. Loaded once the browser is idle after the shell is up.
   */
  static ScheduleDeferredData(): Promise<void> {
    return new Promise<void>((resolve) => {
      const run = () => {
        ForgeInitializer.LoadDeferredData().finally(resolve);
      };
      if(typeof (window as any).requestIdleCallback === 'function'){
        (window as any).requestIdleCallback(run, { timeout: 3000 });
      }else{
        setTimeout(run, 1000);
      }
    });
  }

  static async LoadDeferredData(): Promise<void> {
    await Promise.all([
      ForgeInitializer.tryStep('journal', async () => {
        await KotOR.JournalManager.LoadJournal();
      }),
      ForgeInitializer.tryStep('planetary', async () => {
        await KotOR.GameState.Planetary.Init();
      }),
      ForgeInitializer.tryStep('saves', async () => {
        await KotOR.SaveGame.GetSaveGames(true);
      }),
    ]);
    KotOR.BootTimeline.mark('deferred data');
  }

  private static async tryStep(label: string, fn: () => Promise<void>): Promise<void> {
    try{
      await fn();
    }catch(e){
      console.warn(`ForgeInitializer: ${label} failed`, e);
    }
  }

  static async LoadGameResources(){
    ForgeInitializer.SetLoadingMessage("Loading Assets");
    const promises = [
      ForgeInitializer.LoadOverride(), 
      ForgeInitializer.LoadRIMs(), 
      ForgeInitializer.LoadModules(), 
      ForgeInitializer.LoadLips(), 
      ForgeInitializer.Load2DAs(), 
      ForgeInitializer.LoadTexturePacks(), 
    ];
    await Promise.all(promises);
  }

  static async LoadRIMs(){
    if(KotOR.GameState.GameKey == KotOR.GameEngineType.TSL){
      return;
    }
    KotOR.PerformanceMonitor.start('RIMManager.Load');
    try{
      await KotOR.RIMManager.Load();
    }catch(e){
      console.warn('ForgeInitializer.LoadRIMs: Failed to load RIMs', e);
    }
    KotOR.PerformanceMonitor.stop('RIMManager.Load');
  }

  static async LoadLips(){
    KotOR.PerformanceMonitor.start('ForgeInitializer.LoadLips');
    try{
      const data_dir = 'lips';
      const filenames = await KotOR.GameFileSystem.readdir(data_dir);
      const modules = filenames.map(function(file) {
        const filename = file.split(path.sep).pop() as string;
        const args = filename.split('.');
        return {
          ext: args[1].toLowerCase(), 
          name: args[0], 
          filename: filename
        };
      }).filter(function(file_obj){
        return file_obj.ext == 'mod';
      });
      await Promise.all(modules.map(async (module_obj) => {
        const mod = new KotOR.ERFObject(path.join(data_dir, module_obj.filename));
        await mod.load();
        mod.group = 'Lips';
        KotOR.ERFManager.addERF(module_obj.name, mod);
      }));
    }catch(e){
      console.warn('ForgeInitializer.LoadLips: Failed to load lips', e);
    }
    KotOR.PerformanceMonitor.stop('ForgeInitializer.LoadLips');
  }

  static async LoadModules(){
    let data_dir = 'modules';
    KotOR.PerformanceMonitor.start('ForgeInitializer.LoadModules');
    try{
      const filenames = await KotOR.GameFileSystem.readdir(data_dir);
      const modules = filenames.map(function(file) {
        const filename = file.split(path.sep).pop() as string;
        const args = filename.split('.');
        return {
          ext: args[1].toLowerCase(), 
          name: args[0], 
          filename: filename
        };
      }).filter(function(file_obj){
        return file_obj.ext == 'rim' || file_obj.ext == 'mod';
      });

      await Promise.all(modules.map(async (module_obj) => {
        switch(module_obj.ext){
          case 'rim': {
            const rim = new KotOR.RIMObject(path.join(data_dir, module_obj.filename));
            await rim.load();
            rim.group = 'Module';
            KotOR.RIMManager.addRIM(module_obj.name, rim);
            break;
          }
          case 'mod': {
            const mod = new KotOR.ERFObject(path.join(data_dir, module_obj.filename));
            await mod.load();
            mod.group = 'Module';
            KotOR.ERFManager.addERF(module_obj.name, mod);
            break;
          }
          default:
            console.warn('ForgeInitializer.LoadModules: Encountered incorrect filetype');
            console.log(module_obj);
            break;
        }
      }));
    }catch(e){
      console.warn('ForgeInitializer.LoadModules: Failed to load modules');
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop('ForgeInitializer.LoadModules');
  }

  static async Load2DAs(){
    KotOR.PerformanceMonitor.start('ForgeInitializer.Load2DAs');
    try{
      await KotOR.GameState.TwoDAManager.Load2DATables();
    }catch(e){
      console.warn('ForgeInitializer.Load2DAs: Failed to load 2DA tables', e);
    }
    KotOR.PerformanceMonitor.stop('ForgeInitializer.Load2DAs');
  }

  static async LoadTexturePacks(){
    KotOR.PerformanceMonitor.start('ForgeInitializer.LoadTexturePacks');
    const data_dir = 'TexturePacks';
    try{
      const filenames = await KotOR.GameFileSystem.readdir(data_dir)
      const erfs = filenames.map(function(file) {
        const filename = file.split(path.sep).pop() as string;
        const args = filename.split('.');
        return {
          ext: args[1].toLowerCase(), 
          name: args[0], 
          filename: filename
        };
      }).filter(function(file_obj){
        return file_obj.ext == 'erf';
      });

      await Promise.all(erfs.map(async (_erf) => {
        const erf = new KotOR.ERFObject(path.join(data_dir, _erf.filename));
        await erf.load();
        if(erf instanceof KotOR.ERFObject){
          erf.group = 'Textures';
          KotOR.ERFManager.addERF(_erf.name, erf);
        }
      }));
    }catch(e){
      console.warn('ForgeInitializer.LoadTexturePacks: Failed to load texture packs');
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop('ForgeInitializer.LoadTexturePacks');
  }

  static async LoadGameAudioResources( folder: string ){
    KotOR.PerformanceMonitor.start(`ForgeInitializer.LoadGameAudioResources[${folder}]`);
    try{
      // The resource explorer lists these folders next; keep the listing so they're walked once.
      await KotOR.GameFolderLoader.indexStreamAudio(folder, { keepListing: true });
    }catch(e){
      console.warn(`ForgeInitializer.LoadGameAudioResources[${folder}]: Failed to load game audio resources`);
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop(`ForgeInitializer.LoadGameAudioResources[${folder}]`);
  }

  static async LoadOverride(){
    KotOR.PerformanceMonitor.start('ForgeInitializer.LoadOverride');
    try{
      await KotOR.GameFolderLoader.loadOverride();
    }catch(e){
      console.warn('ForgeInitializer.LoadOverride: Failed to load override');
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop('ForgeInitializer.LoadOverride');
  }


}
