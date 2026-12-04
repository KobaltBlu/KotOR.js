/**
 * List rows are picked with the mouse brought back into the menu panel's
 * unscaled space, so the list's box must be in that space too. A control's
 * `box` is rebuilt in screen space once the menu is scaled (TSL computer_p at
 * 1.495), which put the click one row below the row under the cursor.
 * @jest-environment node
 */
import { describe, expect, it, jest } from "@jest/globals";

jest.mock("@engine/runtime/GameState", () => ({ GameState: {} }));
jest.mock("@engine/controls", () => ({}));
jest.mock("@engine/managers", () => ({}));
jest.mock("@engine/loaders", () => ({ TextureLoader: {} }));

import { Vector3 } from "@math";
import { GUIControl } from "@engine/gui/GUIControl";
import { listLocalFromWorldBox, unscaleCenteredUI } from "@engine/gui/GUICoord";

const SCALE = 1.495;
const ROW_H = 21;

function scaledList(): GUIControl {
  const c = Object.create(GUIControl.prototype) as GUIControl;
  // Unscaled list: 590x168 centred at (6, -48) in the panel.
  (c as any).extent = { width: 590, height: 168 };
  (c as any).widget = {
    getWorldPosition: (out: Vector3) => out.set(6 * SCALE, -48 * SCALE, 0),
  };
  (c as any).menu = { scale: SCALE, tGuiPanel: { widget: { position: new Vector3() } } };
  return c;
}

function rowAt(boxMinX: number, boxMinY: number, boxMaxY: number, screenX: number, screenY: number){
  const ui = unscaleCenteredUI(screenX, screenY, 0, 0, SCALE);
  const local = listLocalFromWorldBox(ui.x, ui.y, boxMinX, boxMinY, boxMaxY);
  return Math.floor(local.y / ROW_H);
}

describe("GUIControl.getPanelSpaceBox", () => {
  it("is the unscaled box about the panel root, whatever the menu scale", () => {
    const box = scaledList().getPanelSpaceBox();
    expect(box.min.x).toBeCloseTo(6 - 295);
    expect(box.max.x).toBeCloseTo(6 + 295);
    expect(box.min.y).toBeCloseTo(-48 - 84);
    expect(box.max.y).toBeCloseTo(-48 + 84);
  });

  it("picks the row under the cursor in a scaled menu", () => {
    const list = scaledList();
    const box = list.getPanelSpaceBox();
    // Middle of row 4 (0-based) in panel space, shown on screen at 1.495.
    const panelY = box.max.y - (4 * ROW_H + ROW_H / 2);
    const screenX = 6 * SCALE, screenY = panelY * SCALE;
    expect(rowAt(box.min.x, box.min.y, box.max.y, screenX, screenY)).toBe(4);

    // The screen-space box a scaled menu's updateBounds leaves behind.
    const sMinY = (-48 - 84) * SCALE, sMaxY = (-48 + 84) * SCALE;
    expect(rowAt((6 - 295) * SCALE, sMinY, sMaxY, screenX, screenY)).not.toBe(4);
  });
});
