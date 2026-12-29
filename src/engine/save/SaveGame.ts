import { askHostToSave, isLeftToHost, shareSave } from "@engine/multiplayer/multiplayerRole";
import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { loadGuestHeroes, saveGuestHeroes } from "@engine/multiplayer/hero/guestHeroes";
import { storyParty } from "@engine/multiplayer/hero/storyParty";
import { rememberTitleScreen } from "@engine/games/tsl/titleScreen";
import * as path from "path";
import { findLastLoadedSave, lastLoadedSaveKey } from "@engine/save/lastLoadedSave";
import { GFFObject } from "@core/resource/GFFObject";
import { TextureLoader } from "@engine/loaders";
import { OdysseyTexture } from "@engine/render/odyssey/OdysseyTexture";
import { CurrentGame } from "@engine/save/CurrentGame";
import { GFFField } from "@core/resource/GFFField";
import { GameState } from "@engine/runtime/GameState";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ERFObject } from "@core/resource/ERFObject";
import { BinaryReader } from "@core/binary/BinaryReader";
import { Utility } from "@core/utility/Utility";
import EngineLocation from "@engine/runtime/EngineLocation";
import { GameFileSystem, isMissingPathError } from "@core/filesystem/GameFileSystem";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { exists } from "fs";
import { AudioEngine } from "@engine/audio/AudioEngine";
import { SoundMode } from "@core/enums/audio/SoundMode";
import { SaveLoadAudit } from "@engine/save/SaveLoadAudit";
import { GameEngineType } from "@core/enums/engine/GameEngineType";
import { ModuleSaveTable } from "@engine/save/ModuleSaveTable";
import { SaveSpace } from "@engine/save/SaveSpace";
import { isSaving, saveAlone, whenSaved } from "@engine/save/saveInProgress";
import { isDialogGameModded } from "@engine/managers/cutscene/dialogCamera";
import { ConfigClient } from "@core/filesystem/ConfigClient";
import { saveTimeAt, saveTimeFromTicks, saveTimeToTicks } from "@engine/save/saveTime";
import { formatTlkWithCustoms, tlkText } from "@engine/world/tlkTokens";
import { ModuleLoadCoordinator } from '@engine/runtime/ModuleLoadCoordinator';
import { GameplayCapture } from '@engine/render/GameplayCapture';

const TLK_AUTO_SAVE = 1593;
const TLK_QUICK_SAVE = 47991;
/** " - <CUSTOM0>H <CUSTOM1>M" */
const TLK_SAVE_TIME_PLAYED = 48205;
/** "Game <CUSTOM0> - <CUSTOM1>h <CUSTOM2>m", then the name on its own line. */
const TLK_SAVE_ROW = 48519;
/** A save that never recorded a name. */
const OLD_SAVE_NAME = 'Old Save Game';

/** The title music starts a slow fade, and is cut off part of the way through it. */
const MENU_MUSIC_FADE_SECONDS = 2.5;
const MENU_MUSIC_WAIT_MS = 750;

async function fadeMenuMusic(): Promise<void> {
  const music = AudioEngine.GetAudioEngine().areaMusicDayAudioEmitter;
  void music.fadeOutAndStop(MENU_MUSIC_FADE_SECONDS);
  await new Promise((resolve) => setTimeout(resolve, MENU_MUSIC_WAIT_MS));
  music.stop(false);
}

/** What the module-enter PC autosave records about the transition it interrupts. */
export interface PCAutoSaveTransition {
  waypoint?: string | null;
  movies?: string[];
}

/** AUTOSAVEPARAMS as read back from a PC autosave's NFO. */
export interface PCAutoSaveParams {
  waypoint: string;
  movies: string[];
  pauseDay: number;
  pauseTime: number;
  /** What the Status Summary was still waiting to show. */
  statusSummary?: GFFStruct;
}

/**
 * SaveGame class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file SaveGame.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class SaveGame {
  /** The folder name of the save game (e.g., "000001 - AUTOSAVE") */
  folderName: string;
  /** Whether the save game has been fully loaded */
  isLoaded: boolean;
  /** The name of the area where the save was created */
  AREANAME: string;
  /** The last module that was loaded when the save was created */
  LASTMODULE: string;
  /** The custom name assigned to the save game */
  SAVEGAMENAME: string;
  /** TSL: the number the save list shows; 0 when the save has none */
  SAVENUMBER = 0;
  /** The total time played in seconds */
  TIMEPLAYED: number;
  /**
   * TSL: the player's clock when the save was made, read with the getUTC
   * methods (see saveTime.ts); undefined when none was recorded.
   */
  TIMESTAMP: Date | undefined;
  /** Gameplay hint value (unused in most cases) */
  GAMEPLAYHINT: number;
  /** Story hint value (K1 NFO STORYHINT) */
  STORYHINT: number;
  /** TSL NFO STORYHINT0..9 */
  STORYHINTS: number[] = [0,0,0,0,0,0,0,0,0,0];
  /** The thumbnail texture for the save game */
  thumbnail: OdysseyTexture;
  /** The Player Information File Object containing player template data */
  pifo: GFFObject;
  /** The save game metadata object */
  savenfo: GFFObject;
  /** The player character data object */
  pc: GFFObject;
  /** Whether cheats were used in this save game */
  CHEATUSED: boolean;
  /** TSL: whether the save was made with override files in use */
  MODDED = false;
  /** Live content string 1 (unused in most cases) */
  LIVE1: string;
  /** Live content string 2 (unused in most cases) */
  LIVE2: string;
  /** Live content string 3 (unused in most cases) */
  LIVE3: string;
  /** Live content string 4 (unused in most cases) */
  LIVE4: string;
  /** Live content string 5 (unused in most cases) */
  LIVE5: string;
  /** Live content string 6 (unused in most cases) */
  LIVE6: string;
  /** Live content data (unused in most cases) */
  LIVECONTENT: any;
  /** Portrait resource reference for party member 0 */
  PORTRAIT0: string;
  /** Portrait resource reference for party member 1 */
  PORTRAIT1: string;
  /** Portrait resource reference for party member 2 */
  PORTRAIT2: string;
  /** The global variables object */
  globalVars: GFFObject;
  /** The inventory data object */
  inventory: GFFObject;
  /** The full directory path to the save game folder */
  directory: string;
  /** Read-only folder access: this save is in the install folder, so it can be loaded but not deleted. */
  readOnly: boolean = false;
  /** The player character name */
  PCNAME: string;
  /** Whether this is a new save game being created */
  isNewSave = false;
  /** NFO PCAUTOSAVE: written by the module-enter autosave, which carries no Screen.tga. */
  PCAUTOSAVE = false;
  /** NFO REBOOTAUTOSAVE: shown like a PC autosave. */
  REBOOTAUTOSAVE = false;
  /** NFO SCREENSHOT: the load screen image a PC autosave shows instead of Screen.tga. */
  SCREENSHOT = '';
  

  /** Array of all loaded save games */
  static saves: SaveGame[] = [];

  /** The save loaded last, while it still exists. */
  static lastLoaded(): SaveGame | undefined {
    return findLastLoadedSave(SaveGame.saves, localStorage.getItem(lastLoadedSaveKey(GameState.GameKey)));
  }

  /** Base directory where save games are stored */
  static base_directory: string = 'Saves';

  /** Regular expression to validate save game folder names */
  static FolderRegexValidator: RegExp = /^(\d+) - (Game\d+)$|^(000000) - (QUICKSAVE)$|^(000001) - (AUTOSAVE)$/;
  /** Regular expression to match valid save game folder name patterns */
  static FolderNameRegex: RegExp = /^(\d+) - (QUICKSAVE|AUTOSAVE|Game\d+)$/;
  /** The next available save ID for new saves */
  static NEXT_SAVE_ID: number = 1;
  /** The ERF object containing the save game data */
  SAVEGAME: ERFObject;
  //NEXT_SAVE_ID - 0 QUICKSAVE
  //NEXT_SAVE_ID - 1 AUTOSAVE
  //NEXT_SAVE_ID - X Higher than 1 is a custom save game


  /**
   * Creates a new SaveGame instance.
   *
   * @param {string} [name=''] - The folder name or path of the save game. If a full path is provided, only the folder name will be used.
   *
   * @example
   * // Create a save game from folder name
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   *
   * // Create a save game from full path
   * const saveGame = new SaveGame('Saves - AUTOSAVE');
   */
  constructor(name = '', options: { loadNFO?: boolean } = {}){
    this.folderName = name.split('/').pop();
    this.directory = path.join(SaveGame.base_directory, this.folderName);
    this.isLoaded = false;

    this.AREANAME = '';
    this.LASTMODULE = '';
    this.SAVEGAMENAME = '';
    this.TIMEPLAYED = 0;
    this.GAMEPLAYHINT = 0;
    this.STORYHINT = 0;
    this.STORYHINTS = [0,0,0,0,0,0,0,0,0,0];
    this.TIMESTAMP = saveTimeAt();
    this.CHEATUSED = false;

    if(options.loadNFO !== false){
      this.ensureNFO();
    }
    this.thumbnail = null;
  }

  #nfoLoading?: Promise<void>;
  #nfoRead: boolean = false;

  /** Read savenfo.res once; later calls wait on the same read. */
  ensureNFO(): Promise<void> {
    if(!this.#nfoLoading){
      this.#nfoLoading = this.loadNFO();
    }
    return this.#nfoLoading;
  }

  /** Read every listed save's savenfo.res that hasn't been read yet. */
  static async loadAllNFO(): Promise<void> {
    await Promise.all(SaveGame.saves.map((save) => save.ensureNFO()));
  }

  /** True once every listed save's savenfo.res has been read. */
  static allNFORead(): boolean {
    return SaveGame.saves.every((save) => save.#nfoRead);
  }

  /**
   * Loads the save game metadata from the savenfo.res file.
   *
   * This method reads the savenfo.res file from the save game directory and populates
   * all the metadata properties including area name, module name, save name, time played,
   * timestamps, portraits, and other save game information.
   *
   * @async
   * @returns {Promise<void>} Resolves when the metadata has been loaded.
   *
   * @throws {Error} Throws an error if the savenfo.res file cannot be read or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadNFO;
   * console.log(saveGame.getAreaName); // "Endar Spire"
   */
  async loadNFO(){
    // What a save shows when its savenfo.res is missing or lacks these.
    this.SAVEGAMENAME = OLD_SAVE_NAME;
    if(GameState.GameKey == GameEngineType.TSL) this.TIMESTAMP = undefined;
    try{
      const buffer = await GameFileSystem.readFile(path.join(this.directory, 'savenfo.res'));
      this.savenfo = new GFFObject(buffer);
      if(this.savenfo.RootNode.hasField('AREANAME')){
        this.AREANAME = this.savenfo.getFieldByLabel('AREANAME').getValue()
      }

      if(this.savenfo.RootNode.hasField('CHEATUSED')){
        const flags = this.savenfo.getFieldByLabel('CHEATUSED').getValue() | 0;
        this.CHEATUSED = !!(flags & 1);
        this.MODDED = !!(flags & 2);
      }

      if(this.savenfo.RootNode.hasField('GAMEPLAYHINT')){
        this.GAMEPLAYHINT = this.savenfo.getFieldByLabel('GAMEPLAYHINT').getValue()
      }

      if(this.savenfo.RootNode.hasField('LASTMODULE')){
        this.LASTMODULE = this.savenfo.getFieldByLabel('LASTMODULE').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE1')){
        this.LIVE1 = this.savenfo.getFieldByLabel('LIVE1').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE2')){
        this.LIVE2 = this.savenfo.getFieldByLabel('LIVE2').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE3')){
        this.LIVE3 = this.savenfo.getFieldByLabel('LIVE3').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE4')){
        this.LIVE4 = this.savenfo.getFieldByLabel('LIVE4').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE5')){
        this.LIVE5 = this.savenfo.getFieldByLabel('LIVE5').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVE6')){
        this.LIVE6 = this.savenfo.getFieldByLabel('LIVE6').getValue()
      }

      if(this.savenfo.RootNode.hasField('LIVECONTENT')){
        this.LIVECONTENT = this.savenfo.getFieldByLabel('LIVECONTENT').getValue()
      }

      if(this.savenfo.RootNode.hasField('PORTRAIT0')){
        this.PORTRAIT0 = this.savenfo.getFieldByLabel('PORTRAIT0').getValue()
      }

      if(this.savenfo.RootNode.hasField('PORTRAIT1')){
        this.PORTRAIT1 = this.savenfo.getFieldByLabel('PORTRAIT1').getValue()
      }

      if(this.savenfo.RootNode.hasField('PORTRAIT2')){
        this.PORTRAIT2 = this.savenfo.getFieldByLabel('PORTRAIT2').getValue()
      }

      if(this.savenfo.RootNode.hasField('SAVEGAMENAME')){
        this.SAVEGAMENAME = this.savenfo.getFieldByLabel('SAVEGAMENAME').getValue()
      }

      if(this.savenfo.RootNode.hasField('SAVENUMBER')){
        this.SAVENUMBER = this.savenfo.getFieldByLabel('SAVENUMBER').getValue() | 0;
      }

      if(this.savenfo.RootNode.hasField('STORYHINT')){
        this.STORYHINT = this.savenfo.getFieldByLabel('STORYHINT').getValue()
      }

      // TSL NFO STORYHINT0..9 (K1 uses single STORYHINT above)
      this.STORYHINTS = [0,0,0,0,0,0,0,0,0,0];
      for(let i = 0; i < 10; i++){
        if(this.savenfo.RootNode.hasField('STORYHINT'+i)){
          this.STORYHINTS[i] = this.savenfo.getFieldByLabel('STORYHINT'+i).getValue() | 0;
        }
      }

      if(this.savenfo.RootNode.hasField('TIMEPLAYED')){
        this.TIMEPLAYED = this.savenfo.getFieldByLabel('TIMEPLAYED').getValue()
      }

      if(this.savenfo.RootNode.hasField('TIMESTAMP')){
        this.TIMESTAMP = saveTimeFromTicks(this.savenfo.getFieldByLabel('TIMESTAMP').getValue());
      }

      if(this.savenfo.RootNode.hasField('PCNAME')){
        this.PCNAME = this.savenfo.getFieldByLabel('PCNAME').getValue()
      }

      const flag = (label: string) => this.savenfo.RootNode.hasField(label) && !!this.savenfo.getFieldByLabel(label).getValue();
      this.PCAUTOSAVE = flag('PCAUTOSAVE');
      this.REBOOTAUTOSAVE = flag('REBOOTAUTOSAVE');
      this.SCREENSHOT = this.savenfo.RootNode.hasField('SCREENSHOT') ? String(this.savenfo.getFieldByLabel('SCREENSHOT').getValue() || '') : '';
    }catch(e){
      console.error(e);
    }finally{
      this.#nfoRead = true;
    }
  }

  /**
   * Loads the Player Information File Object (PIFO) from the save game.
   *
   * The PIFO contains player character template information and is used to restore
   * the player's character data when loading a save game. This method loads the
   * pifo.ifo file and sets up the player template in the PartyManager.
   *
   * @async
   * @returns {Promise<void>} Resolves when the PIFO has been loaded and processed.
   *
   * @throws {Error} Throws an error if the pifo.ifo file cannot be read or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadPIFO;
   * // Player template is now available in GameState.PartyManager.PlayerTemplate
   */
  async loadPIFO(){
    try{
      const buffer = await GameFileSystem.readFile(path.join(this.directory, 'pifo.ifo'));
      this.pifo = new GFFObject(buffer);
      if(!this.pifo.RootNode.hasField('Mod_PlayerList')){ return; }

      const playerList = this.pifo.getFieldByLabel('Mod_PlayerList').getChildStructs();
      if(!playerList.length){ return; }

      GameState.PartyManager.PlayerTemplate = GFFObject.FromStruct(playerList[0]);
      GameState.PartyManager.ActualPlayerTemplate = GameState.PartyManager.PlayerTemplate;
    }catch(e){
      // Only the PC autosave carries pifo.ifo; other saves have none.
      if(!isMissingPathError(e)) console.error(e);
    }
  }

  /**
   * Loads the Player Character (PC) data from the save game.
   *
   * This method extracts the player character data from the SAVEGAME.sav file
   * and loads it into a GFFObject for further processing. The PC data contains
   * the current state of the player character including stats, inventory, and
   * other character-specific information.
   *
   * @async
   * @returns {Promise<void>} Resolves when the PC data has been loaded.
   *
   * @throws {Error} Throws an error if the PC data cannot be extracted or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadPC;
   * // PC data is now available in saveGame.pc
   */
  async loadPC(){
    try{
      const buffer = await this.SAVEGAME.getResourceBufferByResRef('pc', ResourceTypes.utc);
      if(!buffer?.length){ return; }
      this.pc = new GFFObject(buffer);
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Loads a complete save game and restores the game state.
   *
   * This is the main method for loading a save game. It performs the following operations:
   * 1. Sets up the loading state and tutorial tracking
   * 2. Restores the game time from the save
   * 3. Sets up portrait order for party members
   * 4. Initializes the save game resource loader
   * 5. Creates the game in progress folder
   * 6. Loads global variables
   * 7. Loads party table data
   * 8. Loads player information (PIFO and PC)
   * 9. Loads the last module that was being played
   *
   * @async
   * @returns {Promise<void>} Resolves when the save game has been completely loaded.
   *
   * @throws {Error} Throws an error if any part of the loading process fails.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.load;
   * // Game state is now restored and ready to play
   */
  async load(fromMainMenu = false){
    await this.ensureNFO();
    if(!isMultiplayerGuest()) localStorage.setItem(lastLoadedSaveKey(GameState.GameKey), this.folderName);
    GameState.isLoadingSave = true;
    // The player's own game again: autosaves are back on.
    ModuleLoadCoordinator.skipAutoSave = false;
    if(isMultiplayerGuest()) ModuleLoadCoordinator.skipAutoSave = true;
    ModuleSaveTable.autoSaveRequested = false;
    GameState.TutorialWindowTracker = [];
    ModuleSaveTable.clearAutoSaveTimer();

    try{
      GameState.time = this.TIMEPLAYED;
      GameState.PartyManager.SetPlayedSeconds(this.TIMEPLAYED);
    }catch(e){}

    GameState.SaveGame = this;

    // NFO CHEATUSED is a fallback; PARTYTABLE PT_CHEAT_USED overwrites during loadPartyTable
    GameState.PartyManager.CheatUsed = !!this.CHEATUSED;

    GameState.PartyManager.PortraitOrder = [];

    if(this.PORTRAIT0)
      GameState.PartyManager.PortraitOrder[0] = this.PORTRAIT0;

    if(this.PORTRAIT1)
      GameState.PartyManager.PortraitOrder[1] = this.PORTRAIT1;

    if(this.PORTRAIT2)
      GameState.PartyManager.PortraitOrder[2] = this.PORTRAIT2;

    // LoadGame / DoQuickLoad: SetSoundMode(0) then BusyWaitMuteSound before the
    // load screen. The fade is wall-clock driven, so it runs alongside the save
    // reads below instead of adding its full length to the load.
    AudioEngine.SetSoundMode(SoundMode.POP, 0);
    const muteFade = fromMainMenu ? fadeMenuMusic() : AudioEngine.BusyWaitMuteSound();

    // A save being written still reads the game in progress.
    await whenSaved();
    await CurrentGame.alone(async () => {});
    //Init SAVEGAME.sav
    await this.initSaveGameResourceLoader();
    //Create the gameinprogress folder
    await this.initGameInProgressFolder();
    //Load GlobalVars
    await this.loadGlobalVARS();
    SaveLoadAudit.logLoadStage('GLOBALVARS', {
      bools: GameState.GlobalVariableManager?.Globals?.Boolean?.size || 0,
      nums: GameState.GlobalVariableManager?.Globals?.Number?.size || 0,
      strs: GameState.GlobalVariableManager?.Globals?.String?.size || 0,
      locs: GameState.GlobalVariableManager?.Globals?.Location?.size || 0,
    });
    //Load Inventory
    // await this.loadInventory;
    //Load PartyTable
    await this.loadPartyTable();

    // NFO story/gameplay hints live outside PARTYTABLE — restore after PartyManager.Load resets them
    GameState.PartyManager.StoryHint = this.STORYHINT | 0;
    GameState.PartyManager.StoryHints = (this.STORYHINTS || [0,0,0,0,0,0,0,0,0,0]).slice(0, 10);
    while(GameState.PartyManager.StoryHints.length < 10){
      GameState.PartyManager.StoryHints.push(0);
    }
    GameState.PartyManager.GameplayHint = this.GAMEPLAYHINT | 0;

    SaveLoadAudit.logLoadStage('PARTYTABLE', {
      party: GameState.PartyManager?.CurrentMembers?.length || 0,
      gold: GameState.PartyManager?.Gold || 0,
      influence: GameState.PartyManager?.InfluenceMap?.size || 0,
      xpPool: GameState.PartyManager?.XPPool || 0,
      journal: GameState.JournalManager?.Entries?.length || 0,
      cheatUsed: !!GameState.PartyManager?.CheatUsed,
      storyHint: GameState.PartyManager?.StoryHint | 0,
      gameplayHint: GameState.PartyManager?.GameplayHint | 0,
    });
    //Load PIFO if it exists
    await this.loadPIFO();
    SaveLoadAudit.logLoadStage('pifo', {
      hasPifo: !!this.pifo,
      hasPCTemplate: !!GameState.PartyManager?.PlayerTemplate,
    });
    //Load pc if it exists
    await this.loadPC();

    if(this.PCAUTOSAVE){
      // Entered like a transition, so the module IFO's player list is not
      // read: pc.utc is the real player while an NPC is switched in.
      const hasSavedPC = !!this.pc?.RootNode?.hasField('FirstName');
      if(hasSavedPC){
        GameState.PartyManager.ActualPlayerTemplate = this.pc;
      }
      GameState.PartyManager.ResolveSwitchedPlayerFromSave(hasSavedPC);
      await muteFade;
      await this.enterPCAutoSaveModule();
      return;
    }

    //Load The Last Module
    console.log('SaveGame', this.getLastModule(), 'Loading Module...');
    await muteFade;
    ModuleLoadCoordinator.LoadModule(this.getLastModule(), null);
    console.log('SaveGame', 'Load Complete!');
  }

  /**
   * A PC autosave is entered like the transition it was written on: the
   * player comes from pifo, the party from the party table, and the module
   * starts at the recorded waypoint with its movies and the carried game time.
   * It is not a save-game load, so spawn scripts run as on entering.
   */
  async enterPCAutoSaveModule(){
    const params = SaveGame.readAutoSaveParams(this.savenfo);
    await this.loadInventory();
    if(params){
      GameState.Module.pendingTransitionTime = { pauseDay: params.pauseDay, pauseTime: params.pauseTime };
      // Saves from before this was kept have an empty struct.
      if(params.statusSummary?.hasField('DISPLAYSPENDING')) GameState.StatusSummaryManager?.state.load(params.statusSummary);
    }
    GameState.isLoadingSave = false;
    ModuleLoadCoordinator.enteringAutoSave = true;
    const movies = params?.movies ?? [];
    console.log('SaveGame', this.getLastModule(), 'Entering from PC autosave...');
    ModuleLoadCoordinator.LoadModule(
      this.getLastModule(),
      params?.waypoint || null,
      movies[0] || '', movies[1] || '', movies[2] || '', movies[3] || '', movies[4] || '', movies[5] || '',
    );
  }

  /** AUTOSAVEPARAMS struct for a PC autosave entering moduleName. */
  static buildAutoSaveParams(moduleName: string, transition: PCAutoSaveTransition = {}): GFFStruct {
    const struct = new GFFStruct(0);
    const str = (label: string, value: string) => struct.addField(new GFFField(GFFDataType.CEXOSTRING, label)).setValue(value || '');
    str('LOADMUSIC', ModuleSaveTable.getLoadMusicForModule(moduleName));
    str('STARTWAYPOINT', transition.waypoint || '');
    for(let i = 0; i < 6; i++){
      str('MOVIE'+(i+1), transition.movies?.[i] || '');
    }
    const time = GameState.module?.timeManager;
    struct.addField(new GFFField(GFFDataType.DWORD, 'TIME_YEAR')).setValue(time?.year | 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'TIME_MONTH')).setValue(time?.month | 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'TIME_DAY')).setValue(time?.day | 0);
    struct.addField(new GFFField(GFFDataType.BYTE, 'TIME_HOUR')).setValue(time?.hour | 0);
    struct.addField(new GFFField(GFFDataType.WORD, 'TIME_MINUTE')).setValue(time?.minute | 0);
    struct.addField(new GFFField(GFFDataType.WORD, 'TIME_SECOND')).setValue(time?.second | 0);
    struct.addField(new GFFField(GFFDataType.WORD, 'TIME_MILLISECOND')).setValue(time?.milisecond | 0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'TIME_PAUSEDAY')).setValue(time?.pauseDay >>> 0);
    struct.addField(new GFFField(GFFDataType.DWORD, 'TIME_PAUSETIME')).setValue(time?.pauseTime >>> 0);
    const summary = new GFFStruct(0);
    GameState.StatusSummaryManager?.state.save(summary, GameState.GameKey == GameEngineType.TSL);
    struct.addField(new GFFField(GFFDataType.STRUCT, 'STATUSSUMMARY')).addChildStruct(summary);
    return struct;
  }

  /** Reads AUTOSAVEPARAMS from a PC autosave NFO; undefined when it has none. */
  static readAutoSaveParams(nfo: GFFObject | undefined): PCAutoSaveParams | undefined {
    if(!nfo?.RootNode?.hasField('AUTOSAVEPARAMS')) return undefined;
    const struct = nfo.RootNode.getFieldByLabel('AUTOSAVEPARAMS').getChildStructs()[0];
    if(!struct) return undefined;
    const get = (label: string) => struct.hasField(label) ? struct.getFieldByLabel(label).getValue() : undefined;
    const waypoint = String(get('STARTWAYPOINT') ?? '');
    return {
      waypoint: waypoint === '*' ? '' : waypoint,
      movies: [1, 2, 3, 4, 5, 6].map(i => String(get('MOVIE'+i) ?? '')),
      pauseDay: (get('TIME_PAUSEDAY') ?? 0) >>> 0,
      pauseTime: (get('TIME_PAUSETIME') ?? 0) >>> 0,
      statusSummary: struct.hasField('STATUSSUMMARY') ? struct.getFieldByLabel('STATUSSUMMARY').getChildStructs()[0] : undefined,
    };
  }

  /**
   * Initializes the game in progress folder and extracts save game resources.
   *
   * This method creates the game in progress folder structure and extracts
   * all necessary resources from the SAVEGAME.sav file to make them available
   * for the game engine to use during gameplay.
   *
   * @async
   * @returns {Promise<void>} Resolves when the game in progress folder has been initialized.
   *
   * @throws {Error} Throws an error if the folder creation or resource extraction fails.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.initGameInProgressFolder;
   * // Game resources are now available in the game in progress folder
   */
  async initGameInProgressFolder(){
    await CurrentGame.InitGameInProgressFolder(true);
    await CurrentGame.ExtractERFToGameInProgress( this.SAVEGAME );
  }

  /**
   * Initializes the save game resource loader by loading the SAVEGAME.sav file.
   *
   * This method creates an ERFObject from the SAVEGAME.sav file and loads it,
   * making all the save game resources available for extraction and use.
   * The SAVEGAME.sav file is an ERF (Encapsulated Resource File) containing
   * all the game state data, modules, and other resources needed to restore
   * the game to its saved state.
   *
   * @async
   * @returns {Promise<void>} Resolves when the save game resource loader has been initialized.
   *
   * @throws {Error} Throws an error if the SAVEGAME.sav file cannot be loaded.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.initSaveGameResourceLoader;
   * // SAVEGAME.sav is now loaded and ready for resource extraction
   */
  async initSaveGameResourceLoader(){
    this.SAVEGAME = new ERFObject(path.join(this.directory, 'SAVEGAME.sav'));
    await this.SAVEGAME.load();
    this.isLoaded = true;
  }

  /**
   * Loads global variables from the GLOBALVARS.res file.
   *
   * This method reads and parses the global variables file, which contains
   * all the game's global state including numbers, booleans, strings, and
   * locations. These variables are used to track quest progress, story state,
   * and other persistent game data across save/load cycles.
   *
   * The method handles different data types:
   * - Numbers: Stored as byte values
   * - Booleans: Stored as bit flags in a byte array
   * - Strings: Stored as ExoString values
   * - Locations: Stored as 6 float values (x, y, z, rx, ry, rz)
   *
   * @async
   * @returns {Promise<void>} Resolves when all global variables have been loaded.
   *
   * @throws {Error} Throws an error if the GLOBALVARS.res file cannot be read or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadGlobalVARS;
   * // Global variables are now available in GameState.GlobalVariableManager
   */
  async loadGlobalVARS(){
    console.log('SaveGame', 'Loading GlobalVARS...');
    const data = await GameFileSystem.readFile(path.join(this.directory, 'GLOBALVARS.res'));
    this.globalVars = new GFFObject(data);

    // A variable the save does not have starts from nothing, not from the last game's value.
    GameState.GlobalVariableManager.ClearValues();

    let numBytes = new BinaryReader(this.globalVars.RootNode.getFieldByLabel('ValNumber').getVoid());
    let catNumbers = this.globalVars.getFieldByLabel('CatNumber').getChildStructs();
    for(let i = 0; i < catNumbers.length; i++){
      let numCat = catNumbers[i];
      let numLabel = numCat.getFieldByLabel('Name').getValue();
      let value = numBytes.readByte();
      if(GameState.GlobalVariableManager.Globals.Number.has(numLabel.toLowerCase())){
        GameState.GlobalVariableManager.Globals.Number.get(numLabel.toLowerCase()).value = value;
      }else{
        GameState.GlobalVariableManager.Globals.Number.set(numLabel.toLowerCase(), {name: numLabel.toLowerCase(), value: value});
        console.warn('Global Number: missing', numLabel.toLowerCase(), value);
      }
    }

    let locBytes = new BinaryReader(this.globalVars.RootNode.getFieldByLabel('ValLocation').getVoid());
    let catLocations = this.globalVars.getFieldByLabel('CatLocation').getChildStructs();
    for(let i = 0; i < catLocations.length; i++){
      let locCat = catLocations[i];
      let locLabel = locCat.getFieldByLabel('Name').getValue();
      const locValue = new EngineLocation(
        locBytes.readSingle(),
        locBytes.readSingle(),
        locBytes.readSingle(),
        locBytes.readSingle(),
        locBytes.readSingle(),
        locBytes.readSingle(),
      );
      const key = locLabel.toLowerCase();
      // Update in place to preserve Init/catalog Map insertion order
      if(GameState.GlobalVariableManager.Globals.Location.has(key)){
        const entry = GameState.GlobalVariableManager.Globals.Location.get(key);
        entry.name = locLabel;
        entry.value = locValue;
      }else{
        GameState.GlobalVariableManager.Globals.Location.set(key, {
          name: locLabel,
          value: locValue,
        });
        console.warn('Global Location: missing', key);
      }
    }

    let boolBytes = this.globalVars.RootNode.getFieldByLabel('ValBoolean').getVoid();
    let catBooleans = this.globalVars.getFieldByLabel('CatBoolean').getChildStructs();
    for(let i = 0; i < boolBytes.length; i++){
      for(let j = 0; j < 8; j++){
        let index = (i * 8) + j;
        let bit = (boolBytes[i] >> (7 - j)) & 1; // MSB-first

        let boolCat = catBooleans[index];
        if(boolCat){
          let boolLabel = boolCat.getFieldByLabel('Name').getValue();
          let value = !!bit;
          if(GameState.GlobalVariableManager.Globals.Boolean.has(boolLabel.toLowerCase())){
            GameState.GlobalVariableManager.Globals.Boolean.get(boolLabel.toLowerCase()).value = value;
          }else{
            GameState.GlobalVariableManager.Globals.Boolean.set(boolLabel.toLowerCase(), {name: boolLabel.toLowerCase(), value: value});
            console.warn('Global Boolean: missing', boolLabel.toLowerCase(), value);
          }
        }
      }
    }

    let stringValues = this.globalVars.RootNode.getFieldByLabel('ValString').getChildStructs();
    let catStrings = this.globalVars.getFieldByLabel('CatString').getChildStructs();
    for(let i = 0; i < catStrings.length; i++){
      let strCat = catStrings[i];
      if(strCat){
        let strLabel = strCat.getFieldByLabel('Name').getValue();
        let strValue = stringValues[i].getFieldByLabel('String').getValue();
        if(GameState.GlobalVariableManager.Globals.String.has(strLabel.toLowerCase())){
          GameState.GlobalVariableManager.Globals.String.get(strLabel.toLowerCase()).value = strValue;
        }else{
          GameState.GlobalVariableManager.Globals.String.set(strLabel.toLowerCase(), {name: strLabel.toLowerCase(), value: strValue});
          console.warn('Global String: missing', strLabel.toLowerCase(), strValue);
        }
      }
    }

    // The catalogue stays globalcat.2da's; variables only the save has go after it.
    const GVM = GameState.GlobalVariableManager;
    const pushCat = (structs: any[], type: 'Boolean' | 'Number' | 'String' | 'Location') => {
      for(let i = 0; i < structs.length; i++){
        const name = structs[i]?.getFieldByLabel?.('Name')?.getValue?.();
        if(name) GVM.addToCatalog(name, type);
      }
    };
    pushCat(catBooleans || [], 'Boolean');
    pushCat(catNumbers || [], 'Number');
    pushCat(catLocations || [], 'Location');
    pushCat(catStrings || [], 'String');
  }

  /**
   * Loads the party table data from the PARTYTABLE.res file.
   *
   * This method reads the party table file which contains information about
   * all party members, their stats, equipment, and other character data.
   * The party table is used to restore the complete state of all party
   * members when loading a save game.
   *
   * @async
   * @returns {Promise<void>} Resolves when the party table has been loaded.
   *
   * @throws {Error} Throws an error if the PARTYTABLE.res file cannot be read or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadPartyTable;
   * // Party data is now available in GameState.PartyManager
   */
  async loadPartyTable(){
    console.log('SaveGame', 'Loading Partytable...');
    try{
      const data = await GameFileSystem.readFile(path.join(this.directory, 'PARTYTABLE.res'));
      const gff = new GFFObject(data);
      await GameState.PartyManager.Load(gff);
      await loadGuestHeroes(this.directory);
      // this.partytable = new GameState.PartyTableManager(gff);
      // await this.partytable.Load;
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Loads the inventory data from the inventory.res file.
   *
   * This method reads the inventory file which contains all items in the
   * player's inventory and adds them to the InventoryManager. The inventory
   * data includes item properties, quantities, and other item-specific
   * information needed to restore the player's items.
   *
   * @async
   * @returns {Promise<void>} Resolves when the inventory has been loaded.
   *
   * @throws {Error} Throws an error if the inventory.res file cannot be read or parsed.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * await saveGame.loadInventory;
   * // Inventory items are now available in GameState.InventoryManager
   */
  async loadInventory(){
    console.log('SaveGame', 'Loading Inventory...');

    try{
      const buffer = await GameFileSystem.readFile( path.join( CurrentGame.gameinprogress_dir, 'inventory.res'));
      this.inventory = new GFFObject(buffer);
      // The save's items replace the party's: loading over a running game
      // must not keep what the party carried before.
      GameState.InventoryManager.clearInventory();
      let invArr = this.inventory.RootNode.getFieldByLabel('ItemList').getChildStructs();
      for(let i = 0; i < invArr.length; i++){
        GameState.InventoryManager.addItem(GFFObject.FromStruct(invArr[i]));
      }
      SaveLoadAudit.logLoadStage('inventory', {
        items: GameState.InventoryManager?.inventory?.length || 0,
      });
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Gets the area name where the save game was created.
   *
   * @returns {string} The name of the area where the game was saved.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * console.log(saveGame.getAreaName); // "Endar Spire"
   */
  getAreaName(){
    return this.AREANAME;
  }

  /**
   * Gets the last module that was being played when the save was created.
   *
   * @returns {string} The name of the last module that was loaded.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * console.log(saveGame.getLastModule); // "001EBO"
   */
  getLastModule(){
    return this.LASTMODULE;
  }

  /**
   * Gets the custom name assigned to the save game.
   *
   * @returns {string} The custom name of the save game, or empty string if none was set.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * console.log(saveGame.getSaveName); // "My Save Game" or ""
   */
  getSaveName(){
    return this.SAVEGAMENAME;
  }

  /** TSL: the time the list shows. A save with none shows the time now during play and nothing on the title screen. */
  getShownTime(): Date | undefined {
    return this.TIMESTAMP ?? (GameState.module ? saveTimeAt() : undefined);
  }

  /**
   * Gets the full display name of the save game.
   *
   * KotOR's save list row: "Quick Save" or "Auto Save" and the time played, or
   * the game number, the time played and the save's name on a second line.
   *
   * @returns {string} The full display name of the save game.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * saveGame.TIMEPLAYED = 7320;
   * console.log(saveGame.getFullName()); // "Auto Save - 2H 2M"
   *
   * const customSave = new SaveGame('000002 - Game1');
   * customSave.SAVEGAMENAME = 'My Adventure';
   * customSave.TIMEPLAYED = 7320;
   * console.log(customSave.getFullName()); // "Game 1 - 2h 2m\nMy Adventure"
   */
  getFullName(){
    const hours = String(this.getHoursPlayed());
    const minutes = String(this.getMinutesPlayed());
    if(this.getIsQuickSave() || this.getIsAutoSave()){
      return tlkText(this.getIsQuickSave() ? TLK_QUICK_SAVE : TLK_AUTO_SAVE) + formatTlkWithCustoms(TLK_SAVE_TIME_PLAYED, [hours, minutes]);
    }
    return formatTlkWithCustoms(TLK_SAVE_ROW, [String(this.getSaveNumber() - 1), hours, minutes, this.getSaveName()]);
  }

  /**
   * Checks if this save game is an automatic save.
   *
   * @returns {boolean} True if this is an autosave, false otherwise.
   *
   * @example
   * const autoSave = new SaveGame('000001 - AUTOSAVE');
   * console.log(autoSave.getIsAutoSave); // true
   *
   * const manualSave = new SaveGame('000002 - Game1');
   * console.log(manualSave.getIsAutoSave); // false
   */
  getIsAutoSave(){
    return this.folderName.split(' - ')[1] == 'AUTOSAVE';
  }

  /**
   * Checks if this save game is a quick save.
   *
   * @returns {boolean} True if this is a quicksave, false otherwise.
   *
   * @example
   * const quickSave = new SaveGame('000000 - QUICKSAVE');
   * console.log(quickSave.getIsQuickSave); // true
   *
   * const manualSave = new SaveGame('000002 - Game1');
   * console.log(manualSave.getIsQuickSave); // false
   */
  getIsQuickSave(){
    return this.folderName.split(' - ')[1] == 'QUICKSAVE';
  }

  /**
   * Gets the save number from the folder name.
   *
   * @returns {number} The numeric ID of the save game.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * console.log(saveGame.getSaveNumber); // 1
   *
   * const quickSave = new SaveGame('000000 - QUICKSAVE');
   * console.log(quickSave.getSaveNumber); // 0
   */
  getSaveNumber(){
    return parseInt(this.folderName.split(' - ')[0]);
  }

  /**
   * Gets the number of hours played in this save game.
   *
   * @returns {number} The number of hours played, rounded down to the nearest integer.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * saveGame.TIMEPLAYED = 7200; // 2 hours in seconds
   * console.log(saveGame.getHoursPlayed); // 2
   */
  getHoursPlayed(){
    return Math.floor(this.TIMEPLAYED / 3600);
  }

  /**
   * Gets the number of minutes played in this save game (excluding full hours).
   *
   * @returns {number} The number of minutes played, rounded down to the nearest integer.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * saveGame.TIMEPLAYED = 7320; // 2 hours and 2 minutes in seconds
   * console.log(saveGame.getMinutesPlayed); // 2
   */
  getMinutesPlayed(){
    return Math.floor((this.TIMEPLAYED % 3600) / 60);
  }

  /**
   * Gets the thumbnail texture for this save game.
   *
   * This method loads the screenshot thumbnail that was captured when the save
   * was created. It first tries to load the Screen.tga file from the save
   * directory, then falls back to a module-specific loading screen, and
   * finally to a default white fill texture if all else fails.
   *
   * @async
   * @returns {Promise<OdysseyTexture>} The thumbnail texture for the save game.
   *
   * @throws {Error} Throws an error if no thumbnail can be loaded.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * const thumbnail = await saveGame.getThumbnail;
   * // Use thumbnail in UI
   */
  private static thumbnailSerial = 0;

  async getThumbnail(){
    if(this.thumbnail){ return this.thumbnail; }

    // A PC autosave has no Screen.tga: it shows the load screen named in SCREENSHOT.
    if(!this.PCAUTOSAVE && !this.REBOOTAUTOSAVE){
      try{
        this.thumbnail = await TextureLoader.tgaLoader.fetchLocal(path.join(this.directory, 'Screen.tga'));
        // An overwritten slot reuses the path: a fresh name keeps renderers from drawing the old image.
        this.thumbnail.name = `${this.thumbnail.name}#${++SaveGame.thumbnailSerial}`;
        return this.thumbnail;
      }catch(e){
        if(!isMissingPathError(e)) console.error(e);
      }
    }

    const candidates = [this.SCREENSHOT, 'load_'+this.getLastModule(), ModuleSaveTable.getDefaultLoadScreen(), 'whitefill'];
    for(const resref of candidates){
      if(!resref) continue;
      try{
        const tex = await TextureLoader.Load(resref.toLowerCase());
        if(tex){ this.thumbnail = tex; break; }
      }catch(e){}
    }

    return this.thumbnail;
  }

  /**
   * Gets the portrait texture for the specified party member.
   *
   * This method loads the portrait texture for a party member based on their
   * position in the party (0-based index). The portrait name is stored in
   * the PORTRAIT0, PORTRAIT1, PORTRAIT2, etc. properties.
   *
   * @async
   * @param {number} [nth=0] - The party member index (0-based).
   * @returns {Promise<OdysseyTexture|undefined>} The portrait texture, or undefined if not found.
   *
   * @throws {Error} Throws an error if the portrait texture cannot be loaded.
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * const playerPortrait = await saveGame.getPortrait(0); // First party member
   * const companionPortrait = await saveGame.getPortrait(1); // Second party member
   */
  async getPortrait(nth = 0){

    let name = undefined;

    if(typeof (this as any)['PORTRAIT'+nth] === 'string'){
      name = (this as any)['PORTRAIT'+nth];
    }

    if(typeof name === 'string'){
      return await TextureLoader.Load(name);
    }
    
    return undefined
  }

  /**
   * Saves the current game state to this save game folder (full pack).
   */
  async Save(){
    if(!GameState.module){ return; }
    try{
      await GameFileSystem.mkdir(this.directory, { recursive: false });
      await SaveGame.writeSaveFolder(this.directory, this.folderName, this.SAVEGAMENAME || '', this.getSaveNumber(), false);
    }catch(e){
      console.error(e);
    }
  }

  /**
   * Shared writer used by named saves, quick saves and both autosaves.
   *
   * The slot folder is emptied first, so nothing from an earlier save of the
   * other kind survives (the script autosave and the PC autosave share
   * `000001 - AUTOSAVE`).
   *
   * A PC autosave (module enter) takes no screenshot: its NFO names the
   * destination's load screen instead, and it carries pifo.ifo. Every other
   * save takes Screen.tga and has no pifo.ifo.
   *
   * @param nfoModuleName - Optional LASTMODULE / AreaName override (module-enter autosave uses destination).
   */
  static async writeSaveFolder(
    save_dir: string,
    save_dir_name: string,
    name: string,
    save_id: number,
    showUI = true,
    nfoModuleName?: string,
    pcAutoSave: false | PCAutoSaveTransition = false,
  ){
    // A guest joining may be reading the same files.
    const write = () => CurrentGame.alone(() =>
      SaveGame.#writeSlot(save_dir, save_dir_name, name, save_id, showUI, nfoModuleName, pcAutoSave)
    );
    // On entering a module nothing else is going on already.
    if(pcAutoSave) return write();
    await saveAlone(async () => {
      if(!GameState.module || GameState.loadingModule) return;
      try{
        await write();
      }finally{
        if(showUI) GameState.MenuManager.LoadScreen.close();
      }
    });
  }

  static async #writeSlot(
    save_dir: string,
    save_dir_name: string,
    name: string,
    save_id: number,
    showUI: boolean,
    nfoModuleName: string | undefined,
    pcAutoSave: false | PCAutoSaveTransition,
  ){
    if(!GameState.module){ return; }

    if(showUI){
      GameState.MenuManager.LoadScreen.open();
      await GameState.MenuManager.LoadScreen.showSavingMessage(GameState.module.filename);
      GameState.MenuManager.LoadScreen.setProgress(25);
    }

    // On entering a module the one being left is already stored, and dropped
    // again if it isn't to be kept; storing it here would bring it back.
    if(!pcAutoSave) await GameState.module.save(true);
    // The old save goes only once there is something to put in its place.
    await SaveGame.cleanSaveFolder(save_dir);
    if(showUI) GameState.MenuManager.LoadScreen.setProgress(50);

    await CurrentGame.ExportToSaveFolder( save_dir );
    if(showUI) GameState.MenuManager.LoadScreen.setProgress(75);

    await SaveGame.ExportSaveNFO(save_dir, name, save_id, pcAutoSave, nfoModuleName);
    await SaveGame.ExportGlobalVars( save_dir );
    await GameState.PartyManager.Export( save_dir );
    await saveGuestHeroes( save_dir );

    if(pcAutoSave){
      await SaveGame.ExportPIFO(save_dir);
    }else{
      try{
        const tga = await GameplayCapture.GetScreenShot();
        await tga.export( path.join( save_dir, 'Screen.tga'));
      }catch(e){
        console.warn('SaveGame.writeSaveFolder: screenshot failed', e);
      }
    }

    SaveLoadAudit.logExportSnapshot(save_dir);

    await SaveGame.listSave(save_dir_name, save_id);
    await shareSave(save_dir, save_id, name, !!pcAutoSave);

    ModuleSaveTable.clearAutoSaveTimer();

    if(showUI){
      GameState.MenuManager.LoadScreen.setProgress(100);
      // The game comes back from black, unless a conversation has the screen.
      if(!GameState.CutsceneManager?.active && !GameState.holdWorldFadeInForDialog){
        const fade = GameState.FadeOverlayManager;
        fade?.FadeIn(fade.WORLD_FADE_IN_LENGTH, 0, 0, 0, fade.WORLD_FADE_IN_WAIT);
      }
    }
  }

  /** Adds a save that was just written to the list, in place of the one it replaced. */
  static async listSave(folderName: string, save_id: number){
    const newEntry = new SaveGame(folderName);
    const existingIndex = SaveGame.saves.findIndex(s => s.getSaveNumber() === save_id);

    if (existingIndex >= 0) {
      SaveGame.saves[existingIndex] = newEntry;
    } else {
      SaveGame.AddSaveGame(newEntry);
    }
    await newEntry.loadNFO();
  }

  /** Empties a save slot folder before it is written again. */
  static async cleanSaveFolder(save_dir: string){
    let files: string[] = [];
    try{
      files = await GameFileSystem.readdir(save_dir);
    }catch(e){
      if(!isMissingPathError(e)) console.warn('SaveGame.cleanSaveFolder', save_dir, e);
      return;
    }
    for(const file of files){
      try{
        await GameFileSystem.unlink(file);
      }catch(e){
        console.warn('SaveGame.cleanSaveFolder', file, e);
      }
    }
  }

  /** Creates the slot folder (and Saves/) when missing; returns its path. */
  static async ensureSlotFolder(save_dir_name: string): Promise<string> {
    if(!(await GameFileSystem.exists(SaveGame.base_directory))){
      await GameFileSystem.mkdir(SaveGame.base_directory);
    }
    const save_dir = path.join(SaveGame.base_directory, save_dir_name);
    if(!(await GameFileSystem.exists(save_dir))){
      await GameFileSystem.mkdir(save_dir);
    }
    return save_dir;
  }

  /**
   * Creates a new named save game with the current game state.
   *
   * @param name - Custom display name for the save
   * @param replace_id - Slot id to overwrite; if < 2, allocates next manual slot (>= 2)
   */
  static async SaveCurrentGame( name = '', replace_id = -1 ){
    if(!GameState.module){ return; }

    let save_id = replace_id >= 2 ? replace_id : Math.max(SaveGame.NEXT_SAVE_ID, 2);
    const save_dir_name = Utility.PadInt(save_id, 6)+' - Game'+(save_id-1);
    if(!(await SaveSpace.hasRoomFor(path.join(SaveGame.base_directory, save_dir_name)))) return;
    if(replace_id < 2){
      SaveGame.NEXT_SAVE_ID = save_id + 1;
    }

    const save_dir = await SaveGame.ensureSlotFolder(save_dir_name);
    await SaveGame.writeSaveFolder(save_dir, save_dir_name, name, save_id, true);
    rememberTitleScreen();
  }

  /**
   * DoSinglePlayerAutoSave: only asks for an autosave. The game loop writes it
   * on a later tick (ModuleSaveTable.processAutoSaveRequest), as the game does.
   */
  static async AutoSave(){
    if(!GameState.module || ModuleLoadCoordinator.skipAutoSave){ return; }
    ModuleSaveTable.autoSaveRequested = true;
  }

  /** A normal save (screenshot, no pifo) into `000001 - AUTOSAVE`. */
  static async WriteAutoSave(){
    if(!GameState.module || ModuleLoadCoordinator.skipAutoSave){ return; }
    const save_dir_name = '000001 - AUTOSAVE';
    // Without room the last autosave is kept.
    if(!(await SaveSpace.hasRoomForAutoSave())) return;
    if(!(await SaveSpace.hasRoomFor(path.join(SaveGame.base_directory, save_dir_name)))) return;
    const save_dir = await SaveGame.ensureSlotFolder(save_dir_name);
    await SaveGame.writeSaveFolder(save_dir, save_dir_name, '', 1, true);
  }

  /**
   * DoPCAutosave during StartNewModule — NFO LASTMODULE/AREANAME use the destination module.
   * LoadScreen is already open for the transition, so UI chrome is suppressed.
   */
  static async AutoSaveOnModuleEnter(destinationModule: string, transition: PCAutoSaveTransition = {}){
    if(!GameState.module){ return; }
    // The save screen brings its own hint, before the counters are written.
    await GameState.MenuManager.LoadScreen.showNextHint(destinationModule);
    const save_dir_name = '000001 - AUTOSAVE';
    const save_dir = await SaveGame.ensureSlotFolder(save_dir_name);
    await SaveGame.writeSaveFolder(save_dir, save_dir_name, '', 1, false, destinationModule, transition);
  }

  /**
   * DoQuickSave: a normal save named QUICKSAVE into `000000 - QUICKSAVE`.
   */
  static async QuickSave(){
    if(askHostToSave()) return;
    if(!GameState.module || isSaving()){ return; }
    const save_dir_name = '000000 - QUICKSAVE';
    if(!(await SaveSpace.hasRoomFor(path.join(SaveGame.base_directory, save_dir_name)))) return;
    const save_dir = await SaveGame.ensureSlotFolder(save_dir_name);
    await SaveGame.writeSaveFolder(save_dir, save_dir_name, '', 0, true);
  }

  /**
   * DoQuickLoad — load slot 000000 QUICKSAVE; no-op if missing.
   */
  static async QuickLoad(){
    if(isLeftToHost()) return;
    await whenSaved();
    await SaveGame.leaveGameFor(SaveGame.saves.find(s => s.getIsQuickSave()));
  }

  /** Load the save this game was started from again. */
  static async ReloadLast(){
    if(isLeftToHost()) return;
    await whenSaved();
    await SaveGame.leaveGameFor(SaveGame.lastLoaded());
  }

  /** Close the running area, then load the save, if there is one. */
  private static async leaveGameFor(save: SaveGame | undefined){
    if(!save) return;
    GameState.GameOverManager?.Reset?.();
    GameState.MenuManager.ClearMenus();
    if(GameState.module){
      GameState.module.dispose();
      GameState.module = undefined;
    }
    await save.load();
  }

  /**
   * Exports player template as pifo.ifo.
   * only copies TEMP:pifo into the PC autosave folder (DoPCAutosave);
   * callers must gate this to save_id === 1.
   */
  static async ExportPIFO(directory: string){
    const pifo = new GFFObject();
    pifo.FileType = 'IFO ';
    const playerList = pifo.RootNode.addField(new GFFField(GFFDataType.LIST, 'Mod_PlayerList'));
    if(GameState.PartyManager.Player){
      playerList.addChildStruct(GameState.PartyManager.Player.save().RootNode);
    }else if(GameState.PartyManager.ActualPlayerTemplate?.RootNode){
      playerList.addChildStruct(GameState.PartyManager.ActualPlayerTemplate.RootNode);
    }
    await pifo.export(path.join(directory, 'pifo.ifo'));
  }

  /**
   * Exports the save game metadata to a savenfo.res file.
   *
   * This static method creates the savenfo.res file containing all the
   * metadata needed to display the save game in the save/load menu.
   * The metadata includes area name, module name, save name, time played,
   * timestamps, party portraits, and other display information.
   *
   * @static
   * @async
   * @param {string} directory - The directory where the savenfo.res file should be created.
   * @param {string} savename - The custom name for the save game.
   * @returns {Promise<void>} Resolves when the savenfo.res file has been created.
   *
   * @throws {Error} Throws an error if the file cannot be created.
   *
   * @example
   * await SaveGame.ExportSaveNFO('Saves - Game1', 'My Adventure');
   * // savenfo.res file created with metadata
   */
  static async ExportSaveNFO( directory: string, savename: string, saveNumber = 0, isPCAutoSave: boolean | PCAutoSaveTransition = false, nfoModuleName?: string){
    console.log('ExportSaveNFO', directory, savename);
    const nfo = new GFFObject();
    nfo.FileType = 'NFO ';

    const moduleResRef = (nfoModuleName || GameState.module.filename || '').toLowerCase();
    // A PC autosave is listed under the module being entered, by its name in
    // modulesave.2da; every other save under the name of the area it was made in.
    const areaName = isPCAutoSave
      ? ModuleSaveTable.getSavedAreaName(moduleResRef)
      : GameState.module.area?.areaName?.getValue() || '';

    let cheatUsed = GameState.PartyManager.CheatUsed ? 1 : 0;
    // TSL also marks a save made with override files in use.
    if(GameState.GameKey == GameEngineType.TSL && isDialogGameModded(GameState.Flags?.EnableOverride, !!ConfigClient.get('look_in_override'))){
      cheatUsed |= 2;
    }
    nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'AREANAME')).value = areaName;
    nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'CHEATUSED')).value = cheatUsed;
    nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'GAMEPLAYHINT')).value = GameState.PartyManager.GameplayHint | 0;
    nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LASTMODULE')).value = moduleResRef.toUpperCase();
    if(isPCAutoSave){
      // No screenshot: the save list shows the destination's load screen.
      nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'PCAUTOSAVE')).setValue(1);
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'SCREENSHOT')).setValue(ModuleSaveTable.getLoadScreenForModule(moduleResRef));
      const transition = typeof isPCAutoSave === 'object' ? isPCAutoSave : {};
      nfo.RootNode.addField(new GFFField(GFFDataType.STRUCT, 'AUTOSAVEPARAMS')).addChildStruct(
        SaveGame.buildAutoSaveParams(moduleResRef, transition)
      );
    }else{
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE1')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE2')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE3')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE4')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE5')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'LIVE6')).value = '';
      nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'LIVECONTENT')).value = 0;
    }

    //Save the portraits of the current party
    const party = storyParty();
    for(let i = 0; i < party.length; i++){
      nfo.RootNode.addField(new GFFField(GFFDataType.RESREF, 'PORTRAIT'+i)).value = party[i].getPortraitResRef();
    }

    if(!isPCAutoSave){
      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'SAVEGAMENAME')).value = savename;
    }
    nfo.RootNode.addField(new GFFField(GFFDataType.DWORD, 'TIMEPLAYED')).value = GameState.PartyManager.GetPlayedSeconds();

    if(GameState.GameKey == GameEngineType.TSL){
      // TSL: TIMESTAMP, PCNAME, SAVENUMBER, STORYHINT0..9
      const timestampBuf = new Uint8Array(8);
      new DataView(timestampBuf.buffer).setBigUint64(0, saveTimeToTicks(saveTimeAt()), true);
      nfo.RootNode.addField(new GFFField(GFFDataType.DWORD64, 'TIMESTAMP')).setData(timestampBuf);

      nfo.RootNode.addField(new GFFField(GFFDataType.CEXOSTRING, 'PCNAME')).setValue(GameState.PartyManager.GetPlayerName());
      nfo.RootNode.addField(new GFFField(GFFDataType.DWORD, 'SAVENUMBER')).setValue(saveNumber | 0);
      for(let i = 0; i < 10; i++){
        nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'STORYHINT'+i)).setValue(GameState.PartyManager.StoryHints[i] | 0);
      }
    }else{
      // K1: single STORYHINT
      nfo.RootNode.addField(new GFFField(GFFDataType.BYTE, 'STORYHINT')).value = GameState.PartyManager.StoryHint | 0;
    }

    await nfo.export(path.join(directory, 'savenfo.res'));
  }

  /**
   * Exports the global variables to a GLOBALVARS.res file.
   *
   * This static method creates the GLOBALVARS.res file containing all the
   * current global variables from the GlobalVariableManager. The variables
   * are stored in different formats based on their type:
   * - Numbers: Stored as byte values
   * - Booleans: Stored as bit flags in a byte array
   * - Strings: Stored as ExoString values
   * - Locations: Stored as 6 float values (x, y, z, rx, ry, rz)
   *
   * @static
   * @async
   * @param {string} directory - The directory where the GLOBALVARS.res file should be created.
   * @returns {Promise<void>} Resolves when the GLOBALVARS.res file has been created.
   *
   * @throws {Error} Throws an error if the file cannot be created.
   *
   * @example
   * await SaveGame.ExportGlobalVars('Saves - Game1');
   * // GLOBALVARS.res file created with current global variables
   */
  static async ExportGlobalVars( directory: string ){
    console.log('ExportGlobalVars')
    let gvt = new GFFObject();
    gvt.FileType = 'GVT ';

    const GVM = GameState.GlobalVariableManager;
    // WriteTable walks identifiers in globalcat row order per type.
    const boolEntries = GVM.getCatalogByType('Boolean');
    const locEntries = GVM.getCatalogByType('Location');
    const numEntries = GVM.getCatalogByType('Number');
    const strEntries = GVM.getCatalogByType('String');

    //Global Booleans
    const catBooleanList  = gvt.RootNode.addField(new GFFField(GFFDataType.LIST, 'CatBoolean'));
    // WriteTable: ValBoolean size = (boolean_count >> 3) + 1
    const boolCount = boolEntries.length;
    const boolBuffer = new Uint8Array( (boolCount >> 3) + 1 );
    for(let i = 0; i < boolEntries.length; i++){
      const entry = boolEntries[i];
      const boolean = GVM.Globals.Boolean.get(entry.name.toLowerCase());
      const byte_offset = Math.floor( i / 8 );
      const bit_index = (i % 8);

      // MSB-first packing (WriteTable / SetBit)
      if(boolean?.value){
        boolBuffer[byte_offset] |= 1 << (7 - bit_index);
      }

      const boolStruct = new GFFStruct();
      boolStruct.addField( new GFFField(GFFDataType.CEXOSTRING, 'Name') ).setValue(boolean?.name ?? entry.name);
      catBooleanList.addChildStruct(boolStruct);
    }

    //Global Locations
    const catLocationList  = gvt.RootNode.addField(new GFFField(GFFDataType.LIST, 'CatLocation'));
    const locationBuffer = new Uint8Array(24 * 100);
    const locationDataView = new DataView(locationBuffer.buffer);

    for(let i = 0; i < locEntries.length; i++){
      const entry = locEntries[i];
      const location = GVM.Globals.Location.get(entry.name.toLowerCase());
      const value = location?.value;
      locationDataView.setFloat32( (24 * i) + 0, value?.position?.x ?? 0, true );
      locationDataView.setFloat32( (24 * i) + 4, value?.position?.y ?? 0, true );
      locationDataView.setFloat32( (24 * i) + 8, value?.position?.z ?? 0, true );
      locationDataView.setFloat32( (24 * i) + 12, value?.rotation?.x ?? 0, true );
      locationDataView.setFloat32( (24 * i) + 16, value?.rotation?.y ?? 0, true );
      locationDataView.setFloat32( (24 * i) + 20, value?.rotation?.z ?? 0, true );

      const locStruct = new GFFStruct();
      locStruct.addField( new GFFField(GFFDataType.CEXOSTRING, 'Name') ).setValue(location?.name ?? entry.name);
      catLocationList.addChildStruct(locStruct);
    }

    //Global Numbers
    const catNumberList  = gvt.RootNode.addField(new GFFField(GFFDataType.LIST, 'CatNumber'));
    const numberBuffer = new Uint8Array(numEntries.length);

    for(let i = 0; i < numEntries.length; i++){
      const entry = numEntries[i];
      const numberObj = GVM.Globals.Number.get(entry.name.toLowerCase());
      numberBuffer[i] = ((numberObj?.value ?? 0) & 0xFF);

      const numberStruct = new GFFStruct();
      numberStruct.addField( new GFFField(GFFDataType.CEXOSTRING, 'Name') ).setValue(numberObj?.name ?? entry.name);
      catNumberList.addChildStruct(numberStruct);
    }

    
    const catStringList  = gvt.RootNode.addField(new GFFField(GFFDataType.LIST, 'CatString'));

    gvt.RootNode.addField(new GFFField(GFFDataType.VOID, 'ValBoolean')).setData( boolBuffer );
    gvt.RootNode.addField(new GFFField(GFFDataType.VOID, 'ValLocation')).setData( locationBuffer );
    gvt.RootNode.addField(new GFFField(GFFDataType.VOID, 'ValNumber')).setData( numberBuffer );

    const valStringList  = gvt.RootNode.addField(new GFFField(GFFDataType.LIST, 'ValString'));
    for(let i = 0; i < strEntries.length; i++){
      const entry = strEntries[i];
      const stringObj = GVM.Globals.String.get(entry.name.toLowerCase());

      const stringCatStruct = new GFFStruct();
      stringCatStruct.addField( new GFFField(GFFDataType.CEXOSTRING, 'Name') ).setValue(stringObj?.name ?? entry.name);
      catStringList.addChildStruct(stringCatStruct);

      const stringValStruct = new GFFStruct();
      stringValStruct.addField( new GFFField(GFFDataType.CEXOSTRING, 'String') ).setValue(stringObj?.value ?? '');
      valStringList.addChildStruct(stringValStruct);
    }

    await gvt.export(path.join(directory, 'GLOBALVARS.res'));
  }

  /**
   * Scans the save game directory and loads all available save games.
   *
   * This static method searches the Saves directory for all folders containing
   * SAVEGAME.sav files and creates SaveGame instances for each one found.
   * The save games are added to the static saves array and the NEXT_SAVE_ID
   * is updated based on the highest save number found.
   *
   * @static
   * @async
   * @returns {Promise<void>} Resolves when all save games have been loaded.
   *
   * @throws {Error} Throws an error if the save directory cannot be read.
   *
   * @example
   * await SaveGame.GetSaveGames;
   * console.log(SaveGame.saves.length); // Number of save games found
   * console.log(SaveGame.NEXT_SAVE_ID); // Next available save ID
   */
  /**
   * List the save folders. With deferNFO the savenfo.res files are not read here;
   * call loadAllNFO later (the save/load menu does if it opens first).
   */
  static async GetSaveGames(deferNFO: boolean = false){
    try{
      const savegamesRAW = await GameFileSystem.readdir('Saves', {list_dirs: false, recursive: true});
      // Only the folders directly in Saves are saves; one copied inside another save is not.
      const saveFolders = savegamesRAW.map((file) => file.split(/[\\/]/))
        .filter((parts) => parts.length === 3 && parts[2] === 'SAVEGAME.sav')
        .map((parts) => parts[1]);

      const added: SaveGame[] = [];
      for(const saveFolder of saveFolders){
        const save = new SaveGame(saveFolder, { loadNFO: !deferNFO });
        SaveGame.AddSaveGame( save );
        added.push(save);
      }
      // Read-only folder access: saves that live in the install can be loaded but not deleted.
      await Promise.all(added.map(async (save) => {
        save.readOnly = await GameFileSystem.isInReadOnlyInstall(save.directory);
      }));
    }catch(e){
      try{
        //Make the default savegame directory
        await GameFileSystem.mkdir(SaveGame.base_directory);
      }catch(e){
        console.error(e);
      }
    }
  }

  /**
   * Deletes a save game from disk and removes it from the in-memory save list.
   *
   * Used by the Save/Load UI (and any other systems) to implement KotOR-style delete.
   */
  static async DeleteSave(save: SaveGame): Promise<boolean> {
    if (!(save instanceof SaveGame)) return false;
    if (!save.directory) return false;
    if (save.readOnly) return false;
    const removed = await GameFileSystem.rmdir(save.directory, { recursive: true });
    // A save that is still there (read-only install, permission error) stays in the list.
    if (!removed && await GameFileSystem.exists(save.directory)) return false;
    SaveGame.saves = SaveGame.saves.filter(s => s !== save);
    // The next save goes one past the highest left, so the last number is used again.
    SaveGame.NEXT_SAVE_ID = Math.max(0, ...SaveGame.saves.map((s) => s.getSaveNumber() || 0)) + 1;
    return true;
  }

  /**
   * Overwrites an existing save slot without prompting for a new name (vanilla KotOR behavior).
   */
  static async OverwriteSave(save: SaveGame): Promise<void> {
    if (!(save instanceof SaveGame)) return;
    if(save.getIsAutoSave()){
      await SaveGame.WriteAutoSave();
      return;
    }
    if(save.getIsQuickSave()){
      await SaveGame.QuickSave();
      return;
    }
    const replaceId = save.getSaveNumber();
    const existingName = save.getSaveName();
    await SaveGame.SaveCurrentGame(existingName, replaceId);
  }
  
  /** The directory path for the current save game (used internally) */
  static directory: string;

  /**
   * Adds a save game to the static saves array and updates the next save ID.
   *
   * This static method adds a SaveGame instance to the saves array and
   * updates the NEXT_SAVE_ID if the added save game has a higher ID than
   * the current next ID. This ensures that new saves get unique IDs.
   *
   * @static
   * @param {SaveGame} savegame - The SaveGame instance to add to the list.
   * @returns {void}
   *
   * @example
   * const saveGame = new SaveGame('000001 - AUTOSAVE');
   * SaveGame.AddSaveGame(saveGame);
   * // saveGame is now in SaveGame.saves array
   */
  static AddSaveGame( savegame: SaveGame ){
    if(!(savegame instanceof SaveGame)){ return; }

    const len = SaveGame.saves.push( savegame );
    const lastSave = SaveGame.saves[len - 1];
    const saveNumber = lastSave.getSaveNumber();
    if(saveNumber >= SaveGame.NEXT_SAVE_ID){
      SaveGame.NEXT_SAVE_ID = saveNumber + 1;
    }
  }

  /**
   * Most recent save, or with a name the most recent one of that character
   * (TSL saves carry the player's name). The save this game was loaded from is
   * always that character's: one made while playing a companion may carry the
   * companion's name. Prefers newest TIMESTAMP; falls back to highest folder
   * id. The savenfo.res files must have been read.
   */
  static GetMostRecentSave(pcName?: string): SaveGame | undefined {
    const wanted = pcName?.toLowerCase();
    const saves = (SaveGame.saves ?? []).filter((save) => {
      if(!save) return false;
      return wanted === undefined || save === GameState.SaveGame || (save.PCNAME || '').toLowerCase() === wanted;
    });
    if(!saves.length) return undefined;

    let best: SaveGame | undefined;
    let bestTime = -1;
    for(let i = 0; i < saves.length; i++){
      const save = saves[i];
      const t = save.TIMESTAMP instanceof Date ? save.TIMESTAMP.getTime() : 0;
      if(t > bestTime){
        bestTime = t;
        best = save;
      }
    }

    if(best) return best;

    // Fallback: highest numeric folder prefix
    return saves.sort((a, b) => {
      const na = parseInt(a.folderName?.split(' - ')[0] || '0', 10) || 0;
      const nb = parseInt(b.folderName?.split(' - ')[0] || '0', 10) || 0;
      return nb - na;
    })[0];
  }

}

ModuleSaveTable.autoSaveWriter = () => SaveGame.WriteAutoSave();
