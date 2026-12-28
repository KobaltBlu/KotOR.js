import { beforeAll, describe, expect, test } from "@jest/globals";
import { loadEditors, type Editors } from "@/tests/apps/forge/editors/editorHarness";

let editors: Editors;
beforeAll(() => { editors = loadEditors(); }, 120000);

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A path editor on one point, without the parts that draw. */
function pathTab(): any {
  const tab = new editors.tabs.TabPTHEditorState() as any;
  const point = { vector: { x: 0, y: 0 } };
  Object.assign(tab, { points: [point], pointMeshes: [], markUnsaved(){}, notifyPathChanged(){} });
  tab.captureUndoState = () => new Uint8Array([point.vector.x]);
  return tab;
}

describe("undo of a dragged path point", () => {
  test("a drag with a pause in it is one step", async () => {
    const tab = pathTab();
    tab.beginPointDrag();
    tab.movePointXY(0, 1, 0);
    await wait(500);
    tab.movePointXY(0, 2, 0);
    tab.endPointDrag();
    expect(tab.undoHistory.undo).toHaveLength(1);
  });

  test("two quick drags are two steps, and one that moves nothing is none", () => {
    const tab = pathTab();
    for (const x of [1, 2]) {
      tab.beginPointDrag();
      tab.movePointXY(0, x, 0);
      tab.endPointDrag();
    }
    tab.beginPointDrag();
    tab.endPointDrag();
    expect(tab.undoHistory.undo).toHaveLength(2);
  });
});
