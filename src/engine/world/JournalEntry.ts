import { GameState } from "@engine/runtime/GameState";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFStruct } from "@core/resource/GFFStruct";
import { JournalCategory } from "@engine/world/JournalCategory";
import { JournalCategoryEntry } from "@engine/world/JournalCategoryEntry";
import { ModuleCalendar } from "@engine/module/ModuleCalendar";
import type { SWPlot } from "@engine/rules/SWPlot";

/**
 * JournalEntry class.
 *
 * KotOR JS - A remake of the Odyssey Game Engine that powered KotOR I & II
 *
 * @file JournalEntry.ts
 * @author KobaltBlu <https://github.com/KobaltBlu>
 * @license {@link https://www.gnu.org/licenses/gpl-3.0.txt|GPLv3}
 */
export class JournalEntry {
  date: number = 0;
  plot_id: string = '';
  state: number = 0;
  time: number = 0;
  /** Added or updated since the player last looked at it in the journal. */
  isNew: boolean = false;
  /** XP awarded when this quest updates; set from global.jrl XP_Percentage. */
  questXP: number = 0;

  category: JournalCategory;
  entry: JournalCategoryEntry;
  plot: SWPlot;

  constructor(){

  }

  getName(): string {
    return this.category?.name?.getTLKValue?.() ?? '';
  }

  /** Used by default list PROTOITEM rows (`setText(node)` → `toString`). */
  toString(): string {
    return this.getName();
  }

  getEntryText(): string {
    return this.entry?.text?.getTLKValue?.() ?? '';
  }

  /**
   * SJournalEntry done flag — category entry `End != 0` puts the quest
   * on the completed (done) list instead of the active list.
   */
  isComplete(): boolean {
    return !!(this.entry?.end);
  }

  /**
   * Format JNL_Date / JNL_Time as a calendar date string for UI lists.
   * Uses the 28-day / 12-month conversion from Mod_PauseDay.
   */
  getReceivedDateLabel(): string {
    return ModuleCalendar.formatPauseDayLabel(this.date);
  }

  load(): void {
    this.category = GameState.JournalManager.GetCategoryByTag(this.plot_id);
    if(this.category){
      // A state global.jrl does not have leaves the text of the last one.
      const entry = this.category.getEntryById(this.state);
      if(entry){
        this.entry = entry;
      }else{
        console.warn(`JournalEntry.load: Invalid State "${this.state}"`);
      }
    }else{
      console.warn(`JournalEntry.load: Invalid Category "${this.plot_id}"`);
    }
    const plot = GameState.SWRuleSet.GetPlotByLabel(this.plot_id);
    if(!plot){ return; }
    
    this.plot = plot;
  }

  getExperience(): number {
    if(this.plot){
      return this.plot.xp;
    }
    return 0;
  }

  toStruct(id: number = 0){
    const struct = new GFFStruct(id);
    struct.addField(new GFFField(GFFDataType.DWORD, 'JNL_Date', this.date));
    struct.addField(new GFFField(GFFDataType.DWORD, 'JNL_Time', this.time));
    struct.addField(new GFFField(GFFDataType.CEXOSTRING, 'JNL_PlotID', this.category?.tag ?? this.plot_id));
    struct.addField(new GFFField(GFFDataType.INT, 'JNL_State', this.state));
    return struct;
  }

  static FromStruct(struct: GFFStruct): JournalEntry {
    const entry = new JournalEntry();
    if(struct instanceof GFFStruct){
      if(struct.hasField('JNL_Date'))   entry.date    = struct.getFieldByLabel('JNL_Date')?.getValue();
      if(struct.hasField('JNL_PlotID')) entry.plot_id = struct.getFieldByLabel('JNL_PlotID')?.getValue();
      if(struct.hasField('JNL_State'))  entry.state   = struct.getFieldByLabel('JNL_State')?.getValue();
      if(struct.hasField('JNL_Time'))   entry.time    = struct.getFieldByLabel('JNL_Time')?.getValue();

      entry.load();
      if(entry.category && entry.entry?.hasXPPercentage){
        entry.questXP = GameState.JournalManager?.ComputeQuestEntryXP?.(entry) ?? 0;
      }

    }
    return entry;
  }

}