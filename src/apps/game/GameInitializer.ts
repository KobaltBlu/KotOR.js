import * as path from "path";
import * as KotOR from "@apps/game/KotOR";
import pLimit from "p-limit";

const fsLimit = pLimit(16);

/** The boot steps that move the loader's progress ring, in the order they run. */
export const GameLoadingSteps = [
  'keys', 'ini', 'game-state', 'game-resources', 'assets', 'journal', 'tlk', 'saves',
] as const;
export type GameLoadingStep = typeof GameLoadingSteps[number];

/**
 * GameInitializer class.
 * 
 * Handles the loading of game archives for use later during runtime
 * 
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 * 
 * @file GameInitializer.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class GameInitializer {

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

  static SetLoadingMessage(message: string, step?: GameLoadingStep){
    GameInitializer.ProcessEventListener('on-loader-message', [message]);
    if(step){
      // The last step stops short of a full ring; the loader closes it when it hides.
      const progress = (GameLoadingSteps.indexOf(step) + 1) / (GameLoadingSteps.length + 1);
      GameInitializer.ProcessEventListener('on-loader-progress', [progress]);
    }
  }

  static async Init(game: KotOR.GameEngineType){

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
    KotOR.GameState.TutorialManager = KotOR.TutorialManager;
    KotOR.GameState.UINotificationManager = KotOR.UINotificationManager;
    KotOR.GameState.StatusSummaryManager = KotOR.StatusSummaryManager;
    KotOR.GameState.GuiTimingBarManager = KotOR.GuiTimingBarManager;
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

    // The game only writes through GameFileSystem, so its read caches stay coherent.
    KotOR.GameFileSystem.browserReadCaching = true;
    await KotOR.CurrentGame.CleanGameInProgressFolder();

    //Keeps the initializer from loading the same game twice if it's already loaded
    if(GameInitializer.currentGame == game){
      return;
    }

    GameInitializer.currentGame = game;

    KotOR.PerformanceMonitor.start('configclient');
    await KotOR.ConfigClient.Init(KotOR.configClientDefaults);
    KotOR.PerformanceMonitor.stop('configclient');
    
    GameInitializer.SetLoadingMessage("Loading Keys", 'keys');
    KotOR.PerformanceMonitor.start('keys');
    const keysLoaded = await KotOR.KEYManager.Load('chitin.key', { lazyBIFs: true });
    KotOR.PerformanceMonitor.stop('keys');
    if(!keysLoaded){
      throw new Error('KEYManager.Load: chitin.key not found');
    }
    KotOR.BootTimeline.mark('keys');

    /**
     * The INI: movie volume, Skip Intro and the other startup options the
     * intro movies need. Everything else loads in LoadGameData, behind them.
     */
    GameInitializer.SetLoadingMessage("Loading INI File", 'ini');
    if(KotOR.GameState.GameKey == KotOR.GameEngineType.TSL){
      KotOR.GameState.iniConfig = new KotOR.INIConfig('swkotor2.ini', KotOR.INIConfig.defaultConfigs.swKotOR2);
    }else{
      KotOR.GameState.iniConfig = new KotOR.INIConfig('swkotor.ini', KotOR.INIConfig.defaultConfigs.swKotOR);
    }
    await KotOR.GameState.iniConfig.load();
    KotOR.applyIniStartupOptions(KotOR.GameState.iniConfig);

    // Playing a movie sets its "shown" bit from movies.2da.
    await KotOR.TwoDAManager.LoadTable('movies');

    // The in-game controls bind their keys when the runtime is created.
    await KotOR.TwoDAManager.LoadTable('keymap');
    KotOR.KeyMapper.Init();
    KotOR.GamePad.Init();
    KotOR.BootTimeline.mark('ini');
  }

  /**
   * Everything the menus and the game need: archives, 2DAs, TLK, rules, saves.
   * Runs behind the intro movies.
   */
  static async LoadGameData(){
    KotOR.PerformanceMonitor.start('globalcache');
    await KotOR.ResourceLoader.InitGlobalCache();
    KotOR.PerformanceMonitor.stop('globalcache');
    KotOR.BootTimeline.mark('global cache');

    GameInitializer.SetLoadingMessage("Loading Game Resources", 'game-resources');
    KotOR.PerformanceMonitor.start('gameresources');
    await GameInitializer.LoadGameResources();
    KotOR.PerformanceMonitor.stop('gameresources');
    KotOR.BootTimeline.mark('game resources');

    /**
     * Initialize Journal
     */
    GameInitializer.SetLoadingMessage("Loading JRL File", 'journal');
    KotOR.PerformanceMonitor.start('journal');
    await KotOR.JournalManager.LoadJournal();
    KotOR.PerformanceMonitor.stop('journal');
    KotOR.BootTimeline.mark('journal');

    /**
     * Initialize TLK
     */
    GameInitializer.SetLoadingMessage("Loading TLK File", 'tlk');
    KotOR.PerformanceMonitor.start('tlk');
    await KotOR.TLKManager.LoadTalkTable(true);
    KotOR.PerformanceMonitor.stop('tlk');
    KotOR.BootTimeline.mark('tlk');

    /**
     * Initialize SWRuleSet
     */
    KotOR.GameState.SWRuleSet.Init();

    /**
     * Initialize AppearanceManager
     */
    KotOR.GameState.AppearanceManager.Init();

    KotOR.GameState.SWRuleSet.setIniConfig(KotOR.GameState.iniConfig);
    KotOR.GameState.AutoPauseManager.INIConfig = KotOR.GameState.iniConfig;

    /**
     * Initialize AutoPauseManager
     */
    KotOR.GameState.AutoPauseManager.Init();

    /**
     * Initialize GLobal Variabled
     */
    KotOR.GameState.GlobalVariableManager.Init();

    /**
     * Initialize Planetary
     */
    await KotOR.GameState.Planetary.Init()

    GameInitializer.SetLoadingMessage("Initializing SaveGame Folder", 'saves');
    /**
     * Initialize SaveGame Folder
     */
    KotOR.PerformanceMonitor.start('SaveGame.GetSaveGames');
    await KotOR.SaveGame.GetSaveGames(true);
    KotOR.PerformanceMonitor.stop('SaveGame.GetSaveGames');

    KotOR.VideoEffectManager.Init2DA(KotOR.TwoDAManager.datatables.get('videoeffects') as any);
    KotOR.GUIListBox.InitTextures();
    KotOR.OdysseyWalkMesh.Init();
    KotOR.BootTimeline.mark('rules, saves');
  }

  static async LoadGameResources(){
    GameInitializer.SetLoadingMessage("Loading Assets", 'assets');
    const promises = [
      GameInitializer.LoadOverride(), 
      GameInitializer.LoadRIMs(), 
      GameInitializer.Load2DAs(), 
      GameInitializer.LoadTexturePacks()
    ];
    await Promise.all(promises);
  }

  /**
   * After boot, when the browser is idle: the stream audio listings (voice-over lookups),
   * the K1 RIMs other than global.rim, and the save info the save/load menu shows.
   */
  static ScheduleDeferredData(){
    const run = () => {
      GameInitializer.LoadDeferredData().catch((e) => console.error(e));
    };
    if(typeof (window as any).requestIdleCallback === 'function'){
      (window as any).requestIdleCallback(run, { timeout: 3000 });
    }else{
      setTimeout(run, 1000);
    }
  }

  static async LoadDeferredData(){
    await Promise.all([
      GameInitializer.LoadGameAudioResources('streammusic'),
      GameInitializer.LoadGameAudioResources('streamsounds'),
      GameInitializer.LoadGameAudioResources(KotOR.GameState.GameKey != KotOR.GameEngineType.TSL ? 'streamwaves' : 'streamvoice'),
      KotOR.RIMManager.LoadRemaining(),
      KotOR.SaveGame.loadAllNFO(),
    ]);
    KotOR.BootTimeline.mark('deferred data');
  }

  static async LoadRIMs(){
    if(KotOR.GameState.GameKey == KotOR.GameEngineType.TSL){
      return;
    }
    KotOR.PerformanceMonitor.start('RIMManager.Load');
    // global.rim now; the rest open in the background once the main menu is up.
    await KotOR.RIMManager.Load(['global']);
    KotOR.PerformanceMonitor.stop('RIMManager.Load');
  }

  static async Load2DAs(){
    KotOR.PerformanceMonitor.start('GameInitializer.Load2DAs');
    await KotOR.GameState.TwoDAManager.Load2DATables();
    KotOR.PerformanceMonitor.stop('GameInitializer.Load2DAs');
  }

  static async LoadTexturePacks(){
    KotOR.PerformanceMonitor.start('GameInitializer.LoadTexturePacks');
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

      const openPack = async (_erf: { name: string, filename: string }) => {
        const erf = new KotOR.ERFObject(path.join(data_dir, _erf.filename));
        await erf.load();
        erf.group = 'Textures';
        return erf;
      };

      // Open the GUI pack and the pack for the current Texture Quality now; the other
      // quality packs open only if the player switches to them.
      const activePack = KotOR.TextureLoaderState.packNameForQuality().toLowerCase();
      const isNeededNow = (name: string) => {
        const lower = name.toLowerCase();
        return lower == activePack || !/^swpc_tex_tp[a-z]$/.test(lower);
      };
      for(const _erf of erfs){
        if(!isNeededNow(_erf.name)){
          KotOR.ERFManager.deferERF(_erf.name, () => openPack(_erf));
        }
      }
      await Promise.all(erfs.filter((_erf) => isNeededNow(_erf.name)).map((_erf) => fsLimit(async () => {
        KotOR.ERFManager.addERF(_erf.name, await openPack(_erf));
      })));
    }catch(e){
      console.warn('GameInitializer.LoadTexturePacks: Failed to load texture packs');
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop('GameInitializer.LoadTexturePacks');
  }

  static async LoadGameAudioResources( folder: string ){
    KotOR.PerformanceMonitor.start(`GameInitializer.LoadGameAudioResources[${folder}]`);
    try{
      const files = await KotOR.GameFileSystem.readdir(folder, {recursive: true})
      for(let i = 0, len = files.length; i < len; i++){
        let f = files[i];
        let _parsed = path.parse(f);
        let ext = _parsed.ext.substr(1,  _parsed.ext.length);

        if(typeof KotOR.ResourceTypes[ext] != 'undefined'){
          KotOR.ResourceLoader.setResource(KotOR.ResourceTypes[ext], _parsed.name.toLowerCase(), {
            inArchive: false,
            file: f,
            resref: _parsed.name,
            resid: KotOR.ResourceTypes[ext],
            ext: ext,
            offset: 0,
            length: 0
          });
        }
      }
    }catch(e){
      console.warn(`GameInitializer.LoadGameAudioResources[${folder}]: Failed to load game audio resources`);
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop(`GameInitializer.LoadGameAudioResources[${folder}]`);
  }

  static async LoadOverride(){
    KotOR.PerformanceMonitor.start('GameInitializer.LoadOverride');
    try{
      const files = await KotOR.GameFileSystem.readdir('Override', {recursive: false});
      const validOverrideFiles = files
        .map(f => {
          const _parsed = path.parse(f);
          const ext = _parsed.ext.substr(1, _parsed.ext.length)?.toLocaleLowerCase();
          return { f, _parsed, resId: KotOR.ResourceTypes[ext] };
        })
        .filter(({ resId }) => typeof resId !== 'undefined');

      // Templates, scripts and 2DAs are looked up synchronously, so read those now.
      // Everything else is only registered and read the first time it's requested.
      const readNow = new Set<number>([...KotOR.ResourceLoader.TemplateTypes, KotOR.ResourceTypes['2da']]);
      for(const { f, _parsed, resId } of validOverrideFiles){
        if(!readNow.has(resId)){
          KotOR.ResourceLoader.registerOverrideFile(resId, _parsed.name, f);
        }
      }
      await Promise.all(validOverrideFiles.filter(({ resId }) => readNow.has(resId)).map(({ f, _parsed, resId }) => fsLimit(async () => {
        const buffer = await KotOR.GameFileSystem.readFile(f);
        if(!buffer || !buffer.length) return;
        KotOR.ResourceLoader.setCache(KotOR.CacheScope.OVERRIDE, resId, _parsed.name.toLocaleLowerCase(), buffer);
      })));
    }catch(e){
      console.warn('GameInitializer.LoadOverride: Failed to load override');
      console.error(e);
    }
    KotOR.PerformanceMonitor.stop('GameInitializer.LoadOverride');
  }

}
