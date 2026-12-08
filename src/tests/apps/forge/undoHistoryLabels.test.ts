import { describe, expect, jest, test } from "@jest/globals";

jest.mock("@apps/forge/managers/EditorTabManager", () => ({
  EditorTabManager: class {
    static tabId = 0;
    static GetNewTabID(): number {
      return ++this.tabId;
    }
  },
}));
jest.mock("@apps/forge/states/ForgeState", () => ({ ForgeState: {} }));
jest.mock("@apps/forge/EditorFile", () => ({ EditorFile: class EditorFile {} }));
jest.mock("@apps/forge/KotOR", () => ({
  ApplicationProfile: { ENV: 0 },
  ApplicationEnvironment: { ELECTRON: 1, BROWSER: 0 },
}));
jest.mock("@apps/forge/ForgeFileSystem", () => ({
  supportedFileDialogTypes: [] as unknown[],
  supportedFilePickerTypes: [] as unknown[],
}));

import { TabState } from "@apps/forge/states/tabs/TabState";
import { changeLabel, fieldName, humanizeKey, objectsLabel } from "@apps/forge/helpers/historyLabels";

/** A tab whose state is one number, kept in snapshot objects. */
class CounterTab extends TabState {
  value = 0;
  applied = 0;

  protected captureUndoState(): { value: number } {
    return { value: this.value };
  }

  protected applyUndoState(state: { value: number }): void {
    this.value = state.value;
    this.applied++;
  }

  /** Make an edit and record it, as a tab's editors do. */
  edit(value: number, label?: string): void {
    this.captureUndoSnapshot(undefined, label);
    this.value = value;
  }
}

describe("undo history labels", () => {
  test("names each step, oldest first, and the next undo", () => {
    const tab = new CounterTab();
    tab.edit(1, "Move g_door01");
    tab.edit(2, "Delete 2 Objects");
    tab.edit(3);
    expect(tab.undoHistory).toEqual({ undo: ["Move g_door01", "Delete 2 Objects", "Edit"], redo: [] });
    expect(tab.nextUndoLabel).toBe("Edit");
    expect(tab.nextRedoLabel).toBeUndefined();
  });

  test("labels follow their steps through undo and redo", () => {
    const tab = new CounterTab();
    tab.edit(1, "A");
    tab.edit(2, "B");
    tab.edit(3, "C");
    tab.undo();
    expect(tab.value).toBe(2);
    expect(tab.undoHistory).toEqual({ undo: ["A", "B"], redo: ["C"] });
    expect(tab.nextRedoLabel).toBe("C");
    tab.undo();
    expect(tab.undoHistory).toEqual({ undo: ["A"], redo: ["B", "C"] });
    tab.redo();
    expect(tab.value).toBe(2);
    expect(tab.undoHistory).toEqual({ undo: ["A", "B"], redo: ["C"] });
  });

  test("jumps several steps with one restore", () => {
    const tab = new CounterTab();
    tab.edit(1, "A");
    tab.edit(2, "B");
    tab.edit(3, "C");
    tab.undoSteps(3);
    expect(tab.value).toBe(0);
    expect(tab.applied).toBe(1);
    expect(tab.undoHistory).toEqual({ undo: [], redo: ["A", "B", "C"] });
    tab.redoSteps(2);
    expect(tab.value).toBe(2);
    expect(tab.applied).toBe(2);
    expect(tab.undoHistory).toEqual({ undo: ["A", "B"], redo: ["C"] });
    // Each step can still be undone and redone on its own.
    tab.undo();
    expect(tab.value).toBe(1);
    tab.redoSteps(5);
    expect(tab.value).toBe(3);
  });

  test("a new edit clears the steps that could be redone", () => {
    const tab = new CounterTab();
    tab.edit(1, "A");
    tab.edit(2, "B");
    tab.undo();
    tab.edit(5, "D");
    expect(tab.undoHistory).toEqual({ undo: ["A", "D"], redo: [] });
  });

  test("a coalesced edit keeps the name of its first step", () => {
    const tab = new CounterTab();
    tab.captureCoalescedUndo("tag", 400, "Change Tag of g_door01");
    tab.value = 1;
    tab.captureCoalescedUndo("tag", 400, "Change Tag of something else");
    tab.value = 2;
    expect(tab.undoHistory.undo).toEqual(["Change Tag of g_door01"]);
    tab.clearUndoHistory();
  });
});

describe("history label helpers", () => {
  test("name objects and fields", () => {
    expect(objectsLabel(["g_door01"])).toBe("g_door01");
    expect(objectsLabel(["a", "b", "c"])).toBe("3 Objects");
    expect(fieldName("Facing (yaw °):")).toBe("Facing");
    expect(fieldName("Template ResRef:")).toBe("Template ResRef");
    expect(changeLabel("Tag:", ["g_door01"])).toBe("Change Tag of g_door01");
  });

  test("turn settings keys into words", () => {
    expect(humanizeKey("loadScreenId")).toBe("Load Screen Id");
    expect(humanizeKey("are-tag")).toBe("Tag");
    expect(humanizeKey("wind_power")).toBe("Wind Power");
  });
});
