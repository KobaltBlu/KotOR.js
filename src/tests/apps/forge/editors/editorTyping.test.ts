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
