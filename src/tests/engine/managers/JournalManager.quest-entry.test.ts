/**
 * JournalManager.AddJournalQuestEntry — quests come from global.jrl, not plot.2da.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const giveXP = jest.fn();
const plotsByIndex: Record<number, { xp: number }> = { 7: { xp: 200 } };

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    UINotificationManager: { EnableUINotificationIconType: () => {} },
    StatusSummaryManager: undefined,
    PartyManager: { GiveXP: (xp: number) => giveXP(xp) },
    module: undefined,
    SWRuleSet: {
      // TSL: plot.2da has XP rows but no quest labels.
      GetPlotByLabel: () => undefined,
      GetPlotByIndex: (i: number) => plotsByIndex[i],
    },
    JournalManager: undefined as unknown,
  },
}));

import { GameState } from "@engine/runtime/GameState";
import { JournalManager } from "@engine/managers/JournalManager";
import { JournalCategory } from "@engine/world/JournalCategory";
import { JournalCategoryEntry } from "@engine/world/JournalCategoryEntry";
import { JournalEntry } from "@engine/world/JournalEntry";

function quest(tag: string, plotIndex: number, states: Array<[number, number]>): JournalCategory {
  const category = new JournalCategory();
  category.tag = tag;
  category.plot_index = plotIndex;
  for(const [id, xp] of states){
    const e = new JournalCategoryEntry();
    e.id = id;
    e.xp_percentage = xp;
    e.hasXPPercentage = true;
    category.entries.push(e);
  }
  return category;
}

describe("JournalManager.AddJournalQuestEntry", () => {
  beforeEach(() => {
    (GameState as any).JournalManager = JournalManager;
    JournalManager.Entries = [];
    JournalManager.Categories = [quest("czerka_attack", 7, [[10, 0], [30, 0.5], [40, 1]])];
    giveXP.mockClear();
  });

  it("updates a quest that has no plot.2da label", () => {
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 10)).toBe(true);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 30)).toBe(true);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(30);
  });

  it("only moves forward unless override is allowed", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 10)).toBe(false);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 30)).toBe(false);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(30);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 10, true)).toBe(true);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(10);
  });

  it("treats a negative state as its absolute value", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", -30);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(30);
  });

  it("awards the state's share of the quest's plot XP", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 10);
    expect(giveXP).not.toHaveBeenCalled();
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    expect(giveXP).toHaveBeenLastCalledWith(100);
    JournalManager.AddJournalQuestEntry("czerka_attack", 40);
    expect(giveXP).toHaveBeenLastCalledWith(200);
    // A repeat of the current state awards nothing.
    JournalManager.AddJournalQuestEntry("czerka_attack", 40);
    expect(giveXP).toHaveBeenCalledTimes(2);
  });

  it("keeps a quest missing from global.jrl and saves it by tag and state", () => {
    expect(JournalManager.AddJournalQuestEntry("unknown_quest", 5)).toBe(true);
    const entry = JournalManager.GeJournalEntryByTag("unknown_quest");
    const struct = entry.toStruct();
    expect(struct.getFieldByLabel("JNL_PlotID").getValue()).toBe("unknown_quest");
    expect(struct.getFieldByLabel("JNL_State").getValue()).toBe(5);
    expect(giveXP).not.toHaveBeenCalled();
  });

  it("skips state 0 for a quest not yet in the journal unless override is allowed", () => {
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 0)).toBe(false);
    expect(JournalManager.Entries.length).toBe(0);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 0, true)).toBe(true);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(0);
  });

  it("re-awards the last entry XP when the new state has no global.jrl entry", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    expect(giveXP).toHaveBeenLastCalledWith(100);
    JournalManager.AddJournalQuestEntry("czerka_attack", 33);
    expect(giveXP).toHaveBeenCalledTimes(2);
    expect(giveXP).toHaveBeenLastCalledWith(100);
  });

  it("keeps the last entry XP when the new state has no XP_Percentage field", () => {
    const category = JournalManager.GetCategoryByTag("czerka_attack");
    const bare = new JournalCategoryEntry();
    bare.id = 35;
    category.entries.push(bare);
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    JournalManager.AddJournalQuestEntry("czerka_attack", 35);
    expect(giveXP).toHaveBeenLastCalledWith(100);
  });

  it("a state with XP_Percentage 0 resets the entry XP", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 30, true);
    JournalManager.AddJournalQuestEntry("czerka_attack", 10, true);
    expect(giveXP).toHaveBeenCalledTimes(1);
  });

  it("a loaded entry recomputes its entry XP from global.jrl", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    const struct = JournalManager.GeJournalEntryByTag("czerka_attack").toStruct();
    const loaded = JournalEntry.FromStruct(struct);
    expect(JournalManager.GetQuestEntryXP(loaded)).toBe(100);
  });
});