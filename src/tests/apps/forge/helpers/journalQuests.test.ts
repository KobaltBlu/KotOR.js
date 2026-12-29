import { expect, jest, test } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@apps/forge/ProjectFileSystem", () => ({ ProjectFileSystem: {} }));
jest.mock("@apps/forge/KotOR", () => ({}));

import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFField } from "@core/resource/GFFField";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { findQuest, readJournalQuests } from "@apps/forge/helpers/journalQuests";

function field(struct: any, type: number, label: string, value?: unknown) {
  const made = new GFFField(type, label);
  if (value !== undefined) made.setValue(value as any);
  return struct.addField(made);
}

test("quests are read from a journal with their states in order, without those that have no tag", () => {
  const gff = new GFFObject();
  const quests = field(gff.RootNode, GFFDataType.LIST, "Categories");
  for (const tag of ["k_swoop", "", "K_find"]) {
    const quest = new GFFStruct();
    field(quest, GFFDataType.CEXOSTRING, "Tag", tag);
    const entries = field(quest, GFFDataType.LIST, "EntryList");
    for (const id of [20, 10]) {
      const entry = new GFFStruct();
      field(entry, GFFDataType.DWORD, "ID", id);
      entries.addChildStruct(entry);
    }
    quests.addChildStruct(quest);
  }
  const read = readJournalQuests(new GFFObject(gff.getExportBuffer()));
  expect(read.map(({ tag }) => tag)).toEqual(["K_find", "k_swoop"]);
  expect(read[1].entries.map(({ id }) => id)).toEqual([10, 20]);
  expect(findQuest(read, " K_SWOOP ")?.tag).toBe("k_swoop");
  expect(findQuest(read, "")).toBeUndefined();
});
