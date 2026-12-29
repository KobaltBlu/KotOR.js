import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { Editors, loadEditors, storage } from "@/tests/apps/forge/editors/editorHarness";
import { GFFDataType } from "@core/enums/resource/GFFDataType";
import { GFFObject } from "@core/resource/GFFObject";
import { GFFStruct } from "@core/resource/GFFStruct";
import type { TabRecovery as Recovery } from "@apps/forge/recovery/TabRecovery";
import type { RecoveryCopy, RecoveryProject } from "@apps/forge/recovery/recoveryStore";

/** Edit, lose the window, start again: the edits must come back, and only when they were never saved. */

let editors: Editors;
let TabRecovery: typeof Recovery;
let messages: typeof import("@apps/forge/messages/ForgeMessages").ForgeMessages;
let detach: () => void;

beforeAll(() => {
  editors = loadEditors();
  ({ TabRecovery } = require("@apps/forge/recovery/TabRecovery"));
  messages = require("@apps/forge/messages/ForgeMessages").ForgeMessages;
}, 180000);

const copies = () => [...(storage.get("kotor-forge-recovery")?.values() ?? [])] as RecoveryCopy[];
const text = (value: string) => new TextEncoder().encode(value);
const manager = () => editors.ForgeState.tabManager;

/** The browser's locks. One goes when the window that holds it does. */
const held: { name: string }[] = [];
const realNavigator = Object.getOwnPropertyDescriptor(globalThis, "navigator");

let project: RecoveryProject | undefined;
let game = "KOTOR";

/** A Forge window, with its own recovery. The one before it is gone. */
const startWindow = (): Recovery => {
  const recovery = new TabRecovery({ tabs: () => manager().tabs, game: () => game, project: () => project });
  editors.EditorFile.onChanged = (file) => recovery.fileChanged(file);
  return recovery;
};
/** Tabs vanish without being closed. */
const crash = () => { held.length = 0; editors.EditorFile.onChanged = undefined; manager().clearAllTabs(); };

const opened = (tab: any) => new Promise<any>((resolve) => { tab.addEventListener("onEditorFileLoad", () => resolve(tab)); });
const open = (name: keyof Editors["tabs"], options: Record<string, unknown>) => {
  const Tab = editors.tabs[name] as any;
  const tab = new Tab({ editorFile: new editors.EditorFile(options as any) });
  manager().addTab(tab);
  return opened(tab);
};

/** Answer the question that comes up, and give back what it said. */
const answer = async (choice: string): Promise<string> => {
  for (let i = 0; i < 50 && !messages.getQuestion(); i++) await new Promise((resolve) => setTimeout(resolve, 5));
  const question = messages.getQuestion()!;
  question.answer(choice);
  return `${question.title}\n${question.message}`;
};
const offerAnd = async (recovery: Recovery, choice: string) => {
  const [offered, said] = await Promise.all([recovery.offer(), answer(choice)]);
  return { ...offered, said };
};

beforeEach(() => {
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { locks: {
    request: (name: string) => { held.push({ name }); return new Promise(() => undefined); },
    query: async () => ({ held: [...held] }),
  } } });
  detach = messages.attachHost();
  jest.spyOn(console, "log").mockImplementation(() => undefined);
  project = undefined;
  game = "KOTOR";
  storage.clear();
});
afterEach(() => { crash(); detach(); jest.restoreAllMocks(); if (realNavigator) Object.defineProperty(globalThis, "navigator", realNavigator); });

const creature = () => {
  const gff = new GFFObject();
  gff.FileType = "UTC ";
  gff.RootNode = new GFFStruct(-1);
  gff.RootNode.addField(new (editors.KotOR as any).GFFField(GFFDataType.CEXOSTRING, "Tag", "guard"));
  return gff.getExportBuffer();
};

describe("recovery of edited tabs", () => {
  test("an edited creature comes back after a crash, still unsaved", async () => {
    let recovery = startWindow();
    const tab = await open("TabUTCEditorState", { path: "Override/guard.utc", useGameFileSystem: true, buffer: creature() });
    await recovery.flush();
    expect(copies()).toHaveLength(0);
    tab.captureUndoSnapshot();
    tab.creature.tag = "captain";
    tab.file.unsaved_changes = true;
    await recovery.flush();
    crash();

    recovery = startWindow();
    const { restored, said } = await offerAnd(recovery, "restore");
    expect(said).toContain("guard.utc");
    const back = manager().restoreCopy(restored[0]) as any;
    recovery.adopt(back, restored[0]);
    await opened(back);
    expect(back.creature.tag).toBe("captain");
    expect(back.file.unsaved_changes).toBe(true);
    expect(back.file.toReferenceURI()).toBe(tab.file.toReferenceURI());

    // Kept until it is saved, then gone.
    await recovery.flush();
    expect(copies()).toHaveLength(1);
    back.file.unsaved_changes = false;
    await recovery.flush();
    expect(copies()).toHaveLength(0);
  });

  test("a new file that was never saved", async () => {
    let recovery = startWindow();
    const tab = await open("TabTextEditorState", { resref: "k_new", ext: "nss", buffer: text(" ") });
    tab.setCode("void main(){}");
    await recovery.flush();
    crash();
    recovery = startWindow();
    const { restored } = await offerAnd(recovery, "restore");
    const back = await opened(manager().restoreCopy(restored[0]));
    expect(back.code).toBe("void main(){}");
    expect(back.file.getFilename()).toBe("k_new.nss");
  });

  test("a talk table", async () => {
    const { TLKObject, TLKString } = editors.KotOR as any;
    const made = new TLKObject();
    Object.assign(made, { FileType: "TLK ", FileVersion: "V3.0", LanguageID: 0 });
    made.AddTLKString(new TLKString(1, "", 0, 0, 0, 3, 0, "one"));
    let recovery = startWindow();
    const tab = await open("TabTLKEditorState", { path: "dialog.tlk", useGameFileSystem: true, buffer: made.toExportBuffer() });
    tab.updateString(0, { Value: "uno" });
    tab.file.unsaved_changes = true;
    await recovery.flush();
    crash();
    recovery = startWindow();
    const { restored } = await offerAnd(recovery, "restore");
    const back = await opened(manager().restoreCopy(restored[0]));
    expect(back.tlkObject.TLKStrings[0].Value).toBe("uno");
  });

  test("a save keeps its edits, not its files", async () => {
    const { TabSaveGameEditorState } = editors.tabs as any;
    const edits = { nfo: { saveGameName: "Edited" }, globals: {}, party: { gold: 5 } };
    const file = new editors.EditorFile({ path: "saves/000001 - Game1/SAVEGAME.sav", useGameFileSystem: true } as any);
    const restore = jest.fn();
    // The save folder itself is read from disk.
    const load = (tab: any) => { tab.document = { nfoFields: { saveGameName: "Before" }, snapshot: () => edits, restore }; tab.notifyView(); };
    jest.spyOn(TabSaveGameEditorState.prototype, "openFile").mockImplementation(async () => undefined);
    const tab = new TabSaveGameEditorState({ editorFile: file });
    manager().addTab(tab);
    load(tab);
    const recovery = startWindow();
    file.unsaved_changes = true;
    await recovery.flush();
    expect(copies()[0].file.buffer).toBeUndefined();
    crash();
    const { restored } = await offerAnd(startWindow(), "restore");
    const back = manager().restoreCopy(restored[0])!;
    expect(restore).not.toHaveBeenCalled();
    load(back);
    expect(restore).toHaveBeenCalledTimes(1);
    expect(restore).toHaveBeenCalledWith(edits);
    expect(back.file.unsaved_changes).toBe(true);
  });

  test("closing a tab without saving gives its copy up", async () => {
    const recovery = startWindow();
    const tab = await open("TabTextEditorState", { resref: "a", ext: "txt", buffer: text("a") });
    tab.setCode("b");
    await recovery.flush();
    expect(copies()).toHaveLength(1);
    manager().removeTab(tab);
    recovery.tabsChanged();
    await recovery.flush();
    expect(copies()).toHaveLength(0);
  });

  test("a copy is written by itself, also while typing goes on", async () => {
    jest.useFakeTimers();
    try {
      startWindow();
      const tab: any = new (editors.tabs.TabTextEditorState as any)({ editorFile: new editors.EditorFile({ resref: "a", ext: "txt", buffer: text("a") } as any) });
      manager().addTab(tab);
      await jest.advanceTimersByTimeAsync(10);
      for (let i = 0; i < 11; i++) {
        tab.setCode(`typing ${i}`);
        await jest.advanceTimersByTimeAsync(1000);
      }
      expect(copies()).toHaveLength(1);
      await jest.advanceTimersByTimeAsync(2000);
      expect(new TextDecoder().decode(copies()[0].file.buffer)).toBe("typing 10");
    } finally {
      jest.useRealTimers();
    }
  });

  test("discarding removes the copies, asking next time keeps them", async () => {
    const recovery = startWindow();
    const tab = await open("TabTextEditorState", { resref: "a", ext: "txt", buffer: text("a") });
    tab.setCode("b");
    await recovery.flush();
    crash();
    expect(await offerAnd(startWindow(), "later")).toMatchObject({ restored: [], others: [{ name: "a.txt" }] });
    expect(copies()).toHaveLength(1);
    await offerAnd(startWindow(), "discard");
    expect(copies()).toHaveLength(0);
    expect(await startWindow().offer()).toEqual({ restored: [], others: [] });
  });

  test("only for the game and the project the file is of", async () => {
    project = { name: "mine", path: "C:\\mine" };
    const recovery = startWindow();
    const tab = await open("TabTextEditorState", { path: "scripts/a.nss", useProjectFileSystem: true, buffer: text("a") });
    tab.setCode("b");
    await recovery.flush();
    crash();

    project = undefined;
    expect((await startWindow().offer()).others).toHaveLength(0);
    expect(await startWindow().projectsWithCopies()).toEqual(["mine"]);
    project = { name: "mine", path: "D:/mine" };
    expect((await startWindow().offer()).others).toHaveLength(0);
    project = { name: "mine", path: "C:/mine" };
    game = "TSL";
    expect((await startWindow().offer()).others).toHaveLength(0);
    game = "KOTOR";
    expect((await offerAnd(startWindow(), "restore")).restored).toHaveLength(1);
  });

  test("not those of a window that is still open", async () => {
    const recovery = startWindow();
    const tab = await open("TabTextEditorState", { resref: "a", ext: "txt", buffer: text("a") });
    tab.setCode("b");
    await recovery.flush();
    expect((await startWindow().offer()).others).toHaveLength(0);
    crash();
    expect((await offerAnd(startWindow(), "restore")).restored).toHaveLength(1);
  });
});
