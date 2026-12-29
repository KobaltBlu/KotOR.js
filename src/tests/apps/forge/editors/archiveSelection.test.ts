/** Picking several files in the archive editor, and what is then done with all of them. */
import { beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { loadEditors, openEditor, type Editors } from "./editorHarness";

let editors: Editors;
let tab: any;
beforeAll(() => { editors = loadEditors(); }, 180000);

const names = (nodes: any[]) => nodes.map((node) => node.name);
const node = (name: string) => tab.getCwdChildren().find((each: any) => each.name === name);

async function open(files: string[]) {
  const { ERFObject, ResourceTypes } = editors.KotOR as any;
  const erf = new ERFObject();
  files.forEach((name, i) => erf.addResource(name, ResourceTypes.nss, new Uint8Array([i + 1])));
  tab = await openEditor(editors, "TabERFEditorState", "extras", "hak", erf.getExportBuffer());
}
beforeEach(() => open(["a", "b", "c", "d"]));

describe("selecting", () => {
  test("one at a time, one more, one less, and a range from the last one picked", () => {
    tab.selectNode(node("a.nss"));
    tab.selectNode(node("c.nss"), "toggle");
    expect(names(tab.selectedNodes)).toEqual(["a.nss", "c.nss"]);
    tab.selectNode(node("a.nss"), "toggle");
    expect(names(tab.selectedNodes)).toEqual(["c.nss"]);
    tab.selectNode(node("b.nss"));
    tab.selectNode(node("d.nss"), "range");
    expect(names(tab.selectedNodes)).toEqual(["b.nss", "c.nss", "d.nss"]);
    tab.selectNode(node("a.nss"), "range");
    expect(names(tab.selectedNodes)).toEqual(["a.nss", "b.nss"]);
  });

  test("all, but not what the filter hides", () => {
    tab.selectAll();
    expect(tab.selectedNodes).toHaveLength(4);
    tab.setFilterQuery("b.");
    expect(names(tab.selectedNodes)).toEqual(["b.nss"]);
  });

  test("several are removed in one step that can be undone", async () => {
    tab.selectAll();
    tab.selectNode(node("b.nss"), "toggle");
    await tab.removeEntries(tab.selectedNodes);
    expect(names(tab.getCwdChildren())).toEqual(["b.nss"]);
    expect(tab.selectedNodes).toEqual([]);
    tab.undo();
    await tab.getExportBuffer();
    expect(names(tab.getCwdChildren())).toEqual(["a.nss", "b.nss", "c.nss", "d.nss"]);
  });
});

describe("exporting", () => {
  let folder: string;
  let messages: any;
  const written = () => Object.fromEntries(fs.readdirSync(folder).sort().map((name) => [name, [...fs.readFileSync(path.join(folder, name))]]));
  const answerWith = (choice: string) => {
    const stop = messages.subscribe(() => {
      const question = messages.getQuestion();
      if (question) { stop(); question.answer(choice); }
    });
  };
  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "forge-export-"));
    messages = require("@apps/forge/messages/ForgeMessages").ForgeMessages;
    messages.attachHost();
    jest.spyOn(require("@apps/forge/helpers/AssetExtraction"), "promptForDirectory").mockImplementation(async () => ({ type: "electron", path: folder }));
    jest.spyOn(console, "error").mockImplementation(() => undefined);
  });

  test("writes the selected files and no others", async () => {
    tab.selectNode(node("a.nss"));
    tab.selectNode(node("c.nss"), "toggle");
    await tab.exportEntries(tab.selectedNodes);
    expect(written()).toEqual({ "a.nss": [1], "c.nss": [3] });
  });

  test("asks once about files already there, and can keep them", async () => {
    fs.writeFileSync(path.join(folder, "a.nss"), Uint8Array.from([99]));
    answerWith("save");
    tab.selectAll();
    await tab.exportEntries(tab.selectedNodes);
    expect(written()).toEqual({ "a.nss": [99], "b.nss": [2], "c.nss": [3], "d.nss": [4] });
  });

  test("a name that leads out of the folder is not written", async () => {
    await open(["../evil", "fine"]);
    await tab.exportEntries(tab.getCwdChildren());
    expect(written()).toEqual({ "fine.nss": [2] });
    expect(fs.existsSync(path.join(folder, "../evil.nss"))).toBe(false);
  });
});
