import * as path from 'path';
import { GameState } from '@engine/runtime/GameState';
import { CurrentGame } from '@engine/save/CurrentGame';
import { GameFileSystem } from '@core/filesystem/GameFileSystem';
import type { TwoDAObject } from '@core/resource/TwoDAObject';
import { GameEngineType } from '@core/enums/engine/GameEngineType';

/**
 * modulesave.2da AutoSaveOnEnter column values.
 * TSL AutoSaveOnEnteringModule / K1 StartNewModule path.
 */
export enum ModuleAutoSaveOnEnter {
  No = 'no',
  Yes = 'yes',
  Force = 'force',
}

/**
 * modulesave.2da helpers — IncludeModuleInSave, AutoSaveOnEnteringModule,
 * DoModuleEnterSaveCleanup (TSL).
 */
export class ModuleSaveTable {

  /** UpdateAutoSaveTimer threshold 0xdbba1 ms (~15 min). */
  static readonly AUTO_SAVE_INTERVAL_MS = 0xdbba1;

  /** Accumulated play time toward next timed autosave (ms). */
  static autoSaveAccumMs = 0;
  /** Set when the 15-minute timer elapses; consumed by AutoSaveOnEnter=yes. */
  static autoSaveDue = false;

  /** DoSinglePlayerAutoSave only asks for an autosave; a later game tick writes it. */
  static autoSaveRequested = false;
  /** Writes the script autosave (SaveGame registers it). */
  static autoSaveWriter?: () => Promise<void>;

  /**
   * Writes a requested script autosave once the party leader stands in a
   * ready area. TSL also needs a party member above 1 HP. Either way the
   * request is dropped once that point is reached.
   */
  static processAutoSaveRequest(): boolean {
    if(!ModuleSaveTable.autoSaveRequested) return false;
    if(GameState.isLoadingSave || GameState.loadingModule) return false;
    const leader = GameState.PartyManager?.party?.[0];
    if(!GameState.module?.area || !leader?.area) return false;

    ModuleSaveTable.autoSaveRequested = false;
    if(GameState.GameKey == GameEngineType.TSL){
      const party = GameState.PartyManager.party.slice(0, 3);
      if(!party.some(member => (member?.getHP?.() ?? 0) > 1)) return false;
    }
    void ModuleSaveTable.autoSaveWriter?.();
    return true;
  }

  static getTable(): TwoDAObject | undefined {
    return GameState.TwoDAManager?.datatables?.get('modulesave');
  }

  /** Case-insensitive cell read (binary 2DA columns may be mixed-case). */
  static cell(row: any, column: string): any {
    if(!row || !column) return undefined;
    if(Object.prototype.hasOwnProperty.call(row, column)) return row[column];
    const lower = column.toLowerCase();
    for(const key of Object.keys(row)){
      if(key.toLowerCase() === lower) return row[key];
    }
    return undefined;
  }

  static isBlank(value: any): boolean {
    return value === null || value === undefined || value === '' || value === '****';
  }

  static getRow(moduleName: string): any | undefined {
    const table = ModuleSaveTable.getTable();
    if(!table) return undefined;
    const name = (moduleName || '').toLowerCase();
    if(!name) return undefined;
    for(const key of Object.keys(table.rows)){
      const row = table.rows[key];
      const modName = ModuleSaveTable.cell(row, 'modulename');
      if(!ModuleSaveTable.isBlank(modName) && String(modName).toLowerCase() === name){
        return row;
      }
    }
    return undefined;
  }

  /**
   * IncludeModuleInSave — default true when table/row missing.
   */
  static includeInSave(moduleName: string): boolean {
    const table = ModuleSaveTable.getTable();
    if(!table) return true;
    const row = ModuleSaveTable.getRow(moduleName);
    if(!row) return true;
    const raw = ModuleSaveTable.cell(row, 'includeinsave');
    if(ModuleSaveTable.isBlank(raw)) return true;
    const n = parseInt(String(raw), 10);
    if(Number.isNaN(n)) return true;
    return n !== 0;
  }

  /**
   * AutoSaveOnEnter cell: undefined when the row or cell is missing, otherwise
   * the lowercased text (which may be none of force / no / yes).
   */
  static getAutoSaveOnEnter(moduleName: string): string | undefined {
    const row = ModuleSaveTable.getRow(moduleName);
    if(!row) return undefined;
    const raw = ModuleSaveTable.cell(row, 'autosaveonenter');
    if(ModuleSaveTable.isBlank(raw)) return undefined;
    return String(raw).toLowerCase();
  }

  /** The name modulesave.2da gives a module, or nothing: what a PC autosave is listed under. */
  static getSavedAreaName(moduleName: string): string {
    const strRef = ModuleSaveTable.getAreaNameStrRef(moduleName);
    return strRef >= 0 ? GameState.TLKManager?.GetStringById?.(strRef)?.Value || '' : '';
  }

  /** AreaName STRREF for PC autosave NFO (DoPCAutosave). -1 if unset. */
  static getAreaNameStrRef(moduleName: string): number {
    const row = ModuleSaveTable.getRow(moduleName);
    if(!row) return -1;
    const raw = ModuleSaveTable.cell(row, 'areaname');
    if(ModuleSaveTable.isBlank(raw)) return -1;
    const n = parseInt(String(raw), 10);
    return Number.isNaN(n) ? -1 : n;
  }

  static getDeleteSaveGroupOnEnter(moduleName: string): number | null {
    const row = ModuleSaveTable.getRow(moduleName);
    if(!row) return null;
    const raw = ModuleSaveTable.cell(row, 'deletesavegrouponenter');
    if(ModuleSaveTable.isBlank(raw)) return null;
    const n = parseInt(String(raw), 10);
    return Number.isNaN(n) ? null : n;
  }

  static isIniAutoSaveEnabled(): boolean {
    if(!GameState.iniConfig) return true;
    const raw = GameState.iniConfig.getProperty('Game Options.AutoSave');
    if(raw === undefined || raw === null || raw === '') return true;
    return parseInt(String(raw), 10) !== 0;
  }

  static clearAutoSaveTimer(): void {
    ModuleSaveTable.autoSaveAccumMs = 0;
    ModuleSaveTable.autoSaveDue = false;
  }

  /**
   * UpdateAutoSaveTimer — accumulate wall time; mark due at ~15 min.
   * @param deltaSeconds frame delta in seconds
   */
  static updateAutoSaveTimer(deltaSeconds: number): boolean {
    if(ModuleSaveTable.autoSaveDue) return true;
    if(!(deltaSeconds > 0)) return false;
    ModuleSaveTable.autoSaveAccumMs += deltaSeconds * 1000;
    if(ModuleSaveTable.autoSaveAccumMs >= ModuleSaveTable.AUTO_SAVE_INTERVAL_MS){
      ModuleSaveTable.autoSaveAccumMs = 0;
      ModuleSaveTable.autoSaveDue = true;
      return true;
    }
    return false;
  }

  /**
   * AutoSaveOnEnteringModule.
   * force → always; no → never; yes → only if timer due and INI AutoSave on;
   * missing table/row/column → autosave (and clear timer).
   */
  static shouldAutoSaveOnEnteringModule(moduleName: string): boolean {
    const table = ModuleSaveTable.getTable();
    if(!table){
      ModuleSaveTable.clearAutoSaveTimer();
      return true;
    }

    const mode = ModuleSaveTable.getAutoSaveOnEnter(moduleName);
    if(mode === undefined){
      // String entry failed / blank → clear timer, autosave
      ModuleSaveTable.clearAutoSaveTimer();
      return true;
    }

    if(mode === ModuleAutoSaveOnEnter.Force){
      ModuleSaveTable.clearAutoSaveTimer();
      return true;
    }
    if(mode === ModuleAutoSaveOnEnter.No) return false;
    // yes, or any other text: only once the timer is due. Only "yes" honours
    // the AutoSave option.
    if(!ModuleSaveTable.autoSaveDue) return false;
    if(mode === ModuleAutoSaveOnEnter.Yes && !ModuleSaveTable.isIniAutoSaveEnabled()) return false;
    ModuleSaveTable.clearAutoSaveTimer();
    return true;
  }

  /**
   * DoModuleEnterSaveCleanup
   * delete GAMEINPROGRESS.sav for every module whose SaveGroup matches
   * the destination's DeleteSaveGroupOnEnter.
   */
  static async doModuleEnterSaveCleanup(moduleName: string): Promise<void> {
    const deleteGroup = ModuleSaveTable.getDeleteSaveGroupOnEnter(moduleName);
    if(deleteGroup === null) return;

    const table = ModuleSaveTable.getTable();
    if(!table) return;

    for(const key of Object.keys(table.rows)){
      const row = table.rows[key];
      const sgRaw = ModuleSaveTable.cell(row, 'savegroup');
      if(ModuleSaveTable.isBlank(sgRaw)) continue;
      const sg = parseInt(String(sgRaw), 10);
      if(Number.isNaN(sg) || sg !== deleteGroup) continue;

      const otherName = ModuleSaveTable.cell(row, 'modulename');
      if(ModuleSaveTable.isBlank(otherName)) continue;

      const savPath = path.join(
        CurrentGame.gameinprogress_dir,
        String(otherName).toLowerCase() + '.sav'
      );
      try{
        if(await GameFileSystem.exists(savPath)){
          await GameFileSystem.unlink(savPath);
        }
      }catch(e){
        console.warn('ModuleSaveTable.doModuleEnterSaveCleanup', savPath, e);
      }
    }
  }

  /**
   * Load screen image a PC autosave shows in the save list: the module's
   * loadscreens.2da row, else load_<module>.
   */
  static getLoadScreenForModule(moduleName: string): string {
    const name = (moduleName || '').toLowerCase();
    const bmp = ModuleSaveTable.loadScreenRowBmp(name);
    return bmp || ('load_' + name);
  }

  /** loadscreens.2da "default" row image. */
  static getDefaultLoadScreen(): string {
    return ModuleSaveTable.loadScreenRowBmp('default');
  }

  static loadScreenRowBmp(rowLabel: string): string {
    return ModuleSaveTable.loadScreenCell(rowLabel, 'bmpresref');
  }

  /** loadscreens.2da music for a module (the load screen music a PC autosave records). */
  static getLoadMusicForModule(moduleName: string): string {
    return ModuleSaveTable.loadScreenCell((moduleName || '').toLowerCase(), 'musicresref')
      || ModuleSaveTable.loadScreenCell('default', 'musicresref');
  }

  static loadScreenCell(rowLabel: string, column: string): string {
    const table = GameState.TwoDAManager?.datatables?.get('loadscreens');
    if(!table || !rowLabel) return '';
    for(const key of Object.keys(table.rows)){
      const row = table.rows[key];
      if(String(row?.__rowlabel ?? '').toLowerCase() !== rowLabel) continue;
      const value = ModuleSaveTable.cell(row, column);
      return ModuleSaveTable.isBlank(value) ? '' : String(value);
    }
    return '';
  }

  /** Resolve display AREANAME for a module (modulesave STRREF, else live area). */
  static getAreaNameForModule(moduleName: string): string {
    const saved = ModuleSaveTable.getSavedAreaName(moduleName);
    if(saved) return saved;
    if(GameState.module && (GameState.module.filename || '').toLowerCase() === (moduleName || '').toLowerCase()){
      try{
        return GameState.module.area?.areaName?.getValue?.() || '';
      }catch(e){
        return '';
      }
    }
    return '';
  }

}
