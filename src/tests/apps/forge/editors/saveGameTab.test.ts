import { afterEach, beforeAll, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors } from "@/tests/apps/forge/editors/editorHarness";
import { setPartyLeader } from "@apps/forge/savegame/saveGameCodecs";
import { companionName } from "@apps/forge/savegame/companionNames";

let editors: Editors;

beforeAll(() => { editors = loadEditors(); }, 180000);
afterEach(() => { jest.restoreAllMocks(); });

const openSave = async (saveGameName: string) => {
  const { SaveGameDocument } = require("@apps/forge/savegame/SaveGameDocument");
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  jest.spyOn(SaveGameDocument, "loadFromEditorFile").mockResolvedValue({
    folderName: "000002 - Game1", nfoFields: { saveGameName }, snapshot: () => ({}),
  } as never);
  const { TabSaveGameEditorState } = editors.tabs as any;
  const file = new editors.EditorFile({ resref: "SAVEGAME", ext: "sav", buffer: new Uint8Array(4) } as any);
  const tab = new TabSaveGameEditorState({ editorFile: file });
  const titles: string[] = [];
  tab.addEventListener("onTabNameChange", (changed: any) => titles.push(changed.tabName));
  await tab.openFile();
  return { tab, titles };
};

test("a save's tab is titled with the save's name, not SAVEGAME.sav", async () => {
  const { tab, titles } = await openSave("Before Korriban");
  expect(titles.at(-1)).toBe("Before Korriban");

  tab.document.nfoFields.saveGameName = "After Korriban";
  tab.editorFileUpdated();
  expect(titles.at(-1)).toBe("After Korriban");
});

test("a save without a name goes by its folder", async () => {
  expect((await openSave("")).tab.tabName).toBe("000002 - Game1");
});

test("companions are named per game, and unknown rows keep their number", () => {
  expect(companionName(0, false)).toBe("Bastila");
  expect(companionName(8, false)).toBe("Zaalbar");
  expect(companionName(0, true)).toBe("Atton");
  expect(companionName(11, true)).toBe("Disciple");
  expect(companionName(9, false)).toBe("NPC 9");
});

test("a party has one leader, or none when the player's character leads", () => {
  const members = [{ memberId: 0, isLeader: true }, { memberId: 3, isLeader: false }];
  setPartyLeader({ members } as any, members[1]);
  expect(members.map((member) => member.isLeader)).toEqual([false, true]);
  setPartyLeader({ members } as any);
  expect(members.map((member) => member.isLeader)).toEqual([false, false]);
});
