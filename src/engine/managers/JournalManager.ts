import { isMultiplayerGuest } from "@engine/multiplayer/multiplayerRole";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { ResourceLoader } from "@engine/loaders";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { JournalCategory } from "@engine/world/JournalCategory";
import { JournalEntry } from "@engine/world/JournalEntry";
import { UIIconTimerType } from "@engine/enums/engine/UIIconTimerType";
import { GameState } from "@engine/runtime/GameState";
import { StatusUpdate } from "@engine/rules/StatusSummary";
import { ModuleCalendar } from "@engine/module/ModuleCalendar";
import { GameEngineType } from "@core/enums/engine";

const FEEDBACK_JOURNAL_UPDATED = 0xb8;

/** module world-notice entry (AddJournalWorldEntry*). */
export interface JournalWorldEntry {
  id: number;
  text: string;
  title: string;
  date: number;
  time: number;
  /** Present when created via AddJournalWorldEntryStrref. */
  strref?: number;
  titleStrref?: number;
}

/**
 * JournalManager class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file JournalManager.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class JournalManager {
  static Categories: JournalCategory[] = [];
  static Entries: JournalEntry[] = [];
  /** world notices (script-visible; MenuJournal UI not wired yet). */
  static WorldEntries: JournalWorldEntry[] = [];
  static SortOrder: number = 0;
  /** A quest was added or updated: the journal opens in received order next time. */
  static ResetSortOnOpen: boolean = false;
  static gff: GFFObject;

  static AddEntry(entry: JournalEntry){
    JournalManager.Entries.push(entry);
  }

  static ClearEntries(){
    JournalManager.Entries = [];
  }

  static GetCategoryByTag(tag: string = ''): JournalCategory {
    return JournalManager.Categories.find( (cat: JournalCategory) => {
      return cat.tag.toLocaleLowerCase() == tag.toLocaleLowerCase();
    });
  }

  static GeJournalEntryByTag(tag: string = ''): JournalEntry {
    return JournalManager.Entries.find( (entry: JournalEntry) => {
      return entry.plot_id.toLocaleLowerCase() == tag.toLocaleLowerCase();
    });
  }

  static GetJournalEntryState(szPlotID: string = ''): number {
    const entry = JournalManager.GeJournalEntryByTag(szPlotID);
    if(entry){
      return entry.state;
    }
    return 0;
  }

  static GetJournalQuestExperience(szPlotID: string = ''): number {
    return GameState.SWRuleSet.GetPlotByLabel(szPlotID)?.xp || 0;
  }

  /** Stamp JNL_Date / JNL_Time from module calendar (Mod_PauseDay / Mod_PauseTime). */
  static stampEntryTime(entry: JournalEntry){
    const tm = GameState.module?.timeManager;
    entry.date = tm?.pauseDay ?? 0;
    entry.time = tm?.pauseTime ?? 0;
  }

  /**
   * Compare journal entries by received calendar time (pauseDay, then pauseTime).
   * Negative when a is earlier than b.
   */
  static compareReceived(a: JournalEntry, b: JournalEntry): number {
    return ModuleCalendar.comparePauseDayTime(a.date, a.time, b.date, b.time);
  }

  /**
   * Set a quest's journal state. Any tag is accepted: quests are described by
   * global.jrl, not plot.2da (TSL's plot.2da has no quest labels).
   * Without allowOverrideHigher the state only moves forward from the current
   * state (0 for a quest not in the journal yet); a repeat changes nothing.
   * Each update awards the quest's stored entry XP. The Status Summary lists
   * that XP for conversation updates, and for script updates in TSL only.
   * A tag that is not in global.jrl keeps the first state it was given, and
   * its updates are not announced.
   */
  static AddJournalQuestEntry(szPlotID: string = '', state: number = 0, allowOverrideHigher: boolean = false, fromDialog: boolean = false): boolean {
    // The host keeps the journal and sends it.
    if(isMultiplayerGuest()) return false;
    szPlotID = String(szPlotID ?? '');
    state = Math.abs(state | 0);

    let entry = JournalManager.GeJournalEntryByTag(szPlotID);
    if(!allowOverrideHigher && state <= (entry?.state ?? 0)){
      return false;
    }

    const listed = !!JournalManager.GetCategoryByTag(szPlotID);
    if(listed){
      GameState.UINotificationManager.EnableUINotificationIconType(UIIconTimerType.JOURNAL_ENTRY_ADDED);
    }else if(entry){
      JournalManager.stampEntryTime(entry);
      return true;
    }
    if(!entry){
      entry = new JournalEntry();
      entry.plot_id = szPlotID;
      JournalManager.AddEntry(entry);
    }
    entry.state = state;
    JournalManager.stampEntryTime(entry);
    entry.load();
    // The stored XP only changes when global.jrl has this state with an
    // XP_Percentage; otherwise the quest keeps (and awards) its last value.
    if(entry.category && entry.entry?.hasXPPercentage){
      entry.questXP = JournalManager.ComputeQuestEntryXP(entry);
    }
    if(!listed){ return true; }
    JournalManager.journalUpdated(entry);

    const xp = JournalManager.GetQuestEntryXP(entry);
    if(xp !== 0){
      GameState.PartyManager?.GiveXP?.(xp);
      if(fromDialog || GameState.GameKey == GameEngineType.TSL){
        GameState.StatusSummaryManager?.UpdateStatus(StatusUpdate.XP, xp);
      }
    }
    return true;
  }

  /** The quest's stored entry XP. */
  static GetQuestEntryXP(entry: JournalEntry): number {
    return entry?.questXP | 0;
  }

  /**
   * XP for the entry's current state: the quest's plot.2da XP (by its
   * global.jrl PlotIndex) scaled by the state's XP_Percentage, rounded.
   */
  static ComputeQuestEntryXP(entry: JournalEntry): number {
    if(!entry?.category || !entry.entry) return 0;
    const percentage = Number(entry.entry.xp_percentage) || 0;
    const base = GameState.SWRuleSet.GetPlotByIndex(entry.category.plot_index)?.xp || 0;
    return Math.trunc(base * percentage + 0.5);
  }

  /** The Status Summary reports the update, with the new or completed quest sound. */
  static journalUpdated(entry: JournalEntry){
    if(entry) entry.isNew = true;
    JournalManager.ResetSortOnOpen = true;
    if(entry) GameState.FeedbackMessageManager?.SendFeedbackMessage?.(FEEDBACK_JOURNAL_UPDATED, [entry.category?.name?.getValue?.() ?? '']);
    const summary = GameState.StatusSummaryManager;
    if(!summary) return;
    summary.UpdateStatus(StatusUpdate.JOURNAL);
    summary.UpdateStatus(entry?.isComplete?.() ? StatusUpdate.QUEST_COMPLETE_SOUND : StatusUpdate.NEW_QUEST_SOUND);
  }

  /** Whether a quest was added or updated since the player last looked at it. */
  static HasNewEntries(): boolean {
    return JournalManager.Entries.some((entry) => entry.isNew);
  }

  /** Removing a quest is announced like an update to it. */
  static RemoveJournalQuestEntry(szPlotID: string = ''): boolean {
    const entry = JournalManager.GeJournalEntryByTag(szPlotID);
    const index = JournalManager.Entries.indexOf(entry);
    if(index >= 0){
      JournalManager.Entries.splice(index, 1);
      JournalManager.journalUpdated(entry);
      return true;
    }
    return false;
  }

  static PlotExists(szPlotID: string = ''): boolean {
    return !!GameState.SWRuleSet.GetPlotByLabel(szPlotID);
  }

  static stampWorldEntryTime(entry: JournalWorldEntry){
    const tm = GameState.module?.timeManager;
    entry.date = tm?.pauseDay ?? 0;
    entry.time = tm?.pauseTime ?? 0;
  }

  /** AddWorldJournalEntry — replace existing id if present. */
  static AddWorldEntry(id: number, text: string = '', title: string = ''): void {
    const entryId = id | 0;
    let entry = JournalManager.WorldEntries.find((e) => e.id === entryId);
    if(!entry){
      entry = { id: entryId, text: '', title: '', date: 0, time: 0 };
      JournalManager.WorldEntries.push(entry);
    }
    entry.text = String(text ?? '');
    entry.title = String(title ?? '');
    delete entry.strref;
    delete entry.titleStrref;
    JournalManager.stampWorldEntryTime(entry);
  }

  /** AddWorldJournalEntryStrref. */
  static AddWorldEntryStrref(strrefText: number, strrefTitle: number): void {
    const textRef = strrefText | 0;
    const titleRef = strrefTitle | 0;
    const text = GameState.TLKManager?.GetStringById?.(textRef)?.Value
      ?? GameState.TLKManager?.GetStringById?.(textRef)?.getDisplayText?.()
      ?? '';
    const title = GameState.TLKManager?.GetStringById?.(titleRef)?.Value
      ?? GameState.TLKManager?.GetStringById?.(titleRef)?.getDisplayText?.()
      ?? '';
    // Use text strref as id so DeleteWorldEntryStrref can find it
    let entry = JournalManager.WorldEntries.find((e) => e.strref === textRef || e.id === textRef);
    if(!entry){
      entry = { id: textRef, text: '', title: '', date: 0, time: 0 };
      JournalManager.WorldEntries.push(entry);
    }
    entry.id = textRef;
    entry.text = String(text ?? '');
    entry.title = String(title ?? '');
    entry.strref = textRef;
    entry.titleStrref = titleRef;
    JournalManager.stampWorldEntryTime(entry);
  }

  static DeleteAllWorldEntries(): void {
    JournalManager.WorldEntries.length = 0;
  }

  static DeleteWorldEntry(id: number): void {
    const entryId = id | 0;
    JournalManager.WorldEntries = JournalManager.WorldEntries.filter((e) => e.id !== entryId);
  }

  static DeleteWorldEntryStrref(strref: number): void {
    const ref = strref | 0;
    JournalManager.WorldEntries = JournalManager.WorldEntries.filter(
      (e) => e.strref !== ref && e.id !== ref
    );
  }

  static LoadJournal(){
    return new Promise<void>( (resolve, reject) => {
      ResourceLoader.loadResource(ResourceTypes.jrl, 'global').then((buffer: Uint8Array) => {
        JournalManager.gff = new GFFObject(buffer);
        if(JournalManager.gff.RootNode.hasField('Categories')){
          JournalManager.Categories = [];
          const categories = JournalManager.gff.RootNode.getFieldByLabel('Categories').getChildStructs();
          for(let i = 0; i < categories.length; i++){
            const struct = categories[i];
            JournalManager.Categories.push( JournalCategory.FromStruct(struct) );
          }
        }
        resolve();
      }).catch( (e) => {
        console.warn(`Failed to load global.jrl`);
        console.error(e);
        resolve();
      });
    });

  }

}
