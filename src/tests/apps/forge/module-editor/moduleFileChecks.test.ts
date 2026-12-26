import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const project = new Map<string, { data: Uint8Array; time: number }>();
const reads: string[] = [];
jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readdir: async () => [...project.keys()],
    readFile: async (path: string) => {
      if (!project.has(path)) throw new Error(`no ${path}`);
      reads.push(path);
      return project.get(path)!.data;
    },
    modifiedTime: async (path: string) => project.get(path)?.time,
  },
}));
const gameFiles = new Set<string>();
jest.mock("@apps/forge/KotOR", () => {
  const { GFFObject } = jest.requireActual("@core/resource/GFFObject") as any;
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as any;
  const find = async (type: number, resref: string) => (gameFiles.has(`${resref}.${ResourceTypes.getKeyByValue(type)}`) ? new Uint8Array([1]) : undefined);
  return { GFFObject, ResourceTypes, ResourceLoader: { loadResource: find, searchOverride: find } };
});
jest.mock("@apps/forge/helpers/exportProjectModule", () => ({ modulePackFilename: () => "" }));
jest.mock("@apps/forge/module-editor/moduleTransitions", () => ({}));
jest.mock("@apps/forge/module-editor/room/roomLinks", () => ({ linkRooms: () => [] as unknown[] }));

import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import { ResourceTypes } from "@core/resource/ResourceTypes";
import { clearGameScriptLookups } from "@apps/forge/module-editor/moduleScripts";
import { ModuleValidationService } from "@apps/forge/module-editor/validation/ModuleValidationService";

const put = (path: string, data: string | Uint8Array, time = 100000) => {
  project.set(path, { data: typeof data === "string" ? new TextEncoder().encode(data) : data, time });
};
const struct = (fill: (s: GFFStruct) => void) => { const s = new GFFStruct(); fill(s); return s; };
const gff = (type: string, fill: (root: GFFStruct) => void): Uint8Array => {
  const file = new GFFObject();
  file.FileType = type;
  fill(file.RootNode);
  return file.getExportBuffer();
};

beforeEach(() => { project.clear(); gameFiles.clear(); reads.length = 0; clearGameScriptLookups(); });

describe("scripts a conversation names", () => {
  const dialog = () => gff("DLG ", (root) => {
    root.addRESREF("EndConversation", "k_end");
    root.addList("StartingList", [struct((s) => s.addRESREF("Active", "k_con_cred50-"))]);
    root.addList("EntryList", [struct((s) => {
      s.addRESREF("Script", "K_Gone");
      s.addRESREF("VO_ResRef", "not_a_script");
      s.addList("RepliesList", [struct((link) => link.addRESREF("Active2", "k_mine"))]);
    })]);
  });
  const check = async () => {
    const issues: any[] = [];
    await service.validateDialogScripts(issues);
    return issues.map((issue) => issue.message);
  };
  let service: any;
  beforeEach(() => { service = new ModuleValidationService(); });

  test("are reported when nothing has them", async () => {
    put("dlg/talk.dlg", dialog());
    put("scripts/k_mine.nss", "void main() {}");
    ["k_end.ncs", "k_con_cred50-.ncs"].forEach((name) => gameFiles.add(name));
    expect(await check()).toEqual(["talk.dlg names script k_gone, which isn't in the project or the game."]);
  });

  test("a conversation is read again only once it has changed", async () => {
    put("talk.dlg", dialog());
    await check();
    await check();
    expect(reads).toEqual(["talk.dlg"]);
    put("talk.dlg", gff("DLG ", (root) => root.addRESREF("EndConversation", "")), 200000);
    expect(await check()).toEqual([]);
  });
});

describe("items a blueprint holds", () => {
  test("are reported when nothing has them", async () => {
    put("chest.utp", gff("UTP ", (root) => root.addList("ItemList", ["g_i_medpac", "gone01"].map((name) => struct((s) => s.addRESREF("InventoryRes", name))))));
    put("guard.utc", gff("UTC ", (root) => root.addList("Equip_ItemList", ["gone01", "mine01"].map((name) => struct((s) => s.addRESREF("EquippedRes", name))))));
    put("mine01.uti", gff("UTI ", () => undefined));
    gameFiles.add("g_i_medpac.uti");
    const service = new ModuleValidationService() as any;
    const placed = [["chest", ResourceTypes.utp], ["guard", ResourceTypes.utc]]
      .map(([templateResRef, templateResType]) => ({ templateResRef, templateResType, tag: templateResRef }));
    service.collectObjects = () => placed;
    const issues: any[] = [];
    await service.validateBlueprints({}, issues);
    expect(issues).toHaveLength(1);
    expect(issues[0].message).toBe("chest.utp, guard.utc have item gone01, which isn't in the project or the game.");
    expect(issues[0].objects).toEqual(placed);
  });
});

describe("compiled scripts", () => {
  const check = async () => {
    const issues: any[] = [];
    const entries = [...project.keys()];
    await (new ModuleValidationService() as any).validateScripts(entries, new Set(entries.map((e) => e.toLowerCase())), issues);
    return issues.map((issue) => issue.message);
  };

  test("older than their source, or than what it includes, are reported", async () => {
    put("scripts/Fresh.nss", "void main() {}", 100000);
    put("ncs/scripts/fresh.ncs", "x", 99000); // written together
    put("scripts/Old.nss", "void main() {}", 200000);
    put("ncs/scripts/old.ncs", "x", 100000);
    put("scripts/user.nss", '#include "inc_a"\nvoid main() {}', 50000);
    put("scripts/user.ncs", "x", 100000);
    put("inc/inc_a.nss", '#include "inc_b"', 50000);
    put("inc/inc_b.nss", '#include "inc_a"\nint B() { return 1; }', 300000);
    expect(await check()).toEqual([
      'Script "scripts/old.nss" has changed since it was compiled.',
      'Script "scripts/user.nss" includes inc/inc_b.nss, which has changed since it was compiled.',
    ]);
  });

  test("the newest of two compiled copies counts", async () => {
    put("a.nss", "void main() {}", 200000);
    put("a.ncs", "x", 100000);
    put("ncs/a.ncs", "x", 250000);
    expect(await check()).toEqual([]);
  });
});
