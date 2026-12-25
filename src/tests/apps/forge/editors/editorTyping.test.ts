import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";

/** What happens to work typed at awkward moments, and to the text itself. */

let editors: Editors;
beforeAll(() => { editors = loadEditors(); }, 180000);
beforeEach(() => { jest.spyOn(console, "log").mockImplementation(() => undefined); });
afterEach(() => { jest.restoreAllMocks(); });

const bytes = (text: string) => Uint8Array.from([...text].map((c) => c.charCodeAt(0)));

describe("a save that takes a moment", () => {
  const slowSave = async () => {
    const tab = await openEditor(editors, "TabTextEditorState", "notes", "txt", bytes("one"));
    let release: (ok: boolean) => void = () => undefined;
    tab.file.hasPlace = () => true;
    tab.file.writeTo = () => new Promise<boolean>((resolve) => { release = resolve; });
    tab.setCode("two");
    const saving = tab.save();
    await new Promise((resolve) => setTimeout(resolve, 10));
    return { tab, finish: async () => { release(true); return saving; } };
  };

  test("leaves the file saved when nothing else was typed", async () => {
    const { tab, finish } = await slowSave();
    expect(await finish()).toBe(true);
    expect(tab.file.unsaved_changes).toBe(false);
  });

  test("keeps what was typed meanwhile as unsaved", async () => {
    const { tab, finish } = await slowSave();
    tab.setCode("three");
    await finish();
    expect(tab.file.unsaved_changes).toBe(true);
    expect(tab.file.bufferHoldsEdits()).toBe(true);
    expect(Array.from(tab.file.buffer)).toEqual(Array.from(bytes("three")));
  });
});

test("a script's Windows-1252 characters survive an edit", async () => {
  const source = bytes("// caf\u00e9 \u0092\r\nvoid main(){}\r\n");
  const tab = await openEditor(editors, "TabTextEditorState", "k_test", "nss", source);
  expect(tab.code).toContain("café ’");
  tab.setCode(`${tab.code}//`);
  expect(Array.from(await tab.getExportBuffer("k_test", "nss"))).toEqual([...source, 47, 47]);
});

describe("fields of a blueprint", () => {
  const sound = async () => {
    const blueprint = new editors.KotOR.GFFObject();
    blueprint.FileType = "UTS ";
    return openEditor(editors, "TabUTSEditorState", "wind", "uts", blueprint.getExportBuffer());
  };
  const typed = (value: string): any => ({ target: { value } });
  const setter = () => undefined;

  test("decimals are kept", async () => {
    const tab = await sound();
    tab.sound.createDecimalFieldHandler(setter, "maxDistance", tab.sound, tab)(12.75);
    const saved = new editors.KotOR.GFFObject(await tab.getExportBuffer("wind", "uts"));
    expect(saved.RootNode.getFieldByLabel("MaxDistance").getValue()).toBe(12.75);
  });

  test("typing a word is one undo step", async () => {
    const tab = await sound();
    const type = tab.sound.createCExoStringFieldHandler(setter, "tag", tab.sound, tab);
    ["d", "do", "doo", "door"].forEach((text) => type(typed(text)));
    expect(tab.undoHistory.undo).toHaveLength(1);
    tab.undo();
    expect(tab.sound.tag).toBe("");
    tab.redo();
    expect(tab.sound.tag).toBe("door");
  });

  test("typing again right after an undo can be undone too", async () => {
    const tab = await sound();
    const type = (text: string) => tab.sound.createCExoStringFieldHandler(setter, "tag", tab.sound, tab)(typed(text));
    type("door");
    tab.undo();
    type("gate");
    expect(tab.canUndo).toBe(true);
    expect(tab.canRedo).toBe(false);
    tab.undo();
    expect(tab.sound.tag).toBe("");
  });

  test("old undo steps are let go", async () => {
    const tab = await sound();
    for (let i = 0; i < 250; i++) tab.captureUndoSnapshot();
    expect(tab.undoHistory.undo).toHaveLength(200);
  });
});

test("typing in a conversation field is one undo step, and structural edits are their own", async () => {
  const { dlg } = new editors.tabs.TabDLGEditorState() as any;
  const tab = await openEditor(editors, "TabDLGEditorState", "talk", "dlg", dlg.getExportBuffer());
  ["a", "ab", "abc"].forEach((text) => tab.mutate((d: any) => { d.voId = text; }, "root:voId"));
  expect(tab.undoHistory.undo).toHaveLength(1);
  tab.mutate((d: any) => { d.skippable = 0; });
  tab.mutate((d: any) => { d.skippable = 1; });
  expect(tab.undoHistory.undo).toHaveLength(3);
});
