import { afterEach, beforeAll, describe, expect, jest, test } from "@jest/globals";
import { moveHexCursor } from "@apps/forge/components/tabs/tab-hex-editor/hexEditorFormat";
import { Editors, loadEditors, openEditor } from "@/tests/apps/forge/editors/editorHarness";

describe("moving with the keyboard", () => {
  // Two full rows of 16, and one of 5.
  const from = (offset: number, key: string, toFileEnds = false) =>
    moveHexCursor(key, offset, { byteLength: 37, bytesPerRow: 16, pageRows: 10, toFileEnds });

  test("arrows", () => {
    expect([from(20, "ArrowLeft"), from(20, "ArrowRight"), from(20, "ArrowUp"), from(2, "ArrowDown")]).toEqual([19, 21, 4, 18]);
  });

  test("stops at the ends of the file", () => {
    expect([from(0, "ArrowLeft"), from(36, "ArrowRight"), from(3, "ArrowUp"), from(34, "ArrowDown")]).toEqual([0, 36, 3, 34]);
  });

  test("down into a shorter last row", () => {
    expect(from(30, "ArrowDown")).toBe(36);
  });

  test("pages, rows and the whole file", () => {
    expect([from(20, "PageUp"), from(2, "PageDown"), from(20, "Home"), from(20, "End"), from(33, "End")]).toEqual([4, 36, 16, 31, 36]);
    expect([from(20, "Home", true), from(20, "End", true)]).toEqual([0, 36]);
  });

  test("other keys, and an empty file, move nothing", () => {
    expect(from(20, "a")).toBeNull();
    expect(moveHexCursor("ArrowDown", 0, { byteLength: 0, bytesPerRow: 16, pageRows: 10 })).toBeNull();
  });
});

describe("undo", () => {
  let editors: Editors;
  beforeAll(() => { editors = loadEditors(); }, 180000);
  afterEach(() => { jest.restoreAllMocks(); });

  test("puts the byte back without reopening the file in the view", async () => {
    const tab = await openEditor(editors, "TabHexEditorState", "data", "bin", Uint8Array.from([1, 2, 3]));
    const reopened = jest.fn();
    const redrawn = jest.fn();
    tab.addEventListener("onEditorFileLoad", reopened);
    // Subscribing late replays the load that already happened.
    reopened.mockClear();
    tab.captureUndoSnapshot();
    tab.bytes[1] = 9;
    tab.addEventListener("onHistoryChanged", redrawn);
    tab.undo();
    expect(Array.from(tab.bytes)).toEqual([1, 2, 3]);
    tab.redo();
    expect(Array.from(tab.bytes)).toEqual([1, 9, 3]);
    expect(reopened).not.toHaveBeenCalled();
    expect(redrawn).toHaveBeenCalledTimes(2);
  });
});
