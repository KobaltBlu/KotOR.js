/**
 * Hak paks: ERF archives under another extension. The games open one only if
 * it says at its start that it is a hak pak, so Forge writes that by extension.
 */
import { beforeAll, describe, expect, test } from "@jest/globals";
import { loadEditors, openEditor, type Editors } from "./editorHarness";

const DATA = new Uint8Array([1, 2, 3]);
let editors: Editors;
beforeAll(() => { editors = loadEditors(); });

const kindOf = (bytes: Uint8Array) => String.fromCharCode(...bytes.subarray(0, 4));
const offered = (tab: any) => tab.saveTypes.map((type: any) => type.accept["application/octet-stream"][0]);

function archive(kind: string): Uint8Array {
  const { ERFObject, ResourceTypes } = editors.KotOR as any;
  const erf = new ERFObject();
  erf.header.fileType = kind;
  erf.addResource("foo", ResourceTypes.nss, DATA);
  return erf.getExportBuffer();
}

describe("hak paks", () => {
  test("open in the archive editor and save as they were", async () => {
    const bytes = archive("HAK ");
    const tab = await openEditor(editors, "TabERFEditorState", "extras", "hak", bytes);
    expect(tab.files.map((node: any) => node.name)).toEqual(["foo.nss"]);
    expect(offered(tab)).toEqual([".hak", ".erf"]);
    expect(await tab.getExportBuffer("extras", ".hak")).toEqual(bytes);
  });

  test("can be saved from an ERF, and as one, with nothing but the kind changed", async () => {
    const erf = archive("ERF "), hak = archive("HAK ");
    const tab = await openEditor(editors, "TabERFEditorState", "extras", "erf", erf);
    expect(offered(tab)).toEqual([".erf", ".hak"]);
    expect(await tab.getExportBuffer("extras", ".hak")).toEqual(hak);
    expect(await tab.getExportBuffer("extras", ".erf")).toEqual(erf);
    const other = await openEditor(editors, "TabERFEditorState", "extras", "hak", hak);
    expect(await other.getExportBuffer("extras", "erf")).toEqual(erf);
  });

  test("renamed from an ERF, open and are put right when saved", async () => {
    const tab = await openEditor(editors, "TabERFEditorState", "extras", "hak", archive("ERF "));
    expect(tab.files).toHaveLength(1);
    expect(kindOf(await tab.getExportBuffer("extras", ".hak"))).toBe("HAK ");
  });

  test("can be made new", async () => {
    const { ResourceTypes } = editors.KotOR as any;
    const file = new editors.EditorFile({ resref: "new_hak", reskey: ResourceTypes.hak } as any);
    const tab = new (editors.tabs.TabERFEditorState as any)({ editorFile: file });
    await tab.addFiles([{ name: "foo.nss", arrayBuffer: async () => DATA.buffer }]);
    expect(tab.files.map((node: any) => node.name)).toEqual(["foo.nss"]);
    expect(kindOf(await tab.getExportBuffer("new_hak", ".hak"))).toBe("HAK ");
    expect(offered(tab)[0]).toBe(".hak");
  });

  test("leave a module archive's kind alone", async () => {
    const mod = archive("MOD ");
    const tab = await openEditor(editors, "TabERFEditorState", "extras", "mod", mod);
    expect(offered(tab)).toEqual([".mod"]);
    expect(await tab.getExportBuffer("extras", ".mod")).toEqual(mod);
  });
});
