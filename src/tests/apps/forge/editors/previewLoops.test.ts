/**
 * The 3D preview of a tab runs one loop at most, and none once the tab is closed.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, jest, test } from "@jest/globals";
import { loadEditors, type Editors } from "./editorHarness";

let editors: Editors;
const queued = new Map<number, () => void>();
let ids = 0;
const frame = () => { const due = [...queued.values()]; queued.clear(); due.forEach((run) => run()); };

beforeAll(async () => { editors = await loadEditors(); });
beforeEach(() => {
  queued.clear();
  (globalThis as any).requestAnimationFrame = (run: () => void) => { queued.set(++ids, run); return ids; };
  (globalThis as any).cancelAnimationFrame = (id: number) => { queued.delete(id); };
});
afterEach(() => { jest.restoreAllMocks(); });

const tabs = ["UTC", "UTD", "UTI", "UTP", "WOK", "PTH", "LYT", "GUI"].map((name) => `Tab${name}EditorState`);

describe.each(tabs)("%s", (name) => {
  test("frees its preview when closed", () => {
    const State = (editors.tabs as any)[name];
    const tab = Object.create(State.prototype);
    const { UI3DRenderer } = require("@apps/forge/UI3DRenderer");
    const renderer = Object.create(UI3DRenderer.prototype);
    renderer.destroy = jest.fn();
    Object.assign(tab, { ui3DRenderer: renderer, clearStatusBarItems(){}, processEventListener(){}, disposeLayout(){}, disposeSelectionRect(){}, disposeRooms(){} });
    tab.destroy();
    expect(renderer.destroy).toHaveBeenCalledTimes(1);
  });
});

test("asking for a frame again and again keeps one loop, and closing ends it", () => {
  const { UI3DRenderer } = require("@apps/forge/UI3DRenderer");
  const renderer = new UI3DRenderer();
  renderer.enabled = true;
  for(let i = 0; i < 10; i++) renderer.render();
  expect(queued.size).toBe(1);
  frame();
  expect(queued.size).toBe(1);
  renderer.destroy();
  renderer.enabled = true;
  renderer.render();
  expect(queued.size).toBe(0);
});
