import { beforeEach, describe, expect, jest, test } from "@jest/globals";

const types: Record<string, number> = { utc: 2027, mdl: 2002, mdx: 3008 };
const disk = new Map<string, Uint8Array>();
jest.mock("@/KotOR", () => ({
  ResourceTypes: new Proxy({} as any, {
    get: (_t, key: string) => (key === "getKeyByValue" ? (value: number) => Object.keys(types).find((k) => types[k] === value) : types[key]),
  }),
  ApplicationProfile: { ENV: 0 },
  ApplicationEnvironment: { ELECTRON: 1, BROWSER: 0 },
  GameFileSystem: {},
}));
jest.mock("@apps/forge/KotOR", () => jest.requireMock("@/KotOR"));
jest.mock("@apps/forge/ProjectFileSystem", () => ({
  ProjectFileSystem: {
    hasRoot: () => true,
    readFile: async (path: string) => {
      const data = disk.get(path);
      if (!data) throw new Error(`no ${path}`);
      return data.slice();
    },
    writeFile: async (path: string, data: Uint8Array) => { disk.set(path, data.slice()); return true; },
  },
}));
jest.mock("@apps/forge/states/ForgeState", () => ({ ForgeState: { addRecentFile: jest.fn() } }));
jest.mock("@apps/forge/managers/EditorTabManager", () => ({
  EditorTabManager: class { static id = 0; static GetNewTabID(){ return ++this.id; } },
}));
jest.mock("@apps/forge/ForgeFileSystem", () => ({ supportedFileDialogTypes: [], supportedFilePickerTypes: [] }));

import { EditorFile } from "@apps/forge/EditorFile";
import { ForgeMessages } from "@apps/forge/messages/ForgeMessages";
import { TabState } from "@apps/forge/states/tabs/TabState";

const bytes = (...values: number[]) => new Uint8Array(values);
const open = async (name = "a.utc") => {
  const file = EditorFile.fromReference(`file://project.dir/${name}`);
  await file.readFile();
  return file;
};

beforeEach(() => { disk.clear(); disk.set("a.utc", bytes(1, 2)); });

describe("a file changed by something else", () => {
  test("is noticed, and one only edited or saved here isn't", async () => {
    const file = await open();
    expect(await file.changedOnDisk()).toBe(false);
    file.buffer[0] = 9;
    expect(await file.changedOnDisk()).toBe(false);
    await file.writeBuffer(bytes(3));
    expect(await file.changedOnDisk()).toBe(false);
    disk.set("a.utc", bytes(4));
    expect(await file.changedOnDisk()).toBe(true);
    await file.writeBuffer(bytes(5));
    expect(await file.changedOnDisk()).toBe(false);
  });

  test("one that is gone, or was never read, has nothing to lose", async () => {
    const file = await open();
    disk.clear();
    expect(await file.changedOnDisk()).toBe(false);
    disk.set("b.utc", bytes(7));
    expect(await EditorFile.fromReference("file://project.dir/b.utc", { buffer: bytes(1) }).changedOnDisk()).toBe(false);
  });

  test("a model's MDX counts too", async () => {
    disk.set("m.mdl", bytes(1));
    disk.set("m.mdx", bytes(2));
    const file = await open("m.mdl");
    expect(await file.changedOnDisk()).toBe(false);
    disk.set("m.mdx", bytes(3));
    expect(await file.changedOnDisk()).toBe(true);
  });

  test("is noticed after unsaved edits are brought back in a later session", async () => {
    const file = await open();
    file.buffer = bytes(8);
    file.unsaved_changes = true;
    const stored = structuredClone(file.toStored({ keepEdits: true }));
    const back = EditorFile.revive(stored);
    await back.readFile();
    expect(await back.changedOnDisk()).toBe(false);
    disk.set("a.utc", bytes(4));
    expect(await back.changedOnDisk()).toBe(true);
  });
});

describe("saving over it", () => {
  const question = async () => {
    for (let i = 0; i < 20 && !ForgeMessages.getQuestion(); i++) await new Promise((resolve) => setTimeout(resolve, 0));
    return ForgeMessages.getQuestion();
  };
  const dirtyTab = async () => {
    const tab = new TabState({} as any) as any;
    tab.file = await open();
    tab.getExportBuffer = async () => bytes(6);
    tab.saveAs = jest.fn(async () => true);
    return tab;
  };

  test("asks first, once, and only when it changed", async () => {
    const detach = ForgeMessages.attachHost();
    try {
      const tab = await dirtyTab();
      expect(await tab.save()).toBe(true);
      expect([...disk.get("a.utc")!]).toEqual([6]);

      disk.set("a.utc", bytes(4));
      let saves = [tab.save(), tab.save()];
      expect((await question())?.title).toBe("Overwrite a.utc?");
      ForgeMessages.getQuestion()!.answer("cancel");
      expect(await Promise.all(saves)).toEqual([false, false]);
      expect(ForgeMessages.getQuestion()).toBeUndefined();
      expect([...disk.get("a.utc")!]).toEqual([4]);

      saves = [tab.save()];
      (await question())!.answer("elsewhere");
      expect(await saves[0]).toBe(true);
      expect(tab.saveAs).toHaveBeenCalledTimes(1);
      expect([...disk.get("a.utc")!]).toEqual([4]);

      saves = [tab.save()];
      (await question())!.answer("overwrite");
      expect(await saves[0]).toBe(true);
      expect([...disk.get("a.utc")!]).toEqual([6]);
    } finally {
      detach();
    }
  });
});
