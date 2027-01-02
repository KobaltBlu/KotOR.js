/**
 * Models and textures of the open project come before the game's, from a real
 * folder on disk.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { loadEditors, type Editors } from "@/tests/apps/forge/editors/editorHarness";

let editors: Editors, KotOR: any, files: any, assets: any;
let root: string;
beforeAll(() => {
  editors = loadEditors();
  KotOR = editors.KotOR;
  files = require("@apps/forge/ProjectFileSystem").ProjectFileSystem;
  assets = require("@apps/forge/helpers/projectAssets").projectAssets;
}, 180000);

const put = (name: string, data: string | number[]) => {
  const file = path.join(root, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, typeof data === "string" ? data : Uint8Array.from(data));
};
/** The listing is kept a few seconds; have it made again. */
const listAgain = () => { files.filePlaces = undefined; };
const model = (name: string) => `newmodel ${name}\nsetsupermodel ${name} NULL\nbeginmodelgeom ${name}\nnode dummy ${name}\n parent NULL\nendnode\nendmodelgeom ${name}\ndonemodel ${name}\n`;
const TGA = () => KotOR.ResourceTypes.tga;
const load = async (type: number, name: string) => [...await KotOR.ResourceLoader.loadResource(type, name)];

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "forge-assets-"));
  files.rootDirectoryPath = root;
  listAgain();
  KotOR.ResourceLoader.InitCache();
  KotOR.MDLLoader.loader.reset();
  KotOR.KEYManager.Key = { getFileKey: (): null => null };
  KotOR.ResourceLoader.ProjectFiles = assets;
  jest.spyOn(console, "warn").mockImplementation(() => undefined);
  jest.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  KotOR.ResourceLoader.ProjectFiles = undefined;
  files.rootDirectoryPath = undefined;
  fs.rmSync(root, { recursive: true, force: true });
});

describe("textures", () => {
  test("come from any folder of the project, before the game's", async () => {
    KotOR.ResourceLoader.setCache("override", TGA(), "wall", new Uint8Array([1]));
    put("textures/Wall.tga", [9]);
    expect(await load(TGA(), "WALL")).toEqual([9]);
    expect([...await KotOR.ResourceLoader.loadGameResource(TGA(), "wall")]).toEqual([1]);
  });

  test("a .tga of the project replaces the game's .tpc, and its .tpc comes before its .tga", async () => {
    KotOR.ResourceLoader.setCache("override", KotOR.ResourceTypes.tpc, "wall", new Uint8Array([1]));
    put("wall.tga", [9]);
    expect(await KotOR.TextureLoader.tpcLoader.prefersTPC("wall")).toBe(false);
    put("wall.tpc", [8]);
    listAgain();
    expect(await KotOR.TextureLoader.tpcLoader.prefersTPC("wall")).toBe(true);
    expect([...(await KotOR.TextureLoader.tpcLoader.findTPC("wall")).buffer]).toEqual([8]);
  });

  test.each(["project", "Override"])("an empty MDX in the %s is one, for a model without shapes, but an empty picture is none", async (where) => {
    const { mdx } = KotOR.ResourceTypes;
    if (where === "project") {
      put("v_mine.mdx", []);
      put("wall.tga", []);
    } else {
      jest.spyOn(KotOR.GameFileSystem, "readFile").mockResolvedValue(new Uint8Array() as never);
      KotOR.ResourceLoader.registerOverrideFile(mdx, "v_mine", "Override/v_mine.mdx");
      KotOR.ResourceLoader.registerOverrideFile(TGA(), "wall", "Override/wall.tga");
    }
    expect(await load(mdx, "v_mine")).toEqual([]);
    await expect(load(TGA(), "wall")).rejects.toThrow("not found");
  });

  test("leave files of other kinds to the game", async () => {
    KotOR.ResourceLoader.setCache("override", KotOR.ResourceTypes.utc, "guard", new Uint8Array([1]));
    put("guard.utc", [9]);
    expect(await load(KotOR.ResourceTypes.utc, "guard")).toEqual([1]);
  });

  test("are the game's again once the project is closed", async () => {
    KotOR.ResourceLoader.setCache("override", TGA(), "wall", new Uint8Array([1]));
    put("wall.tga", [9]);
    expect(await load(TGA(), "wall")).toEqual([9]);
    files.rootDirectoryPath = undefined;
    expect(await load(TGA(), "wall")).toEqual([1]);
  });

  test("a preview uses only what is packed into its module", async () => {
    KotOR.ResourceLoader.setCache("override", TGA(), "wall", new Uint8Array([1]));
    put("wall.tga", [9]);
    assets.paused = true;
    try {
      expect(await load(TGA(), "wall")).toEqual([1]);
    } finally {
      assets.paused = false;
    }
    expect(await load(TGA(), "wall")).toEqual([9]);
  });
});

describe("models", () => {
  const compiled = (name: string) => KotOR.OdysseyModelBinaryWriter.write(KotOR.parseOdysseyModelAscii(model(name)), { preferSourceMdl: false });
  const nameOf = async (resRef: string) => (await KotOR.MDLLoader.loader.load(resRef))?.geometryHeader?.modelName?.replace(/\0.*$/, "");

  test("load compiled and as text, without the game having them", async () => {
    const { mdl, mdx } = compiled("crate");
    put("models/crate.mdl", [...mdl]);
    put("models/crate.mdx", [...(mdx.length ? mdx : [0])]);
    put("barrel.mdl", model("barrel"));
    expect(await nameOf("crate")).toBe("crate");
    expect(await nameOf("barrel")).toBe("barrel");
  });

  test("one that was missing is found once it is added, and read again once it changes", async () => {
    expect(await nameOf("barrel")).toBeUndefined();
    put("barrel.mdl", model("first"));
    listAgain();
    expect(await nameOf("barrel")).toBe("first");
    const same = await KotOR.MDLLoader.loader.load("barrel");
    listAgain();
    expect(await KotOR.MDLLoader.loader.load("barrel")).toBe(same);

    put("barrel.mdl", model("second"));
    fs.utimesSync(path.join(root, "barrel.mdl"), new Date(), new Date(Date.now() + 5000));
    listAgain();
    expect(await nameOf("barrel")).toBe("second");
  });

  test("are there in a fight that shows them for the first time", async () => {
    const { ForgeState, EditorFile, tabs } = editors;
    put("v_mine.mdl", model("v_mine"));
    put("new.combat", JSON.stringify({ game: "k1", module: "danm14aa", heroes: [{ build: { class: "Soldier", level: 4 } }] }));
    let shown: string | undefined;
    jest.spyOn(KotOR.CombatSimSession, "start").mockImplementation(async () => {
      shown = await nameOf("v_mine");
      return { notes: [], people: (): never[] => [], setShown: (): void => undefined, setPaused: (): void => undefined, stop: (): void => undefined };
    });
    const had = ForgeState.hasGameData;
    ForgeState.hasGameData = true;
    const tab = new tabs.TabCombatSimState({ editorFile: new EditorFile({ path: "file://project.dir/new.combat" }) });
    try {
      tab.host = {} as HTMLElement;
      await tab.startFight();
      expect(tab.messages).toEqual([]);
      expect(shown).toBe("v_mine");
      // They stay for as long as it goes on.
      put("v_late.mdl", model("v_late"));
      listAgain();
      expect(await nameOf("v_late")).toBe("v_late");
    } finally {
      tab.stopFight();
      ForgeState.hasGameData = had;
    }
  });
});
