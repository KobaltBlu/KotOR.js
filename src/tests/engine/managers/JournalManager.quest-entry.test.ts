/**
 * JournalManager.AddJournalQuestEntry — quests come from global.jrl, not plot.2da.
 * @jest-environment node
 */
import { beforeEach, describe, expect, it, jest } from "@jest/globals";

const giveXP = jest.fn();
const updateStatus = jest.fn();
const plotsByIndex: Record<number, { xp: number }> = { 7: { xp: 200 } };

jest.mock("@engine/runtime/GameState", () => ({
  GameState: {
    UINotificationManager: { EnableUINotificationIconType: () => {} },
    StatusSummaryManager: { UpdateStatus: (id: number, value?: number) => updateStatus(id, value) },
    GameKey: "KOTOR",
    PartyManager: { GiveXP: (xp: number) => giveXP(xp) },
    module: undefined as any,
    SWRuleSet: {
      // TSL: plot.2da has XP rows but no quest labels.
      GetPlotByLabel: (): undefined => undefined,
      GetPlotByIndex: (i: number) => plotsByIndex[i],
    },
    JournalManager: undefined as unknown,
  },
}));

import { GameState } from "@engine/runtime/GameState";
import { GameEngineType } from "@core/enums/engine";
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
    updateStatus.mockClear();
    (GameState as any).GameKey = GameEngineType.KOTOR;
  });

  it("updates a quest that has no plot.2da label", () => {
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 10)).toBe(true);
    expect(JournalManager.AddJournalQuestEntry("czerka_attack", 30)).toBe(true);
    expect(JournalManager.GetJournalEntryState("czerka_attack")).toBe(30);
  });

  it("reports the update with the quest's name before the status summary", () => {
    const order: unknown[] = [];
    (GameState as any).FeedbackMessageManager = { SendFeedbackMessage: (id: number, customs: string[]) => order.push([id, customs]) };
    updateStatus.mockImplementationOnce(() => { order.push("summary"); });
    JournalManager.Categories[0].name = { getValue: () => "Rescue" } as any;
    JournalManager.AddJournalQuestEntry("czerka_attack", 10);
    delete (GameState as any).FeedbackMessageManager;
    expect(order).toEqual([[0xb8, ["Rescue"]], "summary"]);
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

  it("keeps the first state of a quest missing from global.jrl, and says nothing about it", () => {
    JournalManager.AddJournalQuestEntry("unknown_quest", 5);
    expect(JournalManager.AddJournalQuestEntry("unknown_quest", 9)).toBe(true);
    expect(JournalManager.GetJournalEntryState("unknown_quest")).toBe(5);
    expect(updateStatus).not.toHaveBeenCalled();
  });

  it("keeps the last text when the new state has none, and saves the new state", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 30);
    JournalManager.AddJournalQuestEntry("czerka_attack", 33);
    const entry = JournalManager.GeJournalEntryByTag("czerka_attack");
    expect(entry.entry.id).toBe(30);
    expect(entry.toStruct().getFieldByLabel("JNL_State").getValue()).toBe(33);
  });

  it("announces a removed quest", () => {
    JournalManager.AddJournalQuestEntry("czerka_attack", 10);
    updateStatus.mockClear();
    expect(JournalManager.RemoveJournalQuestEntry("czerka_attack")).toBe(true);
    expect(updateStatus).toHaveBeenCalledTimes(2);
    expect(JournalManager.RemoveJournalQuestEntry("czerka_attack")).toBe(false);
    expect(updateStatus).toHaveBeenCalledTimes(2);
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

  describe("Status Summary XP", () => {
    const xpStatus = () => updateStatus.mock.calls.filter(([id]) => id === 2).map(([, v]) => v);

    it("K1 script updates award XP without listing it", () => {
      JournalManager.AddJournalQuestEntry("czerka_attack", 30);
      expect(giveXP).toHaveBeenLastCalledWith(100);
      expect(xpStatus()).toEqual([]);
    });

    it("K1 conversation updates list the XP", () => {
      JournalManager.AddJournalQuestEntry("czerka_attack", 30, false, true);
      expect(xpStatus()).toEqual([100]);
    });

    it("TSL lists the XP for script and conversation updates", () => {
      (GameState as any).GameKey = GameEngineType.TSL;
      JournalManager.AddJournalQuestEntry("czerka_attack", 30);
      JournalManager.AddJournalQuestEntry("czerka_attack", 40, false, true);
      expect(xpStatus()).toEqual([100, 200]);
    });

    it("no XP, no XP line", () => {
      (GameState as any).GameKey = GameEngineType.TSL;
      JournalManager.AddJournalQuestEntry("czerka_attack", 10, false, true);
      expect(xpStatus()).toEqual([]);
    });
  });
});