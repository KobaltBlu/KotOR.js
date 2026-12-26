import { describe, expect, test, jest, beforeEach } from "@jest/globals";

const files = new Map<string, Uint8Array>();
const gameBlueprints = new Map<string, Uint8Array>();
const moduleBlueprints = new Map<string, Uint8Array>();

jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    rootDirectoryPath: "/project",
    hasRoot: () => true,
    readdir: jest.fn(async () => [...files.keys()]),
    readFile: jest.fn(async (path: string) => {
      const data = files.get(path);
      if (!data) throw new Error(`no ${path}`);
      return data;
    }),
    writeFile: jest.fn(async (path: string, data: Uint8Array) => {
      files.set(path, data);
      return true;
    }),
    exists: jest.fn(async (path: string) => files.has(path)),
    mkdir: jest.fn(async () => true),
  },
}));

jest.mock("@apps/forge/KotOR", () => {
  const { GFFObject } = jest.requireActual("@core/resource/GFFObject") as typeof import("@core/resource/GFFObject");
  const { GFFField } = jest.requireActual("@core/resource/GFFField") as typeof import("@core/resource/GFFField");
  const { GFFDataType } = jest.requireActual("@core/enums/resource/GFFDataType") as typeof import("@core/enums/resource/GFFDataType");
  const { ResourceTypes } = jest.requireActual("@core/resource/ResourceTypes") as typeof import("@core/resource/ResourceTypes");
  const key = (resref: string, type: number) => `${resref}:${type}`;
  return {
    GFFObject,
    GFFField,
    GFFDataType,
    ResourceTypes,
    KEYManager: { Key: { getFileKey: (resref: string, type: number) => (gameBlueprints.has(key(resref, type)) ? {} : null) } },
    ERFManager: {
      ERFs: new Map([["end_m01aa_s", {
        group: "Module",
        get keyList() {
          return [...moduleBlueprints.keys()].map((entry) => {
            const [resRef, resType] = entry.split(":");
            return { resRef, resType: Number(resType) };
          });
        },
        hasResource: (resref: string, type: number) => moduleBlueprints.has(key(resref, type)),
        getResourceBufferByResRef: async (resref: string, type: number) => moduleBlueprints.get(key(resref, type)),
      }]]),
    },
    RIMManager: { RIMs: new Map() },
    ResourceLoader: {
      loadResource: async (type: number, resref: string) => {
        const data = gameBlueprints.get(key(resref, type));
        if (!data) throw new Error("missing");
        return data;
      },
    },
  };
});

import * as KotOR from "@apps/forge/KotOR";
import {
  blueprintCloneBase,
  blueprintSource,
  cloneBlueprint,
  cloneBlueprintBuffer,
  copyBlueprintIntoProject,
  forgetBlueprintSources,
  locateBlueprint,
  moduleArchiveBlueprints,
  nextBlueprintName,
  renameBlueprintSource,
  resetBlueprintFields,
  restoreBlueprintSources,
} from "@apps/forge/module-editor/blueprints/blueprintClone";

function placeable(resref: string, tag: string, name = "Footlocker"): Uint8Array {
  const gff = new KotOR.GFFObject();
  gff.FileType = "UTP ";
  gff.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, "TemplateResRef", resref));
  gff.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, "Tag", tag));
  gff.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.DWORD, "Appearance", 42));
  return gff.getExportBuffer();
}

function read(buffer: Uint8Array) {
  const root = new KotOR.GFFObject(buffer).RootNode;
  return {
    template: root.getFieldByLabel("TemplateResRef").getValue(),
    tag: root.getFieldByLabel("Tag").getValue(),
    appearance: root.getFieldByLabel("Appearance").getValue(),
  };
}

const UTP = KotOR.ResourceTypes.utp;

describe("blueprint clones", () => {
  beforeEach(() => {
    files.clear();
    gameBlueprints.clear();
    moduleBlueprints.clear();
  });

  test("names a clone after its source with the next free number", () => {
    expect(blueprintCloneBase("footlker001")).toBe("footlker001");
    expect(blueprintCloneBase("c_bantha_01")).toBe("c_bantha");
    expect(nextBlueprintName("footlker001", new Set())).toBe("footlker001_01");
    expect(nextBlueprintName("c_bantha_01", new Set(["c_bantha_01"]))).toBe("c_bantha_02");
    expect(nextBlueprintName("footlker001", new Set(), (name) => name === "footlker001_01")).toBe("footlker001_02");
    // Long names are shortened to leave room for the number, within 16 characters.
    const long = nextBlueprintName("n_sithsoldier_heavy", new Set());
    expect(long.length).toBeLessThanOrEqual(16);
    expect(long.endsWith("_01")).toBe(true);
  });

  test("a clone's data is its source's, under its own name and tag", () => {
    const clone = read(cloneBlueprintBuffer(placeable("footlker001", "footlker001"), "end_locker"));
    expect(clone).toEqual({ template: "end_locker", tag: "end_locker", appearance: 42 });
  });

  test("reads a blueprint from the project first, then the module, then the game", async () => {
    gameBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "game"));
    expect((await locateBlueprint("footlker001", "utp")).location).toBe("game");
    moduleBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "module"));
    expect((await locateBlueprint("footlker001", "utp")).location).toBe("module");
    files.set("blueprints/footlker001.utp", placeable("footlker001", "project"));
    const project = await locateBlueprint("FootLker001", "utp");
    expect(project.location).toBe("project");
    expect(project.path).toBe("blueprints/footlker001.utp");
    expect((await locateBlueprint("nothing", "utp")).location).toBe("missing");
  });

  test("clones a game blueprint into the project and remembers its source", async () => {
    gameBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "footlker001"));
    const copy = await cloneBlueprint("footlker001", "utp", "Locker 01!");
    expect(copy).toEqual({ resref: "locker01", ext: "utp", path: "blueprints/locker01.utp" });
    expect(read(files.get(copy.path)!)).toEqual({ template: "locker01", tag: "locker01", appearance: 42 });
    expect(await blueprintSource("locker01", "utp")).toBe("footlker001");
    // A clone of the clone goes beside it and traces back to the game blueprint.
    const again = await cloneBlueprint("locker01", "utp", "locker02");
    expect(again.path).toBe("blueprints/locker02.utp");
    expect(await blueprintSource("locker02", "utp")).toBe("footlker001");
  });

  test("won't take a name the project or the game already uses", async () => {
    gameBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "footlker001"));
    gameBlueprints.set(`plc_chest:${UTP}`, placeable("plc_chest", "plc_chest"));
    await expect(cloneBlueprint("footlker001", "utp", "plc_chest")).rejects.toThrow(/already a blueprint/);
    files.set("mine.utp", placeable("mine", "mine"));
    await expect(cloneBlueprint("footlker001", "utp", "mine")).rejects.toThrow(/already a blueprint/);
    await expect(cloneBlueprint("absent", "utp", "fresh")).rejects.toThrow(/no blueprint/);
  });

  test("copies a module archive's blueprint into the project under its own name", async () => {
    moduleBlueprints.set(`end_locker:${UTP}`, placeable("end_locker", "end_locker"));
    expect((await locateBlueprint("end_locker", "utp")).location).toBe("module");
    const path = await copyBlueprintIntoProject("end_locker", "utp");
    expect(path).toBe("blueprints/end_locker.utp");
    expect(read(files.get(path)!)).toEqual({ template: "end_locker", tag: "end_locker", appearance: 42 });
    expect((await locateBlueprint("end_locker", "utp")).location).toBe("project");
    // Already in the project: nothing is written again.
    expect(await copyBlueprintIntoProject("end_locker", "utp")).toBe(path);
  });

  test("lists a loaded module archive's blueprints with the module they're in", () => {
    moduleBlueprints.set(`end_locker:${UTP}`, placeable("end_locker", "end_locker"));
    moduleBlueprints.set(`end_droid:${KotOR.ResourceTypes.utc}`, placeable("end_droid", "end_droid"));
    expect([...moduleArchiveBlueprints("utp")]).toEqual([["end_locker", ["end_m01aa"]]]);
  });

  test("a store's copy gets its name in the store's own field", async () => {
    const store = new KotOR.GFFObject();
    store.FileType = "UTM ";
    store.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.RESREF, "ResRef", "kas_store"));
    store.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.INT, "MarkUp", 100));
    gameBlueprints.set(`kas_store:${KotOR.ResourceTypes.utm}`, store.getExportBuffer());
    const copy = await cloneBlueprint("kas_store", "utm", "my_store");
    const root = () => new KotOR.GFFObject(files.get(copy.path)!).RootNode;
    expect(root().getFieldByLabel("ResRef").getValue()).toBe("my_store");
    expect(root().hasField("TemplateResRef")).toBe(false);
    // Resetting it doesn't give it the source's name back.
    await resetBlueprintFields("my_store", "utm");
    expect(root().getFieldByLabel("ResRef").getValue()).toBe("my_store");
  });

  test("what a copy was made from follows renames and deletes", async () => {
    gameBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "footlker001"));
    files.set("own.utp", placeable("own", "own"));
    await cloneBlueprint("footlker001", "utp", "lock_a");
    await cloneBlueprint("own", "utp", "lock_b");
    await renameBlueprintSource("blueprints/lock_a.utp", "blueprints/lock_c.utp");
    expect(await blueprintSource("lock_a", "utp")).toBeUndefined();
    expect(await blueprintSource("lock_c", "utp")).toBe("footlker001");
    await renameBlueprintSource("own.utp", "Owned.utp");
    expect(await blueprintSource("lock_b", "utp")).toBe("owned");
    const forgotten = await forgetBlueprintSources(["blueprints/lock_c.utp", "notes.txt"]);
    expect(await blueprintSource("lock_c", "utp")).toBeUndefined();
    const saved = () => JSON.parse(new TextDecoder().decode(files.get(".forge/blueprint-sources.json")!));
    expect(saved()).not.toHaveProperty(["lock_c.utp"]);
    await restoreBlueprintSources(forgotten);
    expect(saved()).toMatchObject({ "lock_c.utp": "footlker001.utp", "lock_b.utp": "owned.utp" });
  });

  test("resets a clone's fields to its source's, keeping its own name and tag", async () => {
    gameBlueprints.set(`footlker001:${UTP}`, placeable("footlker001", "footlker001"));
    const copy = await cloneBlueprint("footlker001", "utp", "locker01");
    // The clone is changed: a new appearance and a name.
    const changed = new KotOR.GFFObject(files.get(copy.path)!);
    changed.RootNode.getFieldByLabel("Appearance").setValue(7);
    changed.RootNode.addField(new KotOR.GFFField(KotOR.GFFDataType.CEXOSTRING, "Comment", "mine"));
    files.set(copy.path, changed.getExportBuffer());

    expect(await resetBlueprintFields("locker01", "utp", ["Appearance"])).toEqual(["Appearance"]);
    expect(read(files.get(copy.path)!)).toEqual({ template: "locker01", tag: "locker01", appearance: 42 });
    expect(new KotOR.GFFObject(files.get(copy.path)!).RootNode.hasField("Comment")).toBe(true);

    // Everything else: the added field goes, the name and tag stay.
    expect(await resetBlueprintFields("locker01", "utp")).toEqual(["Comment"]);
    const root = new KotOR.GFFObject(files.get(copy.path)!).RootNode;
    expect(root.hasField("Comment")).toBe(false);
    expect(read(files.get(copy.path)!)).toEqual({ template: "locker01", tag: "locker01", appearance: 42 });
    expect(await resetBlueprintFields("locker01", "utp")).toEqual([]);
    await expect(resetBlueprintFields("footlker001", "utp")).rejects.toThrow(/isn't a project blueprint/);
  });
});
